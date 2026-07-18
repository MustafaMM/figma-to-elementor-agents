import { describe, expect, it } from "vitest";
import { interpretFigmaLocally } from "./local-interpreter.js";
import type { FigmaNode, FigmaSnapshot } from "../figma/types.js";

describe("interpretFigmaLocally", () => {
  it("creates semantic sections, exact text, and responsive stacking without a model", () => {
    const root: FigmaNode = {
      id: "3:2",
      name: "Desktop — 1440",
      type: "FRAME",
      absoluteBoundingBox: { x: 0, y: 0, width: 1440, height: 3500 },
      children: Array.from({ length: 7 }, (_, index) => ({
        id: `4:${index + 1}`,
        name: index === 6 ? "Membership form" : index === 2 ? "Long layer ".repeat(30) : `Section ${index + 1}`,
        type: "FRAME",
        layoutMode: index === 0 ? "HORIZONTAL" : "VERTICAL",
        absoluteBoundingBox: { x: 0, y: index * 500, width: 1440, height: 500 },
        children: index === 0
          ? [
              textNode("5:1", "Hero title", "Life, above it all.", 64, 100, 120),
              textNode("5:2", "Intro", "A private mountain community.", 18, 800, 150)
            ]
          : [textNode(`5:${index + 2}`, index === 6 ? "Email field" : "Body", `Exact section ${index + 1} text`, 18, 100, index * 500 + 100)]
      }))
    };
    const design = interpretFigmaLocally(snapshot(root));

    expect(design.sections).toHaveLength(7);
    expect(design.sections[2]?.name.length).toBeLessThanOrEqual(240);
    expect(flattenText(design.sections)).toContain("Life, above it all.");
    expect(flattenText(design.sections)).toContain("Exact section 7 text");
    const responsiveRows = flattenNodes(design.sections).filter((node) => node.style.layout.tabletDirection === "column");
    expect(responsiveRows.length).toBeGreaterThan(0);
    expect(responsiveRows.every((node) => node.style.layout.mobileDirection === "column")).toBe(true);
    expect(design.capabilities.some((item) => item.feature === "functional form" && item.status === "static-fallback")).toBe(true);
    expect(design.notes.join(" ")).toContain("no paid AI API");
  });

  it("keeps invitation headlines semantic while making true CTAs accessible and large type responsive", () => {
    const headline = textNode("9:1", "An invitation, extended to few.", "An invitation, extended to few.", 60, 0, 100);
    headline.absoluteBoundingBox = { x: 0, y: 100, width: 1440, height: 180 };
    const wordmark = textNode("9:2", "Wordmark", "Revelstoke", 205, 289, 360);
    wordmark.absoluteBoundingBox = { x: 289, y: 360, width: 861, height: 248 };
    const cta = textNode("9:3", "REQUEST AN INVITATION", "REQUEST AN INVITATION", 10, 1100, 680);
    cta.absoluteBoundingBox = { x: 1100, y: 680, width: 228, height: 44 };
    const root: FigmaNode = {
      id: "9:0",
      name: "Responsive fixture",
      type: "FRAME",
      absoluteBoundingBox: { x: 0, y: 0, width: 1440, height: 900 },
      children: [{
        id: "9:section",
        name: "Membership section",
        type: "FRAME",
        absoluteBoundingBox: { x: 0, y: 0, width: 1440, height: 900 },
        children: [headline, wordmark, cta]
      }]
    };

    const nodes = flattenNodes(interpretFigmaLocally(snapshot(root)).sections);
    expect(nodes.find((node) => node.sourceNodeId === headline.id)?.kind).toBe("heading");
    expect(nodes.find((node) => node.sourceNodeId === cta.id)?.kind).toBe("button");
    expect(nodes.find((node) => node.sourceNodeId === cta.id)?.style.layout.padding.mobile?.top).toBeGreaterThanOrEqual(16);
    expect(nodes.find((node) => node.sourceNodeId === wordmark.id)?.style.typography.size.mobile?.value).toBeLessThan(80);
  });
});

function textNode(id: string, name: string, characters: string, fontSize: number, x: number, y: number): FigmaNode {
  return {
    id,
    name,
    type: "TEXT",
    characters,
    style: { fontSize, fontFamily: "Inter", fontWeight: 500, lineHeightPx: fontSize * 1.2 },
    fills: [{ type: "SOLID", color: { r: 0.1, g: 0.1, b: 0.1 } }],
    absoluteBoundingBox: { x, y, width: 420, height: fontSize * 1.3 }
  };
}

function snapshot(selectedNode: FigmaNode): FigmaSnapshot {
  return {
    fileKey: "file-key",
    fileName: "Fixture",
    fileVersion: "1",
    requestedNodeId: selectedNode.id,
    selectedNodeId: selectedNode.id,
    selectedNodeName: selectedNode.name,
    selectedNode,
    normalized: {
      id: selectedNode.id,
      name: selectedNode.name,
      type: selectedNode.type,
      visible: true,
      text: null,
      bounds: { x: 0, y: 0, width: 1440, height: 3500 },
      renderBounds: null,
      layout: {},
      style: {},
      fills: [],
      strokes: [],
      effects: [],
      children: []
    },
    sourceHash: "a".repeat(64),
    screenshotPath: "reference.png",
    screenshotDataUrl: "data:image/png;base64,",
    assets: []
  };
}

function flattenText(nodes: Array<{ content: string | null; children: Array<{ content: string | null; children: unknown[] }> }>): string[] {
  const output: string[] = [];
  const visit = (node: { content: string | null; children: unknown[] }): void => {
    if (node.content) output.push(node.content);
    for (const child of node.children) visit(child as { content: string | null; children: unknown[] });
  };
  nodes.forEach(visit);
  return output;
}

function flattenNodes<T extends { children: T[] }>(nodes: T[]): T[] {
  return nodes.flatMap((node) => [node, ...flattenNodes(node.children)]);
}
