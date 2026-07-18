#!/usr/bin/env node
import { createHash } from "node:crypto";
import { access, readFile } from "node:fs/promises";
import process from "node:process";
import { Command } from "commander";
import "dotenv/config";
import { DesignIRSchema, QaReportSchema, type DesignIR, type QaReport } from "@fte/contracts";
import {
  FigmaClient,
  RunStore,
  WordPressClient,
  compileDesign,
  compileRepairPlan,
  interpretFigmaLocally,
  isMonotonicImprovement,
  planLocalRepair,
  readFigmaSnapshotBundle,
  safeErrorMessage,
  verifyPage,
  writeFigmaSnapshotBundle,
  type FigmaSnapshot
} from "@fte/core";
import { loadConfig, requireFigma, requireWordPress } from "./config.js";

interface BuildOptions {
  figma?: string;
  run?: string;
  designIr?: string;
  site?: string;
  mobile?: string;
  title?: string;
  template: "canvas" | "full-width";
}

interface RunManifest {
  runId: string;
  postId: number;
  sourceMap: Record<string, string>;
  designPath: string;
  referenceScreenshotPath: string;
  finalScore: number | null;
  passed: boolean;
}

const program = new Command();
program
  .name("fte")
  .description("Restricted, local Figma-to-Elementor marketing-page agent")
  .version("0.1.0")
  .showSuggestionAfterError();

program.command("doctor")
  .description("Check local configuration and WordPress/Elementor capabilities")
  .option("--site <url>", "Override WP_SITE_URL")
  .action(async (options: { site?: string }) => {
    const config = loadConfig();
    const wordpress = requireWordPress(config);
    const client = new WordPressClient({ ...wordpress, siteUrl: options.site ?? wordpress.siteUrl });
    const capabilities = await client.capabilities();
    printJson({
      configuration: {
        paidAiApiCalls: false,
        interpreter: "local-deterministic",
        figma: Boolean(config.figmaAccessToken),
        wordpress: true,
        cacheDirectory: config.cacheDirectory
      },
      capabilities
    });
    if (!capabilities.supported) process.exitCode = 1;
  });

program.command("inspect")
  .description("Fetch, cache, normalize, and locally interpret a Figma frame")
  .requiredOption("--figma <url>", "Figma frame or page URL with node-id")
  .action(async (options: { figma: string }) => {
    const config = loadConfig();
    const store = await RunStore.create(config.runsDirectory);
    const figma = new FigmaClient({ token: requireFigma(config), cacheDir: config.cacheDirectory });
    const fetched = await figma.inspect(options.figma);
    const snapshot = await writeFigmaSnapshotBundle(fetched, store.path("inputs", "desktop"));
    const design = interpretFigmaLocally(snapshot);
    await store.writeJson("design-ir.json", design);
    await writeHandoff(store, design, "inspect");
    const result = {
      runId: store.runId,
      file: snapshot.fileName,
      version: snapshot.fileVersion,
      selectedNode: { id: snapshot.selectedNodeId, name: snapshot.selectedNodeName },
      sourceHash: snapshot.sourceHash,
      sections: design.sections.length,
      assets: snapshot.assets.map((asset) => ({ ref: asset.ref, name: asset.name, sha256: asset.sha256 })),
      referenceScreenshot: relativeToRun(store, snapshot.screenshotPath),
      designIr: "design-ir.json",
      optionalReviewInstructions: "handoff/CODEX.md",
      paidAiApiCalls: 0,
      runDirectory: store.directory
    };
    await store.writeJson("inspect.json", result);
    printJson(result);
  });

program.command("build")
  .description("Create and visually verify a managed Elementor draft without paid AI API calls")
  .option("--figma <url>", "Desktop Figma frame or page URL with node-id")
  .option("--run <id>", "Reuse an inspect run without fetching Figma again")
  .option("--design-ir <path>", "Use a schema-valid, locally reviewed DesignIR file")
  .option("--site <url>", "Override WP_SITE_URL")
  .option("--mobile <url>", "Optional mobile Figma frame URL")
  .option("--title <title>", "Draft title")
  .option("--template <template>", "canvas or full-width", parseTemplate, "canvas")
  .action(async (options: BuildOptions) => {
    const exitCode = await build(options);
    process.exitCode = exitCode;
  });

