import { PROTOCOL_VERSION, emptyNodeStyle, type DesignIR, type DesignNode } from "@fte/contracts";

export function makeNode(overrides: Partial<DesignNode> = {}): DesignNode {
  return {
    id: "node",
    sourceNodeId: "1:1",
    name: "Node",
    kind: "container",
    semanticRole: "group",
    content: null,
    link: null,
    assetRef: null,
    alt: null,
    bounds: { x: 0, y: 0, width: 1440, height: 100 },
    style: emptyNodeStyle(),
    confidence: 1,
    provenance: ["figma:1:1"],
    notes: [],
    children: [],
    ...overrides
  };
}

export function makeDesign(): DesignIR {
  const sections = Array.from({ length: 7 }, (_, index) => makeNode({
    id: `section-${index + 1}`,
    sourceNodeId: `3:${index + 3}`,
    name: `Section ${index + 1}`,
    kind: "section",
    semanticRole: "section",
    bounds: { x: 0, y: index * 900, width: 1440, height: 900 },
    children: index === 0 ? [makeNode({
      id: "hero-heading",
      sourceNodeId: "4:10",
      name: "Hero heading",
      kind: "heading",
      semanticRole: "h1",
      content: "Life, above it all.",
      bounds: { x: 374, y: 316, width: 691, height: 136 }
    })] : []
  }));
  return {
    protocolVersion: PROTOCOL_VERSION,
    title: "Revelstoke Mountain Club",
    source: {
      fileKey: "RMALGc1E4swrtOr0j9vOY8",
      nodeId: "3:2",
      fileVersion: "1",
      fileName: "Revelstoke Mountain Club — One Pager",
      frameName: "Desktop — 1440",
      frameWidth: 1440,
      frameHeight: 6430,
      sourceHash: "a".repeat(64)
    },
    breakpoints: { desktop: 1440, tablet: 768, mobile: 390 },
    sections,
    capabilities: [{ feature: "motion", status: "deferred", sourceNodeId: "3:2", detail: "Static V1" }],
    notes: []
  };
}
