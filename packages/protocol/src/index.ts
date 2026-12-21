import { z } from "zod";

export const PROTOCOL_VERSION = "0.5.0";

/** Chrome extension ID pinned by the `key` field in apps/extension/static/manifest.json. */
export const EXTENSION_ID = "offikfnknfkgijgianpfcghbccmkcjnb";

/** Two protocol versions are compatible when their major matches; for 0.x the minor must match too. */
export function protocolCompatible(a: string, b: string): boolean {
  const [aMajor, aMinor] = a.split(".");
  const [bMajor, bMinor] = b.split(".");
  if (aMajor !== bMajor) return false;
  return aMajor !== "0" || aMinor === bMinor;
}

export const ConnectionStatusSchema = z.enum([
  "DISCONNECTED",
  "NO_DESIGN_TAB",
  "LOADING",
  "READY",
  "DEGRADED",
  "INCOMPATIBLE",
  /** Only from get_status: another agent session is using Figloo, so this one could not take it over yet. */
  "BUSY",
]);
export type ConnectionStatus = z.infer<typeof ConnectionStatusSchema>;

export const TabReadinessSchema = z.enum(["LOADING", "READY", "DEGRADED", "INCOMPATIBLE"]);
export type TabReadiness = z.infer<typeof TabReadinessSchema>;

export const FieldStatusSchema = z.enum([
  "observed",
  "mixed",
  "not_exposed",
  "unsupported",
  "read_failed",
]);
export type FieldStatus = z.infer<typeof FieldStatusSchema>;

export const NeighborRelationSchema = z.enum(["parent", "ancestors", "siblings", "children"]);
export type NeighborRelation = z.infer<typeof NeighborRelationSchema>;

