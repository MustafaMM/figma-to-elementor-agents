export interface ParsedFigmaUrl {
  fileKey: string;
  nodeId: string | null;
}

export function normalizeFigmaNodeId(value: string): string {
  const decoded = decodeURIComponent(value.trim());
  if (/^\d+:\d+$/.test(decoded)) {
    return decoded;
  }
  if (/^\d+-\d+$/.test(decoded)) {
    return decoded.replace("-", ":");
  }
  throw new Error(`Invalid Figma node id: ${value}`);
}

export function parseFigmaUrl(value: string): ParsedFigmaUrl {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Figma input must be a valid https://www.figma.com URL.");
  }

  if (url.protocol !== "https:" || !/(^|\.)figma\.com$/i.test(url.hostname)) {
    throw new Error("Figma input must use HTTPS on figma.com.");
  }

  const parts = url.pathname.split("/").filter(Boolean);
  const typeIndex = parts.findIndex((part) => ["design", "file"].includes(part));
  const fileKey = typeIndex >= 0 ? parts[typeIndex + 1] : undefined;
  if (!fileKey || !/^[A-Za-z0-9]+$/.test(fileKey)) {
    throw new Error("Could not parse a Figma file key from the URL.");
  }

  const rawNodeId = url.searchParams.get("node-id");
  return { fileKey, nodeId: rawNodeId ? normalizeFigmaNodeId(rawNodeId) : null };
}
