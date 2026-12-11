import { CaptureParamsSchema, CapturePlanSchema, ExportFinishSchema, ExportPlanSchema, MAX_SNAPSHOT_LAYERS, SNAPSHOT_TIME_BUDGET_MS, SURVEY_TIME_BUDGET_MS, SnapshotParamsSchema, SnapshotReadResultSchema, SurveyThumbnailsParamsSchema, TabOpResponseSchema, type CanvasView, type CapturePlan, type CaptureResult, type ExportPlan, type ImageAlignment, type PageIdentity, type Rect, type SurveyThumbnailsResult, type TabOpResponse } from "@figloo/protocol";
import { CAPTURE_MARGIN_PX, alignCapture, cropCapture, insideImage, intersect, inflate, placeInImage, trimToContent } from "../capture.js";
import { ContactSheets } from "../contact-sheet.js";
import { installExportCapture, removeExportCapture } from "../export-capture.js";
import { Timings } from "../timings.js";
import { server } from "./connection.js";

/** How long the page hook waits for Figma to hand over the exported files. */
const EXPORT_CAPTURE_WAIT_MS = 8_000;
/** How long a browser download may take before the export is reported as pending. */
const EXPORT_DOWNLOAD_WAIT_MS = 30_000;
/** A capture or an export locks Figma for seconds; the MCP server gives up on either after 20 s. */
const SHORT_LOCK_LEASE_MS = 30_000;
/** Added to a long call's time budget, so a lease only ends a hold this worker lost track of. */
const LOCK_LEASE_MARGIN_MS = 30_000;
const EXPORT_STOPPED_MESSAGE =
  "the user stopped Figloo with Stop or Esc on its overlay in Figma before the export arrived; the layer's export settings and the user's selection were put back";

/**
 * Keeps Figma locked across the steps of one tool call, so the user cannot step in between them;
 * each step also locks it while it runs in the tab. The lease unlocks the tab should this worker
 * stop before it calls the returned function.
 */
async function lockTab(tabId: number, leaseMs: number): Promise<() => Promise<void>> {
  const token = crypto.randomUUID();
  await sendToTab(tabId, "lock", { token, leaseMs });
  return async () => {
    await sendToTab(tabId, "unlock", { token });
  };
}

/**
 * Exports a layer. First choice: a short-lived hook in the page's main world receives the files
 * Figma produces, so nothing reaches the download folder. Fallback: when nothing was captured, the
 * browser's own download of the file is used and its path is reported.
 */
export async function exportTab(tabId: number, params: unknown): Promise<TabOpResponse> {
  const started = Date.now();
  const token = crypto.randomUUID();
  const downloads: number[] = [];
  const onCreated = (item: chrome.downloads.DownloadItem) => {
    const fromFigma = item.url.startsWith("blob:https://www.figma.com/") || item.url.startsWith("data:") || (item.referrer ?? "").startsWith("https://www.figma.com/");
    if (fromFigma && Date.parse(item.startTime) >= started - 1_000) downloads.push(item.id);
  };
  chrome.downloads.onCreated.addListener(onCreated);
  try {
    await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: installExportCapture, args: [token, EXPORT_CAPTURE_WAIT_MS + 20_000] });
    // Locked until the tab has its files and put the layer back; waiting for a browser download needs no Figma.
    const unlock = await lockTab(tabId, SHORT_LOCK_LEASE_MS);
    let plan: ExportPlan;
    let finished: TabOpResponse;
    try {
      const prepared = await sendToTab(tabId, "prepare_export", { ...(params as object), token });
      if (!prepared.ok) return prepared;
      plan = ExportPlanSchema.parse(prepared.result);
      finished = await sendToTab(tabId, "finish_export", { token, expected: plan.settings.length, waitMs: EXPORT_CAPTURE_WAIT_MS });
    } finally {
      await unlock();
    }
    if (!finished.ok) return finished;
    const { files, notes, userSelectionRestored, stopped } = ExportFinishSchema.parse(finished.result);
    if (stopped && files.length === 0) return { ok: false, error: { code: "USER_INTERRUPTED", message: EXPORT_STOPPED_MESSAGE } };
    // The MCP server opens any ZIP and keeps only plan.onlyFormat at the requested scale, so every file goes along as is.
    const base = { identity: plan.identity, onlyFormat: plan.onlyFormat, settings: plan.settings, usedExistingSettings: !plan.temporary, userSelectionRestored };
    if (files.length > 0) {
      return { ok: true, result: { ...base, source: "direct", files: files.map((f) => ({ ...f, downloadPath: null })), elapsedMs: Date.now() - started } };
    }
    for (let waited = 0; downloads.length === 0 && waited < 3_000; waited += 200) await delay(200);
    if (downloads.length === 0) {
      // What the page hook saw tells a layer Figma does not export apart from a file handed over another way.
      const seen = notes.length > 0 ? `Figma made ${notes.join("; ")}` : "Figma made no Blob and clicked no download link";
      return { ok: false, error: { code: "EXPORT_BLOCKED", message: `Figma produced no file that Figloo could receive, and the browser started no download; ${seen}` } };
    }
    const items = await Promise.all(downloads.map((id) => waitForDownload(id, EXPORT_DOWNLOAD_WAIT_MS)));
    if (items.some((item) => !item || item.state === "in_progress")) {
      return { ok: false, error: { code: "EXPORT_PENDING", message: "the browser is still waiting to save the export, possibly for a confirmation" } };
    }
    const saved = items.filter((item): item is chrome.downloads.DownloadItem => item?.state === "complete" && item.filename.length > 0);
    if (saved.length === 0) return { ok: false, error: { code: "EXPORT_BLOCKED", message: "the browser did not complete the export download" } };
    return {
      ok: true,
      result: {
        ...base,
        source: "download",
        files: saved.map((item) => ({ name: item.filename.split("/").pop() ?? item.filename, mimeType: item.mime, data: null, downloadPath: item.filename })),
        elapsedMs: Date.now() - started,
      },
    };
  } catch (error) {
    await sendToTab(tabId, "finish_export", { token, expected: 0, waitMs: 0 });
    return { ok: false, error: { code: "INTERNAL", message: `export failed: ${error instanceof Error ? error.message : String(error)}` } };
  } finally {
    chrome.downloads.onCreated.removeListener(onCreated);
    await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: removeExportCapture, args: [token] }).catch(() => undefined);
  }
}

