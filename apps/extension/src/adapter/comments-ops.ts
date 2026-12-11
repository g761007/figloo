import type { CommentThread, CommentsRestored, ListCommentsParams, ListCommentsResult } from "@figloo/protocol";
import { UI_ANCHORS } from "./anchors.js";
import { DomRowSource } from "./dom-source.js";
import type { ExplorerCore } from "./explorer-core.js";
import { BACKGROUND_MESSAGE, OP_MAX_UI_OPS, OpError, normalized, watchForUser, type UserSelection } from "./operation.js";
import { StopExploration } from "./tree.js";

/**
 * Reading Figma's Comments panel, as probed on 2026-12-10 (view access, English UI): the Comments tab
 * of the right sidebar shows `[aria-label="Comments panel"]`, whose rows are
 * `button[data-card-main-action][aria-label="Select comment by …"]` inside a card
 * `div.comments_row_presentation--cardRoot--<hash>`, absolutely placed in a tall container. A card
 * holds the texts "#n · page", the author, the relative time, the full text (cut short only on
 * screen), and below it a footer such as "N replies · N images" (seen on real Figma in M4, where a
 * thread's text took in those lines). Opening the tab switches the tool to Comment
 * mode; it neither moves the view nor marks threads read. Nothing here opens a thread, types in the
 * search field, or changes Sort/Filter or Settings.
 */
const COMMENTS_PANEL = UI_ANCHORS.commentsPanel.selector;
const COMMENT_ROW = UI_ANCHORS.commentRow.selector;
const CARD = '[class*="comments_row_presentation--cardRoot"]';
const LABEL_PREFIX = "Select comment by ";
const UNREAD_MARK = ", Unread comment thread";
const LABEL_REPLIES = /, (\d+) (?:reply|replies)$/;
const REPLIES = /(?:^|·\s*)(\d+) (?:reply|replies)(?:\s*·|$)/;
/** Elements of a card that hold its footer rather than its text, by the class Figma gives them. */
const FOOTER_CLASS = /--(footer|replies|replyCount|attachments?|summary)(--|\b)/i;
/** The footer's words, for a footer Figloo cannot tell by its class: "2 replies", "1 image", "3 replies · 2 images", or "·". */
const FOOTER_TEXT = /^(·|•|\d+ (?:repl(?:y|ies)|images?|attachments?|files?|videos?)(?:\s*·\s*\d+ (?:repl(?:y|ies)|images?|attachments?|files?|videos?))*)$/;
const HEADER = /^#(\d+)\s*·\s*([\s\S]+)$/;
const TOOLBAR_UNREAD = /^Comment \((\d+) unread\)$/;
/** "2 days ago", "just now", "5m", or a date such as "Nov 12" or "Nov 12, 2025". */
const TIME =
  /^(just now|now|yesterday|\d+\s*(s|m|h|d|w|mo|y|sec|secs|second|seconds|min|mins|minute|minutes|hour|hours|day|days|week|weeks|month|months|year|years)(\s+ago)?|(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? \d{1,2}(, \d{4})?)$/i;

const PANEL_WAIT_MS = 3_000;
const ROWS_WAIT_MS = 1_500;
const SCROLL_WAIT_MS = 1_000;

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
  // Text after the header in order, with line breaks where a block or a list item starts. A text
  // node of spaces alone, as between a word and a link, is a space within its block (M4 retest).
  const pieces: { text: string; block: Element | null; item: Element | null; spaceBefore: boolean }[] = [];
  let spaceIn: Element | null | undefined;
  const footers = [...card.querySelectorAll("*")].filter((el) => FOOTER_CLASS.test(el.getAttribute("class") ?? ""));
  const footerText = footers.map((el) => el.textContent ?? "").join(" · ");
  const walker = card.ownerDocument.createTreeWalker(card, 0x4 | 0x1);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (header.contains(node) || !(header.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
    if (footers.some((footer) => footer.contains(node))) continue;
    if (node.nodeType === 1) {
      if ((node as Element).tagName === "BR") {
        pieces.push({ text: "\n", block: null, item: null, spaceBefore: false });
        spaceIn = undefined;
      }
      continue;
    }
    const text = node.nodeValue ?? "";
    const block = node.parentElement?.closest("p, li, div, blockquote, pre, h1, h2, h3, h4") ?? null;
    if (!text.trim()) {
      spaceIn = block;
      continue;
    }
    const li = block?.closest("li") ?? null;
    pieces.push({ text, block, item: li && card.contains(li) ? li : null, spaceBefore: spaceIn !== undefined && spaceIn === block });
    spaceIn = undefined;
  }
  const author = pieces.shift()?.text.trim();
  const timeAt = pieces.findIndex((piece) => TIME.test(piece.text.trim()));
  if (!author || timeAt < 0) return null;
  const time = pieces[timeAt]!.text.trim();
  const body = pieces.slice(timeAt + 1);
  // A footer without a class Figloo knows is told by its words, at the end of the card only.
  const trailing: string[] = [];
  while (body.length > 0 && FOOTER_TEXT.test(body[body.length - 1]!.text.trim())) trailing.unshift(body.pop()!.text.trim());
  const repliesText = REPLIES.exec([footerText, ...trailing].join(" · "));
  let text = "";
  let block: Element | null | undefined;
  let item: Element | null = null;
  for (const piece of body) {
    if (piece.text === "\n") {
      text += "\n";
      block = undefined;
      continue;
    }
    if (block !== undefined && piece.block !== block && !text.endsWith("\n")) text += "\n";
    else if (piece.spaceBefore && piece.block === block && !/\s$/.test(text)) text += " ";
    if (piece.item && piece.item !== item) text += listMarker(piece.item, piece.text);
    item = piece.item;
    text += piece.text;
    block = piece.block;
  }
  const replies = LABEL_REPLIES.exec(label)?.[1] ?? repliesText?.[1] ?? "0";
  const lines = text.split("\n").map((line) => line.trim());
  // A footer drawn in the same block as the text ends up as its last lines.
  while (lines.length > 1 && FOOTER_TEXT.test(lines[lines.length - 1]!)) lines.pop();
  return {
    number: Number(number),
    page: normalized(page!),
    author,
    time,
    text: lines.join("\n").trim(),
    replies: Number(replies),
    unread: label.includes(UNREAD_MARK),
  };
}

/** "1. " for an item of a numbered list, from its place and the list's start; "• " otherwise; nothing when the item's text carries its own number. */
function listMarker(item: Element, text: string): string {
  const list = item.parentElement;
  if (list?.tagName !== "OL") return "• ";
  if (/^\s*\d+[.)]\s/.test(text)) return "";
  const start = Number(list.getAttribute("start") ?? "1");
  return `${(Number.isFinite(start) ? start : 1) + [...list.children].filter((el) => el.tagName === "LI").indexOf(item)}. `;
}

