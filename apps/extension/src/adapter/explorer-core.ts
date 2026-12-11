import type { CanvasView, LayerNode, NeighborsResult, PageIdentity } from "@figloo/protocol";
import { MAX_ANCHORS } from "@figloo/protocol";
import { parseFigmaUrl } from "../figma-url.js";
import { parseSelectedCount } from "../probe.js";
import { UI_ANCHORS } from "./anchors.js";
import { DomRowSource } from "./dom-source.js";
import { inspectionHeader, inspectionRoot, inspectionSignature, showsDesignPanel } from "./inspect.js";
import { DEFAULT_LIMITS, MAX_NAME_LENGTH, OpError, STOPPED_MESSAGE, normalized, sleep, translate, watchForUser, type RunLimits, type UserSelection, type UserWatch } from "./operation.js";
import { ReadingOverlay } from "./overlay.js";
import { layersPanel, type Row } from "./row.js";
import { LayerTree, StopExploration, type IndexEntry, type Page } from "./tree.js";
import { MIRROR_WAIT_MS, clickTab, leaveCommentMode, pressedTool, readUiState, restoreUiState, type UiState } from "./ui-state.js";
import { restoreView } from "./view.js";
import type { PendingCapture } from "./capture-ops.js";
import type { PendingExport } from "./export-ops.js";

/** Layers remembered per page load; several snapshots of up to 2,000 layers fit. */
const INDEX_LIMIT = 50_000;
/** The mirror shows a new view about 0.5 s after it stops changing (Arc, 2026-10-03). */
export const VIEW_UPDATE_TIMEOUT_MS = 1_500;
const EDIT_ACCESS_MESSAGE =
  "this session has edit access, where Figma shows the Design panel instead of the inspection panel Figloo reads, so Figloo cannot read properties or export settings in this file; layers and screenshots still work";

const BACKGROUND_TIMEOUT_MESSAGE =
  "the read ran out of time while the Figma tab was in the background; Figloo puts the layers panel and the selection back once the tab is on screen again, unless the user uses Figma first";

/**
 * How waitForPanel knew the panel shows a layer: its header names the layer and its content changed,
 * or, once a wait ran out, only its content changed ("unnamed") or only its header names it ("unchanged").
 */
export type PanelSwitch = "named" | "unnamed" | "unchanged";

/**
 * What every operation shares: the page it runs in, what it learned about layers, one operation at a
 * time within its budgets, and putting the layers panel, the selection, and the view back. The
 * operations live in the *-ops modules, and Explorer in ops.ts offers them.
 */
export class ExplorerCore {
  readonly index = new Map<string, IndexEntry>();
  /** Keeps the user's input from Figma while Figloo works in it; operations and the service worker hold it. */
  readonly lock: ReadingOverlay;
  running = false;
  pendingCapture: PendingCapture | null = null;
  pendingExport: PendingExport | null = null;

  constructor(
    readonly pageId: string,
    readonly doc: Document,
    readonly win: Window,
  ) {
    this.lock = new ReadingOverlay(doc);
  }

  /** Runs an operation with Figma locked; after Stop, the steps that follow change nothing in Figma. */
  async locked<T>(work: () => Promise<T>): Promise<T> {
    const release = this.lock.hold();
    try {
      if (this.lock.stopRequested) throw new OpError("USER_INTERRUPTED", STOPPED_MESSAGE);
      return await work();
    } finally {
      release();
    }
  }

  /** Runs a step that puts things back with Figma locked, Stop or not. */
  async holding<T>(work: () => Promise<T>): Promise<T> {
    const release = this.lock.hold();
    try {
      return await work();
    } finally {
      release();
    }
  }

  identity(): PageIdentity {
    const { fileKey } = parseFigmaUrl(this.win.location.href);
    if (!fileKey) throw new OpError("UI_NOT_READY", "this tab is not showing a Figma design file");
    const page = this.doc.querySelector('[data-testid="PagesRowWrapper"] button[aria-current="page"]')?.textContent?.trim() || null;
    return { pageId: this.pageId, fileKey, page };
  }

