import { createHash } from "node:crypto";
import {
  ElementorOperationBatchSchema,
  PROTOCOL_VERSION,
  type DesignIR,
  type DesignNode,
  type AllowedControl,
  type ElementorOperation,
  type ElementorOperationBatch,
  type ResponsiveControl,
  type RepairPlan,
  type SafeJson
} from "@fte/contracts";

export interface CompileOptions {
  runId: string;
  idempotencyKey: string;
  targetPostId: number | null;
  expectedDocumentVersion: number;
  media: ReadonlyMap<string, number>;
}

export interface CompiledDocument {
  batch: ElementorOperationBatch;
  sourceMap: Record<string, string>;
  designIdMap: Record<string, string>;
}

function elementId(seed: string, used: Set<string>): string {
  let salt = 0;
  while (true) {
    const value = createHash("sha256").update(`${seed}:${salt}`).digest("hex").slice(0, 8);
    if (!used.has(value)) {
      used.add(value);
      return value;
    }
    salt += 1;
  }
}

function dimension(value: { value: number; unit: string }): SafeJson {
  return { unit: value.unit, size: value.value, sizes: [] };
}

function box(value: { top: number; right: number; bottom: number; left: number; unit: string }): SafeJson {
  return {
    unit: value.unit,
    top: String(value.top),
    right: String(value.right),
    bottom: String(value.bottom),
    left: String(value.left),
    isLinked: value.top === value.right && value.right === value.bottom && value.bottom === value.left
  };
}

function justify(value: NonNullable<DesignNode["style"]["layout"]["justify"]>): string {
  return value === "start" ? "flex-start" : value === "end" ? "flex-end" : value;
}

function align(value: NonNullable<DesignNode["style"]["layout"]["align"]>): string {
  return value === "start" ? "flex-start" : value === "end" ? "flex-end" : value;
}