/** Errors a tool call can end with, beyond transport problems. */
export const ErrorCodeSchema = z.enum([
  "USER_INTERRUPTED",
  "NO_SELECTION",
  "NODE_NOT_FOUND",
  "PAGE_CHANGED",
  "UI_NOT_READY",
  "BUSY",
  "CONTEXT_NOT_FOUND",
  "CONTEXT_EXPIRED",
  "UNKNOWN_REF",
  "INVALID_CURSOR",
  "BUDGET_EXCEEDED",
  "TAB_IN_BACKGROUND",
  "EXPORT_BLOCKED",
  "EXPORT_PENDING",
  "INSIDE_INSTANCE",
  "LAYER_HIDDEN",
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

/** How the current Figma session may use the file, as far as the web UI reveals it. */
export const FileAccessSchema = z.enum(["edit", "view", "guest", "unknown"]);
export type FileAccess = z.infer<typeof FileAccessSchema>;

/** UI surfaces the content script could find during its readiness probe. */
export const TabCapabilitiesSchema = z.object({
  layersPanel: z.boolean(),
  focusTarget: z.boolean(),
  propertiesPanel: z.boolean(),
  mirrorDom: z.boolean(),
  /** Figma's "Minimize UI" mode hides the panels entirely; the layers panel is not in the DOM then. */
  uiCollapsed: z.boolean(),
});
export type TabCapabilities = z.infer<typeof TabCapabilitiesSchema>;

/** Raw probe result produced inside a Figma tab by the content script. */
export const ProbeResultSchema = z.object({
  href: z.string(),
  readyState: z.string(),
  msSinceLoad: z.number().nonnegative(),
  uiLocale: z.string().nullable(),
  fileName: z.string().nullable(),
  access: FileAccessSchema,
  capabilities: TabCapabilitiesSchema,
  layerRowCount: z.number().int().nonnegative(),
  selectedCount: z.number().int().nonnegative().nullable(),
  /** Figma applies expand and select only while the tab is visible; reading works either way. */
  visible: z.boolean(),
  /** Parts of Figma's page Figloo expects but did not find, by name, such as "rightSidebar". */
  missingAnchors: z.array(z.string()).optional(),
});
export type ProbeResult = z.infer<typeof ProbeResultSchema>;

/** Per-tab status as tracked by the extension service worker. */
export const TabStatusSchema = z.object({
  tabId: z.number().int(),
  windowId: z.number().int(),
  url: z.string(),
  title: z.string(),
  fileKey: z.string().nullable(),
  fileName: z.string().nullable(),
  nodeIdFromUrl: z.string().nullable(),
  readiness: TabReadinessSchema,
  access: FileAccessSchema,
  uiLocale: z.string().nullable(),
  capabilities: TabCapabilitiesSchema,
  layerRowCount: z.number().int().nonnegative(),
  /** null when the content script could not be reached. */
  visible: z.boolean().nullable(),
  probedAt: z.number().nullable(),
  detail: z.string().nullable(),
  /** Parts of Figma's page Figloo expects but did not find; absent from extensions before 0.5.0. */
  missingAnchors: z.array(z.string()).optional(),
});
export type TabStatus = z.infer<typeof TabStatusSchema>;

export const BridgeErrorCodeSchema = z.enum([
  "UNAUTHORIZED",
  "PROTOCOL_MISMATCH",
  "BAD_MESSAGE",
  "TIMEOUT",
  "NOT_CONNECTED",
  "TAB_NOT_FOUND",
  "INTERNAL",
]);
export type BridgeErrorCode = z.infer<typeof BridgeErrorCodeSchema>;

export const BridgeOpSchema = z.enum([
  "refresh_tabs",
  "get_anchor",
  "list_neighbors",
  "list_pages",
  "explore_page",
  "inspect_nodes",
  "capture",
  "export_asset",
  "visual_neighbors",
  "snapshot_layer",
  "survey_frames",
  "survey_thumbnails",
  "list_comments",
]);
export type BridgeOp = z.infer<typeof BridgeOpSchema>;

/** Which coding-agent session a Figloo MCP server belongs to, so the user can tell sessions apart. */
export const SessionIdentitySchema = z.object({
  /** The MCP client's title, or its name when it has no title; null until the client initialized. */
  client: z.string().nullable(),
  /** Folder name of the project the session works in. */
  project: z.string(),
  pid: z.number().int(),
  startedAt: z.number(),
  serverVersion: z.string(),
});
export type SessionIdentity = z.infer<typeof SessionIdentitySchema>;

/** Close code telling the extension the port moved to another session's server, which it should reconnect to right away. */
export const HANDED_OVER_CLOSE_CODE = 4010;

// Also exported as @figloo/protocol/session-label, so that the popup and options pages can use it without bundling zod.
export { sessionLabel } from "./session-label.js";

// Messages sent by the extension to the local bridge.
export const HelloMessageSchema = z.object({
  type: z.literal("hello"),
  protocolVersion: z.string(),
  token: z.string(),
  extensionVersion: z.string(),
  userAgent: z.string(),
});
export const PingMessageSchema = z.object({ type: z.literal("ping"), t: z.number() });
export const PongMessageSchema = z.object({ type: z.literal("pong"), t: z.number() });
export const TabsMessageSchema = z.object({ type: z.literal("tabs"), tabs: z.array(TabStatusSchema) });
export const ResponseMessageSchema = z.object({
  type: z.literal("response"),
  id: z.string(),
  ok: z.boolean(),
  result: z.unknown().optional(),
  error: z.object({ code: z.union([BridgeErrorCodeSchema, ErrorCodeSchema]), message: z.string() }).optional(),
});

// Messages sent by the local bridge to the extension.
export const WelcomeMessageSchema = z.object({
  type: z.literal("welcome"),
  protocolVersion: z.string(),
  serverVersion: z.string(),
  heartbeatIntervalMs: z.number().positive(),
  /** Missing from servers older than 0.2.0. */
  session: SessionIdentitySchema.optional(),
});
export const ErrorMessageSchema = z.object({
  type: z.literal("error"),
  code: BridgeErrorCodeSchema,
  message: z.string(),
});
export const RequestMessageSchema = z.object({
  type: z.literal("request"),
  id: z.string(),
  op: BridgeOpSchema,
  tabId: z.number().int().optional(),
  params: z.record(z.string(), z.unknown()).optional(),
});

export const ExtensionMessageSchema = z.discriminatedUnion("type", [
  HelloMessageSchema,
  PingMessageSchema,
  PongMessageSchema,
  TabsMessageSchema,
  ResponseMessageSchema,
]);
export type ExtensionMessage = z.infer<typeof ExtensionMessageSchema>;

export const ServerMessageSchema = z.discriminatedUnion("type", [
  WelcomeMessageSchema,
  ErrorMessageSchema,
  PingMessageSchema,
  PongMessageSchema,
  RequestMessageSchema,
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;

export type HelloMessage = z.infer<typeof HelloMessageSchema>;
export type TabsMessage = z.infer<typeof TabsMessageSchema>;
export type RequestMessage = z.infer<typeof RequestMessageSchema>;
export type ResponseMessage = z.infer<typeof ResponseMessageSchema>;
export type WelcomeMessage = z.infer<typeof WelcomeMessageSchema>;

/** Result of the `refresh_tabs` request. */
export const RefreshTabsResultSchema = z.object({ tabs: z.array(TabStatusSchema) });

/** Something Figloo cannot do in a tab, the tools that fail or do less there, and what the user can do. */
export const TabLimitationSchema = z.object({
  code: z.enum(["UI_MINIMIZED", "GUEST", "EDIT_ACCESS", "UI_CHANGED", "NO_KEYBOARD_TARGET", "NO_SCREEN_READER_MIRROR", "NOT_ENGLISH"]),
  tools: z.array(z.string()),
  /** What does not work, and why. */
  detail: z.string(),
  /** What the user can do about it; null when nothing helps in this file. */
  fix: z.string().nullable(),
});
export type TabLimitation = z.infer<typeof TabLimitationSchema>;

/** A tab as `get_status` reports it: what the extension found, and what that means for the tools. */
export const ReportedTabSchema = TabStatusSchema.extend({ limitations: z.array(TabLimitationSchema) });
export type ReportedTab = z.infer<typeof ReportedTabSchema>;

/** What `get_status` returns to the coding agent. */
export const StatusReportSchema = z.object({
  status: ConnectionStatusSchema,
  protocolVersion: z.string(),
  bridge: z.object({
    listening: z.boolean(),
    port: z.number().int(),
    error: z.string().nullable(),
    /** The holder serves the extension; a standby server takes over when one of its tools needs the extension. */
    role: z.enum(["holder", "standby"]),
    /** The session the extension serves, when known. */
    holder: SessionIdentitySchema.nullable(),
    /**
     * With status BUSY: about how long until the holder counts as idle and get_status or a tool can
     * take Figloo over, or null while its request runs. Absent otherwise.
     */
    holderIdleInMs: z.number().nullable().optional(),
  }),
  extension: z.object({
    connected: z.boolean(),
    extensionVersion: z.string().nullable(),
    userAgent: z.string().nullable(),
    connectedAt: z.number().nullable(),
    lastDisconnectAt: z.number().nullable(),
    lastError: z.string().nullable(),
    /** The last extension the bridge turned away since one was connected, and why. */
    rejected: z.object({ reason: z.enum(["protocol", "token"]), extensionVersion: z.string(), protocolVersion: z.string() }).nullable(),
  }),
  tabs: z.array(ReportedTabSchema),
  tabsFresh: z.boolean(),
  hint: z.string().nullable(),
});
export type StatusReport = z.infer<typeof StatusReportSchema>;

/** Identifies one load of one Figma file in one tab; a reload or file switch produces a new pageId. */
export const PageIdentitySchema = z.object({
  pageId: z.string(),
  fileKey: z.string(),
  /** Name of the Figma page (canvas) shown in the pages list, when the list is visible. */
  page: z.string().nullable(),
});
export type PageIdentity = z.infer<typeof PageIdentitySchema>;

/** Most entries a `known` list carries; inspect_nodes, with five layers, needs the most. */
export const MAX_KNOWN_LAYERS = 256;

/**
 * Layers the server learned from a saved snapshot, each with its parent (null for a layer directly on
 * the page), from the top of the page down to the layers an op works on. A tab that has not met
 * these layers since the page loaded opens the way to them through their parents.
 */
export const KnownLayersSchema = z.array(z.object({ ref: z.string(), parentRef: z.string().nullable() })).max(MAX_KNOWN_LAYERS);
export type KnownLayers = z.infer<typeof KnownLayersSchema>;

/** A layer as the layers panel shows it. */
export const LayerNodeSchema = z.object({
  /** Layer ID from the layers panel. IDs of layers inside an instance only hold for one page load. */
  ref: z.string(),
  name: z.string(),
  nameTruncated: z.boolean(),
  /** Layer type label from the layers panel icon, for example "Frame", "Text", or "Instance". */
  type: z.string().nullable(),
  /** 0 for layers directly on the page. */
  depth: z.number().int().nonnegative(),
  /** 1-based position among its siblings, in layers panel order. */
  position: z.number().int().positive(),
  siblingCount: z.number().int().positive(),
  /** null for layers directly on the page; for deeper layers, null means it could not be confirmed. */
  parentRef: z.string().nullable(),
  hasChildren: z.boolean(),
  /** Known once the children were listed; null otherwise. */
  childCount: z.number().int().nonnegative().nullable(),
  /** Whether an ancestor is an instance; null when the ancestors were not read. */
  insideInstance: z.boolean().nullable(),
  /** Figma link that selects this layer; only for layers outside instances, whose IDs are stable. */
  link: z.string().nullable(),
});
export type LayerNode = z.infer<typeof LayerNodeSchema>;

export const StopReasonSchema = z.enum(["complete", "limit", "time_budget", "scan_budget", "output_budget", "ui_timeout"]);
export type StopReason = z.infer<typeof StopReasonSchema>;

/** Neighbor lists are paged by position: sibling or child position, or ancestor distance (1 = parent). */
export const MAX_NEIGHBOR_LIMIT = 50;
export const DEFAULT_NEIGHBOR_LIMIT = 20;
export const MAX_NEIGHBOR_DEPTH = 3;
/** Plan budget: detailed reads cover at most five layers per call. */
export const MAX_INSPECT_REFS = 5;

export const ListNeighborsParamsSchema = z.object({
  expect: PageIdentitySchema,
  ref: z.string(),
  relation: NeighborRelationSchema,
  from: z.number().int().positive(),
  limit: z.number().int().positive().max(MAX_NEIGHBOR_LIMIT),
  /** Ref of the last layer returned by the previous page; lets the tab resume without rescanning. */
  after: z.string().optional(),
  /** For children only: levels below the ref to include, breadth first, within the same limit. */
  depth: z.number().int().min(1).max(MAX_NEIGHBOR_DEPTH).optional(),
  known: KnownLayersSchema.optional(),
});
export type ListNeighborsParams = z.infer<typeof ListNeighborsParamsSchema>;

/** Result of the `get_anchor` op, produced inside the Figma tab. */
/** Most selected layers `get_anchor` returns. */
export const MAX_ANCHORS = 20;

export const AnchorResultSchema = z.object({
  identity: PageIdentitySchema,
  selectionCount: z.number().int().nonnegative(),
  /** The first selected layer in layers panel order. */
  anchor: LayerNodeSchema,
  /** Every selected layer found, in layers panel order, at most MAX_ANCHORS. */
  anchors: z.array(LayerNodeSchema).min(1).max(MAX_ANCHORS),
  uiOps: z.number().int().nonnegative(),
  elapsedMs: z.number().nonnegative(),
});
export type AnchorResult = z.infer<typeof AnchorResultSchema>;

/** Result of the `list_neighbors` op, produced inside the Figma tab. */
export const NeighborsResultSchema = z.object({
  identity: PageIdentitySchema,
  nodes: z.array(LayerNodeSchema),
  /** Number of layers in the relation, when the UI reveals it. */
  total: z.number().int().nonnegative().nullable(),
  from: z.number().int().positive(),
  nextFrom: z.number().int().positive().nullable(),
  hasMore: z.boolean(),
  stopReason: StopReasonSchema,
  uiOps: z.number().int().nonnegative(),
  elapsedMs: z.number().nonnegative(),
});
export type NeighborsResult = z.infer<typeof NeighborsResultSchema>;

/** What `get_anchor` returns to the coding agent. */
export const GetAnchorOutputSchema = z.object({
  contextId: z.string(),
  tabId: z.number().int(),
  fileKey: z.string(),
  page: z.string().nullable(),
  selectionCount: z.number().int().nonnegative(),
  anchor: LayerNodeSchema,
  anchors: z.array(LayerNodeSchema),
});
export type GetAnchorOutput = z.infer<typeof GetAnchorOutputSchema>;

/** What `get_neighbors` returns to the coding agent. */
export const GetNeighborsOutputSchema = z.object({
  contextId: z.string(),
  ref: z.string(),
  relation: NeighborRelationSchema,
  nodes: z.array(LayerNodeSchema),
  /** Positions covered by this page (ancestor distance for "ancestors"), and how many exist in total. */
  coverage: z.object({
    fromPosition: z.number().int().positive(),
    toPosition: z.number().int().positive().nullable(),
    total: z.number().int().nonnegative().nullable(),
  }),
  hasMore: z.boolean(),
  nextCursor: z.string().nullable(),
  stopReason: StopReasonSchema,
  uiOps: z.number().int().nonnegative(),
  elapsedMs: z.number().nonnegative(),
});
export type GetNeighborsOutput = z.infer<typeof GetNeighborsOutputSchema>;

export const ReleaseContextOutputSchema = z.object({ released: z.boolean() });

/** Reply of the content script to an op forwarded by the service worker. */
export const TabOpResponseSchema = z.object({
  ok: z.boolean(),
  result: z.unknown().optional(),
  error: z.object({ code: z.union([BridgeErrorCodeSchema, ErrorCodeSchema]), message: z.string() }).optional(),
});
export type TabOpResponse = z.infer<typeof TabOpResponseSchema>;

/** A page of the Figma file, as the pages list shows it. */
export const FigmaPageSchema = z.object({ name: z.string(), current: z.boolean() });
export type FigmaPage = z.infer<typeof FigmaPageSchema>;

export const ListPagesResultSchema = z.object({
  fileKey: z.string(),
  pages: z.array(FigmaPageSchema),
  /** False when the pages list kept changing or showed signs of pages it had not drawn. Missing from extensions up to 0.3.0. */
  complete: z.boolean().optional(),
});
export type ListPagesResult = z.infer<typeof ListPagesResultSchema>;

export const ExplorePageParamsSchema = z.object({
  /** Page to open; the current page when omitted. Switching needs the tab to be visible. */
  page: z.string().optional(),
  limit: z.number().int().positive().max(MAX_NEIGHBOR_LIMIT),
});
export type ExplorePageParams = z.infer<typeof ExplorePageParamsSchema>;

/** Result of the `explore_page` op: the layers directly on the page. */
export const ExplorePageResultSchema = NeighborsResultSchema;
export type ExplorePageResult = NeighborsResult;

/** Groups of the view-only inspection panel an agent can ask for. */
export const InspectGroupSchema = z.enum(["layout", "appearance", "typography", "component"]);
export type InspectGroup = z.infer<typeof InspectGroupSchema>;

export const InspectParamsSchema = z.object({
  expect: PageIdentitySchema,
  refs: z.array(z.string()).min(1).max(MAX_INSPECT_REFS),
  groups: z.array(InspectGroupSchema).min(1).optional(),
  known: KnownLayersSchema.optional(),
});
export type InspectParams = z.infer<typeof InspectParamsSchema>;

/** One value as the inspection panel shows it, for example group "Padding", name "Top", value "24px". */
export const InspectedPropertySchema = z.object({
  group: z.string().nullable(),
  name: z.string(),
  /** As the panel shows it; for a value bound to a variable, what the variable stands for, such as "16px". */
  value: z.string(),
  /** The Figma variable the value is bound to, such as "spacing/md". Absent from extensions before 0.7.0. */
  variable: z.string().optional(),
});

export const InspectedColorSchema = z.object({
  /** Hex such as "#08458A", or the name of a color style when the panel shows one. */
  value: z.string(),
  opacity: z.string().nullable(),
  /** The Figma variable the color is bound to, such as "Icon/Positive/Default". Absent from extensions before 0.7.0. */
  variable: z.string().optional(),
});

/** One block of the inspection panel, in panel order. */
export const InspectedSectionSchema = z.object({
  /** Panel identifier, for example "properties", "colors", "borders", "shadows", "typography1", "content". */
  kind: z.string(),
  group: z.union([InspectGroupSchema, z.literal("other")]),
  title: z.string().nullable(),
  properties: z.array(InspectedPropertySchema),
  colors: z.array(InspectedColorSchema),
  /** Text content for "content", the parent component name for "selection_hierarchy". */
  text: z.string().nullable(),
  /** The panel showed this section, but Figloo found nothing it could read in it, as after Figma changed its markup. */
  unreadable: z.boolean().optional(),
});
export type InspectedSection = z.infer<typeof InspectedSectionSchema>;

export const InspectedNodeSchema = z.object({
  ref: z.string(),
  name: z.string(),
  type: z.string().nullable(),
  sections: z.array(InspectedSectionSchema),
  /** Requested groups the panel did not show for this layer; Figma hides what does not apply. */
  notShown: z.array(InspectGroupSchema),
});
export type InspectedNode = z.infer<typeof InspectedNodeSchema>;

export const InspectResultSchema = z.object({
  identity: PageIdentitySchema,
  nodes: z.array(InspectedNodeSchema),
  userSelectionRestored: z.boolean(),
  uiOps: z.number().int().nonnegative(),
  elapsedMs: z.number().nonnegative(),
});
export type InspectResult = z.infer<typeof InspectResultSchema>;

export const CaptureParamsSchema = z.object({
  expect: PageIdentitySchema,
  /** Layer to capture; the whole page when null. */
  ref: z.string().nullable(),
  known: KnownLayersSchema.optional(),
});
export type CaptureParams = z.infer<typeof CaptureParamsSchema>;

/** A rectangle in CSS pixels of the tab's viewport. */
export const RectSchema = z.object({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() });
export type Rect = z.infer<typeof RectSchema>;

/** How the canvas shows the page: where the page's origin is in the viewport, in CSS pixels, and the zoom. */
export const CanvasViewSchema = z.object({ x: z.number(), y: z.number(), zoom: z.number().positive() });
export type CanvasView = z.infer<typeof CanvasViewSchema>;

/**
 * Where a snapshot's time went, for the benchmark and the server's log: milliseconds per phase and
 * how often each slow path ran. Numbers only; the extension's Timings lists the names.
 */
export const SnapshotTimingsSchema = z.object({
  ms: z.record(z.string(), z.number().nonnegative()),
  counts: z.record(z.string(), z.number().int().nonnegative()),
});
export type SnapshotTimings = z.infer<typeof SnapshotTimingsSchema>;

/** Returned by the tab after it moved the view for a capture; the worker then captures and crops. */
export const CapturePlanSchema = z.object({
  identity: PageIdentitySchema,
  token: z.string(),
  crop: RectSchema,
  /** "layer" when the crop follows the layer's bounds, "canvas" when it is the visible canvas. */
  cropSource: z.enum(["layer", "canvas"]),
  /** The part of the canvas no panel covers, which a crop stays within. */
  canvas: RectSchema,
  viewport: z.object({ width: z.number().positive(), height: z.number().positive() }),
  zoom: z.string().nullable(),
  /** The user's view before the capture moved it, to put back; null without Figma's screen reader mirror. */
  view: CanvasViewSchema.nullable(),
  /** Why view is null, from what the page showed when the capture began. Absent from extensions before 0.9.0. */
  viewNote: z.string().optional(),
  /** Absent from extensions before 0.7.0. */
  timings: SnapshotTimingsSchema.optional(),
});
export type CapturePlan = z.infer<typeof CapturePlanSchema>;

export const CaptureImageSchema = z.object({ data: z.string(), mimeType: z.literal("image/jpeg"), width: z.number().int(), height: z.number().int() });

export const CaptureResultSchema = z.object({
  identity: PageIdentitySchema,
  image: CaptureImageSchema,
  /** The part of the viewport the image shows, in CSS pixels; the image is this rectangle scaled to its width and height. */
  crop: RectSchema,
  cropSource: z.enum(["layer", "canvas"]),
  zoom: z.string().nullable(),
  userSelectionRestored: z.boolean(),
  /** The user's zoom and place on the canvas were put back after the screenshot. */
  viewRestored: z.boolean(),
  /** Why the view was not put back, when viewRestored is false: what Figma's screen reader mirror, zoom label, tool, and selection count showed, with no names. Absent from extensions before 0.9.0. */
  viewNote: z.string().optional(),
  elapsedMs: z.number().nonnegative(),
});
export type CaptureResult = z.infer<typeof CaptureResultSchema>;

/** What `explore_page` returns to the coding agent. */
export const ExplorePageOutputSchema = z.object({
  contextId: z.string(),
  tabId: z.number().int(),
  fileKey: z.string(),
  page: z.string().nullable(),
  nodes: z.array(LayerNodeSchema),
  total: z.number().int().nonnegative().nullable(),
  hasMore: z.boolean(),
  /** Continue with get_neighbors(ref = nodes[0].ref, relation = "siblings", cursor = nextCursor). */
  nextCursor: z.string().nullable(),
});
export type ExplorePageOutput = z.infer<typeof ExplorePageOutputSchema>;

export const InspectNodesOutputSchema = z.object({
  contextId: z.string(),
  nodes: z.array(InspectedNodeSchema),
  userSelectionRestored: z.boolean(),
  uiOps: z.number().int().nonnegative(),
  elapsedMs: z.number().nonnegative(),
});
export type InspectNodesOutput = z.infer<typeof InspectNodesOutputSchema>;

export const CaptureOutputSchema = z.object({
  contextId: z.string(),
  ref: z.string().nullable(),
  width: z.number().int(),
  height: z.number().int(),
  cropSource: z.enum(["layer", "canvas"]),
  zoom: z.string().nullable(),
  userSelectionRestored: z.boolean(),
  viewRestored: z.boolean(),
  /** Why the view was not put back, when viewRestored is false: what Figma's screen reader mirror, zoom label, tool, and selection count showed, with no names. Absent from extensions before 0.9.0. */
  viewNote: z.string().optional(),
});
export type CaptureOutput = z.infer<typeof CaptureOutputSchema>;

/** Formats and scale presets the export section of Figma's inspection panel offers. */
/** Most layers `get_visual_neighbors` returns. */
export const MAX_VISUAL_NEIGHBORS = 20;
export const DEFAULT_VISUAL_NEIGHBORS = 10;

export const VisualDirectionSchema = z.enum(["nearest", "right", "left", "below", "above"]);
export const VisualSideSchema = z.enum(["right", "left", "below", "above", "overlaps"]);

export const VisualNeighborsParamsSchema = z.object({
  expect: PageIdentitySchema,
  ref: z.string(),
  direction: VisualDirectionSchema,
  limit: z.number().int().positive().max(MAX_VISUAL_NEIGHBORS),
  known: KnownLayersSchema.optional(),
});
export type VisualNeighborsParams = z.infer<typeof VisualNeighborsParamsSchema>;

/** A sibling of the reference layer, placed by where both are on screen; lengths in design pixels. */
export const VisualNeighborSchema = LayerNodeSchema.extend({
  side: VisualSideSchema,
  /** Whether it shares a row (left or right) or a column (above or below) with the reference layer. */
  inLine: z.boolean(),
  /** Edge-to-edge distance, corner to corner for layers off to a diagonal; 0 when touching or overlapping. */
  gap: z.number().nonnegative(),
  /** Its top-left corner relative to the reference layer's. */
  offset: z.object({ x: z.number(), y: z.number() }),
  size: z.object({ width: z.number(), height: z.number() }),
});
export type VisualNeighbor = z.infer<typeof VisualNeighborSchema>;

export const VisualNeighborsResultSchema = z.object({
  identity: PageIdentitySchema,
  reference: z.object({ width: z.number(), height: z.number() }),
  /** Zoom used to turn screen pixels into design pixels, for example 0.61; null when every position came from the inspection panel. */
  zoom: z.number().positive().nullable(),
  neighbors: z.array(VisualNeighborSchema),
  /** Siblings that were measured, not counting the reference. */
  compared: z.number().int().nonnegative(),
  /** Siblings Figma gave no position on screen, such as hidden layers. */
  unplaced: z.array(z.string()),
  /** True when the parent has more children than one call compares. */
  siblingsHasMore: z.boolean(),
  userSelectionRestored: z.boolean(),
  uiOps: z.number().int().nonnegative(),
  elapsedMs: z.number().nonnegative(),
});
export type VisualNeighborsResult = z.infer<typeof VisualNeighborsResultSchema>;

export const VisualNeighborsOutputSchema = z.object({
  contextId: z.string(),
  ref: z.string(),
  direction: VisualDirectionSchema,
  reference: z.object({ width: z.number(), height: z.number() }),
  zoom: z.number().nullable(),
  neighbors: z.array(VisualNeighborSchema),
  compared: z.number().int().nonnegative(),
  unplaced: z.array(z.string()),
  siblingsHasMore: z.boolean(),
  userSelectionRestored: z.boolean(),
  uiOps: z.number().int().nonnegative(),
  elapsedMs: z.number().nonnegative(),
});
export type VisualNeighborsOutput = z.infer<typeof VisualNeighborsOutputSchema>;

export const ExportFormatSchema = z.enum(["svg", "png", "jpg", "pdf"]);
export type ExportFormat = z.infer<typeof ExportFormatSchema>;
export const ExportScaleSchema = z.enum(["0.5x", "0.75x", "1x", "1.5x", "2x", "3x", "4x"]);
export type ExportScale = z.infer<typeof ExportScaleSchema>;

export const ExportParamsSchema = z.object({
  expect: PageIdentitySchema,
  ref: z.string(),
  /** When omitted, the layer's own export settings are used, or SVG when it has none. */
  format: ExportFormatSchema.optional(),
  /** PNG and JPG only; 1x when omitted. */
  scale: ExportScaleSchema.optional(),
  known: KnownLayersSchema.optional(),
  /** Identifies this export's captured files; set by the service worker. */
  token: z.string(),
});
export type ExportParams = z.infer<typeof ExportParamsSchema>;

/** What the MCP server asks for; the service worker adds the token. */
export const ExportRequestSchema = ExportParamsSchema.omit({ token: true });
export type ExportRequest = z.infer<typeof ExportRequestSchema>;

export const ExportSettingSchema = z.object({ format: z.string(), scale: z.string().nullable() });
export type ExportSetting = z.infer<typeof ExportSettingSchema>;

/** What the tab did before Figma produced the files. */
export const ExportPlanSchema = z.object({
  identity: PageIdentitySchema,
  name: z.string(),
  settings: z.array(ExportSettingSchema),
  /** True when Figloo added a setting for this export; it is removed again afterwards. */
  temporary: z.boolean(),
  /** Only files in this format are returned when a temporary setting was added next to existing ones. */
  onlyFormat: ExportFormatSchema.nullable(),
});
export type ExportPlan = z.infer<typeof ExportPlanSchema>;

/** A file Figma exported, captured before it reached the download folder. */
export const CapturedFileSchema = z.object({ name: z.string(), mimeType: z.string(), data: z.string() });
export type CapturedFile = z.infer<typeof CapturedFileSchema>;

/** The files captured, and notes on how Figma tried to hand files over, such as "a Blob of image/png, 1200 bytes". */
/** What the tab hands the service worker once an export is done; `stopped`: the user pressed Stop or Esc while it waited for files. */
export const ExportFinishSchema = z.object({ files: z.array(CapturedFileSchema), notes: z.array(z.string()), userSelectionRestored: z.boolean(), stopped: z.boolean().optional() });

export const ExportResultSchema = z.object({
  identity: PageIdentitySchema,
  /** "direct": captured in the page and never saved by the browser; "download": read from the browser's download. */
  source: z.enum(["direct", "download"]),
  files: z.array(
    z.object({
      name: z.string(),
      mimeType: z.string(),
      /** Base64 contents when captured directly. */
      data: z.string().nullable(),
      /** Where the browser saved the file on the download path. */
      downloadPath: z.string().nullable(),
    }),
  ),
  /** Keep only files in this format, once any ZIP Figma packed them into is opened. */
  onlyFormat: ExportFormatSchema.nullable(),
  /** Every setting the Export button exported; extensions up to 0.4.0 leave it out. */
  settings: z.array(ExportSettingSchema).optional(),
  usedExistingSettings: z.boolean(),
  userSelectionRestored: z.boolean(),
  elapsedMs: z.number().nonnegative(),
});
export type ExportResult = z.infer<typeof ExportResultSchema>;

export const ExportOutputSchema = z.object({
  contextId: z.string(),
  ref: z.string(),
  source: z.enum(["direct", "download"]),
  files: z.array(
    z.object({
      name: z.string(),
      mimeType: z.string(),
      bytes: z.number().int().nonnegative(),
      /** Where Figloo wrote the file when saveTo was given. */
      savedTo: z.string().nullable(),
      /** Where the browser saved the file, or the ZIP it came in, on the download path. */
      downloadPath: z.string().nullable(),
      /** SVG markup, when the file is an SVG small enough to return inline. */
      svg: z.string().nullable(),
    }),
  ),
  usedExistingSettings: z.boolean(),
  userSelectionRestored: z.boolean(),
});
export type ExportOutput = z.infer<typeof ExportOutputSchema>;

/** Most layers `export_assets` exports in one call; the rest come back in `remaining`. */
export const MAX_EXPORT_BATCH = 50;

/** What `export_assets` returns to the coding agent. */
export const ExportAssetsOutputSchema = z.object({
  contextId: z.string(),
  /** Layers exported, in the order they were asked for, with the files written for each. */
  saved: z.array(
    z.object({
      ref: z.string(),
      source: z.enum(["direct", "download"]),
      usedExistingSettings: z.boolean(),
      files: z.array(z.object({ name: z.string(), mimeType: z.string(), bytes: z.number().int().nonnegative(), savedTo: z.string(), downloadPath: z.string().nullable() })),
    }),
  ),
  /** Layers that could not be exported, with the error each one ended with. */
  failed: z.array(z.object({ ref: z.string(), code: z.string(), message: z.string() })),
  /** Layers with export settings that were left out when exporting from a snapshot, such as hidden ones. */
  skipped: z.array(z.object({ ref: z.string(), reason: z.string() })),
  /** Layers this call did not get to; pass them as refs to continue. */
  remaining: z.array(z.string()),
  /** The error that stopped the call before the last layer, such as TAB_IN_BACKGROUND; null when it was not stopped. */
  stoppedBy: z.object({ code: z.string(), message: z.string() }).nullable(),
  userSelectionRestored: z.boolean(),
  elapsedMs: z.number().nonnegative(),
});
export type ExportAssetsOutput = z.infer<typeof ExportAssetsOutputSchema>;

/** Most layers a page snapshot holds, the root included; a call reads what fits its time and the next one goes on. */
export const MAX_SNAPSHOT_LAYERS = 2_000;
/** Time one snapshot call may take, screenshot included; below the five minutes Chrome allows one extension request. */
export const SNAPSHOT_TIME_BUDGET_MS = 180_000;

export const BoundsSourceSchema = z.enum(["mirror", "panel", "unknown"]);
export type BoundsSource = z.infer<typeof BoundsSourceSchema>;

/** A layer's place relative to the root's top-left corner, in design pixels. */
export const SnapshotBoundsSchema = z.object({
  /** null, together with y, when Figma shows no position, as for text placed by auto layout. */
  x: z.number().nullable(),
  y: z.number().nullable(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  /** "mirror": measured on screen; "panel": the inspection panel's Top and Left added to its frame's place; "unknown": the size at most. */
  source: BoundsSourceSchema,
});
export type SnapshotBounds = z.infer<typeof SnapshotBoundsSchema>;

/** A layer earlier calls of a snapshot placed, which layers still to read sit inside. */
export const PlacedLayerSchema = z.object({ ref: z.string(), parentRef: z.string().nullable(), type: z.string().nullable(), bounds: SnapshotBoundsSchema });
export type PlacedLayer = z.infer<typeof PlacedLayerSchema>;

/** Where earlier calls of a snapshot stopped, so the tab reads on from there. */
export const SnapshotResumeSchema = z.object({
  /** Layers read so far in walk order, the root first; 0 for the first call. */
  readFrom: z.number().int().nonnegative(),
  /** Every layer the earlier walk found, as "ref|parentRef"; when the walk differs now, reading starts over. */
  structure: z.array(z.string()).max(MAX_SNAPSHOT_LAYERS),
  placed: z.array(PlacedLayerSchema).max(MAX_SNAPSHOT_LAYERS),
});
export type SnapshotResume = z.infer<typeof SnapshotResumeSchema>;

export const SnapshotParamsSchema = z.object({
  expect: PageIdentitySchema,
  /** The root layer; it must not be inside an instance. */
  ref: z.string(),
  known: KnownLayersSchema.optional(),
  /** Without it the subtree is read in one call or not at all. */
  resume: SnapshotResumeSchema.optional(),
  /** A shorter time for this call than SNAPSHOT_TIME_BUDGET_MS, for tests. */
  timeBudgetMs: z.number().int().positive().max(SNAPSHOT_TIME_BUDGET_MS).optional(),
});
export type SnapshotParams = z.infer<typeof SnapshotParamsSchema>;

/** What the service worker asks the tab to read once it has captured the root. */
export const ReadSubtreeParamsSchema = SnapshotParamsSchema.extend({
  maxLayers: z.number().int().positive(),
  timeBudgetMs: z.number().int().positive(),
  /** The user's view before the capture, put back once reading ends; null when it is unknown. */
  view: CanvasViewSchema.nullable(),
});
export type ReadSubtreeParams = z.infer<typeof ReadSubtreeParamsSchema>;

/** One layer of a snapshot: where it sits in the tree, where it sits in the root, and its inspection panel. */
export const SnapshotLayerSchema = z.object({
  ref: z.string(),
  name: z.string(),
  type: z.string().nullable(),
  /** 0 for the root. */
  depth: z.number().int().nonnegative(),
  /** null for the root. */
  parentRef: z.string().nullable(),
  /** 1-based position among its siblings, in layers panel order. */
  position: z.number().int().positive(),
  siblingCount: z.number().int().positive(),
  /** For an instance, whether it has layers of its own; a snapshot does not read inside instances. */
  hasChildren: z.boolean(),
  /** Hidden in Figma, or inside a hidden layer; the layers panel greys both out. Its bounds are still measured. */
  hidden: z.boolean(),
  bounds: SnapshotBoundsSchema,
  sections: z.array(InspectedSectionSchema),
  /** What the designer set the layer up to export, such as "PNG 2x"; null when Figloo could not confirm the export section showed this layer, or could not read it. */
  exports: z.array(z.string()).nullable(),
  /** The export section showed settings Figloo could not read, so exports is null. */
  exportsUnreadable: z.boolean().optional(),
});
export type SnapshotLayer = z.infer<typeof SnapshotLayerSchema>;

const SnapshotReadSchema = z.object({
  identity: PageIdentitySchema,
  /** The layers this call read, in layers panel order: from readFrom on, so the root comes first only from 0. */
  layers: z.array(SnapshotLayerSchema),
  /** Where `layers` start among the walked layers. */
  readFrom: z.number().int().nonnegative(),
  /** Every layer of the subtree, in walk order, the root first. */
  walked: z.array(z.object({ ref: z.string(), parentRef: z.string().nullable() })),
  /** The walk no longer matched resume.structure, so reading started over from the root. */
  restarted: z.boolean(),
  /** The root's ancestors, from the layer on the page down to its parent; empty for a layer on the page. */
  rootPath: z.array(z.string()),
  /** The root on screen, in viewport CSS pixels; null without Figma's screen reader mirror. */
  rootOnScreen: RectSchema.nullable(),
  /** Screen pixels per design pixel. */
  zoom: z.number().positive().nullable(),
  /** Time spent walking the layers panel, before reading each layer. */
  walkMs: z.number().nonnegative(),
  userSelectionRestored: z.boolean(),
  /** The user's zoom and place on the canvas were put back as they were before the capture. */
  viewRestored: z.boolean(),
  /** Why the view was not put back, when viewRestored is false: what Figma's screen reader mirror, zoom label, tool, and selection count showed, with no names. Absent from extensions before 0.9.0. */
  viewNote: z.string().optional(),
  uiOps: z.number().int().nonnegative(),
  elapsedMs: z.number().nonnegative(),
  /** Absent from extensions before 0.7.0. */
  timings: SnapshotTimingsSchema.optional(),
});

/** Every layer from readFrom to the end was read. */
const SnapshotReadCompleteSchema = SnapshotReadSchema.extend({ status: z.literal("complete") });
/** The call ran out of time; a next call with resume goes on after the last layer in `layers`. */
const SnapshotReadPartialSchema = SnapshotReadSchema.extend({ status: z.literal("partial") });

/** The subtree has more layers than a snapshot reads; nothing was read. */
const SnapshotTooLargeSchema = z.object({
  status: z.literal("too_large"),
  identity: PageIdentitySchema,
  maxLayers: z.number().int().positive(),
  /** The root's direct children, to pick a smaller root from. */
  children: z.array(LayerNodeSchema),
  childrenHasMore: z.boolean(),
  userSelectionRestored: z.boolean(),
  viewRestored: z.boolean(),
  viewNote: z.string().optional(),
  uiOps: z.number().int().nonnegative(),
  elapsedMs: z.number().nonnegative(),
});

/** How the root's place in a snapshot's screenshot was checked against the screenshot itself. */
export const ImageAlignmentSchema = z.enum(["confirmed", "corrected", "unconfirmed"]);
export type ImageAlignment = z.infer<typeof ImageAlignmentSchema>;

/** Result of the tab's `read_subtree` op. */
export const SnapshotReadResultSchema = z.discriminatedUnion("status", [SnapshotReadCompleteSchema, SnapshotReadPartialSchema, SnapshotTooLargeSchema]);
export type SnapshotReadResult = z.infer<typeof SnapshotReadResultSchema>;

/** The screenshot each call of a snapshot takes of the root. */
const SnapshotImageFieldsSchema = {
  image: CaptureImageSchema,
  /** The part of the viewport the image shows, in CSS pixels. */
  crop: RectSchema,
  /** The root in the image, in image pixels; null when its place on screen is unknown. */
  rootInImage: RectSchema.nullable(),
  /** Image pixels per design pixel, to place a layer's bounds in the image; null when the zoom is unknown. */
  imageScale: z.number().positive().nullable(),
  alignment: ImageAlignmentSchema,
};

/** Result of the `snapshot_layer` op: the root's screenshot and the layers this call read. */
export const SnapshotResultSchema = z.discriminatedUnion("status", [
  SnapshotReadCompleteSchema.extend(SnapshotImageFieldsSchema),
  SnapshotReadPartialSchema.extend(SnapshotImageFieldsSchema),
  SnapshotTooLargeSchema,
]);
export type SnapshotResult = z.infer<typeof SnapshotResultSchema>;

/** Where the root sits in a snapshot's screenshot, to find a layer's bounds in the image. */
export const SnapshotImageInfoSchema = z.object({
  /** confirmed: the screenshot shows the root where Figma said; corrected: Figma's place was off and the root was found in the screenshot; unconfirmed: not checked, so rootInImage may be off. */
  alignment: ImageAlignmentSchema,
  width: z.number().int(),
  height: z.number().int(),
  /** The root in the image, in image pixels; null when Figma did not show where it is on screen. */
  rootInImage: RectSchema.nullable(),
  /** Image pixels per design pixel: a layer at (x, y) is at rootInImage + (x, y) × scale. */
  scale: z.number().positive().nullable(),
});

/** What can change about a layer between two snapshots of its root; panel groups are compared as the panel shows them. */
export const SnapshotChangeAspectSchema = z.enum(["name", "type", "hidden", "moved", "bounds", "layout", "appearance", "typography", "content", "component", "other", "exports"]);
export type SnapshotChangeAspect = z.infer<typeof SnapshotChangeAspectSchema>;

/** What changed in a root since the previous snapshot of it. */
export const SnapshotChangesSchema = z.object({
  /** When the previous snapshot was read. */
  since: z.string(),
  added: z.array(z.string()),
  removed: z.array(z.object({ ref: z.string(), name: z.string(), type: z.string().nullable(), parentRef: z.string().nullable() })),
  changed: z.array(z.object({ ref: z.string(), aspects: z.array(SnapshotChangeAspectSchema).min(1) })),
});
export type SnapshotChanges = z.infer<typeof SnapshotChangesSchema>;

/** Most removed layers `snapshot_layer` names; the rest only count. */
export const MAX_REMOVED_LISTED = 20;

/** What `snapshot_layer` returns to the coding agent, next to the screenshot. */
export const SnapshotOutputSchema = z.object({
  contextId: z.string(),
  /** Pass it to query_snapshot, which reads the saved snapshot without the Figma tab. */
  snapshot: z.string(),
  fileKey: z.string(),
  page: z.string().nullable(),
  rootRef: z.string(),
  createdAt: z.string(),
  expiresAt: z.string(),
  /** True when an earlier snapshot was returned without reading Figma again. */
  fromCache: z.boolean(),
  /** False while layers are left to read: call snapshot_layer again with the same ref to go on. */
  complete: z.boolean(),
  /** What changed since the previous snapshot of this root, when there was one; the outline marks those layers. */
  changes: z
    .object({
      since: z.string(),
      added: z.number().int().nonnegative(),
      changed: z.number().int().nonnegative(),
      removed: z.number().int().nonnegative(),
      removedLayers: z.array(z.object({ ref: z.string(), name: z.string(), type: z.string().nullable() })),
    })
    .nullable(),
  /** Layers read so far and in all. */
  progress: z.object({ read: z.number().int().nonnegative(), total: z.number().int().positive() }),
  layerCount: z.number().int().positive(),
  image: SnapshotImageInfoSchema,
  /** One line per layer in layers panel order, indented by depth. */
  outline: z.string(),
  /** Layers the outline lists; fewer than layerCount when it was cut to fit. */
  outlineLayers: z.number().int().nonnegative(),
  /** Continues the outline with query_snapshot when it was cut. */
  nextCursor: z.string().nullable(),
  /** Layers with a part of the inspection panel Figloo could not read; the outline marks them [unreadable: …]. */
  unreadableLayers: z.number().int().nonnegative(),
  /** False when this call moved the user's view in Figma and could not put it back; true from the cache, which does not move it. */
  viewRestored: z.boolean(),
  /** Why the view was not put back, when viewRestored is false: what Figma's screen reader mirror, zoom label, tool, and selection count showed, with no names. Absent from extensions before 0.9.0. */
  viewNote: z.string().optional(),
  elapsedMs: z.number().nonnegative(),
});
export type SnapshotOutput = z.infer<typeof SnapshotOutputSchema>;

/** Most layers `query_snapshot` returns in full per call. */
export const MAX_SNAPSHOT_DETAILS = 20;

export const QuerySnapshotOutputSchema = z.object({
  snapshot: z.string(),
  expiresAt: z.string(),
  /** Layers matching the query, over all pages. */
  matched: z.number().int().nonnegative(),
  /** 1-based number of the first returned match. */
  from: z.number().int().positive(),
  /** Outline lines of the matches; null when full layers are returned. */
  outline: z.string().nullable(),
  /** Full layers, for refs or details; null for an outline. */
  layers: z.array(SnapshotLayerSchema).nullable(),
  /** Requested refs the snapshot does not have. */
  missing: z.array(z.string()),
  hasMore: z.boolean(),
  nextCursor: z.string().nullable(),
});
export type QuerySnapshotOutput = z.infer<typeof QuerySnapshotOutputSchema>;

/** Layers with one value, as many as `count`, and a few of their refs to look up with query_snapshot. */
const SummaryUseSchema = { count: z.number().int().positive(), refs: z.array(z.string()) };
/** The Figma variable the layers bind a value to; layers that use the same value without it are listed apart. */
const BoundVariableSchema = { variable: z.string().optional() };

const SummaryValueSchema = z.object({ value: z.string(), ...BoundVariableSchema, ...SummaryUseSchema });

export const SummaryColorUseSchema = z.enum(["fill", "text", "border", "shadow"]);
export type SummaryColorUse = z.infer<typeof SummaryColorUseSchema>;

/** What `summarize_snapshot` returns: a snapshot's design values and the instances it uses. */
export const SummarizeSnapshotOutputSchema = z.object({
  snapshot: z.string(),
  expiresAt: z.string(),
  /** Layers summarized: the snapshot's, or the `under` layer and those inside it, hidden ones left out. */
  layers: z.number().int().nonnegative(),
  hiddenSkipped: z.number().int().nonnegative(),
  /** Summarized layers with a part of the inspection panel Figloo could not read, whose values are missing here. */
  unreadableLayers: z.number().int().nonnegative(),
  /** A hex code, or the name of a color style where the panel shows one, and what the layers use it for. */
  colors: z.array(SummaryValueSchema.extend({ opacity: z.string().nullable(), uses: z.array(SummaryColorUseSchema) })),
  /** Text styles, one per combination the panel shows for a text layer or one of its style runs. */
  typography: z.array(
    z.object({
      font: z.string().nullable(),
      weight: z.string().nullable(),
      style: z.string().nullable(),
      size: z.string().nullable(),
      lineHeight: z.string().nullable(),
      letterSpacing: z.string().nullable(),
      ...SummaryUseSchema,
    }),
  ),
  /** Auto layout gaps, padding sides, corner radii, and border widths, smallest first. */
  gaps: z.array(SummaryValueSchema),
  paddings: z.array(SummaryValueSchema),
  radii: z.array(SummaryValueSchema),
  borders: z.array(SummaryValueSchema),
  /** Shadow and blur blocks of the panel, with their properties and colors as it shows them. */
  shadows: z.array(z.object({ properties: z.array(InspectedPropertySchema), colors: z.array(InspectedColorSchema), ...SummaryUseSchema })),
  /** Instances by name, which is their component's unless the designer renamed them, with each combination of component properties. */
  components: z.array(z.object({ name: z.string(), ...SummaryUseSchema, variants: z.array(z.object({ properties: z.record(z.string(), z.string()), count: z.number().int().positive() })) })),
  /** True when lists were cut to fit the result, the values fewest layers use first. */
  truncated: z.boolean(),
});
export type SummarizeSnapshotOutput = z.infer<typeof SummarizeSnapshotOutputSchema>;

/** A project token that has a design value, or comes close to it. */
export const TokenMatchSchema = z.object({
  token: z.string(),
  file: z.string(),
  line: z.number().int().positive(),
  /** The definition as the project writes it. */
  written: z.string(),
  match: z.enum(["exact", "near"]),
  /** What differs in a near match, such as "ΔE 1.4", "alpha 1 vs 0.4", "1px", "weight 400 vs 500", or "named like the variable; the value differs". */
  difference: z.string().nullable(),
});
export type TokenMatch = z.infer<typeof TokenMatchSchema>;

const MappedUseSchema = { count: z.number().int().positive(), refs: z.array(z.string()), matches: z.array(TokenMatchSchema) };

/** What `map_tokens` returns: a snapshot's design values with the project tokens that have them, and component candidates. */
export const MapTokensOutputSchema = z.object({
  snapshot: z.string(),
  expiresAt: z.string(),
  scanned: z.object({
    /** The folder scanned, relative to the project directory. */
    root: z.string(),
    files: z.number().int().nonnegative(),
    /** False when the scan stopped at its limit of files or time; pass path to scan a smaller folder. */
    complete: z.boolean(),
    tokens: z.number().int().nonnegative(),
    /** The files that define tokens, with their format and how many. */
    sources: z.array(z.object({ file: z.string(), format: z.string(), tokens: z.number().int().positive() })),
  }),
  colors: z.array(z.object({ value: z.string(), opacity: z.string().nullable(), ...BoundVariableSchema, uses: z.array(SummaryColorUseSchema), ...MappedUseSchema })),
  typography: z.array(z.object({ font: z.string().nullable(), weight: z.string().nullable(), size: z.string().nullable(), lineHeight: z.string().nullable(), ...MappedUseSchema })),
  spacing: z.array(z.object({ value: z.string(), ...BoundVariableSchema, uses: z.array(z.enum(["gap", "padding"])), ...MappedUseSchema })),
  radii: z.array(z.object({ value: z.string(), ...BoundVariableSchema, ...MappedUseSchema })),
  components: z.array(
    z.object({
      name: z.string(),
      count: z.number().int().positive(),
      refs: z.array(z.string()),
      candidates: z.array(z.object({ name: z.string(), file: z.string(), line: z.number().int().positive(), score: z.number() })),
    }),
  ),
  /** How many values, and instance names, have no match or candidate. */
  unmatched: z.object({ colors: z.number().int(), typography: z.number().int(), spacing: z.number().int(), radii: z.number().int(), components: z.number().int() }),
  /** True when lists were cut to fit one result. */
  truncated: z.boolean(),
});
export type MapTokensOutput = z.infer<typeof MapTokensOutputSchema>;

/** Most frames or sections one survey names; a survey without refs takes every layer on the page. */
export const MAX_SURVEY_REFS = 100;
/** Time one survey call may take; the next call goes on with the frames left. */
export const SURVEY_TIME_BUDGET_MS = 180_000;
/** A note, text directly on the page or in a section, keeps this much of its text. */
export const MAX_NOTE_LENGTH = 1_000;

/** What the MCP server asks the tab to survey. */
export const SurveyParamsSchema = z.object({
  expect: PageIdentitySchema,
  /** Frames or sections; a section stands for the layers in it. null for every layer directly on the page. */
  refs: z.array(z.string()).min(1).max(MAX_SURVEY_REFS).nullable(),
  known: KnownLayersSchema.optional(),
  /** Layers earlier calls of this survey finished, which this call skips. */
  done: z.array(z.string()).optional(),
  /** A shorter time for this call than SURVEY_TIME_BUDGET_MS, for tests. */
  timeBudgetMs: z.number().int().positive().max(SURVEY_TIME_BUDGET_MS).optional(),
});
export type SurveyParams = z.infer<typeof SurveyParamsSchema>;

/** A layer inside a surveyed layer, as the layers panel shows it; instances count as one layer. */
export const SurveyedLayerSchema = z.object({
  ref: z.string(),
  parentRef: z.string(),
  name: z.string(),
  type: z.string().nullable(),
  hidden: z.boolean(),
});
export type SurveyedLayer = z.infer<typeof SurveyedLayerSchema>;

/** One layer of the survey's scope and what is inside it. */
export const SurveyRootSchema = z.object({
  ref: z.string(),
  /** Up to MAX_NOTE_LENGTH characters for text, MAX_NAME_LENGTH for other layers. */
  name: z.string(),
  type: z.string().nullable(),
  /** The section it is in, null for a layer directly on the page. */
  sectionRef: z.string().nullable(),
  hidden: z.boolean(),
  /** From the inspection panel; null for text and sections, for guests, and when the panel did not show it. */
  size: z.object({ width: z.number(), height: z.number() }).nullable(),
  /** False when it holds more than MAX_SNAPSHOT_LAYERS layers, and layers lists only the first ones. */
  complete: z.boolean(),
  /** The layers inside it in layers panel order, without itself. */
  layers: z.array(SurveyedLayerSchema),
});
export type SurveyRoot = z.infer<typeof SurveyRootSchema>;

/** Result of the `survey_frames` op: the scope, and the layers of it this call surveyed. */
export const SurveyResultSchema = z.object({
  identity: PageIdentitySchema,
  status: z.enum(["complete", "partial"]),
  /** Every layer of the scope in layers panel order, sections replaced by what is in them. */
  scope: z.array(z.object({ ref: z.string(), sectionRef: z.string().nullable() })),
  /** The sections the scope came from, with their names. */
  sections: z.array(z.object({ ref: z.string(), name: z.string(), parentRef: z.string().nullable() })),
  roots: z.array(SurveyRootSchema),
  userSelectionRestored: z.boolean(),
  uiOps: z.number().int().nonnegative(),
  elapsedMs: z.number().nonnegative(),
  timings: SnapshotTimingsSchema.optional(),
});
export type SurveyResult = z.infer<typeof SurveyResultSchema>;

/** What `survey_frames` returns to the coding agent. */
export const SurveyOutputSchema = z.object({
  contextId: z.string(),
  /** The saved survey, which survey_frames returns again without reading Figma until expiresAt. */
  survey: z.string(),
  fileKey: z.string(),
  page: z.string().nullable(),
  createdAt: z.string(),
  expiresAt: z.string(),
  fromCache: z.boolean(),
  /** False while layers are left to survey: call survey_frames again with the same contextId and refs to go on. */
  complete: z.boolean(),
  progress: z.object({ surveyed: z.number().int().nonnegative(), total: z.number().int().nonnegative() }),
  /** Frames, notes, sections, and other layers in the scope, and the layers inside the frames. */
  counts: z.object({
    frames: z.number().int().nonnegative(),
    notes: z.number().int().nonnegative(),
    sections: z.number().int().nonnegative(),
    other: z.number().int().nonnegative(),
    layers: z.number().int().nonnegative(),
  }),
  /** The survey as text, part by part; empty while complete is false. */
  overview: z.string(),
  /** True when parts of the overview were cut to fit one result. */
  truncated: z.boolean(),
  /** False when the user's selection in Figma could not be put back; true from the cache. */
  userSelectionRestored: z.boolean(),
  elapsedMs: z.number().nonnegative(),
});
export type SurveyOutput = z.infer<typeof SurveyOutputSchema>;

/** Most frames one survey_thumbnails call is asked for; a call takes about 2 s per frame. */
export const MAX_THUMBNAIL_FRAMES = 100;

/** What the MCP server asks the service worker to capture for thumbnails: frames with their numbers in the survey. */
export const SurveyThumbnailsParamsSchema = z.object({
  expect: PageIdentitySchema,
  frames: z.array(z.object({ ref: z.string(), n: z.number().int().positive() })).min(1).max(MAX_THUMBNAIL_FRAMES),
  known: KnownLayersSchema.optional(),
  /** A shorter time for this call than SURVEY_TIME_BUDGET_MS, for tests. */
  timeBudgetMs: z.number().int().positive().max(SURVEY_TIME_BUDGET_MS).optional(),
});
export type SurveyThumbnailsParams = z.infer<typeof SurveyThumbnailsParamsSchema>;

/** Result of the `survey_thumbnails` op: contact sheets of the frames it captured, each labeled with its number. */
export const SurveyThumbnailsResultSchema = z.object({
  identity: PageIdentitySchema,
  sheets: z.array(z.object({ image: CaptureImageSchema, frames: z.array(z.number().int().positive()) })),
  captured: z.array(z.number().int().positive()),
  /** Frames that could not be captured, such as one no longer on the page; the others go on. */
  failed: z.array(z.object({ n: z.number().int().positive(), code: z.string(), message: z.string() })),
  /** What stopped the call before the last frame, such as TAB_IN_BACKGROUND; null when it was not stopped. */
  stoppedBy: z.object({ code: z.string(), message: z.string() }).nullable(),
  userSelectionRestored: z.boolean(),
  viewRestored: z.boolean(),
  elapsedMs: z.number().nonnegative(),
});
export type SurveyThumbnailsResult = z.infer<typeof SurveyThumbnailsResultSchema>;

/** What `survey_thumbnails` returns to the coding agent, next to the contact sheets. */
export const SurveyThumbnailsOutputSchema = z.object({
  contextId: z.string(),
  survey: z.string(),
  /** The images that follow, in order, with the frame numbers on each. */
  sheets: z.array(z.object({ frames: z.array(z.number().int().positive()), width: z.number().int(), height: z.number().int() })),
  captured: z.array(z.number().int().positive()),
  /** Frames asked for that this call did not get to: pass them as frames to go on. */
  remaining: z.array(z.number().int().positive()),
  failed: z.array(z.object({ n: z.number().int().positive(), code: z.string(), message: z.string() })),
  stoppedBy: z.object({ code: z.string(), message: z.string() }).nullable(),
  userSelectionRestored: z.boolean(),
  /** False when the user's zoom and place on the canvas could not be put back. */
  viewRestored: z.boolean(),
  elapsedMs: z.number().nonnegative(),
});
export type SurveyThumbnailsOutput = z.infer<typeof SurveyThumbnailsOutputSchema>;

/** Threads list_comments returns by default, and the most it returns. */
export const DEFAULT_COMMENT_LIMIT = 50;
export const MAX_COMMENT_LIMIT = 200;

/** "page": the threads of the page shown in Figma; "file": every thread the Comments panel lists. */
export const CommentScopeSchema = z.enum(["page", "file"]);
export type CommentScope = z.infer<typeof CommentScopeSchema>;

export const ListCommentsParamsSchema = z.object({
  scope: CommentScopeSchema,
  limit: z.number().int().positive().max(MAX_COMMENT_LIMIT),
  /**
   * False: the author field becomes "Author 1", "Author 2" in the order they appear, consistent within one call, so the author field's
   * names never leave the page. The comment text is sent as it is, with any @mention or name typed in it.
   */
  authors: z.boolean(),
});
export type ListCommentsParams = z.infer<typeof ListCommentsParamsSchema>;

/** One thread as the Comments panel shows it; the replies themselves are not read. */
export const CommentThreadSchema = z.object({
  /** The thread's number, as in "#29". */
  number: z.number().int().nonnegative(),
  page: z.string(),
  author: z.string(),
  /** Relative, as Figma shows it, such as "2 days ago". */
  time: z.string(),
  /** The full text, also where the panel cuts it short; lines and list items on lines of their own. */
  text: z.string(),
  replies: z.number().int().nonnegative(),
  unread: z.boolean(),
});
export type CommentThread = z.infer<typeof CommentThreadSchema>;

/** What list_comments put back after it opened the Comments tab: false names what is left as Figloo changed it. */
export const CommentsRestoredSchema = z.object({ tab: z.boolean(), tool: z.boolean(), view: z.boolean(), selection: z.boolean() });
export type CommentsRestored = z.infer<typeof CommentsRestoredSchema>;

/** Result of the `list_comments` op. */
export const ListCommentsResultSchema = z.object({
  identity: PageIdentitySchema,
  threads: z.array(CommentThreadSchema),
  /** Threads in the scope beyond limit, left out; with complete false there may be more. */
  leftOut: z.number().int().nonnegative(),
  /** Threads the panel lists outside the scope, such as on other pages. */
  outOfScope: z.number().int().nonnegative(),
  /** Whether every row the panel holds was read. */
  complete: z.boolean(),
  /** Rows Figloo could not read, such as in another UI language. */
  unreadable: z.number().int().nonnegative(),
  /** Whether resolved threads may be among them; Figloo has not been able to check, so "unknown". */
  resolvedIncluded: z.union([z.literal(false), z.literal("unknown")]),
  /**
   * The N of the toolbar's "Comment (N unread)", for the whole file, before reading; null when not shown.
   * It counts unread replies too (M4, 2026-12-10), so it can be more than the unread threads.
   */
  toolbarUnread: z.number().int().nonnegative().nullable(),
  restored: CommentsRestoredSchema,
  uiOps: z.number().int().nonnegative(),
  elapsedMs: z.number().nonnegative(),
});
export type ListCommentsResult = z.infer<typeof ListCommentsResultSchema>;

/** What `list_comments` returns to the coding agent next to its text. */
export const ListCommentsOutputSchema = z.object({
  tabId: z.number().int(),
  fileKey: z.string(),
  page: z.string().nullable(),
  scope: CommentScopeSchema,
  /** The threads shown in the text, in the panel's order. */
  threads: z.array(CommentThreadSchema),
  unread: z.number().int().nonnegative(),
  complete: z.boolean(),
  /** True when threads were left out for limit or to fit one result. */
  truncated: z.boolean(),
  unreadable: z.number().int().nonnegative(),
  resolvedIncluded: z.union([z.literal(false), z.literal("unknown")]),
  restored: CommentsRestoredSchema,
  uiOps: z.number().int().nonnegative(),
  elapsedMs: z.number().nonnegative(),
});
export type ListCommentsOutput = z.infer<typeof ListCommentsOutputSchema>;