  /** Throws when a context no longer matches the page it was created for. */
  checkExpected(expect: PageIdentity): PageIdentity {
    const identity = this.identity();
    if (expect.pageId !== identity.pageId || expect.fileKey !== identity.fileKey) {
      throw new OpError("CONTEXT_EXPIRED", "the Figma tab was reloaded or switched files after the context was created");
    }
    if (expect.page !== null && identity.page !== null && expect.page !== identity.page) {
      throw new OpError("PAGE_CHANGED", `the Figma page changed from "${expect.page}" to "${identity.page}"`);
    }
    return identity;
  }

  /** How the last step that left Comment mode ended, for viewNote; null when no step had to. */
  leftCommentMode: "left" | "no mirror" | "stuck" | null = null;

  /** Why the last putViewBack returned false, for viewNote; null after it put the view back. */
  viewNote: string | null = null;

  /** Puts the user's view back, unless they used Figma since, the tab is in the background, or another operation runs. */
  async putViewBack(view: CanvasView | null, user: UserWatch): Promise<boolean> {
    const fail = (note: string) => {
      this.viewNote = note;
      return false;
    };
    this.viewNote = null;
    if (!view) return fail("Figloo had no view of the user's to put back");
    if (user.interrupted()) return fail("the user used Figma meanwhile");
    if (this.doc.hidden) return fail("the tab was in the background");
    if (this.running) return fail("another Figloo operation was running");
    const source = new DomRowSource(this.doc);
    const canvas = source.canvasRect();
    if (!canvas) return fail("the canvas was not found");
    const center = { x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height / 2 };
    if (!source.canvasView()) return fail(`when putting it back, ${mirrorState(this, source)}`);
    this.running = true;
    try {
      const done = await restoreView(view, {
        read: () => source.canvasView(),
        center,
        wheel: (deltaX, deltaY, zoom) => source.wheel(deltaX, deltaY, zoom, center),
        next: async (before) => {
          const changed = () => {
            const now = source.canvasView();
            return now === null || now.x !== before.x || now.y !== before.y || now.zoom !== before.zoom;
          };
          await source.settle(changed, VIEW_UPDATE_TIMEOUT_MS);
          return source.canvasView();
        },
        stopped: () => user.interrupted() || this.doc.hidden,
      });
      if (!done) {
        const now = source.canvasView();
        fail(now ? `the view stayed at zoom ${round(now.zoom)}, origin ${Math.round(now.x)},${Math.round(now.y)}, short of zoom ${round(view.zoom)}, origin ${Math.round(view.x)},${Math.round(view.y)}` : `the view went out of reach while putting it back: ${mirrorState(this, source)}`);
      }
      return done;
    } finally {
      this.running = false;
    }
  }

  /**
   * Switches the right sidebar to the tab named `name`; false when the sidebar has no such tab. It
   * waits until the tab is selected or `shown` holds. `holds` names what the tab shows, for the errors.
   * Putting the user's tab back is up to keepingUi.
   */
  async showSidebarTab(name: string, holds: string, shown?: () => boolean): Promise<boolean> {
    if (!inspectionRoot(this.doc)) {
      const guest = this.doc.querySelector(UI_ANCHORS.guestSignIn.selector) !== null;
      throw new OpError("UI_NOT_READY", guest ? `Figma is not showing ${holds}; guest sessions have none, so sign in to Figma` : `Figloo cannot find Figma's right sidebar, which holds ${holds}; Figma may have changed its UI`);
    }
    return clickTab(this.doc, name, shown);
  }

  /** The inspection panel lives in the Properties tab of the right sidebar, which guests do not have. */
  async showPropertiesTab(): Promise<void> {
    await this.showSidebarTab("Properties", "the inspection panel");
  }

  /** The sidebar tab and tool the user had when the outermost span that changes them began. */
  private ui: { depth: number; before: UiState; expiresAt: number } | null = null;

