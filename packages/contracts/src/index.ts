import { z } from "zod";

export const PROTOCOL_VERSION = "1.0" as const;

const nullableString = z.string().nullable();
const nullableNumber = z.number().finite().nullable();

export const LengthSchema = z.object({
  value: z.number().finite(),
  unit: z.enum(["px", "%", "em", "rem", "vh", "vw"])
});

export const ResponsiveLengthSchema = z.object({
  desktop: LengthSchema.nullable(),
  tablet: LengthSchema.nullable(),
  mobile: LengthSchema.nullable()
});

export const ResponsiveStringSchema = z.object({
  desktop: nullableString,
  tablet: nullableString,
  mobile: nullableString
});

export const ResponsiveNumberSchema = z.object({
  desktop: nullableNumber,
  tablet: nullableNumber,
  mobile: nullableNumber
});

export const BoxSchema = z.object({
  top: z.number().finite(),
  right: z.number().finite(),
  bottom: z.number().finite(),
  left: z.number().finite(),
  unit: z.enum(["px", "%", "em", "rem"])
});

export const ResponsiveBoxSchema = z.object({
  desktop: BoxSchema.nullable(),
  tablet: BoxSchema.nullable(),
  mobile: BoxSchema.nullable()
});

export const BoundingBoxSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().nonnegative(),
  height: z.number().nonnegative()
});

export const TypographySchema = z.object({
  family: nullableString,
  size: ResponsiveLengthSchema,
  weight: ResponsiveNumberSchema,
  lineHeight: ResponsiveLengthSchema,
  letterSpacing: ResponsiveLengthSchema,
  align: ResponsiveStringSchema,
  color: nullableString,
  transform: z.enum(["none", "uppercase", "lowercase", "capitalize"]).nullable(),
  style: z.enum(["normal", "italic"]).nullable()
});

export const BackgroundSchema = z.object({
  color: nullableString,
  imageAssetRef: nullableString,
  position: nullableString,
  size: z.enum(["cover", "contain", "auto"]).nullable(),
  gradient: z.object({
    type: z.enum(["linear", "radial"]),
    colorA: z.string(),
    colorB: z.string(),
    angle: nullableNumber,
    position: nullableString
  }).nullable(),
  overlayColor: nullableString,
  overlayOpacity: nullableNumber
});

export const LayoutSchema = z.object({
  direction: z.enum(["row", "column"]).nullable(),
  tabletDirection: z.enum(["row", "column"]).nullable(),
  mobileDirection: z.enum(["row", "column"]).nullable(),
  wrap: z.enum(["nowrap", "wrap"]).nullable(),
  justify: z.enum(["start", "center", "end", "space-between", "space-around", "space-evenly"]).nullable(),
  align: z.enum(["start", "center", "end", "stretch"]).nullable(),
  gap: ResponsiveLengthSchema,
  width: ResponsiveLengthSchema,
  minHeight: ResponsiveLengthSchema,
  padding: ResponsiveBoxSchema,
  margin: ResponsiveBoxSchema,
  position: z.enum(["relative", "absolute"]).nullable(),
  zIndex: nullableNumber
});

export const BorderSchema = z.object({
  style: z.enum(["none", "solid", "double", "dotted", "dashed"]).nullable(),
  color: nullableString,
  width: ResponsiveBoxSchema,
  radius: ResponsiveBoxSchema
});

export const NodeStyleSchema = z.object({
  layout: LayoutSchema,
  typography: TypographySchema,
  background: BackgroundSchema,
  border: BorderSchema,
  opacity: nullableNumber,
  objectFit: z.enum(["cover", "contain", "fill"]).nullable()
});

export const DesignNodeKindSchema = z.enum([
  "section",
  "container",
  "heading",
  "text",
  "image",
  "button",
  "divider",
  "spacer",
  "icon",
  "icon-list"
]);

