import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { collectDecorativeExportNodes, collectImageReferences, hashNormalizedNode, normalizeFigmaNode } from "./normalize.js";
import { parseFigmaUrl } from "./url.js";
import type { FigmaAsset, FigmaFileResponse, FigmaNode, FigmaSnapshot } from "./types.js";

interface ImageRenderResponse {
  images: Record<string, string | null>;
  err?: string;
}

interface ImageFillsResponse {
  images?: Record<string, string>;
  meta?: { images?: Record<string, string> };
  error?: boolean;
  status?: number;
}

interface CachedArtifacts {
  formatVersion: 1;
  screenshotFile: string;
  assets: Array<Omit<FigmaAsset, "path"> & { file: string }>;
}

export interface FigmaClientOptions {
  token: string;
  cacheDir: string;
  apiBaseUrl?: string;
}

function findNode(root: FigmaNode, id: string): FigmaNode | null {
  if (root.id === id) {
    return root;
  }
  for (const child of root.children ?? []) {
    const found = findNode(child, id);
    if (found) {
      return found;
    }
  }
  return null;
}

function selectPageFrame(node: FigmaNode): FigmaNode {
  if (node.type !== "CANVAS" && node.type !== "DOCUMENT") {
    if (!node.absoluteBoundingBox) {
      throw new Error(`Selected Figma node ${node.id} is not renderable.`);
    }
    return node;
  }

  const candidates = (node.children ?? []).filter((child) => {
    const box = child.absoluteBoundingBox;
    return child.visible !== false && child.type === "FRAME" && Boolean(box && box.width >= 768 && box.height >= 500);
  });
  if (candidates.length !== 1) {
    const names = candidates.map((candidate) => `${candidate.name} (${candidate.id})`).join(", ");
    throw new Error(`Expected exactly one page-sized top-level frame; found ${candidates.length}${names ? `: ${names}` : ""}. Use a node-specific URL.`);
  }
  return candidates[0]!;
}

function extensionFor(contentType: string | null): { extension: string; mimeType: FigmaAsset["mimeType"] } {
  if (contentType?.includes("jpeg")) {
    return { extension: "jpg", mimeType: "image/jpeg" };
  }
  if (contentType?.includes("webp")) {
    return { extension: "webp", mimeType: "image/webp" };
  }
  return { extension: "png", mimeType: "image/png" };
}

function safeName(value: string): string {
  const normalized = value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
  return normalized || "asset";
}

export class FigmaClient {
  readonly #token: string;
  readonly #cacheDir: string;
  readonly #apiBaseUrl: string;

  constructor(options: FigmaClientOptions) {
    if (!options.token.trim()) {
      throw new Error("FIGMA_ACCESS_TOKEN is required.");
    }
    this.#token = options.token;
    this.#cacheDir = options.cacheDir;
    this.#apiBaseUrl = options.apiBaseUrl ?? "https://api.figma.com";
  }

  async #json<T>(url: string): Promise<T> {
    const response = await fetch(url, { headers: { "X-Figma-Token": this.#token } });
    if (!response.ok) {
      throw new Error(`Figma API request failed (${response.status}). Check the token, file access, and rate limits.`);
    }
    return await response.json() as T;
  }

  async #download(url: string): Promise<{ bytes: Uint8Array; contentType: string | null }> {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Figma asset download failed (${response.status}).`);
    }
    return { bytes: new Uint8Array(await response.arrayBuffer()), contentType: response.headers.get("content-type") };
  }

