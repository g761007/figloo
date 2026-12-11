import type { CanvasView, CaptureParams, ExplorePageParams, ExportParams, InspectParams, ListCommentsParams, ListNeighborsParams, ReadSubtreeParams, SurveyParams, VisualNeighborsParams } from "@figloo/protocol";
import { finishCapture, prepareCapture, putViewBackNow } from "./capture-ops.js";
import { listComments } from "./comments-ops.js";
import { ExplorerCore } from "./explorer-core.js";
import { finishExport, prepareExport } from "./export-ops.js";
import { inspectNodes, visualNeighbors } from "./inspect-ops.js";
import { explorePage, getAnchor, listNeighbors, listPages } from "./navigation-ops.js";
import { readSubtree } from "./snapshot-ops.js";
import { surveyFrames } from "./survey-ops.js";

export { OpError } from "./operation.js";

/**
 * Runs exploration requests inside one Figma page and remembers what it read about layers. Every
 * operation that clicks, scrolls, or presses keys in Figma runs with the page locked; the steps
 * that put things back run even after Stop. Reading the pages list changes nothing and stays open.
 * Operations that change the sidebar tab or the tool put them back when they end; for a tool call of
 * several steps, the service worker's lock spans them, and the tab and tool go back when it ends.
 */
export class Explorer extends ExplorerCore {
  getAnchor() {
    return this.locked(() => getAnchor(this));
  }

  listPages() {
    return listPages(this);
  }

  explorePage(params: ExplorePageParams) {
    return this.locked(() => explorePage(this, params));
  }

  listNeighbors(params: ListNeighborsParams) {
    return this.locked(() => listNeighbors(this, params));
  }

  inspectNodes(params: InspectParams) {
    return this.locked(() => this.keepingUi(() => inspectNodes(this, params), true));
  }

  visualNeighbors(params: VisualNeighborsParams) {
    return this.locked(() => this.keepingUi(() => visualNeighbors(this, params), true));
  }

  prepareCapture(params: CaptureParams) {
    return this.locked(() => this.keepingUi(() => prepareCapture(this, params), true));
  }

  finishCapture(token: string, keepView = false) {
    return this.holding(() => finishCapture(this, token, keepView));
  }

  putViewBackNow(view: CanvasView | null) {
    return this.holding(() => putViewBackNow(this, view));
  }

  /** Follows a capture that kept the view zoomed, so after Stop it still runs to put the view back. */
  readSubtree(params: ReadSubtreeParams) {
    return this.holding(() => this.keepingUi(() => readSubtree(this, params), true));
  }

  surveyFrames(params: SurveyParams) {
    return this.locked(() => this.keepingUi(() => surveyFrames(this, params), true));
  }

  /** Opens the Comments tab and puts back the tab, the tool, the view, and the selection, Stop or not. */
  listComments(params: ListCommentsParams) {
    return this.locked(() => listComments(this, params));
  }

  prepareExport(params: ExportParams) {
    return this.locked(() => this.keepingUi(() => prepareExport(this, params), true));
  }

  finishExport(token: string, expected: number, waitMs: number) {
    return this.holding(() => finishExport(this, token, expected, waitMs));
  }
}
