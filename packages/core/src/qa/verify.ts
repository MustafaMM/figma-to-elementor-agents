import { mkdir } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import sharp from "sharp";
import { PROTOCOL_VERSION, QaReportSchema, type DesignIR, type QaReport } from "@fte/contracts";

export interface VerifyOptions {
  runId: string;
  postId: number;
  previewUrl: string;
  design: DesignIR;
  sourceMap: Readonly<Record<string, string>>;
  referenceScreenshotPath: string;
  outputDirectory: string;
}

interface DomMetric {
  id: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface PageHealth {
  horizontalOverflow: boolean;
  brokenImages: string[];
  undersizedTargets: string[];
  metrics: DomMetric[];
}

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 }
] as const;

export async function verifyPage(options: VerifyOptions): Promise<QaReport> {
  const screenshotsDir = path.join(options.outputDirectory, "screenshots");
  await mkdir(screenshotsDir, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  try {
    const viewports: QaReport["viewports"] = [];
    for (const viewport of VIEWPORTS) {
      const page = await browser.newPage({ viewport });
      await page.setExtraHTTPHeaders({ "Cache-Control": "no-cache", Pragma: "no-cache" });
      const previewUrl = new URL(options.previewUrl);
      previewUrl.searchParams.set("fte_qa_ts", `${Date.now()}-${viewport.width}`);
      let navigationError: unknown;
      let navigated = false;
      for (let attempt = 0; attempt < 4; attempt += 1) {
        try {
          await page.goto(previewUrl.href, { waitUntil: "domcontentloaded", timeout: 60_000 });
          navigated = true;
          break;
        } catch (error) {
          navigationError = error;
          if (attempt < 3) await page.waitForTimeout(500 * (attempt + 1));
        }
      }
      if (!navigated) throw navigationError;
      await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
      await page.evaluate(async () => {
        const timeout = (milliseconds: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, milliseconds));
        const waitForImages = async (): Promise<void> => {
          await Promise.all(Array.from(document.images).map(async (image) => {
            if (image.complete) return;
            await Promise.race([
              new Promise<void>((resolve) => {
                image.addEventListener("load", () => resolve(), { once: true });
                image.addEventListener("error", () => resolve(), { once: true });
                if (image.complete) resolve();
              }),
              timeout(8_000)
            ]);
          }));
        };
        await Promise.race([document.fonts.ready.then(() => undefined), timeout(8_000)]);
        await waitForImages();

        // Elementor themes may defer images and entrance states until content is
        // scrolled into view. Exercise the whole document before taking the
        // deterministic full-page screenshot, then return to the page origin.
        let steps = 0;
        for (let y = 0; y <= document.documentElement.scrollHeight && steps < 100; y += Math.max(1, window.innerHeight * 0.75)) {
          window.scrollTo(0, y);
          await timeout(75);
          steps += 1;
        }
        window.scrollTo(0, 0);
        await timeout(400);
        await waitForImages();

        for (let attempt = 1; attempt <= 2; attempt += 1) {
          const broken = Array.from(document.images).filter((image) => !image.complete || image.naturalWidth === 0);
          if (broken.length === 0) break;
          for (const image of broken) {
            const retryUrl = new URL(image.currentSrc || image.src, window.location.href);
            retryUrl.searchParams.set("fte_qa_retry", String(attempt));
            image.removeAttribute("srcset");
            image.src = retryUrl.href;
          }
          await waitForImages();
        }
      });
      await page.addStyleTag({
        content: ".hostinger-elementor-aos{opacity:1!important;transform:none!important;transition:none!important}"
      });
      const screenshotPath = path.join(screenshotsDir, `${viewport.width}.png`);
      await page.screenshot({ path: screenshotPath, fullPage: true });
      const elementorIds = Object.values(options.sourceMap);
      const health = await page.evaluate((ids): PageHealth => {
        const metrics = ids.flatMap((id) => {
          const element = document.querySelector<HTMLElement>(`.elementor-element-${CSS.escape(id)}`);
          if (!element) return [];
          const rect = element.getBoundingClientRect();
          return [{ id, left: rect.left, top: rect.top + window.scrollY, right: rect.right, bottom: rect.bottom + window.scrollY }];
        });
        const brokenImages = Array.from(document.images)
          .filter((image) => !image.complete || image.naturalWidth === 0)
          .map((image) => image.currentSrc || image.src);
        const undersizedTargets = Array.from(document.querySelectorAll<HTMLElement>('a.elementor-button, button'))
          .filter((element) => {
            const rect = element.getBoundingClientRect();
            return rect.width < 44 || rect.height < 44;
          })
          .map((element) => element.textContent?.trim() || element.tagName);
        return {
          horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          brokenImages,
          undersizedTargets,
          metrics
        };
      }, elementorIds);

      const geometryMismatches = viewport.width === 1440
        ? buildGeometryMismatches(options.design, options.sourceMap, health.metrics)
        : [];
      const errors = geometryMismatches.flatMap((mismatch) => mismatch.edgeErrors
        ? Object.values(mismatch.edgeErrors)
        : []);
      const ssim = viewport.width === 1440 ? await calculateSsim(options.referenceScreenshotPath, screenshotPath) : null;
      viewports.push({
        width: viewport.width,
        height: viewport.height,
        screenshotPath,
        ssim,
        medianEdgeError: errors.length > 0 ? percentile(errors, 0.5) : null,
        p95EdgeError: errors.length > 0 ? percentile(errors, 0.95) : null,
        horizontalOverflow: health.horizontalOverflow,
        brokenImages: health.brokenImages,
        undersizedTargets: health.undersizedTargets,
        mappedElementCount: health.metrics.length,
        geometryMismatches,
        notes: geometryMismatches.some((mismatch) => mismatch.actual === null)
          ? ["One or more source-mapped elements were not found in the rendered page."]
          : []
      });
      await page.close();
    }

    const desktop = viewports[0]!;
    const passed = (desktop.ssim ?? 0) >= 0.95
      && (desktop.medianEdgeError ?? Number.POSITIVE_INFINITY) <= 6
      && (desktop.p95EdgeError ?? Number.POSITIVE_INFINITY) <= 16
      && desktop.geometryMismatches.every((mismatch) => mismatch.passing)
      && viewports.every((viewport) =>
        !viewport.horizontalOverflow
        && viewport.brokenImages.length === 0
        && viewport.undersizedTargets.length === 0
      );
    const geometryScore = desktop.p95EdgeError === null ? 0 : Math.max(0, 1 - desktop.p95EdgeError / 64);
    const healthScore = viewports.every((viewport) =>
      !viewport.horizontalOverflow
      && viewport.brokenImages.length === 0
      && viewport.undersizedTargets.length === 0
    ) ? 1 : 0;
    const score = Math.max(0, Math.min(1, ((desktop.ssim ?? 0) * 0.6) + (geometryScore * 0.3) + (healthScore * 0.1)));

    return QaReportSchema.parse({
      protocolVersion: PROTOCOL_VERSION,
      runId: options.runId,
      postId: options.postId,
      previewUrl: options.previewUrl,
      passed,
      score,
      viewports,
      deferredCapabilities: options.design.capabilities.filter((item) => item.status !== "supported"),
      generatedAt: new Date().toISOString()
    });
  } finally {
    await browser.close();
  }
}