  async inspect(figmaUrl: string): Promise<FigmaSnapshot> {
    const parsed = parseFigmaUrl(figmaUrl);
    if (!parsed.nodeId) {
      throw new Error("The Figma URL must include node-id.");
    }

    const params = new URLSearchParams({ ids: parsed.nodeId, geometry: "paths" });
    const file = await this.#json<FigmaFileResponse>(`${this.#apiBaseUrl}/v1/files/${parsed.fileKey}?${params}`);
    const requested = findNode(file.document, parsed.nodeId);
    if (!requested) {
      throw new Error(`Figma node ${parsed.nodeId} was not returned by the file API.`);
    }
    const selected = selectPageFrame(requested);
    const normalized = normalizeFigmaNode(selected);
    const sourceHash = hashNormalizedNode(normalized);
    const inputDir = path.join(this.#cacheDir, parsed.fileKey, file.version, selected.id.replace(":", "-"));
    await mkdir(inputDir, { recursive: true });
    await writeFile(path.join(inputDir, "figma.json"), JSON.stringify(file, null, 2));
    await writeFile(path.join(inputDir, "normalized.json"), JSON.stringify(normalized, null, 2));

    const cached = await readCachedArtifacts(inputDir);
    if (cached) {
      const screenshotPath = path.join(inputDir, cached.screenshotFile);
      const screenshotBytes = await readFile(screenshotPath);
      return {
        fileKey: parsed.fileKey,
        fileName: file.name,
        fileVersion: file.version,
        requestedNodeId: parsed.nodeId,
        selectedNodeId: selected.id,
        selectedNodeName: selected.name,
        selectedNode: selected,
        normalized,
        sourceHash,
        screenshotPath,
        screenshotDataUrl: `data:image/png;base64,${screenshotBytes.toString("base64")}`,
        assets: cached.assets.map((asset) => ({
          ref: asset.ref,
          sourceNodeId: asset.sourceNodeId,
          name: asset.name,
          mimeType: asset.mimeType,
          sha256: asset.sha256,
          path: path.join(inputDir, asset.file)
        }))
      };
    }

    const screenshotResult = await this.#json<ImageRenderResponse>(
      `${this.#apiBaseUrl}/v1/images/${parsed.fileKey}?${new URLSearchParams({ ids: selected.id, format: "png", scale: "1" })}`
    );
    const screenshotUrl = screenshotResult.images[selected.id];
    if (!screenshotUrl) {
      throw new Error(`Figma could not render reference node ${selected.id}.`);
    }
    const screenshot = await this.#download(screenshotUrl);
    const screenshotPath = path.join(inputDir, "reference.png");
    await writeFile(screenshotPath, screenshot.bytes);

    const fills = await this.#json<ImageFillsResponse>(`${this.#apiBaseUrl}/v1/files/${parsed.fileKey}/images`);
    const fillImages = fills.images ?? fills.meta?.images ?? {};
    const assets: FigmaAsset[] = [];
    for (const item of collectImageReferences(selected)) {
      const url = fillImages[item.ref];
      if (!url) {
        continue;
      }
      const download = await this.#download(url);
      const fileType = extensionFor(download.contentType);
      const sha256 = createHash("sha256").update(download.bytes).digest("hex");
      const assetPath = path.join(inputDir, `${safeName(item.name)}-${sha256.slice(0, 10)}.${fileType.extension}`);
      await writeFile(assetPath, download.bytes);
      assets.push({
        ref: item.ref,
        sourceNodeId: item.sourceNodeId,
        name: item.name,
        path: assetPath,
        mimeType: fileType.mimeType,
        sha256
      });
    }

    const decorative = collectDecorativeExportNodes(selected);
    if (decorative.length > 0) {
      const decorativeIds = decorative.map((item) => item.id).join(",");
      const renders = await this.#json<ImageRenderResponse>(
        `${this.#apiBaseUrl}/v1/images/${parsed.fileKey}?${new URLSearchParams({ ids: decorativeIds, format: "png", scale: "2" })}`
      );
      for (const item of decorative) {
        const url = renders.images[item.id];
        if (!url) {
          continue;
        }
        const download = await this.#download(url);
        const sha256 = createHash("sha256").update(download.bytes).digest("hex");
        const assetPath = path.join(inputDir, `${safeName(item.name)}-${sha256.slice(0, 10)}.png`);
        await writeFile(assetPath, download.bytes);
        assets.push({
          ref: `node:${item.id}`,
          sourceNodeId: item.id,
          name: item.name,
          path: assetPath,
          mimeType: "image/png",
          sha256
        });
      }
    }

    const artifacts: CachedArtifacts = {
      formatVersion: 1,
      screenshotFile: path.basename(screenshotPath),
      assets: assets.map((asset) => ({
        ref: asset.ref,
        sourceNodeId: asset.sourceNodeId,
        name: asset.name,
        mimeType: asset.mimeType,
        sha256: asset.sha256,
        file: path.basename(asset.path)
      }))
    };
    await writeFile(path.join(inputDir, "artifacts.json"), `${JSON.stringify(artifacts, null, 2)}\n`, "utf8");
    const screenshotBytes = await readFile(screenshotPath);
    return {
      fileKey: parsed.fileKey,
      fileName: file.name,
      fileVersion: file.version,
      requestedNodeId: parsed.nodeId,
      selectedNodeId: selected.id,
      selectedNodeName: selected.name,
      selectedNode: selected,
      normalized,
      sourceHash,
      screenshotPath,
      screenshotDataUrl: `data:image/png;base64,${screenshotBytes.toString("base64")}`,
      assets
    };
  }
}

async function readCachedArtifacts(inputDir: string): Promise<CachedArtifacts | null> {
  try {
    const manifest = JSON.parse(await readFile(path.join(inputDir, "artifacts.json"), "utf8")) as CachedArtifacts;
    if (manifest.formatVersion !== 1 || !isSafeCacheFile(manifest.screenshotFile)) return null;
    await readFile(path.join(inputDir, manifest.screenshotFile));
    for (const asset of manifest.assets) {
      if (!isSafeCacheFile(asset.file)) return null;
      await readFile(path.join(inputDir, asset.file));
    }
    return manifest;
  } catch {
    return null;
  }
}

function isSafeCacheFile(value: string): boolean {
  return value === path.basename(value) && value !== "." && value !== "..";
}
