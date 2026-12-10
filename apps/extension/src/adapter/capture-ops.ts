import type { CanvasView, CaptureParams, CapturePlan, Rect } from "@figloo/protocol";
import { CAPTURE_MARGIN_PX, inflate, intersect } from "../capture.js";
import { Timings } from "../timings.js";
import { DomRowSource } from "./dom-source.js";
import { VIEW_UPDATE_TIMEOUT_MS, mirrorState, type ExplorerCore } from "./explorer-core.js";
import { inspectionRoot, inspectionSignature, layerSize } from "./inspect.js";
import { BACKGROUND_MESSAGE, OpError, parseZoom, sleep, watchForUser, type UserSelection, type UserWatch } from "./operation.js";
import { learnParents } from "./tree.js";

/** A capture the worker never finished restores the user's selection and view on its own after this long. */
const PENDING_CAPTURE_TIMEOUT_MS = 10_000;
/** Wider margin when the crop is estimated from the layer's size instead of measured. */
const CAPTURE_FALLBACK_MARGIN_PX = 48;
const ZOOM_ANIMATION_MS = 500;
const TOAST_TIMEOUT_MS = 4_000;
/**
 * What Figma draws over the canvas and a screenshot should leave out: its toasts, such as "Zoom to
 * selection" after Shift+2, which stay about three seconds (2026-10-12); other people's cursors with
 * their names; the toolbar at the bottom with the view-only banner above it; and comment pins
 * (2026-11-24). Other people's selection boxes are drawn in the canvas itself and stay.
 *
 * Since 2026-12-10 Figma draws comment pins in the open shadow root of `<clustered-pins>`, which a
 * document stylesheet cannot reach, and leaves the older container empty. The shadow root's own CSS
 * sets the pin's avatar `visibility: visible`, which overrides a hidden host, so the host gets
 * `opacity: 0` instead: opacity applies to everything drawn inside it and no descendant can undo it.
 * The older container stays in the list in case Figma still uses it somewhere. Not `display: none`,
 * which could make Figma lay the pins out again and move them after the capture.
 */
const HIDE_OVERLAYS_CSS = [
  '[data-testid="visual-bell-root"]',
  '[data-testid^="multiplayer-cursor-"]',
  '[data-testid="positioned-design-toolbelt"]',
  '[class*="comments_view--outerAnchorContainer"]',
].join(", ") + " { visibility: hidden !important; } clustered-pins { opacity: 0 !important; }";

export interface PendingCapture {
  token: string;
  before: UserSelection;
  /** The user's view before the capture moved it. */
  view: CanvasView | null;
  /** Why view is null. */
  viewNote: string | undefined;
  user: UserWatch;
  timer: ReturnType<typeof setTimeout>;
  /** Shows what hideOverlays hid. */
  showOverlays: () => void;
}

/**
 * Hides what Figma draws over the canvas until the returned function runs, so a capture need not
 * wait for toasts to go and shows neither other people's cursors nor Figma's toolbar.
 */
export function hideOverlays(doc: Document): () => void {
  const style = doc.createElement("style");
  style.textContent = HIDE_OVERLAYS_CSS;
  (doc.head ?? doc.documentElement).append(style);
  return () => style.remove();
}

/** Whether a toast with text is on screen; a hidden one does not show in the screenshot. */
export function toastShowing(doc: Document): boolean {
  const message = doc.querySelector('[data-testid="visual-bell-message"]');
  if (!message?.textContent?.trim()) return false;
  const root = message.closest('[data-testid="visual-bell-root"]');
  return !root || doc.defaultView?.getComputedStyle(root).visibility !== "hidden";
}

/**
 * Moves the view so the worker can capture it: zooms to the layer (or fits the page), then clears
 * the selection so no outline shows. The user's selection comes back in finishCapture.
 */