function buildGeometryMismatches(
  design: DesignIR,
  sourceMap: Readonly<Record<string, string>>,
  metrics: DomMetric[]
): QaReport["viewports"][number]["geometryMismatches"] {
  const byId = new Map(metrics.map((metric) => [metric.id, metric]));
  const mismatches: QaReport["viewports"][number]["geometryMismatches"] = [];
  const visit = (node: DesignIR["sections"][number]): void => {
    const elementorId = sourceMap[node.sourceNodeId];
    const metric = elementorId ? byId.get(elementorId) : undefined;
    if (node.bounds) {
      const edgeErrors = metric ? {
        left: Math.abs(node.bounds.x - metric.left),
        top: Math.abs(node.bounds.y - metric.top),
        right: Math.abs(node.bounds.x + node.bounds.width - metric.right),
        bottom: Math.abs(node.bounds.y + node.bounds.height - metric.bottom)
      } : null;
      const maxEdgeError = edgeErrors ? Math.max(...Object.values(edgeErrors)) : null;
      mismatches.push({
        sourceNodeId: node.sourceNodeId,
        elementorNodeId: elementorId ?? null,
        expected: node.bounds,
        actual: metric ? {
          x: metric.left,
          y: metric.top,
          width: Math.max(0, metric.right - metric.left),
          height: Math.max(0, metric.bottom - metric.top)
        } : null,
        edgeErrors,
        maxEdgeError,
        passing: maxEdgeError !== null && maxEdgeError <= 16
      });
    }
    node.children.forEach(visit);
  };
  design.sections.forEach(visit);
  return mismatches;
}

function percentile(values: number[], quantile: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * quantile) - 1));
  return Math.round((sorted[index] ?? 0) * 1000) / 1000;
}

async function calculateSsim(referencePath: string, actualPath: string): Promise<number> {
  const referenceMetadata = await sharp(referencePath).metadata();
  const actualMetadata = await sharp(actualPath).metadata();
  const width = Math.min(referenceMetadata.width ?? 1, actualMetadata.width ?? 1);
  const height = Math.min(referenceMetadata.height ?? 1, actualMetadata.height ?? 1);
  const reference = await sharp(referencePath).resize(width, height, { fit: "fill" }).greyscale().raw().toBuffer();
  const actual = await sharp(actualPath).resize(width, height, { fit: "fill" }).greyscale().raw().toBuffer();
  const step = Math.max(1, Math.floor(Math.sqrt((width * height) / 1_000_000)));
  let count = 0;
  let meanA = 0;
  let meanB = 0;
  for (let index = 0; index < reference.length; index += step) {
    meanA += reference[index] ?? 0;
    meanB += actual[index] ?? 0;
    count += 1;
  }
  meanA /= count;
  meanB /= count;
  let varianceA = 0;
  let varianceB = 0;
  let covariance = 0;
  for (let index = 0; index < reference.length; index += step) {
    const a = (reference[index] ?? 0) - meanA;
    const b = (actual[index] ?? 0) - meanB;
    varianceA += a * a;
    varianceB += b * b;
    covariance += a * b;
  }
  varianceA /= Math.max(1, count - 1);
  varianceB /= Math.max(1, count - 1);
  covariance /= Math.max(1, count - 1);
  const c1 = (0.01 * 255) ** 2;
  const c2 = (0.03 * 255) ** 2;
  const score = ((2 * meanA * meanB + c1) * (2 * covariance + c2))
    / ((meanA ** 2 + meanB ** 2 + c1) * (varianceA + varianceB + c2));
  return Math.max(0, Math.min(1, score));
}