function widgetFor(node: DesignNode): "heading" | "text-editor" | "image" | "button" | "divider" | "spacer" | "icon" | "icon-list" | null {
  const widgets = {
    heading: "heading",
    text: "text-editor",
    image: "image",
    button: "button",
    divider: "divider",
    spacer: "spacer",
    icon: "icon",
    "icon-list": "icon-list"
  } as const;
  return node.kind === "section" || node.kind === "container" ? null : widgets[node.kind];
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function textEditorContent(value: string): string {
  const paragraphs = escapeHtml(value).split(/\n\s*\n/).map((paragraph) => paragraph.replaceAll("\n", "<br>"));
  return paragraphs.map((paragraph) => `<p>${paragraph}</p>`).join("");
}

export function compileDesign(design: DesignIR, options: CompileOptions): CompiledDocument {
  const operations: ElementorOperation[] = [];
  const used = new Set<string>();
  const sourceMap: Record<string, string> = {};
  const designIdMap: Record<string, string> = {};

  const set = (nodeId: string, control: Parameters<typeof addControl>[2], value: SafeJson | null): void => {
    if (value !== null) {
      addControl(operations, nodeId, control, value);
    }
  };

  const visit = (node: DesignNode, parentId: string | null, index: number): void => {
    const id = elementId(`${design.source.fileKey}:${node.sourceNodeId}:${node.id}`, used);
    sourceMap[node.sourceNodeId] = id;
    designIdMap[node.id] = id;
    const widget = widgetFor(node);
    operations.push({
      op: "create_node",
      nodeId: id,
      sourceNodeId: node.sourceNodeId,
      parentId,
      index,
      nodeType: widget ? "widget" : "container",
      widgetType: widget
    });

    if (!widget) {
      set(id, "content_width", "full");
      if (node.style.layout.direction) set(id, "flex_direction", node.style.layout.direction);
      if (node.style.layout.tabletDirection) addResponsive(operations, id, "flex_direction", "tablet", node.style.layout.tabletDirection);
      if (node.style.layout.mobileDirection) addResponsive(operations, id, "flex_direction", "mobile", node.style.layout.mobileDirection);
      if (node.style.layout.wrap) set(id, "flex_wrap", node.style.layout.wrap);
      if (node.style.layout.justify) set(id, "justify_content", justify(node.style.layout.justify));
      if (node.style.layout.align) set(id, "align_items", align(node.style.layout.align));
      if (node.style.layout.position) set(id, "position", node.style.layout.position);
      if (node.style.layout.zIndex !== null) set(id, "z_index", node.style.layout.zIndex);
    }

    if (widget === "heading") {
      set(id, "title", node.content ?? "");
      set(id, "header_size", node.semanticRole.match(/^h[1-6]$/) ? node.semanticRole : "h2");
    } else if (widget === "text-editor") {
      set(id, "editor", textEditorContent(node.content ?? ""));
    } else if (widget === "button") {
      set(id, "text", node.content ?? "");
      if (node.link) set(id, "link", { url: node.link, is_external: false, nofollow: false });
    } else if (widget === "image") {
      set(id, "image_size", "full");
      const attachment = node.assetRef ? options.media.get(node.assetRef) : undefined;
      if (attachment) operations.push({ op: "attach_media", nodeId: id, control: "image", attachmentId: attachment });
    } else if (widget === "divider") {
      set(id, "text", "");
    } else if (widget === "spacer" && node.style.layout.minHeight.desktop) {
      set(id, "space", dimension(node.style.layout.minHeight.desktop));
    }

    addStyleOperations(operations, id, node, options.media);
    node.children.forEach((child, childIndex) => visit(child, id, childIndex));
  };

  design.sections.forEach((section, index) => visit(section, null, index));
  const batch = ElementorOperationBatchSchema.parse({
    protocolVersion: PROTOCOL_VERSION,
    runId: options.runId,
    idempotencyKey: options.idempotencyKey,
    expectedDocumentVersion: options.expectedDocumentVersion,
    targetPostId: options.targetPostId,
    source: {
      fileKey: design.source.fileKey,
      nodeId: design.source.nodeId,
      fileVersion: design.source.fileVersion,
      sourceHash: design.source.sourceHash
    },
    operations
  });
  return { batch, sourceMap, designIdMap };
}

function addControl(operations: ElementorOperation[], nodeId: string, control: AllowedControl, value: SafeJson): void {
  operations.push({ op: "set_control", nodeId, control, value });
}

function addResponsive(
  operations: ElementorOperation[],
  nodeId: string,
  control: ResponsiveControl,
  device: "tablet" | "mobile",
  value: SafeJson
): void {
  operations.push({ op: "set_responsive_control", nodeId, control, device, value });
}

function responsiveLength(
  operations: ElementorOperation[],
  nodeId: string,
  control: "gap" | "width" | "min_height" | "typography_font_size" | "typography_line_height" | "typography_letter_spacing" | "space",
  value: DesignNode["style"]["layout"]["width"]
): void {
  if (value.desktop) addControl(operations, nodeId, control, dimension(value.desktop));
  if (value.tablet) addResponsive(operations, nodeId, control, "tablet", dimension(value.tablet));
  if (value.mobile) addResponsive(operations, nodeId, control, "mobile", dimension(value.mobile));
}

function responsiveBox(
  operations: ElementorOperation[],
  nodeId: string,
  control: "padding" | "button_padding" | "margin" | "border_width" | "border_radius",
  value: DesignNode["style"]["layout"]["padding"]
): void {
  if (value.desktop) addControl(operations, nodeId, control, box(value.desktop));
  if (value.tablet) addResponsive(operations, nodeId, control, "tablet", box(value.tablet));
  if (value.mobile) addResponsive(operations, nodeId, control, "mobile", box(value.mobile));
}

function addStyleOperations(operations: ElementorOperation[], id: string, node: DesignNode, media: ReadonlyMap<string, number>): void {
  const style = node.style;
  responsiveLength(operations, id, "gap", style.layout.gap);
  responsiveLength(operations, id, "width", style.layout.width);
  responsiveLength(operations, id, "min_height", style.layout.minHeight);
  responsiveBox(operations, id, node.kind === "button" ? "button_padding" : "padding", style.layout.padding);
  responsiveBox(operations, id, "margin", style.layout.margin);
  responsiveBox(operations, id, "border_width", style.border.width);
  responsiveBox(operations, id, "border_radius", style.border.radius);

  if (style.background.gradient) {
    addControl(operations, id, "background_background", "gradient");
    addControl(operations, id, "background_color", style.background.gradient.colorA);
    addControl(operations, id, "background_color_b", style.background.gradient.colorB);
    addControl(operations, id, "background_gradient_type", style.background.gradient.type);
    if (style.background.gradient.angle !== null) {
      addControl(operations, id, "background_gradient_angle", {
        unit: "deg",
        size: style.background.gradient.angle,
        sizes: []
      });
    }
    if (style.background.gradient.position) {
      addControl(operations, id, "background_gradient_position", style.background.gradient.position);
    }
  } else {
    if (style.background.color) {
      addControl(operations, id, "background_background", "classic");
      addControl(operations, id, "background_color", style.background.color);
    }
    if (style.background.imageAssetRef) {
      const attachment = media.get(style.background.imageAssetRef);
      if (attachment) {
        addControl(operations, id, "background_background", "classic");
        operations.push({ op: "attach_media", nodeId: id, control: "background_image", attachmentId: attachment });
        if (style.background.position) addControl(operations, id, "background_position", style.background.position);
        if (style.background.size) addControl(operations, id, "background_size", style.background.size);
      }
    }
  }
  if (style.background.overlayColor) {
    addControl(operations, id, "background_overlay_background", "classic");
    addControl(operations, id, "background_overlay_color", style.background.overlayColor);
    if (style.background.overlayOpacity !== null) addControl(operations, id, "background_overlay_opacity", { unit: "px", size: style.background.overlayOpacity, sizes: [] });
  }
  if (style.border.style && style.border.style !== "none") addControl(operations, id, "border_border", style.border.style);
  if (style.border.color) addControl(operations, id, "border_color", style.border.color);
  if (style.opacity !== null) addControl(operations, id, "opacity", { unit: "px", size: style.opacity, sizes: [] });

  const typography = style.typography;
  if (typography.family || typography.size.desktop || typography.weight.desktop || typography.lineHeight.desktop) {
    addControl(operations, id, "typography_typography", "custom");
  }
  if (typography.family) addControl(operations, id, "typography_font_family", typography.family);
  responsiveLength(operations, id, "typography_font_size", typography.size);
  responsiveLength(operations, id, "typography_line_height", typography.lineHeight);
  responsiveLength(operations, id, "typography_letter_spacing", typography.letterSpacing);
  if (typography.weight.desktop !== null) addControl(operations, id, "typography_font_weight", String(typography.weight.desktop));
  if (typography.color) addControl(operations, id, "text_color", typography.color);
  if (typography.align.desktop) addControl(operations, id, "align", typography.align.desktop);
  if (typography.align.tablet) addResponsive(operations, id, "align", "tablet", typography.align.tablet);
  if (typography.align.mobile) addResponsive(operations, id, "align", "mobile", typography.align.mobile);
}

export function compileRepairPlan(
  plan: RepairPlan,
  designIdMap: Readonly<Record<string, string>>,
  source: ElementorOperationBatch["source"],
  context: Omit<CompileOptions, "media">
): ElementorOperationBatch {
  const operations: ElementorOperation[] = [];
  const propertyMap: Record<RepairPlan["changes"][number]["property"], AllowedControl> = {
    width: "width",
    minHeight: "min_height",
    padding: "padding",
    margin: "margin",
    gap: "gap",
    fontSize: "typography_font_size",
    lineHeight: "typography_line_height",
    letterSpacing: "typography_letter_spacing",
    align: "align",
    justify: "justify_content",
    backgroundColor: "background_color",
    textColor: "text_color",
    opacity: "opacity"
  } as const;

  for (const change of plan.changes) {
    const nodeId = designIdMap[change.nodeId];
    if (!nodeId) continue;
    const control = propertyMap[change.property];
    const value = repairValue(change.property, change.value);
    if (change.device === "desktop") {
      addControl(operations, nodeId, control, value);
    } else if (["backgroundColor", "textColor", "opacity", "justify"].includes(change.property)) {
      continue;
    } else {
      addResponsive(operations, nodeId, control as ResponsiveControl, change.device, value);
    }
  }

  return ElementorOperationBatchSchema.parse({
    protocolVersion: PROTOCOL_VERSION,
    runId: context.runId,
    idempotencyKey: `${context.idempotencyKey}:repair:${context.expectedDocumentVersion}`,
    expectedDocumentVersion: context.expectedDocumentVersion,
    targetPostId: context.targetPostId,
    source,
    operations
  });
}

function repairValue(property: RepairPlan["changes"][number]["property"], raw: string): SafeJson {
  if (["backgroundColor", "textColor", "align", "justify"].includes(property)) return raw;
  if (property === "opacity") return { unit: "px", size: Math.max(0, Math.min(1, Number(raw))), sizes: [] };
  if (property === "padding" || property === "margin") {
    const values = raw.trim().split(/\s+/).map(Number);
    const [top = 0, right = top, bottom = top, left = right] = values;
    return { unit: "px", top: String(top), right: String(right), bottom: String(bottom), left: String(left), isLinked: values.length === 1 };
  }
  const match = raw.match(/^(-?\d+(?:\.\d+)?)(px|%|em|rem|vh|vw)?$/);
  if (!match) throw new Error(`Invalid repair value: ${raw}`);
  return { unit: match[2] ?? "px", size: Number(match[1]), sizes: [] };
}
