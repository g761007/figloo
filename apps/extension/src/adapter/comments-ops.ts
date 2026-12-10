import type { CommentThread, CommentsRestored, ListCommentsParams, ListCommentsResult } from "@figloo/protocol";
import { UI_ANCHORS } from "./anchors.js";
import { DomRowSource, synthesizeClick } from "./dom-source.js";
import type { ExplorerCore } from "./explorer-core.js";
import { BACKGROUND_MESSAGE, OP_MAX_UI_OPS, OpError, normalized, sleep, watchForUser, type UserSelection } from "./operation.js";
import { StopExploration } from "./tree.js";

/**
 * Reading Figma's Comments panel, as probed on 2026-12-10 (view access, English UI): the Comments tab
 * of the right sidebar shows `[aria-label="Comments panel"]`, whose rows are
 * `button[data-card-main-action][aria-label="Select comment by …"]` inside a card
 * `div.comments_row_presentation--cardRoot--<hash>`, absolutely placed in a tall container. A card
 * holds the texts "#n · page", the author, the relative time, the full text (cut short only on
 * screen), and "N reply|replies" when there are replies. Opening the tab switches the tool to Comment
 * mode; it neither moves the view nor marks threads read. Nothing here opens a thread, types in the
 * search field, or changes Sort/Filter or Settings.
 */