/** The N of the toolbar's "Comment (N unread)", for the whole file, unread replies included; null when the toolbar shows none. */
export function toolbarUnread(doc: Document): number | null {
  for (const el of doc.querySelectorAll("[aria-label]")) {
    const match = TOOLBAR_UNREAD.exec(el.getAttribute("aria-label") ?? "");
    if (match) return Number(match[1]);
  }
  return null;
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
        // The tab and the tool go back once the panel is read, before the selection does.
        core.beginUi();
        try {
          return await readComments(core, tree, source, params, identity.page);
        } finally {
          const back = await core.endUi();
          if (back) Object.assign(restored, back);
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

/** Opens the Comments tab, which Figma follows with Comment mode, and reads the panel. */
async function readComments(core: ExplorerCore, tree: { check(): void }, source: DomRowSource, params: ListCommentsParams, page: string | null): Promise<Pick<ListCommentsResult, "threads" | "leftOut" | "outOfScope" | "complete" | "unreadable">> {
  // On real Figma (M4) the Comments tab did not seem to stay marked selected; the panel showing is enough.
  if (!(await core.showSidebarTab("Comments", "the Comments panel", () => core.doc.querySelector(COMMENTS_PANEL) !== null))) {
    const guest = core.doc.querySelector(UI_ANCHORS.guestSignIn.selector) !== null;
    throw new OpError(
      "UI_NOT_READY",
      guest ? "Figma shows no Comments tab; guest sessions have none, so sign in to Figma to read comments" : `Figloo cannot find the Comments tab in Figma's right sidebar; Figma may have changed its UI. ${NOT_ENGLISH_MESSAGE} if it is not`,
    );
  }
  return readPanel(core, tree, source, params, page);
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