program.command("verify")
  .description("Re-run visual verification for an existing run")
  .requiredOption("--run <id>", "Run UUID")
  .action(async (options: { run: string }) => {
    const config = loadConfig();
    const store = await RunStore.open(config.runsDirectory, options.run);
    const manifest = await readJson<RunManifest>(store.path("manifest.json"));
    const design = DesignIRSchema.parse(await readJson(store.path(manifest.designPath)));
    const client = new WordPressClient(requireWordPress(config));
    const snapshot = await client.snapshot(manifest.postId);
    const report = await verifyPage({
      runId: options.run,
      postId: manifest.postId,
      previewUrl: snapshot.previewUrl,
      design,
      sourceMap: manifest.sourceMap,
      referenceScreenshotPath: store.path(manifest.referenceScreenshotPath),
      outputDirectory: store.path("qa", `manual-${Date.now()}`)
    });
    await store.writeJson("qa/latest.json", report);
    await store.writeJson("manifest.json", { ...manifest, finalScore: report.score, passed: report.passed });
    const previousFinalReport = await exists(store.path("final-report.json"))
      ? await readJson<Record<string, unknown>>(store.path("final-report.json"))
      : {};
    await store.writeJson("final-report.json", {
      ...previousFinalReport,
      draft: snapshot,
      qa: report,
      qaError: null
    });
    printJson(report);
    process.exitCode = report.passed ? 0 : 2;
  });

program.command("rollback")
  .description("Restore the latest revision of a managed draft")
  .requiredOption("--run <id>", "Run UUID")
  .action(async (options: { run: string }) => {
    const config = loadConfig();
    const store = await RunStore.open(config.runsDirectory, options.run);
    const manifest = await readJson<RunManifest>(store.path("manifest.json"));
    const client = new WordPressClient(requireWordPress(config));
    const snapshot = await client.rollback(manifest.postId);
    await client.regenerate(manifest.postId);
    await store.writeJson("rollback.json", snapshot);
    printJson(snapshot);
  });

program.parseAsync().catch((error: unknown) => {
  process.stderr.write(`fte: ${safeErrorMessage(error)}\n`);
  process.exitCode = 1;
});