export async function prepareCapture(core: ExplorerCore, params: CaptureParams): Promise<CapturePlan> {
  const identity = core.checkExpected(params.expect);
  learnParents(core.index, params.known ?? []);
  if (core.doc.hidden) throw new OpError("TAB_IN_BACKGROUND", BACKGROUND_MESSAGE);
  if (core.pendingCapture) await finishCapture(core, core.pendingCapture.token);
  let before: UserSelection = { kind: "none" };
  let view: CanvasView | null = null;
  let viewNote: string | undefined;
  let prepared = false;
  const timings = new Timings();
  const showOverlays = hideOverlays(core.doc);
  const { value } = await core.run(
    async (tree, source) => {
      const selecting = performance.now();
      before = await core.userSelection(tree);
      const canvas = source.canvasRect();
      if (!canvas) throw new OpError("UI_NOT_READY", "the Figma canvas is not visible");
      let crop: Rect = canvas;
      let cropSource: "layer" | "canvas" = "canvas";
      const zoomBefore = source.zoomLabel();
      view = await userView(source);
      // Comment mode lost the view in the M4 retest (2026-12-10); the note says what the page showed.
      if (!view) viewNote = `at the start, ${mirrorState(core, source)}`;
      if (params.ref !== null) {
        const row = await tree.find(params.ref);
        if (!row) throw new OpError("NODE_NOT_FOUND", `layer ${params.ref} is no longer in the layers panel`);
        const previous = inspectionSignature(core.doc);
        if (!(await source.select(row))) throw new OpError("UI_NOT_READY", `Figma did not select layer ${params.ref}; guest sessions cannot select layers`);
        // The panel's size tells how large the layer should look once zoomed, which checks the bounds below.
        const size = inspectionRoot(core.doc) ? await core.waitForPanel(row, previous, source).then(() => layerSize(core.doc)).catch(() => null) : null;
        timings.add("capture.select", performance.now() - selecting);
        const zooming = performance.now();
        // The mirror keeps the layer's old place until the zoom ends, about 0.5 s later, and then moves it in one
        // step (Arc on 2026-10-01). A zoom close to the old one, or a pan alone, keeps about the expected size,
        // so only a move shows that the place is new. When the layer is in place already, nothing moves.
        const shownBefore = source.mirrorRect(params.ref);
        source.pressKey("@", "Digit2", 50, true); // Shift+2: zoom to selection
        await source.settle(() => (shownBefore ? moved(source.mirrorRect(params.ref!), shownBefore) : source.zoomLabel() !== zoomBefore));
        const zoom = parseZoom(source.zoomLabel());
        const expected = size && zoom ? { width: size.width * zoom, height: size.height * zoom } : null;
        // Figma animates the zoom and updates the mirror as it goes, so wait for the bounds to settle.
        let bounds = await stableRect(() => source.mirrorRect(params.ref!), expected);
        // After the zoom the mirror can keep a layer away from where it is drawn until the selection changes
        // (141 px for one frame of the canary file, 2026-10-12); selected anew, the layer is placed where it shows.
        if (bounds) {
          source.pressKey("Escape", "Escape", 27);
          await source.settle(() => core.selectedCount() === 0);
          if (await source.select(row)) {
            await source.settle(() => source.mirrorRect(params.ref!) !== null);
            bounds = source.mirrorRect(params.ref!) ?? bounds;
          }
        }
        const fitted = bounds ? intersect(inflate(bounds, CAPTURE_MARGIN_PX), canvas) : expected ? intersect(centered(canvas, expected, CAPTURE_FALLBACK_MARGIN_PX), canvas) : null;
        if (fitted) {
          crop = fitted;
          cropSource = "layer";
        }
        timings.add("capture.zoom", performance.now() - zooming);
      } else {
        source.pressKey("!", "Digit1", 49, true); // Shift+1: zoom to fit
        await source.settle(() => source.zoomLabel() !== zoomBefore);
        await sleep(ZOOM_ANIMATION_MS);
      }
      const toast = performance.now();
      source.pressKey("Escape", "Escape", 27);
      await sleep(200);
      // Toasts are hidden until the capture is finished; should Figma show one some other way, keep it out of the image.
      await source.settle(() => !toastShowing(core.doc), TOAST_TIMEOUT_MS);
      timings.add("capture.toast", performance.now() - toast);
      prepared = true;
      return { crop, cropSource, canvas, zoom: source.zoomLabel(), view, ...(viewNote ? { viewNote } : {}) };
    },
    // Stopped part way: the user's selection comes back here, and their view below.
    async (tree, source) => {
      if (!prepared && core.lock.stopRequested) await core.restoreSelection(tree, source, before);
    },
  ).catch(async (error: unknown) => {
    showOverlays();
    if (core.lock.stopRequested) await putViewBackNow(core, view);
    throw error;
  });
  // The service worker takes the screenshot as soon as this returns, so the overlay leaves the picture first.
  await core.lock.conceal();
  const token = crypto.randomUUID();
  const pending: PendingCapture = {
    token,
    before,
    view: value.view,
    viewNote: value.viewNote,
    user: watchForUser(core.win, core.lock),
    timer: setTimeout(() => void core.holding(() => finishCapture(core, token)), PENDING_CAPTURE_TIMEOUT_MS),
    showOverlays,
  };
  core.pendingCapture = pending;
  return { identity, token, ...value, viewport: { width: core.win.innerWidth, height: core.win.innerHeight }, timings: timings.toJSON() };
}