  /**
   * Begins, or joins, a span after which the user's sidebar tab and tool are put back. The service
   * worker's lock begins one for all the steps of a tool call; a span whose lease ran out without
   * ending, such as when the service worker went away, gives way to the next.
   */
  beginUi(leaseMs = Number.POSITIVE_INFINITY): void {
    if (this.ui && this.ui.expiresAt < Date.now()) this.ui = null;
    if (!this.ui) {
      this.ui = { depth: 0, before: readUiState(this.doc), expiresAt: Date.now() + leaseMs };
      this.leftCommentMode = null;
    }
    this.ui.depth += 1;
  }

  /** Ends a span; the outermost one puts the tab and tool back and says which are back, the others return null. */
  async endUi(): Promise<{ tab: boolean; tool: boolean } | null> {
    const ui = this.ui;
    if (!ui) return null;
    ui.depth -= 1;
    if (ui.depth > 0) return null;
    this.ui = null;
    return restoreUiState(this.doc, ui.before).catch(() => ({ tab: false, tool: false }));
  }

  /**
   * Runs an operation that may change the sidebar tab or the tool, and puts them back once it ends,
   * Stop or not. With `leavesCommentMode`, it starts by leaving Comment mode, for operations that
   * select layers or move the view.
   */
  async keepingUi<T>(work: () => Promise<T>, leavesCommentMode = false): Promise<T> {
    this.beginUi();
    try {
      if (leavesCommentMode) this.leftCommentMode = (await leaveCommentMode(this.doc)) ?? this.leftCommentMode;
      return await work();
    } finally {
      await this.endUi();
    }
  }

  /** The Properties tab for operations that read the inspection panel, which editors do not get. */
  async showInspectionPanel(): Promise<void> {
    await this.showPropertiesTab();
    if (showsDesignPanel(this.doc)) throw new OpError("UI_NOT_READY", EDIT_ACCESS_MESSAGE);
  }

  /** What the user had selected before Figloo changes the selection. */
  async userSelection(tree: LayerTree): Promise<UserSelection> {
    const count = parseSelectedCount(this.doc.querySelector("input.focus-target")?.getAttribute("aria-label") ?? null);
    if (count === 0) return { kind: "none" };
    if (count !== null && count > 1) {
      const roots = count <= MAX_ANCHORS ? await tree.selectionRoots(count) : [];
      if (roots.length !== count) return { kind: "multiple" };
      for (const root of roots) await tree.climb(root);
      return { kind: "layers", ids: roots.map((root) => root.id) };
    }
    const root = await tree.selectionRoot();
    if (!root) return { kind: "none" };
    // Knowing its ancestors lets find() reveal it again after other selections collapse its branch.
    await tree.climb(root);
    return { kind: "layer", id: root.id };
  }

  /** Puts the user's selection back; several layers come back one by one, as Cmd-click adds them. */
  async restoreSelection(tree: LayerTree, source: DomRowSource, before: UserSelection): Promise<boolean> {
    const ids = before.kind === "layer" ? [before.id] : before.kind === "layers" ? before.ids : [];
    if (ids.length > 0) {
      let restored = true;
      for (const [index, id] of ids.entries()) {
        const row = await tree.find(id);
        restored = row !== null && (await source.select(row, index > 0)) && restored;
      }
      if (restored && [null, ids.length].includes(this.selectedCount())) return true;
    }
    source.pressKey("Escape", "Escape", 27);
    // Report the selection as cleared only once Figma shows that it is.
    const cleared = await source.settle(() => this.selectedCount() === 0);
    return before.kind === "none" && cleared;
  }

  selectedCount(): number | null {
    return parseSelectedCount(this.doc.querySelector("input.focus-target")?.getAttribute("aria-label") ?? null);
  }