async function build(options: BuildOptions): Promise<0 | 1 | 2> {
  validateBuildOptions(options);
  const config = loadConfig();
  const store = options.run
    ? await RunStore.open(config.runsDirectory, options.run)
    : await RunStore.create(config.runsDirectory);
  if (await exists(store.path("manifest.json"))) {
    throw new Error(`Run ${store.runId} already contains a built draft. Use verify or rollback instead of rebuilding it.`);
  }

  let desktop: FigmaSnapshot;
  let mobile: FigmaSnapshot | undefined;
  if (options.run) {
    desktop = await readFigmaSnapshotBundle(store.path("inputs", "desktop"));
    if (await exists(store.path("inputs", "mobile", "snapshot.json"))) {
      mobile = await readFigmaSnapshotBundle(store.path("inputs", "mobile"));
    }
  } else {
    const figma = new FigmaClient({ token: requireFigma(config), cacheDir: config.cacheDirectory });
    desktop = await writeFigmaSnapshotBundle(await figma.inspect(options.figma!), store.path("inputs", "desktop"));
    if (options.mobile) {
      mobile = await writeFigmaSnapshotBundle(await figma.inspect(options.mobile), store.path("inputs", "mobile"));
    }
  }

  const design = await loadOrCreateDesign(options, store, desktop, mobile);
  await writeHandoff(store, design, "build");

  const wordpressConfig = requireWordPress(config);
  const wordpress = new WordPressClient({ ...wordpressConfig, siteUrl: options.site ?? wordpressConfig.siteUrl });
  const capabilities = await wordpress.capabilities();
  if (!capabilities.supported) {
    throw new Error(`The site is not supported: ${capabilities.reasons.join("; ")}`);
  }

  const media = new Map<string, number>();
  const mediaResults = [];
  for (const asset of desktop.assets) {
    const uploaded = await wordpress.uploadMedia(asset);
    media.set(asset.ref, uploaded.attachmentId);
    mediaResults.push({ ref: asset.ref, ...uploaded });
  }
  await store.writeJson("media.json", mediaResults);

  const idempotencyKey = createHash("sha256").update(`${store.runId}:${desktop.sourceHash}`).digest("hex");
  const compiled = compileDesign(design, {
    runId: store.runId,
    idempotencyKey,
    targetPostId: null,
    expectedDocumentVersion: 0,
    media
  });
  await store.writeJson("operations/initial.json", compiled.batch);
  await wordpress.validateBatch(compiled.batch);
  let snapshot = await wordpress.createDraft({
    title: options.title ?? design.title,
    template: options.template,
    batch: compiled.batch
  });
  await wordpress.regenerate(snapshot.postId);

  let report: QaReport | null = null;
  let qaError: string | null = null;
  try {
    report = await verifyPage({
      runId: store.runId,
      postId: snapshot.postId,
      previewUrl: snapshot.previewUrl,
      design,
      sourceMap: snapshot.sourceMap,
      referenceScreenshotPath: desktop.screenshotPath,
      outputDirectory: store.path("qa", "pass-0")
    });
    await store.writeJson("qa/pass-0.json", report);
  } catch (error) {
    qaError = safeErrorMessage(error);
    await store.writeJson("qa/error.json", { error: qaError });
  }

  if (report && !report.passed) {
    for (let pass = 1; pass <= 3; pass += 1) {
      const plan = planLocalRepair(report, design);
      await store.writeJson(`repairs/plan-${pass}.json`, plan);
      if (plan.changes.length === 0) {
        await store.writeText("handoff/REPAIR.md", repairHandoff(store.runId, report));
        break;
      }
      const repairBatch = compileRepairPlan(plan, compiled.designIdMap, compiled.batch.source, {
        runId: store.runId,
        idempotencyKey,
        targetPostId: snapshot.postId,
        expectedDocumentVersion: snapshot.documentVersion
      });
      if (repairBatch.operations.length === 0) break;
      await store.writeJson(`operations/repair-${pass}.json`, repairBatch);
      const previous = report;
      snapshot = await wordpress.patchDraft(snapshot.postId, repairBatch);
      await wordpress.regenerate(snapshot.postId);
      let candidate: QaReport;
      try {
        candidate = await verifyPage({
          runId: store.runId,
          postId: snapshot.postId,
          previewUrl: snapshot.previewUrl,
          design,
          sourceMap: snapshot.sourceMap,
          referenceScreenshotPath: desktop.screenshotPath,
          outputDirectory: store.path("qa", `pass-${pass}`)
        });
      } catch (error) {
        const repairError = safeErrorMessage(error);
        snapshot = await wordpress.rollback(snapshot.postId);
        await wordpress.regenerate(snapshot.postId);
        await store.writeJson(`repairs/rollback-${pass}.json`, { snapshot, error: repairError });
        throw new Error(`Repair verification failed and the repair was rolled back: ${repairError}`);
      }
      await store.writeJson(`qa/pass-${pass}.json`, candidate);
      if (!isMonotonicImprovement(previous, candidate)) {
        snapshot = await wordpress.rollback(snapshot.postId);
        await wordpress.regenerate(snapshot.postId);
        await store.writeJson(`repairs/rollback-${pass}.json`, snapshot);
        break;
      }
      report = candidate;
      if (report.passed) break;
    }
  }

  const manifest: RunManifest = {
    runId: store.runId,
    postId: snapshot.postId,
    sourceMap: snapshot.sourceMap,
    designPath: "design-ir.json",
    referenceScreenshotPath: relativeToRun(store, desktop.screenshotPath),
    finalScore: report?.score ?? null,
    passed: report?.passed ?? false
  };
  await store.writeJson("manifest.json", manifest);
  await store.writeJson("final-report.json", {
    runId: store.runId,
    draft: snapshot,
    interpretation: { mode: options.designIr ? "local-reviewed-design-ir" : "local-deterministic", paidAiApiCalls: 0 },
    qa: report ? QaReportSchema.parse(report) : null,
    qaError,
    deferredCapabilities: design.capabilities.filter((item) => item.status !== "supported")
  });
  printJson({ runId: store.runId, draft: snapshot, qa: report, qaError, paidAiApiCalls: 0, runDirectory: store.directory });
  if (qaError) return 1;
  return report?.passed ? 0 : 2;
}