export type DesignNode = {
  id: string;
  sourceNodeId: string;
  name: string;
  kind: z.infer<typeof DesignNodeKindSchema>;
  semanticRole: string;
  content: string | null;
  link: string | null;
  assetRef: string | null;
  alt: string | null;
  bounds: z.infer<typeof BoundingBoxSchema> | null;
  style: z.infer<typeof NodeStyleSchema>;
  confidence: number;
  provenance: string[];
  notes: string[];
  children: DesignNode[];
};

export const DesignNodeSchema: z.ZodType<DesignNode> = z.lazy(() =>
  z.object({
    id: z.string().min(1).max(160),
    sourceNodeId: z.string().min(1).max(160),
    name: z.string().min(1).max(240),
    kind: DesignNodeKindSchema,
    semanticRole: z.string().max(120),
    content: nullableString,
    link: nullableString,
    assetRef: nullableString,
    alt: nullableString,
    bounds: BoundingBoxSchema.nullable(),
    style: NodeStyleSchema,
    confidence: z.number().min(0).max(1),
    provenance: z.array(z.string().max(240)).max(30),
    notes: z.array(z.string().max(500)).max(30),
    children: z.array(DesignNodeSchema).max(500)
  })
);

export const CapabilityAnnotationSchema = z.object({
  feature: z.string().min(1).max(160),
  status: z.enum(["supported", "static-fallback", "deferred", "blocked"]),
  sourceNodeId: nullableString,
  detail: z.string().max(800)
});

export const DesignIRSchema = z.object({
  protocolVersion: z.literal(PROTOCOL_VERSION),
  title: z.string().min(1).max(240),
  source: z.object({
    fileKey: z.string().min(1),
    nodeId: z.string().min(1),
    fileVersion: z.string().min(1),
    fileName: z.string().min(1),
    frameName: z.string().min(1),
    frameWidth: z.number().positive(),
    frameHeight: z.number().positive(),
    sourceHash: z.string().regex(/^[a-f0-9]{64}$/)
  }),
  breakpoints: z.object({
    desktop: z.number().int().positive(),
    tablet: z.number().int().positive(),
    mobile: z.number().int().positive()
  }),
  sections: z.array(DesignNodeSchema).min(1).max(100),
  capabilities: z.array(CapabilityAnnotationSchema).max(200),
  notes: z.array(z.string().max(800)).max(100)
});

export type DesignIR = z.infer<typeof DesignIRSchema>;

export const AllowedWidgetSchema = z.enum([
  "heading",
  "text-editor",
  "image",
  "button",
  "divider",
  "spacer",
  "icon",
  "icon-list"
]);

export const AllowedControlSchema = z.enum([
  "content_width",
  "flex_direction",
  "flex_wrap",
  "justify_content",
  "align_items",
  "gap",
  "width",
  "min_height",
  "padding",
  "button_padding",
  "margin",
  "position",
  "z_index",
  "background_background",
  "background_color",
  "background_image",
  "background_position",
  "background_size",
  "background_color_b",
  "background_gradient_type",
  "background_gradient_angle",
  "background_gradient_position",
  "background_overlay_background",
  "background_overlay_color",
  "background_overlay_opacity",
  "border_border",
  "border_width",
  "border_color",
  "border_radius",
  "opacity",
  "title",
  "header_size",
  "align",
  "typography_typography",
  "typography_font_family",
  "typography_font_size",
  "typography_font_weight",
  "typography_line_height",
  "typography_letter_spacing",
  "text_color",
  "editor",
  "text",
  "link",
  "image",
  "image_size",
  "space",
  "selected_icon",
  "icon_list",
  "html_tag"
]);

export type AllowedControl = z.infer<typeof AllowedControlSchema>;

export const ResponsiveControlSchema = z.enum([
  "flex_direction",
  "justify_content",
  "align_items",
  "gap",
  "width",
  "min_height",
  "padding",
  "button_padding",
  "margin",
  "border_width",
  "border_radius",
  "align",
  "typography_font_size",
  "typography_line_height",
  "typography_letter_spacing",
  "space"
]);

