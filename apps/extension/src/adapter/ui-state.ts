import { synthesizeClick } from "./dom-source.js";
import { inspectionRoot } from "./inspect.js";
import { sleep } from "./operation.js";

/**
 * The right sidebar's tab and the toolbar's tool, which Figloo changes and puts back. Figma ties the
 * two together in a view-only session (2026-12-10, M4): opening the Comments tab switches to the
 * Comment tool, and Esc in Comment mode goes back to Move and to the Properties tab, which is how
 * snapshot_layer used to leave a user who started in Comment mode.
 */
export interface UiState {
  /** The selected sidebar tab's text; null when none is selected or there is no sidebar. */
  tab: string | null;
  /** The pressed tool's name, such as "Move" or "Comment"; null without the toolbar. */
  tool: string | null;
}

/** The toolbar's Comment tool, labeled "Comment (N unread)" when there are unread comments or replies. */
const COMMENT_TOOL = 'button[aria-pressed][aria-label^="Comment"]';
const WAIT_MS = 1_500;
/** How long Figma gets to follow a tool change with its own tab change before Figloo clicks the tab. */
const FOLLOW_MS = 300;

/** A tool's name without what Figma adds in brackets, such as the unread count or a shortcut. */
const toolName = (label: string) => label.replace(/\s*\(.*\)\s*$/, "").trim();
const tabName = (el: Element) => el.textContent?.trim() ?? "";

export function sidebarTabs(doc: Document): Element[] {
  return [...(inspectionRoot(doc)?.querySelectorAll('[role="tab"]') ?? [])];
}

export function selectedTab(doc: Document): string | null {
  const tab = sidebarTabs(doc).find((el) => el.getAttribute("aria-selected") === "true");
  return tab ? tabName(tab) : null;
}

/** The tools of the toolbar that holds the Comment tool. */
function tools(doc: Document): Element[] {
  const comment = doc.querySelector(COMMENT_TOOL);
  const group = comment?.closest('[role="toolbar"]') ?? comment?.parentElement;
  return [...(group?.querySelectorAll("button[aria-pressed]") ?? [])];
}

export function pressedTool(doc: Document): string | null {
  const tool = tools(doc).find((el) => el.getAttribute("aria-pressed") === "true");
  return tool ? toolName(tool.getAttribute("aria-label") ?? "") : null;
}

export const commentMode = (doc: Document) => doc.querySelector(COMMENT_TOOL)?.getAttribute("aria-pressed") === "true";

export function readUiState(doc: Document): UiState {
  return { tab: selectedTab(doc), tool: pressedTool(doc) };
}

async function until(condition: () => boolean, ms = WAIT_MS): Promise<boolean> {
  for (let waited = 0; !condition() && waited < ms; waited += 50) await sleep(50);
  return condition();
}

/** Clicks the sidebar tab whose text includes `name`; false when there is none. Waits until it is selected or `shown` holds. */
export async function clickTab(doc: Document, name: string, shown?: () => boolean): Promise<boolean> {
  const tab = sidebarTabs(doc).find((el) => tabName(el).includes(name));
  if (!tab) return false;
  if (tab.getAttribute("aria-selected") === "true") return true;
  synthesizeClick(tab);
  // Figma may draw the tabs anew, so the tab is found again.
  await until(() => selectedTab(doc)?.includes(name) === true || shown?.() === true);
  return true;
}

async function clickTool(doc: Document, name: string): Promise<void> {
  const tool = tools(doc).find((el) => toolName(el.getAttribute("aria-label") ?? "") === name);
  if (!tool) return;
  synthesizeClick(tool);
  await until(() => pressedTool(doc) === name);
}

/**
 * Leaves Comment mode for Move before an operation that selects layers or moves the view: Esc, which
 * such operations press, would leave it anyway, and the tab with it. Clicks nothing when not in
 * Comment mode or without a Move tool.
 */
export async function leaveCommentMode(doc: Document): Promise<void> {
  if (commentMode(doc)) await clickTool(doc, "Move");
}

/**
 * Puts the tool and then the tab back as they were in `before`, and says which of them are back,
 * read from the page in the end rather than from what was clicked.
 */
export async function restoreUiState(doc: Document, before: UiState): Promise<{ tab: boolean; tool: boolean }> {
  if (before.tool !== null && pressedTool(doc) !== before.tool) await clickTool(doc, before.tool);
  if (before.tab !== null && selectedTab(doc) !== before.tab) {
    // A tool change can bring its own tab with it, such as Comment and the Comments tab.
    if (!(await until(() => selectedTab(doc) === before.tab, FOLLOW_MS))) {
      const tab = sidebarTabs(doc).find((el) => tabName(el) === before.tab);
      if (tab) {
        synthesizeClick(tab);
        await until(() => selectedTab(doc) === before.tab);
      }
    }
  }
  return { tab: before.tab === null || selectedTab(doc) === before.tab, tool: before.tool === null || pressedTool(doc) === before.tool };
}