  /** Waits until the inspection panel shows `row` rather than the previous selection, and says how it knew. */
  async waitForPanel(row: Row, previous: string, source: DomRowSource): Promise<PanelSwitch> {
    const name = normalized(row.name).slice(0, 16);
    const started = Date.now();
    let how: PanelSwitch = "named";
    const ready = await source.settle(() => {
      const named = name.length === 0 || normalized(inspectionHeader(this.doc) ?? "").includes(name);
      const changed = inspectionSignature(this.doc) !== previous;
      const elapsed = Date.now() - started;
      how = changed && named ? "named" : changed ? "unnamed" : "unchanged";
      // Some headers show something else, such as an image's file name; neighbours with the same name and properties do not change the panel.
      return (changed && (named || elapsed > 500)) || (named && elapsed > 400);
    });
    if (!ready) throw new OpError("UI_NOT_READY", `the inspection panel did not show layer ${row.id}`);
    return how;
  }

  pageResult(value: Page): Omit<NeighborsResult, "identity" | "uiOps" | "elapsedMs"> {
    return { nodes: value.rows.map((row) => this.toNode(row)), total: value.total, from: value.from, nextFrom: value.nextFrom, hasMore: value.hasMore, stopReason: value.stopReason };
  }

  async run<T>(
    work: (tree: LayerTree, source: DomRowSource) => Promise<T>,
    finish?: (tree: LayerTree, source: DomRowSource) => Promise<void>,
    limits: RunLimits = DEFAULT_LIMITS,
  ): Promise<{ value: T; uiOps: number; elapsedMs: number }> {
    if (this.running) throw new OpError("BUSY", "another Figloo operation is running in this tab");
    if (!layersPanel(this.doc)) throw new OpError("UI_NOT_READY", "the layers panel is not rendered; expand the Figma UI");
    this.running = true;
    const started = Date.now();
    const user = watchForUser(this.win, this.lock);
    let stopped = () => user.interrupted() || this.lock.stopRequested;
    const source = new DomRowSource(this.doc, limits.pause);
    const tree = new LayerTree(source, this.index, {
      deadline: started + limits.timeBudgetMs,
      maxUiOps: limits.maxUiOps,
      now: Date.now,
      interrupted: () => stopped(),
    });
    try {
      let value: T;
      try {
        value = await work(tree, source);
        // Rows read after the user stepped in may already describe a different state.
        if (user.interrupted()) throw new StopExploration("user_interrupted");
      } catch (error) {
        if (!user.interrupted()) {
          // A Stop on the overlay changed nothing in Figma, so everything is put back; only the user's own input stops that.
          stopped = user.interrupted;
          if (limits.pause && this.doc.hidden) {
            this.putBackLater(tree, source, finish, (watch) => (stopped = watch.interrupted));
            throw error instanceof StopExploration && error.cause === "time_budget" ? new OpError("BUDGET_EXCEEDED", BACKGROUND_TIMEOUT_MESSAGE) : translate(error);
          }
          await this.putBack(tree, source, finish);
          if (this.lock.stopRequested && !user.interrupted()) throw new OpError("USER_INTERRUPTED", STOPPED_MESSAGE);
        } else if (limits.collapseAfterInterrupt) {
          // The user's new selection and scroll position stay; only what this operation opened closes.
          const seen = user.inputs();
          stopped = () => user.inputs() > seen;
          await tree.restore().catch(() => undefined);
        }
        throw translate(error);
      }
      stopped = user.interrupted;
      if (limits.pause && this.doc.hidden) {
        // Figma ignores clicks in the background, so a read that ends there puts the panel back once the tab is on screen.
        this.putBackLater(tree, source, finish, (watch) => (stopped = watch.interrupted));
        return { value, uiOps: tree.uiOps + source.actions, elapsedMs: Date.now() - started };
      }
      await this.putBack(tree, source, finish);
      return { value, uiOps: tree.uiOps + source.actions, elapsedMs: Date.now() - started };
    } finally {
      user.dispose();
      this.running = false;
      if (this.index.size > INDEX_LIMIT) this.index.clear();
    }
  }

