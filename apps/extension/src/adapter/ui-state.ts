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
/** How long the screen reader mirror gets to come back after leaving Comment mode; about 0.1 s on real Figma (2026-12-11). */
export const MIRROR_WAIT_MS = 2_000;
const MIRROR = '#hidden-input-activedescendant[role="main"]';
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

/**
 * Figma's toolbar holds hidden copies of its tool buttons, aria-hidden and invisible, for laying it
 * out, and the first copy comes before the buttons on screen (real Figma, 2026-12-11). The copies
 * show the same aria-pressed, but a click on one does nothing, so only the buttons on screen count.
 */
const shown = (el: Element) => el.closest('[aria-hidden="true"]') === null;

/** The Comment tool on screen. */
const commentTool = (doc: Document) => [...doc.querySelectorAll(COMMENT_TOOL)].find(shown) ?? null;

/** The tools on screen of the toolbar that holds the Comment tool. */
function tools(doc: Document): Element[] {
  const comment = commentTool(doc);
  const group = comment?.closest('[role="toolbar"]') ?? comment?.parentElement;
  return [...(group?.querySelectorAll("button[aria-pressed]") ?? [])].filter(shown);
}

export function pressedTool(doc: Document): string | null {
  const tool = tools(doc).find((el) => el.getAttribute("aria-pressed") === "true");
  return tool ? toolName(tool.getAttribute("aria-label") ?? "") : null;
}

export const commentMode = (doc: Document) => commentTool(doc)?.getAttribute("aria-pressed") === "true";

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
 * such operations press, would leave it anyway, and the tab with it. Figma removes the screen reader
 * mirror in Comment mode and brings it back with Move, so this waits for it, which reading the view
 * needs. Says "left" with the mirror back, "no mirror" when it did not come back in time, "stuck" when
 * Comment mode stayed on, and null when there was nothing to leave.
 */
export async function leaveCommentMode(doc: Document): Promise<"left" | "no mirror" | "stuck" | null> {
  if (!commentMode(doc)) return null;
  await clickTool(doc, "Move");
  if (commentMode(doc)) return "stuck";
  return (await until(() => doc.querySelector(MIRROR) !== null, MIRROR_WAIT_MS)) ? "left" : "no mirror";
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
