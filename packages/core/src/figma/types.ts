export interface FigmaRectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FigmaColor {
  r: number;
  g: number;
  b: number;
  a?: number;
}

export interface FigmaPaint {
  type?: string;
  visible?: boolean;
  opacity?: number;
  color?: FigmaColor;
  imageRef?: string;
  scaleMode?: string;
  gradientStops?: Array<{ position?: number; color?: FigmaColor }>;
}

export interface FigmaNode {
  id: string;
  name: string;
  type: string;
  visible?: boolean;
  characters?: string;
  children?: FigmaNode[];
  absoluteBoundingBox?: FigmaRectangle;
  absoluteRenderBounds?: FigmaRectangle | null;
  fills?: FigmaPaint[] | string;
  strokes?: FigmaPaint[] | string;
  effects?: unknown[];
  style?: Record<string, unknown>;
  constraints?: Record<string, unknown>;
  layoutMode?: string;
  layoutWrap?: string;
  itemSpacing?: number;
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
  paddingLeft?: number;
  primaryAxisAlignItems?: string;
  counterAxisAlignItems?: string;
  clipsContent?: boolean;
  opacity?: number;
  cornerRadius?: number;
  rectangleCornerRadii?: number[];
  strokeWeight?: number;
}

export interface FigmaFileResponse {
  name: string;
  version: string;
  lastModified?: string;
  document: FigmaNode;
  styles?: Record<string, unknown>;
  components?: Record<string, unknown>;
  componentSets?: Record<string, unknown>;
}

export interface NormalizedFigmaNode {
  id: string;
  name: string;
  type: string;
  visible: boolean;
  text: string | null;
  bounds: FigmaRectangle | null;
  renderBounds: FigmaRectangle | null;
  layout: Record<string, unknown>;
  style: Record<string, unknown>;
  fills: Array<Record<string, unknown>>;
  strokes: Array<Record<string, unknown>>;
  effects: unknown[];
  children: NormalizedFigmaNode[];
}

export interface FigmaAsset {
  ref: string;
  sourceNodeId: string | null;
  name: string;
  path: string;
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  sha256: string;
}

export interface FigmaSnapshot {
  fileKey: string;
  fileName: string;
  fileVersion: string;
  requestedNodeId: string;
  selectedNodeId: string;
  selectedNodeName: string;
  selectedNode: FigmaNode;
  normalized: NormalizedFigmaNode;
  sourceHash: string;
  screenshotPath: string;
  screenshotDataUrl: string;
  assets: FigmaAsset[];
}