export type ResponsiveControl = z.infer<typeof ResponsiveControlSchema>;

const JsonPrimitiveSchema = z.union([z.string(), z.number().finite(), z.boolean(), z.null()]);
export type SafeJson = string | number | boolean | null | SafeJson[] | { [key: string]: SafeJson };
export const SafeJsonSchema: z.ZodType<SafeJson> = z.lazy(() =>
  z.union([JsonPrimitiveSchema, z.array(SafeJsonSchema), z.record(z.string(), SafeJsonSchema)])
);

export const CreateNodeOperationSchema = z.object({
  op: z.literal("create_node"),
  nodeId: z.string().regex(/^[a-f0-9]{8}$/),
  sourceNodeId: z.string().min(1).max(160),
  parentId: z.string().regex(/^[a-f0-9]{8}$/).nullable(),
  index: z.number().int().min(0),
  nodeType: z.enum(["container", "widget"]),
  widgetType: AllowedWidgetSchema.nullable()
});

export const SetControlOperationSchema = z.object({
  op: z.literal("set_control"),
  nodeId: z.string().regex(/^[a-f0-9]{8}$/),
  control: AllowedControlSchema,
  value: SafeJsonSchema
});

export const SetResponsiveControlOperationSchema = z.object({
  op: z.literal("set_responsive_control"),
  nodeId: z.string().regex(/^[a-f0-9]{8}$/),
  control: ResponsiveControlSchema,
  device: z.enum(["tablet", "mobile"]),
  value: SafeJsonSchema
});

export const MoveNodeOperationSchema = z.object({
  op: z.literal("move_node"),
  nodeId: z.string().regex(/^[a-f0-9]{8}$/),
  parentId: z.string().regex(/^[a-f0-9]{8}$/).nullable(),
  index: z.number().int().min(0)
});

export const RemoveNodeOperationSchema = z.object({
  op: z.literal("remove_node"),
  nodeId: z.string().regex(/^[a-f0-9]{8}$/)
});

export const AttachMediaOperationSchema = z.object({
  op: z.literal("attach_media"),
  nodeId: z.string().regex(/^[a-f0-9]{8}$/),
  control: z.enum(["image", "background_image"]),
  attachmentId: z.number().int().positive()
});

export const ElementorOperationSchema = z.discriminatedUnion("op", [
  CreateNodeOperationSchema,
  SetControlOperationSchema,
  SetResponsiveControlOperationSchema,
  MoveNodeOperationSchema,
  RemoveNodeOperationSchema,
  AttachMediaOperationSchema
]);

export const SourceIdentitySchema = z.object({
  fileKey: z.string().min(1),
  nodeId: z.string().min(1),
  fileVersion: z.string().min(1),
  sourceHash: z.string().regex(/^[a-f0-9]{64}$/)
});

export const ElementorOperationBatchSchema = z.object({
  protocolVersion: z.literal(PROTOCOL_VERSION),
  runId: z.string().uuid(),
  idempotencyKey: z.string().min(16).max(128),
  expectedDocumentVersion: z.number().int().min(0),
  targetPostId: z.number().int().positive().nullable(),
  source: SourceIdentitySchema,
  operations: z.array(ElementorOperationSchema).min(1).max(10000)
});

export type ElementorOperation = z.infer<typeof ElementorOperationSchema>;
export type ElementorOperationBatch = z.infer<typeof ElementorOperationBatchSchema>;

export const CapabilitiesSchema = z.object({
  protocolVersion: z.literal(PROTOCOL_VERSION),
  wordpressVersion: z.string(),
  phpVersion: z.string(),
  elementorVersion: z.string().nullable(),
  elementorActive: z.boolean(),
  v3Containers: z.boolean(),
  atomicV4Active: z.boolean(),
  supported: z.boolean(),
  reasons: z.array(z.string()),
  widgets: z.array(AllowedWidgetSchema),
  controls: z.array(AllowedControlSchema),
  maxUploadBytes: z.number().int().positive()
});