const COMMENTS_PANEL = UI_ANCHORS.commentsPanel.selector;
const COMMENT_ROW = UI_ANCHORS.commentRow.selector;
const CARD = '[class*="comments_row_presentation--cardRoot"]';
/** The toolbar's Comment tool, labeled "Comment (N unread)" when there are unread threads. */
const COMMENT_TOOL = 'button[aria-pressed][aria-label^="Comment"]';
const LABEL_PREFIX = "Select comment by ";
const UNREAD_MARK = ", Unread comment thread";
const LABEL_REPLIES = /, (\d+) (?:reply|replies)$/;
const REPLIES = /^(\d+) (?:reply|replies)$/;
const HEADER = /^#(\d+)\s*·\s*([\s\S]+)$/;
const TOOLBAR_UNREAD = /^Comment \((\d+) unread\)$/;
/** "2 days ago", "just now", "5m", or a date such as "Nov 12" or "Nov 12, 2025". */
const TIME =
  /^(just now|now|yesterday|\d+\s*(s|m|h|d|w|mo|y|sec|secs|second|seconds|min|mins|minute|minutes|hour|hours|day|days|week|weeks|month|months|year|years)(\s+ago)?|(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? \d{1,2}(, \d{4})?)$/i;

const PANEL_WAIT_MS = 3_000;
const ROWS_WAIT_MS = 1_500;
const SCROLL_WAIT_MS = 1_000;
const TOOL_WAIT_MS = 1_000;

const NOT_ENGLISH_MESSAGE = "Figloo reads the Comments panel by Figma's English labels; switch Figma's language to English";

/** The thread one card shows, or null when the card does not look as Figloo expects. */
export function readCommentCard(row: Element): CommentThread | null {
  const label = row.getAttribute("aria-label") ?? "";
  if (!label.startsWith(LABEL_PREFIX)) return null;
  const card = row.closest(CARD) ?? row.parentElement;
  if (!card) return null;
  const header = [...card.querySelectorAll("*")].find((el) => HEADER.test(el.textContent?.trim() ?? "") && ![...el.children].some((child) => HEADER.test(child.textContent?.trim() ?? "")));
  if (!header) return null;
  const [, number, page] = HEADER.exec(header.textContent!.trim())!;
  // Text after the header in order, with line breaks where a block or a list item starts.
  const pieces: { text: string; block: Element | null; item: boolean }[] = [];
  const walker = card.ownerDocument.createTreeWalker(card, 0x4 | 0x1);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (header.contains(node) || !(header.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
    if (node.nodeType === 1) {
      if ((node as Element).tagName === "BR") pieces.push({ text: "\n", block: null, item: false });
      continue;
    }
    const text = node.nodeValue ?? "";
    if (!text.trim()) continue;
    const block = node.parentElement?.closest("p, li, div, blockquote, pre, h1, h2, h3, h4") ?? null;
    const li = block?.closest("li");
    pieces.push({ text, block, item: li !== null && li !== undefined && card.contains(li) });
  }
  const author = pieces.shift()?.text.trim();
  const timeAt = pieces.findIndex((piece) => TIME.test(piece.text.trim()));
  if (!author || timeAt < 0) return null;
  const time = pieces[timeAt]!.text.trim();
  const body = pieces.slice(timeAt + 1);
  const last = body[body.length - 1];
  const repliesText = last && REPLIES.exec(last.text.trim());
  if (repliesText) body.pop();
  let text = "";
  let block: Element | null | undefined;
  for (const piece of body) {
    if (piece.text === "\n") {
      text += "\n";
      block = undefined;
      continue;
    }
    if (block !== undefined && piece.block !== block && !text.endsWith("\n")) text += "\n";
    if (piece.item && piece.block !== block) text += "• ";
    text += piece.text;
    block = piece.block;
  }
  const replies = LABEL_REPLIES.exec(label)?.[1] ?? repliesText?.[1] ?? "0";
  return {
    number: Number(number),
    page: normalized(page!),
    author,
    time,
    text: text.split("\n").map((line) => line.trim()).join("\n").trim(),
    replies: Number(replies),
    unread: label.includes(UNREAD_MARK),
  };
}

/** The N of the toolbar's "Comment (N unread)", for the whole file; null when the toolbar shows none. */
export function toolbarUnread(doc: Document): number | null {
  for (const el of doc.querySelectorAll("[aria-label]")) {
    const match = TOOLBAR_UNREAD.exec(el.getAttribute("aria-label") ?? "");
    if (match) return Number(match[1]);
  }
  return null;
}

/** The pressed tool in the toolbar that holds the Comment tool, by label and place; null without that toolbar. */
function pressedTool(doc: Document): { label: string; index: number } | null {
  const comment = doc.querySelector(COMMENT_TOOL);
  const group = comment?.closest('[role="toolbar"]') ?? comment?.parentElement;
  if (!group) return null;
  const tools = [...group.querySelectorAll("button[aria-pressed]")];
  const index = tools.findIndex((tool) => tool.getAttribute("aria-pressed") === "true");
  return index < 0 ? null : { label: tools[index]!.getAttribute("aria-label") ?? "", index };
}

const commentMode = (doc: Document) => doc.querySelector(COMMENT_TOOL)?.getAttribute("aria-pressed") === "true";
const isComment = (label: string) => label.startsWith("Comment");

/** Leaves Comment mode for the tool the user had, by clicking it, unless Figma did so itself or the user picked another. */
async function restoreTool(doc: Document, before: { label: string; index: number } | null): Promise<boolean> {
  if (!before || isComment(before.label)) return true;
  for (let waited = 0; commentMode(doc) && waited < TOOL_WAIT_MS; waited += 50) await sleep(50);
  if (!commentMode(doc)) return true;
  const comment = doc.querySelector(COMMENT_TOOL);
  const group = comment?.closest('[role="toolbar"]') ?? comment?.parentElement;
  const tools = [...(group?.querySelectorAll("button[aria-pressed]") ?? [])];
  const tool = tools.find((el) => el.getAttribute("aria-label") === before.label) ?? tools[before.index];
  if (!tool || isComment(tool.getAttribute("aria-label") ?? "")) return false;
  synthesizeClick(tool);
  for (let waited = 0; commentMode(doc) && waited < TOOL_WAIT_MS; waited += 50) await sleep(50);
  return !commentMode(doc);
}

/** The element of the panel that scrolls, when its rows do not all fit. */
function scrollerOf(panel: Element): HTMLElement | null {
  const view = panel.ownerDocument.defaultView;
  for (const el of [panel, ...panel.querySelectorAll("*")]) {
    if (!(el instanceof HTMLElement) || el.scrollHeight <= el.clientHeight + 1) continue;
    if (/(auto|scroll)/.test(view?.getComputedStyle(el).overflowY ?? "")) return el;
  }
  return null;
}

const atBottom = (scroller: HTMLElement) => scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;

/**
 * Lists the threads of Figma's Comments panel. Opens the Comments tab when it is not open, reads the
 * rows, scrolling a panel whose rows do not all show at once, and puts back the sidebar tab and the
 * tool in the end, Stop or not; the view and the selection go back when they changed.
 */
export async function listComments(core: ExplorerCore, params: ListCommentsParams): Promise<ListCommentsResult> {
  const identity = core.identity();
  if (params.scope === "page" && identity.page === null) {
    throw new OpError("UI_NOT_READY", "Figloo cannot tell which page Figma shows, so it cannot pick its comments; list them with scope file");
  }
  if (core.doc.hidden) throw new OpError("TAB_IN_BACKGROUND", BACKGROUND_MESSAGE);
  const viewBefore = new DomRowSource(core.doc).canvasView();
  const unreadBefore = toolbarUnread(core.doc);
  const countBefore = core.selectedCount();
  const restored: CommentsRestored = { tab: true, tool: true, view: true, selection: true };
  let before: UserSelection = { kind: "none" };
  const user = watchForUser(core.win, core.lock);
  try {
    const { value, uiOps, elapsedMs } = await core.run(
      async (tree, source) => {
        if (countBefore !== 0) before = await core.userSelection(tree);
        const toolBefore = pressedTool(core.doc);
        const back = await core.showSidebarTab("Comments", "the Comments panel");
        if (!back) {
          const guest = core.doc.querySelector(UI_ANCHORS.guestSignIn.selector) !== null;
          throw new OpError(
            "UI_NOT_READY",
            guest ? "Figma shows no Comments tab; guest sessions have none, so sign in to Figma to read comments" : `Figloo cannot find the Comments tab in Figma's right sidebar; Figma may have changed its UI. ${NOT_ENGLISH_MESSAGE} if it is not`,
          );
        }
        try {
          return await readPanel(core, tree, source, params, identity.page);
        } finally {
          restored.tab = await back().catch(() => false);
          restored.tool = await restoreTool(core.doc, toolBefore).catch(() => false);
        }
      },
      async (tree, source) => {
        if (core.selectedCount() !== countBefore) restored.selection = await core.restoreSelection(tree, source, before);
      },
    );
    return { identity, ...value, resolvedIncluded: "unknown", toolbarUnread: unreadBefore, restored, uiOps, elapsedMs };
  } finally {
    const now = new DomRowSource(core.doc).canvasView();
    if (viewBefore && now && (now.x !== viewBefore.x || now.y !== viewBefore.y || now.zoom !== viewBefore.zoom)) restored.view = await core.putViewBack(viewBefore, user);
    user.dispose();
  }
}

async function readPanel(
  core: ExplorerCore,
  tree: { check(): void },
  source: DomRowSource,
  params: ListCommentsParams,
  page: string | null,
): Promise<Pick<ListCommentsResult, "threads" | "leftOut" | "outOfScope" | "complete" | "unreadable">> {
  const doc = core.doc;
  if (!(await source.settle(() => doc.querySelector(COMMENTS_PANEL) !== null, PANEL_WAIT_MS))) {
    throw new OpError("UI_NOT_READY", "the Comments tab did not show the Comments panel in time; Figma may have changed its UI");
  }
  const panel = () => doc.querySelector(COMMENTS_PANEL);
  const rows = () => [...(panel()?.querySelectorAll(COMMENT_ROW) ?? [])];
  await source.settle(() => rows().length > 0, ROWS_WAIT_MS);
  const threads = new Map<number, CommentThread>();
  const unreadable = new Set<string>();
  let rowsSeen = 0;
  const wanted = page === null ? null : normalized(page);
  const inScope = () => [...threads.values()].filter((thread) => params.scope === "file" || thread.page === wanted).length;
  const read = (): number => {
    const size = threads.size + unreadable.size;
    for (const row of rows()) {
      const thread = readCommentCard(row);
      // Rows drawn again after a scroll are the same rows, so they count once.
      if (!thread) unreadable.add(row.getAttribute("aria-label") ?? "");
      else if (!threads.has(thread.number)) threads.set(thread.number, thread);
      rowsSeen += 1;
    }
    return threads.size + unreadable.size - size;
  };
  read();
  let complete = true;
  const scroller = panel() ? scrollerOf(panel()!) : null;
  if (scroller) {
    const start = scroller.scrollTop;
    try {
      while (!atBottom(scroller)) {
        // Enough threads to tell that limit cuts some; the rest of the panel is not read.
        if (inScope() > params.limit || source.actions >= OP_MAX_UI_OPS) {
          complete = false;
          break;
        }
        try {
          tree.check();
        } catch (error) {
          if (error instanceof StopExploration && error.cause !== "user_interrupted") {
            complete = false;
            break;
          }
          throw error;
        }
        source.actions += 1;
        scroller.scrollTop = Math.min(scroller.scrollTop + Math.max(1, Math.floor(scroller.clientHeight * 0.8)), scroller.scrollHeight - scroller.clientHeight);
        const known = new Set(threads.keys());
        await source.settle(() => rows().some((row) => {
          const thread = readCommentCard(row);
          return thread !== null && !known.has(thread.number);
        }), SCROLL_WAIT_MS);
        read();
      }
    } finally {
      scroller.scrollTop = start;
    }
  }
  if (rowsSeen > 0 && threads.size === 0) {
    throw new OpError("UI_NOT_READY", `Figloo could not read any of the ${unreadable.size} threads the Comments panel shows. ${NOT_ENGLISH_MESSAGE}; otherwise Figma may have changed the panel`);
  }
  const all = [...threads.values()];
  const matching = params.scope === "file" ? all : all.filter((thread) => thread.page === wanted);
  const names = new Map<string, string>();
  const shown = matching.slice(0, params.limit).map((thread) => {
    if (params.authors) return thread;
    if (!names.has(thread.author)) names.set(thread.author, `Author ${names.size + 1}`);
    return { ...thread, author: names.get(thread.author)! };
  });
  return { threads: shown, leftOut: matching.length - shown.length, outOfScope: all.length - matching.length, complete, unreadable: unreadable.size };
}
