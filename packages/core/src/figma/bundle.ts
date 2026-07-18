import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { FigmaAsset, FigmaNode, FigmaSnapshot, NormalizedFigmaNode } from "./types.js";

interface SnapshotBundleManifest {
  formatVersion: 1;
  fileKey: string;
  fileName: string;
  fileVersion: string;
  requestedNodeId: string;
  selectedNodeId: string;
  selectedNodeName: string;
  sourceHash: string;
  selectedNodeFile: string;
  normalizedFile: string;
  screenshotFile: string;
  assets: Array<Omit<FigmaAsset, "path"> & { file: string }>;
}

export async function writeFigmaSnapshotBundle(snapshot: FigmaSnapshot, directory: string): Promise<FigmaSnapshot> {
  await mkdir(path.join(directory, "assets"), { recursive: true });
  const selectedNodeFile = "selected-node.json";
  const normalizedFile = "normalized.json";
  const screenshotFile = "reference.png";
  await writeFile(path.join(directory, selectedNodeFile), `${JSON.stringify(snapshot.selectedNode, null, 2)}\n`, "utf8");
  await writeFile(path.join(directory, normalizedFile), `${JSON.stringify(snapshot.normalized, null, 2)}\n`, "utf8");
  await copyFile(snapshot.screenshotPath, path.join(directory, screenshotFile));

  const assets: SnapshotBundleManifest["assets"] = [];
  const bundledAssets: FigmaAsset[] = [];
  for (const [index, asset] of snapshot.assets.entries()) {
    const extension = path.extname(asset.path) || extensionForMime(asset.mimeType);
    const file = path.join("assets", `${String(index + 1).padStart(3, "0")}-${asset.sha256.slice(0, 12)}${extension}`);
    const destination = path.join(directory, file);
    await copyFile(asset.path, destination);
    assets.push({
      ref: asset.ref,
      sourceNodeId: asset.sourceNodeId,
      name: asset.name,
      mimeType: asset.mimeType,
      sha256: asset.sha256,
      file: file.replaceAll("\\", "/")
    });
    bundledAssets.push({ ...asset, path: destination });
  }

  const manifest: SnapshotBundleManifest = {
    formatVersion: 1,
    fileKey: snapshot.fileKey,
    fileName: snapshot.fileName,
    fileVersion: snapshot.fileVersion,
    requestedNodeId: snapshot.requestedNodeId,
    selectedNodeId: snapshot.selectedNodeId,
    selectedNodeName: snapshot.selectedNodeName,
    sourceHash: snapshot.sourceHash,
    selectedNodeFile,
    normalizedFile,
    screenshotFile,
    assets
  };
  await writeFile(path.join(directory, "snapshot.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return {
    ...snapshot,
    screenshotPath: path.join(directory, screenshotFile),
    assets: bundledAssets
  };
}

export async function readFigmaSnapshotBundle(directory: string): Promise<FigmaSnapshot> {
  const manifest = JSON.parse(await readFile(path.join(directory, "snapshot.json"), "utf8")) as SnapshotBundleManifest;
  if (manifest.formatVersion !== 1) throw new Error(`Unsupported Figma snapshot bundle version: ${String(manifest.formatVersion)}`);
  const selectedNode = JSON.parse(await readFile(path.join(directory, manifest.selectedNodeFile), "utf8")) as FigmaNode;
  const normalized = JSON.parse(await readFile(path.join(directory, manifest.normalizedFile), "utf8")) as NormalizedFigmaNode;
  const screenshotPath = path.join(directory, manifest.screenshotFile);
  const screenshotBytes = await readFile(screenshotPath);
  return {
    fileKey: manifest.fileKey,
    fileName: manifest.fileName,
    fileVersion: manifest.fileVersion,
    requestedNodeId: manifest.requestedNodeId,
    selectedNodeId: manifest.selectedNodeId,
    selectedNodeName: manifest.selectedNodeName,
    selectedNode,
    normalized,
    sourceHash: manifest.sourceHash,
    screenshotPath,
    screenshotDataUrl: `data:image/png;base64,${screenshotBytes.toString("base64")}`,
    assets: manifest.assets.map((asset) => ({
      ref: asset.ref,
      sourceNodeId: asset.sourceNodeId,
      name: asset.name,
      mimeType: asset.mimeType,
      sha256: asset.sha256,
      path: path.join(directory, asset.file)
    }))
  };
}

function extensionForMime(mimeType: FigmaAsset["mimeType"]): string {
  if (mimeType === "image/jpeg") return ".jpg";
  if (mimeType === "image/webp") return ".webp";
  return ".png";
}