async function waitForDownload(id: number, timeoutMs: number): Promise<chrome.downloads.DownloadItem | undefined> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const [item] = await chrome.downloads.search({ id });
    if (!item || item.state !== "in_progress" || Date.now() >= deadline) return item;
    await delay(200);
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function sendToTab(tabId: number, op: string, params: unknown): Promise<TabOpResponse> {
  try {
    return TabOpResponseSchema.parse(await chrome.tabs.sendMessage(tabId, { type: "figloo:op", op, params }));
  } catch {
    return { ok: false, error: { code: "UI_NOT_READY", message: "the Figloo content script is not running in this tab; reload the tab" } };
  }
}

/**
 * The tab moves its view to the target and clears the selection; the worker captures what is on
 * screen, crops it to the target, and the tab then puts the user's selection and view back.
 */
export async function captureTab(tabId: number, params: unknown): Promise<TabOpResponse> {
  const unlock = await lockTab(tabId, SHORT_LOCK_LEASE_MS);
  try {
    return (await takeCapture(tabId, params)).response;
  } finally {
    await unlock();
  }
}

/**
 * A capture, whether the user stepped in before their selection could be put back, and the whole
 * screenshot with the plan it was taken by, for a snapshot to check the crop against. With
 * `keepView`, the view stays where the capture took it, for a snapshot to read there.
 */
