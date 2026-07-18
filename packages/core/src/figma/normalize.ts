import { createHash } from "node:crypto";
import type { FigmaColor, FigmaNode, FigmaPaint, FigmaRectangle, NormalizedFigmaNode } from "./types.js";

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function normalizeBounds(bounds: FigmaRectangle | null | undefined, root: FigmaRectangle): FigmaRectangle | null {
  if (!bounds) {
    return null;
  }
  return {
    x: round(bounds.x - root.x),
    y: round(bounds.y - root.y),
    width: round(bounds.width),
    height: round(bounds.height)
  };
}

export function colorToHex(color: FigmaColor | undefined, opacity = 1): string | null {
  if (!color) {
    return null;
  }
  const channel = (value: number) => Math.max(0, Math.min(255, Math.round(value * 255))).toString(16).padStart(2, "0");
  const alpha = Math.max(0, Math.min(1, (color.a ?? 1) * opacity));
  return `#${channel(color.r)}${channel(color.g)}${channel(color.b)}${channel(alpha)}`;
}

function normalizePaint(paint: FigmaPaint): Record<string, unknown> {
  return {
    type: paint.type ?? null,
    visible: paint.visible ?? true,
    opacity: paint.opacity ?? 1,
    color: colorToHex(paint.color, paint.opacity),
    imageRef: paint.imageRef ?? null,
    scaleMode: paint.scaleMode ?? null,
    gradientStops: (paint.gradientStops ?? []).map((stop) => ({
      position: stop.position ?? null,
      color: colorToHex(stop.color)
    }))
  };
}

function paints(value: FigmaPaint[] | string | undefined): Array<Record<string, unknown>> {
  return Array.isArray(value) ? value.filter((paint) => paint.visible !== false).map(normalizePaint) : [];
}

export function normalizeFigmaNode(node: FigmaNode, rootBounds?: FigmaRectangle): NormalizedFigmaNode {
  const root = rootBounds ?? node.absoluteBoundingBox;
  if (!root) {
    throw new Error(`Figma node ${node.id} has no absolute bounding box.`);
  }

  const layout: Record<string, unknown> = {
    mode: node.layoutMode ?? null,
    wrap: node.layoutWrap ?? null,
    gap: node.itemSpacing ?? null,
    padding: {
      top: node.paddingTop ?? 0,
      right: node.paddingRight ?? 0,
      bottom: node.paddingBottom ?? 0,
      left: node.paddingLeft ?? 0
    },
    primaryAxisAlign: node.primaryAxisAlignItems ?? null,
    counterAxisAlign: node.counterAxisAlignItems ?? null,
    constraints: node.constraints ?? null,
    clipsContent: node.clipsContent ?? false
  };

  return {
    id: node.id,
    name: node.name,
    type: node.type,
    visible: node.visible !== false,
    text: node.characters ?? null,
    bounds: normalizeBounds(node.absoluteBoundingBox, root),
    renderBounds: normalizeBounds(node.absoluteRenderBounds, root),
    layout,
    style: {
      ...(node.style ?? {}),
      opacity: node.opacity ?? 1,
      cornerRadius: node.cornerRadius ?? null,
      rectangleCornerRadii: node.rectangleCornerRadii ?? null,
      strokeWeight: node.strokeWeight ?? null
    },
    fills: paints(node.fills),
    strokes: paints(node.strokes),
    effects: node.effects ?? [],
    children: (node.children ?? []).filter((child) => child.visible !== false).map((child) => normalizeFigmaNode(child, root))
  };
}

export function hashNormalizedNode(node: NormalizedFigmaNode): string {
  return createHash("sha256").update(JSON.stringify(node)).digest("hex");
}

export function collectImageReferences(node: FigmaNode): Array<{ ref: string; sourceNodeId: string; name: string }> {
  const refs: Array<{ ref: string; sourceNodeId: string; name: string }> = [];
  const visit = (current: FigmaNode): void => {
    if (Array.isArray(current.fills)) {
      for (const fill of current.fills) {
        if (fill.visible !== false && fill.type === "IMAGE" && fill.imageRef) {
          refs.push({ ref: fill.imageRef, sourceNodeId: current.id, name: current.name });
        }
      }
    }
    for (const child of current.children ?? []) {
      visit(child);
    }
  };
  visit(node);
  return [...new Map(refs.map((item) => [item.ref, item])).values()];
}

export function collectDecorativeExportNodes(node: FigmaNode): Array<{ id: string; name: string }> {
  const nodes: Array<{ id: string; name: string }> = [];
  const pattern = /(logo|mark|monogram|wordmark|seal|badge|ornament)/i;
  const visit = (current: FigmaNode): void => {
    if (pattern.test(current.name) && ["VECTOR", "BOOLEAN_OPERATION", "ELLIPSE", "TEXT", "GROUP"].includes(current.type)) {
      nodes.push({ id: current.id, name: current.name });
    }
    for (const child of current.children ?? []) {
      visit(child);
    }
  };
  visit(node);
  return nodes;
}