async function loadOrCreateDesign(
  options: BuildOptions,
  store: RunStore,
  desktop: FigmaSnapshot,
  mobile?: FigmaSnapshot
): Promise<DesignIR> {
  let design: DesignIR;
  if (options.designIr) {
    design = DesignIRSchema.parse(await readJson(options.designIr));
  } else if (await exists(store.path("design-ir.json"))) {
    design = DesignIRSchema.parse(await readJson(store.path("design-ir.json")));
  } else {
    design = interpretFigmaLocally(desktop, mobile);
  }
  if (
    design.source.fileKey !== desktop.fileKey
    || design.source.nodeId !== desktop.selectedNodeId
    || design.source.fileVersion !== desktop.fileVersion
    || design.source.sourceHash !== desktop.sourceHash
  ) {
    throw new Error("DesignIR source identity does not match the immutable Figma snapshot in this run.");
  }
  await store.writeJson("design-ir.json", design);
  return design;
}

function validateBuildOptions(options: BuildOptions): void {
  if (Boolean(options.figma) === Boolean(options.run)) {
    throw new Error("Provide exactly one of --figma or --run.");
  }
  if (options.run && options.mobile) {
    throw new Error("--mobile cannot be combined with --run; the run already owns its immutable inputs.");
  }
}

async function writeHandoff(store: RunStore, design: DesignIR, phase: "inspect" | "build"): Promise<void> {
  await store.writeJson("handoff/context.json", {
    runId: store.runId,
    phase,
    designIr: "../design-ir.json",
    referenceImage: "../inputs/desktop/reference.png",
    source: design.source,
    constraints: {
      nativeElementorOnly: true,
      publishedPagesForbidden: true,
      customCodeForbidden: true,
      functionalForms: "static visual shell only"
    },
    paidAiApiCalls: 0
  });
  await store.writeText("handoff/CODEX.md", codexHandoff(store.runId));
}

function codexHandoff(runId: string): string {
  return `# Optional Codex review\n\nThe CLI generated this run locally and made **zero paid AI API calls**. It never contacts Codex or another model.\n\nIf a difficult Figma layout needs human or Codex judgment, review \`../inputs/desktop/reference.png\`, \`../inputs/desktop/normalized.json\`, and \`../design-ir.json\`. Edit only \`design-ir.json\`, keep its source identity unchanged, and validate it with the repository schemas.\n\nThen build the immutable run without calling Figma again:\n\n\`fte build --run ${runId} --site https://example.com\`\n\nThis optional review uses the Codex product you already opened; the CLI does not use a separately billed API key.\n`;
}

function repairHandoff(runId: string, report: QaReport): string {
  return `# Manual repair handoff\n\nRun ${runId} remains a usable managed draft, but the conservative local repair planner found no safe dimension-only patch.\n\nReview \`../design-ir.json\`, \`../qa/\`, and the mapped mismatches in the latest QA report. The CLI deliberately stopped instead of guessing or calling a paid model.\n\nCurrent QA score: ${report.score}.\n`;
}

function parseTemplate(value: string): "canvas" | "full-width" {
  if (value !== "canvas" && value !== "full-width") throw new Error("Template must be canvas or full-width.");
  return value;
}

async function readJson<T = unknown>(filePath: string): Promise<T> {
  return JSON.parse(await readFile(filePath, "utf8")) as T;
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

function printJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function relativeToRun(store: RunStore, filePath: string): string {
  const normalizedRoot = store.directory.replaceAll("\\", "/");
  const normalizedPath = filePath.replaceAll("\\", "/");
  return normalizedPath.startsWith(`${normalizedRoot}/`) ? normalizedPath.slice(normalizedRoot.length + 1) : filePath;
}