/**
 * Puts the user's selection back, and their view unless `keepView`: a snapshot reads at the
 * capture's view and puts the view back once it is done.
 */
export async function finishCapture(core: ExplorerCore, token: string, keepView = false): Promise<{ userSelectionRestored: boolean; viewRestored: boolean; viewNote?: string; interrupted: boolean }> {
  const pending = core.pendingCapture;
  if (!pending || pending.token !== token) return { userSelectionRestored: false, viewRestored: false, interrupted: false };
  core.pendingCapture = null;
  clearTimeout(pending.timer);
  // The screenshot is taken by now.
  pending.showOverlays();
  core.lock.reveal();
  try {
    // If the user clicked or typed while the capture ran, their new selection and view win.
    if (pending.user.interrupted()) return { userSelectionRestored: false, viewRestored: false, interrupted: true };
    let restored = false;
    await core.run(
      async () => undefined,
      async (tree, source) => {
        restored = await core.restoreSelection(tree, source, pending.before);
      },
    );
    const viewRestored = keepView ? false : await core.putViewBack(pending.view, pending.user);
    const viewNote = keepView || viewRestored ? undefined : (pending.viewNote ?? core.viewNote ?? undefined);
    return { userSelectionRestored: restored, viewRestored, ...(viewNote ? { viewNote } : {}), interrupted: false };
  } finally {
    pending.user.dispose();
  }
}

/** Puts the user's view back after captures that kept the view zoomed, unless the user used Figma since. */
export async function putViewBackNow(core: ExplorerCore, view: CanvasView | null): Promise<{ viewRestored: boolean; viewNote?: string }> {
  const user = watchForUser(core.win, core.lock);
  try {
    const viewRestored = await core.putViewBack(view, user);
    return { viewRestored, ...(!viewRestored && core.viewNote ? { viewNote: core.viewNote } : {}) };
  } finally {
    user.dispose();
  }
}

/**
 * The user's view, once the mirror has caught up with it: the zoom label follows a zoom at once and
 * the mirror about 0.5 s later. Null without the mirror, or when it does not catch up in time.
 */
async function userView(source: DomRowSource): Promise<CanvasView | null> {
  if (!source.canvasView()) return null;
  const caughtUp = () => {
    const view = source.canvasView();
    const shown = parseZoom(source.zoomLabel());
    // The label rounds the zoom to the whole percent.
    return view !== null && (shown === null || Math.abs(view.zoom - shown) <= 0.005 + 1e-9);
  };
  return (await source.settle(caughtUp, VIEW_UPDATE_TIMEOUT_MS)) ? source.canvasView() : null;
}

/** Samples a rectangle until two reads agree and, when known, it has the expected size. */
async function stableRect(read: () => Rect | null, expected: { width: number; height: number } | null): Promise<Rect | null> {
  const deadline = Date.now() + 2_500;
  let last: Rect | null = null;
  let misses = 0;
  while (Date.now() < deadline) {
    await sleep(100);
    const rect = read();
    if (!rect) {
      // No screen reader mirror: the setting is off, so there are no bounds to wait for.
      if (++misses >= 3) return null;
      continue;
    }
    const steady = last !== null && Math.abs(rect.x - last.x) < 1 && Math.abs(rect.y - last.y) < 1 && Math.abs(rect.width - last.width) < 1;
    const sized = !expected || (Math.abs(rect.width - expected.width) / expected.width < 0.1 && Math.abs(rect.height - expected.height) / expected.height < 0.1);
    if (steady && sized) return rect;
    last = rect;
  }
  return null;
}

function moved(rect: Rect | null, from: Rect): boolean {
  return rect !== null && (Math.abs(rect.x - from.x) > 0.5 || Math.abs(rect.y - from.y) > 0.5 || Math.abs(rect.width - from.width) > 0.5);
}

/** Zoom to selection centers the layer, so its size alone places it roughly in the canvas. */
function centered(canvas: Rect, size: { width: number; height: number }, margin: number): Rect {
  return {
    x: canvas.x + (canvas.width - size.width) / 2 - margin,
    y: canvas.y + (canvas.height - size.height) / 2 - margin,
    width: size.width + 2 * margin,
    height: size.height + 2 * margin,
  };
}