async function takeCapture(
  tabId: number,
  params: unknown,
  keepView = false,
): Promise<{ response: TabOpResponse; interrupted: boolean; dataUrl?: string; plan?: CapturePlan; timings?: Timings }> {
  const started = Date.now();
  const timings = new Timings();
  // Read the tab again: it may have changed while this request waited in the queue.
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const window = tab ? await chrome.windows.get(tab.windowId).catch(() => null) : null;
  if (!tab || !tab.active || !window || window.state === "minimized") {
    return { response: { ok: false, error: { code: "TAB_IN_BACKGROUND", message: "the Figma tab must be the visible tab of its window to capture it" } }, interrupted: false };
  }
  const prepared = await timings.time("capture.prepare", () => sendToTab(tabId, "prepare_capture", params));
  if (!prepared.ok) return { response: prepared, interrupted: false };
  const plan = CapturePlanSchema.parse(prepared.result);
  timings.merge(plan.timings);
  try {
    const dataUrl = await timings.time("capture.screen", () => chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" }));
    // A page capture leaves out the empty canvas around the page, which zooming to fit leaves on two sides.
    const wholePage = CaptureParamsSchema.safeParse(params).data?.ref === null;
    const { crop, ...image } = await timings.time("capture.crop", async () => cropCapture(dataUrl, wholePage ? await trimToContent(dataUrl, plan.crop, plan.viewport) : plan.crop, plan.viewport));
    const finished = await timings.time("capture.finish", () => sendToTab(tabId, "finish_capture", { token: plan.token, keepView }));
    const done = finished.ok ? (finished.result as { userSelectionRestored?: boolean; viewRestored?: boolean; viewNote?: string; interrupted?: boolean } | undefined) : undefined;
    const result: CaptureResult = {
      identity: plan.identity,
      image: { ...image, mimeType: "image/jpeg" },
      crop,
      cropSource: plan.cropSource,
      zoom: plan.zoom,
      userSelectionRestored: done?.userSelectionRestored === true,
      viewRestored: done?.viewRestored === true,
      ...(done?.viewRestored !== true && done?.viewNote ? { viewNote: done.viewNote } : {}),
      elapsedMs: Date.now() - started,
    };
    return { response: { ok: true, result }, interrupted: done?.interrupted === true, dataUrl, plan, timings };
  } catch (error) {
    await sendToTab(tabId, "finish_capture", { token: plan.token, keepView: false });
    return { response: { ok: false, error: { code: "INTERNAL", message: `capture failed: ${error instanceof Error ? error.message : String(error)}` } }, interrupted: false };
  }
}

/**
 * Kept back from a snapshot's time budget: when reading runs out of time, the tab still closes what
 * it opened and puts the selection back, which took about 5 s in Arc, and the reply has to arrive.
 */
const SNAPSHOT_CLEANUP_MS = 15_000;

/**
 * Captures the root zoomed to fit the screen, then has the tab read every layer below it without
 * moving the view, so each layer's place on screen can be found in the screenshot. The tab puts
 * the user's view back once it is done.
 */
export async function snapshotTab(tabId: number, params: unknown): Promise<TabOpResponse> {
  // Locked from the screenshot through the read, so the view cannot move in between.
  const unlock = await lockTab(tabId, SNAPSHOT_TIME_BUDGET_MS + LOCK_LEASE_MARGIN_MS);
  try {
    return await takeSnapshot(tabId, params);
  } finally {
    await unlock();
  }
}

async function takeSnapshot(tabId: number, params: unknown): Promise<TabOpResponse> {
  const started = Date.now();
  const { expect, ref, known, resume, timeBudgetMs: shorter } = SnapshotParamsSchema.parse(params);
  const shot = await takeCapture(tabId, { expect, ref, known }, true);
  if (!shot.response.ok) return shot.response;
  if (shot.interrupted) return { ok: false, error: { code: "USER_INTERRUPTED", message: "the user interacted with Figma during the screenshot" } };
  let { image, crop } = shot.response.result as CaptureResult;
  const timeBudgetMs = Math.round((shorter ?? SNAPSHOT_TIME_BUDGET_MS) - SNAPSHOT_CLEANUP_MS - (Date.now() - started));
  if (timeBudgetMs <= 0) return { ok: false, error: { code: "BUDGET_EXCEEDED", message: "the screenshot used up the snapshot's time budget" } };
  const view = shot.plan?.view ?? null;
  const reading = performance.now();
  const read = await sendToTab(tabId, "read_subtree", { expect, ref, known, ...(resume ? { resume } : {}), maxLayers: MAX_SNAPSHOT_LAYERS, timeBudgetMs, view });
  const readMs = performance.now() - reading;
  if (!read.ok) return read;
  const result = SnapshotReadResultSchema.parse(read.result);
  const elapsedMs = Date.now() - started;
  // A view the capture could not read at the start says more than the read's own note about it.
  if (!result.viewRestored && shot.plan?.view === null && shot.plan.viewNote) result.viewNote = shot.plan.viewNote;
  if (result.status === "too_large") return { ok: true, result: { ...result, elapsedMs } };
  const timings = shot.timings ?? new Timings();
  timings.add("read", readMs);
  timings.merge(result.timings);
  const aligning = performance.now();
  // The mirror can keep a stale place for the root, so the screenshot itself says where the root is.
  let root: Rect | null = result.rootOnScreen;
  let alignment: ImageAlignment = "unconfirmed";
  if (root && shot.dataUrl && shot.plan) {
    const aligned = await alignCapture(shot.dataUrl, root, shot.plan.viewport);
    ({ root, alignment } = aligned);
    // The capture cropped by where the mirror put the root then, which can be off; the root found in the screenshot now says where to crop.
    const outside = alignment !== "unconfirmed" && !insideImage(placeInImage(aligned.root, crop, image), image);
    const recrop = alignment === "corrected" || outside ? intersect(inflate(aligned.root, CAPTURE_MARGIN_PX), shot.plan.canvas) : null;
    if (recrop) {
      const { crop: shown, ...cropped } = await cropCapture(shot.dataUrl, recrop, shot.plan.viewport);
      image = { ...cropped, mimeType: "image/jpeg" };
      crop = shown;
    }
  }
  timings.add("align", performance.now() - aligning);
  const rootInImage = root ? placeInImage(root, crop, image) : null;
  // The read measures the root where the screenshot was taken; a root outside the image means the view moved in between.
  // A call that goes on with a snapshot keeps the first call's screenshot, so its own does not matter.
  const keepsImage = result.readFrom === 0;
  if (keepsImage && rootInImage && !insideImage(rootInImage, image)) {
    return { ok: false, error: { code: "UI_NOT_READY", message: "the screenshot does not show the whole root, so the view moved while it was taken; take the snapshot again" } };
  }
  return {
    ok: true,
    result: {
      ...result,
      image,
      crop,
      rootInImage,
      imageScale: result.zoom ? (image.width / crop.width) * result.zoom : null,
      alignment,
      elapsedMs,
      timings: timings.toJSON(),
    },
  };
}

/** Kept back from a thumbnail call's time: the last capture, encoding the sheet, and putting the view back. */
const THUMBNAILS_RESERVE_MS = 8_000;
/** A frame that cannot be captured is skipped with these; anything else stops the call. */
const SKIPPED_FRAME_CODES = new Set(["NODE_NOT_FOUND", "UI_NOT_READY"]);

/**
 * Captures frames one after another, as `capture` does, and lays them out on contact sheets, each
 * picture under its number. The view stays zoomed from one frame to the next and goes back to where
 * the user had it once at the end, with Figma locked throughout. Stops before the time runs out,
 * when the user presses Stop or uses Figma, or when the tab goes to the background; the frames it
 * did not get to are for the next call.
 */
export async function surveyThumbnailsTab(tabId: number, params: unknown): Promise<TabOpResponse> {
  const started = Date.now();
  const { expect, frames, known, timeBudgetMs } = SurveyThumbnailsParamsSchema.parse(params);
  const deadline = started + (timeBudgetMs ?? SURVEY_TIME_BUDGET_MS) - THUMBNAILS_RESERVE_MS;
  const sheets = new ContactSheets();
  const captured: number[] = [];
  const failed: SurveyThumbnailsResult["failed"] = [];
  let stoppedBy: SurveyThumbnailsResult["stoppedBy"] = null;
  let identity: PageIdentity | null = null;
  let userView: CanvasView | null | undefined;
  let userSelectionRestored = true;
  let firstFailure: TabOpResponse | null = null;
  /** The user used Figma, so their selection and view stay as they left them; Stop changes nothing in Figma. */
  let tookOver = false;
  let viewRestored = false;
  const unlock = await lockTab(tabId, (timeBudgetMs ?? SURVEY_TIME_BUDGET_MS) + LOCK_LEASE_MARGIN_MS);
  try {
    for (const frame of frames) {
      if (captured.length + failed.length > 0 && Date.now() > deadline) break;
      await sendToTab(tabId, "lock_progress", { progress: { phase: "capturing", done: captured.length + failed.length, total: frames.length } });
      const shot = await takeCapture(tabId, { expect, ref: frame.ref, ...(known ? { known } : {}) }, true);
      if (!shot.response.ok) {
        const error = shot.response.error ?? { code: "INTERNAL", message: "the capture failed" };
        if (SKIPPED_FRAME_CODES.has(error.code)) {
          firstFailure ??= shot.response;
          failed.push({ n: frame.n, code: error.code, message: error.message });
          continue;
        }
        // Nothing captured yet: the call fails as a capture would.
        if (identity === null) return shot.response;
        stoppedBy = { code: error.code, message: error.message };
        break;
      }
      const result = shot.response.result as CaptureResult;
      identity ??= result.identity;
      // The first capture found the view the user left; later ones only see the one before.
      if (userView === undefined) userView = shot.plan?.view ?? null;
      userSelectionRestored &&= result.userSelectionRestored;
      await sheets.add(frame.n, shot.dataUrl!, result.crop, shot.plan!.viewport);
      captured.push(frame.n);
      if (shot.interrupted) {
        tookOver = true;
        stoppedBy = { code: "USER_INTERRUPTED", message: "the user used Figma while the thumbnails were taken; their selection and view stay as they left them" };
        break;
      }
    }
    // Every frame failed; the call fails as the first capture did.
    if (identity === null) return firstFailure ?? { ok: false, error: { code: "INTERNAL", message: "no frame was captured" } };
    if (userView !== undefined && !tookOver) {
      const back = await sendToTab(tabId, "put_view_back", { view: userView });
      viewRestored = back.ok && (back.result as { viewRestored?: boolean } | undefined)?.viewRestored === true;
    }
  } finally {
    await unlock();
  }
  const result: SurveyThumbnailsResult = {
    identity,
    sheets: await sheets.finish(),
    captured,
    failed,
    stoppedBy,
    userSelectionRestored: userSelectionRestored && !tookOver,
    viewRestored,
    elapsedMs: Date.now() - started,
  };
  return { ok: true, result };
}