  /**
   * Puts the panel back once the tab is on screen again, since Figma ignores clicks in the background.
   * Gives up when the user uses Figma first, the page changes, or another operation is running then.
   * `watchWith` hands the new watch to the tree, so user input also stops the put-back itself.
   */
  putBackLater(
    tree: LayerTree,
    source: DomRowSource,
    finish: ((tree: LayerTree, source: DomRowSource) => Promise<void>) | undefined,
    watchWith: (watch: UserWatch) => void,
  ): void {
    const watch = watchForUser(this.win, this.lock);
    watchWith(watch);
    const page = JSON.stringify(this.identity());
    const onVisibility = () => {
      if (this.doc.hidden) return;
      this.doc.removeEventListener("visibilitychange", onVisibility);
      if (watch.interrupted() || this.running || JSON.stringify(this.identity()) !== page) {
        watch.dispose();
        return;
      }
      this.running = true;
      const release = this.lock.hold();
      void this.putBack(tree, source, finish).finally(() => {
        release();
        watch.dispose();
        this.running = false;
      });
    };
    this.doc.addEventListener("visibilitychange", onVisibility);
  }

  /** Best effort: once the user takes over, the panel is left as it is. */
  async putBack(tree: LayerTree, source: DomRowSource, finish?: (tree: LayerTree, source: DomRowSource) => Promise<void>): Promise<void> {
    try {
      await tree.restore();
      // A read that ran out of time or UI operations still finds the user's layers to select them again.
      if (finish) await tree.whileRestoring(() => finish(tree, source));
      source.restoreScroll();
    } catch {
      // Interrupted while restoring; the user's own actions win.
    }
  }

  toNode(row: Row): LayerNode {
    const entry = this.index.get(row.id);
    const insideInstance = row.level === 0 ? false : (entry?.insideInstance ?? null);
    const name = row.name.slice(0, MAX_NAME_LENGTH);
    return {
      ref: row.id,
      name,
      nameTruncated: name.length < row.name.length,
      type: row.type,
      depth: row.level,
      position: row.position,
      siblingCount: row.setSize,
      parentRef: row.level === 0 ? null : (entry?.parentRef ?? null),
      hasChildren: row.hasChildren,
      childCount: row.hasChildren ? (entry?.childCount ?? null) : 0,
      insideInstance,
      link: insideInstance === false ? this.linkFor(row.id) : null,
    };
  }

  linkFor(ref: string): string | null {
    if (!/^\d+:\d+$/.test(ref)) return null;
    const url = new URL(this.win.location.href);
    return `${url.origin}${url.pathname}?node-id=${ref.replace(":", "-")}`;
  }
}

const round = (zoom: number) => Math.round(zoom * 10_000) / 10_000;

/**
 * What the page shows about the view, for a note on why Figloo has none: whether the screen reader
 * mirror is there and places a layer, the zoom label, the tool, and how many layers are selected.
 */
export function mirrorState(core: ExplorerCore, source: DomRowSource): string {
  const mirror = core.doc.querySelector(UI_ANCHORS.mirror.selector);
  const state = `zoom label ${source.zoomLabel() ?? "none"}, tool ${pressedTool(core.doc) ?? "unknown"}, ${core.selectedCount() ?? "unknown"} selected`;
  const left =
    core.leftCommentMode === "stuck"
      ? ", as Figloo's click on Move did not leave Comment mode"
      : core.leftCommentMode === "no mirror"
        ? `, not even ${MIRROR_WAIT_MS / 1000} s after leaving Comment mode`
        : "";
  if (!mirror) return `there is no screen reader mirror${left} (${state})`;
  const view = source.canvasView();
  if (!view) return `the screen reader mirror places no layer: ${mirror.children.length} boxes, ${mirror.querySelectorAll("[data-nodeid]").length} layers (${state})`;
  return `the screen reader mirror shows zoom ${round(view.zoom)}, origin ${Math.round(view.x)},${Math.round(view.y)} (${state})`;
}