export type Capabilities = z.infer<typeof CapabilitiesSchema>;

export const GeometryMismatchSchema = z.object({
  sourceNodeId: z.string().min(1),
  elementorNodeId: z.string().nullable(),
  expected: BoundingBoxSchema,
  actual: BoundingBoxSchema.nullable(),
  edgeErrors: z.object({
    left: z.number().nonnegative(),
    top: z.number().nonnegative(),
    right: z.number().nonnegative(),
    bottom: z.number().nonnegative()
  }).nullable(),
  maxEdgeError: z.number().nonnegative().nullable(),
  passing: z.boolean()
});

export const ViewportQaSchema = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  screenshotPath: z.string(),
  ssim: z.number().min(0).max(1).nullable(),
  medianEdgeError: z.number().nonnegative().nullable(),
  p95EdgeError: z.number().nonnegative().nullable(),
  horizontalOverflow: z.boolean(),
  brokenImages: z.array(z.string()),
  undersizedTargets: z.array(z.string()),
  mappedElementCount: z.number().int().nonnegative(),
  geometryMismatches: z.array(GeometryMismatchSchema),
  notes: z.array(z.string())
});

export const QaReportSchema = z.object({
  protocolVersion: z.literal(PROTOCOL_VERSION),
  runId: z.string().uuid(),
  postId: z.number().int().positive(),
  previewUrl: z.string().url(),
  passed: z.boolean(),
  score: z.number().min(0).max(1),
  viewports: z.array(ViewportQaSchema).min(1),
  deferredCapabilities: z.array(CapabilityAnnotationSchema),
  generatedAt: z.string().datetime()
});

export type QaReport = z.infer<typeof QaReportSchema>;

export const RepairPropertySchema = z.enum([
  "width",
  "minHeight",
  "padding",
  "margin",
  "gap",
  "fontSize",
  "lineHeight",
  "letterSpacing",
  "align",
  "justify",
  "backgroundColor",
  "textColor",
  "opacity"
]);

export const RepairPlanSchema = z.object({
  changes: z.array(z.object({
    nodeId: z.string().min(1).max(160),
    property: RepairPropertySchema,
    device: z.enum(["desktop", "tablet", "mobile"]),
    value: z.string().max(160),
    reason: z.string().max(500)
  })).max(100),
  expectedImprovement: z.number().min(0).max(1),
  summary: z.string().max(1000)
});

export type RepairPlan = z.infer<typeof RepairPlanSchema>;

export const emptyResponsiveLength = () => ({ desktop: null, tablet: null, mobile: null });
export const emptyResponsiveString = () => ({ desktop: null, tablet: null, mobile: null });
export const emptyResponsiveNumber = () => ({ desktop: null, tablet: null, mobile: null });
export const emptyResponsiveBox = () => ({ desktop: null, tablet: null, mobile: null });

export const emptyNodeStyle = (): z.infer<typeof NodeStyleSchema> => ({
  layout: {
    direction: null,
    tabletDirection: null,
    mobileDirection: null,
    wrap: null,
    justify: null,
    align: null,
    gap: emptyResponsiveLength(),
    width: emptyResponsiveLength(),
    minHeight: emptyResponsiveLength(),
    padding: emptyResponsiveBox(),
    margin: emptyResponsiveBox(),
    position: null,
    zIndex: null
  },
  typography: {
    family: null,
    size: emptyResponsiveLength(),
    weight: emptyResponsiveNumber(),
    lineHeight: emptyResponsiveLength(),
    letterSpacing: emptyResponsiveLength(),
    align: emptyResponsiveString(),
    color: null,
    transform: null,
    style: null
  },
  background: {
    color: null,
    imageAssetRef: null,
    position: null,
    size: null,
    gradient: null,
    overlayColor: null,
    overlayOpacity: null
  },
  border: {
    style: null,
    color: null,
    width: emptyResponsiveBox(),
    radius: emptyResponsiveBox()
  },
  opacity: null,
  objectFit: null
});
