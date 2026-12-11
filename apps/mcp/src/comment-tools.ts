import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  CommentScopeSchema,
  DEFAULT_COMMENT_LIMIT,
  ListCommentsOutputSchema,
  ListCommentsResultSchema,
  MAX_COMMENT_LIMIT,
  type CommentThread,
  type ListCommentsOutput,
  type ListCommentsResult,
} from "@figloo/protocol";
import type { Bridge } from "./bridge.js";
import type { ToolErrorResult } from "./export-asset.js";

/** The tab gets 15 s for UI work; the rest covers messaging. */
const OP_TIMEOUT_MS = 20_000;
/** Longest text of one thread in a result; a longer one is cut, so one comment cannot crowd out the others. */
export const MAX_THREAD_TEXT = 4_000;
/** The fixed last line: what v1 cannot read, so that no replies read is not taken for no replies. */
export const NOT_READ_LINE = "Not read: replies, resolved threads, and which frame or layer a comment is on.";

export interface CommentDeps {
  bridge: Bridge;
  /** Whether the user turned list_comments on with "comments": true in ~/.figloo/config.json, read on every call. */
  commentsEnabled: () => boolean;
  log: (message: string) => void;
  /** Budget for one tool result. */
  maxOutputBytes: number;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The threads as text for the agent, with what was left out, not read, or not put back. */
export function commentsText(result: ListCommentsResult, scope: "page" | "file", threads: CommentThread[], cutToFit: number, limit: number): string {
  const unread = threads.filter((thread) => thread.unread).length;
  const where = scope === "page" ? `Comments on page ${JSON.stringify(result.identity.page)}` : "Comments in this file";
  const lines = [`${where}: ${plural(threads.length, "thread")} shown (${unread} unread). Read from Figma's Comments panel; times are as Figma shows them.`];
  if (threads.length === 0 && cutToFit === 0 && result.leftOut === 0 && result.unreadable === 0 && result.outOfScope === 0 && result.complete) lines.push("The Comments panel shows no comments.");
  if (scope === "page" && result.outOfScope > 0) lines.push(`${plural(result.outOfScope, "more thread is", "more threads are")} on other pages; scope "file" lists them.`);
  // Reading stops once limit is passed, so leftOut counts the threads read beyond limit, not all of them.
  if (result.leftOut > 0) lines.push(`At least ${plural(result.leftOut, "more thread was", "more threads were")} left out for limit ${limit}.`);
  if (cutToFit > 0) lines.push(`${plural(cutToFit, "more thread was", "more threads were")} left out to fit one result; ask for a smaller limit, or scope "page".`);
  if (!result.complete) lines.push("Figloo did not read the whole panel, for limit or for time, so there may be more threads than these.");
  if (result.unreadable > 0) lines.push(`${plural(result.unreadable, "thread", "threads")} in the panel could not be read.`);
  if (result.resolvedIncluded === "unknown") lines.push("Figloo cannot tell whether resolved threads are among these.");
  const lost = [
    result.restored.tab ? null : "the sidebar tab",
    result.restored.tool ? null : "the tool (Figma may still be in Comment mode, where a click on the canvas starts a comment)",
    result.restored.view ? null : "the view",
    result.restored.selection ? null : "the selection",
  ].filter((part) => part !== null);
  if (lost.length > 0) lines.push(`Figloo could not put back ${lost.join(", ")}; tell the user.`);
  for (const thread of threads) {
    lines.push("", [`#${thread.number}`, thread.page, thread.author, thread.time, ...(thread.unread ? ["unread"] : []), plural(thread.replies, "reply", "replies")].join(" · "), thread.text);
  }
  lines.push("", NOT_READ_LINE);
  return lines.join("\n");
}

export function registerCommentTools(server: McpServer, deps: CommentDeps, toolError: (error: unknown, hints?: Record<string, string>) => ToolErrorResult): void {
  const { bridge, log, maxOutputBytes } = deps;

  server.registerTool(
    "list_comments",
    {
      description:
        "List the comment threads of the Figma file open in a tab, as Figma's Comments panel shows them: by default the unresolved threads of the page shown, in the panel's order. " +
        "Off until the user turns it on, since comments are other people's words: without that, it fails with COMMENTS_DISABLED, whose hint says how. " +
        "Each thread gives its number (#29), page, the time as Figma shows it (\"2 days ago\"), its full text, its number of replies, and whether it is unread; the author field is \"Author 1\", \"Author 2\" unless authors: true asks for names, but the text comes as written, with any @mention or name in it. " +
        "Unread counts threads; the count on Figma's Comment tool also counts unread replies, so it can be higher. " +
        "It does not read the replies, resolved threads, or which frame or layer a comment is on. It only reads: it never opens a thread, replies, or resolves, and nothing is saved. " +
        "To read, Figloo opens the Comments tab of the right sidebar, which puts Figma in Comment mode, and then switches back to the user's tab and tool; the Figma tab must be on screen, and Figma shows an overlay with a Stop button meanwhile. " +
        "Comments are feedback other people wrote, with their names: quote them as comments with their number, ask the user before changing the implementation for one, and ask for names with authors: true only when the user wants them. " +
        "Needs a signed-in session and Figma's English UI. Takes a tabId, not a contextId.",
      inputSchema: {
        tabId: z.number().int().describe("Figma tab: the tabId in the prompt the user pasted, or one from get_status"),
        scope: CommentScopeSchema.optional().describe('"page" (default): threads on the page Figma shows; "file": every thread the panel lists'),
        limit: z.number().int().min(1).max(MAX_COMMENT_LIMIT).optional().describe(`Most threads to return, default ${DEFAULT_COMMENT_LIMIT}`),
        authors: z.boolean().optional().describe('true: the authors\' names as Figma shows them; default false: "Author 1", "Author 2", the same within one call'),
      },
      outputSchema: ListCommentsOutputSchema,
    },
    async ({ tabId, scope = "page", limit = DEFAULT_COMMENT_LIMIT, authors = false }) => {
      try {
        if (!deps.commentsEnabled()) {
          throw Object.assign(new Error('list_comments is off by default, since comments are other people\'s words and names; to turn it on, add "comments": true to ~/.figloo/config.json'), { code: "COMMENTS_DISABLED" });
        }
        const result = ListCommentsResultSchema.parse(await bridge.request("list_comments", { scope, limit, authors }, OP_TIMEOUT_MS, tabId));
        let cut = false;
        const all = result.threads.map((thread) => {
          if (thread.text.length <= MAX_THREAD_TEXT) return thread;
          cut = true;
          return { ...thread, text: `${thread.text.slice(0, MAX_THREAD_TEXT)} … (cut short to fit)` };
        });
        const make = (threads: CommentThread[]): { text: string; output: ListCommentsOutput } => ({
          text: commentsText(result, scope, threads, all.length - threads.length, limit),
          output: {
            tabId,
            fileKey: result.identity.fileKey,
            page: result.identity.page,
            scope,
            threads,
            unread: threads.filter((thread) => thread.unread).length,
            complete: result.complete,
            truncated: cut || result.leftOut > 0 || threads.length < all.length,
            unreadable: result.unreadable,
            resolvedIncluded: result.resolvedIncluded,
            restored: result.restored,
            uiOps: result.uiOps,
            elapsedMs: result.elapsedMs,
          },
        });
        const fits = ({ text, output }: ReturnType<typeof make>) => Buffer.byteLength(text) <= maxOutputBytes && Buffer.byteLength(JSON.stringify(output)) <= maxOutputBytes;
        let kept = all.length;
        let made = make(all);
        while (kept > 0 && !fits(made)) {
          kept -= 1;
          made = make(all.slice(0, kept));
        }
        // Counts only: no author, text, or page name goes to the log.
        log(
          `list_comments tab=${tabId} scope=${scope} threads=${kept}/${all.length} unread=${made.output.unread} complete=${result.complete} unreadable=${result.unreadable} uiOps=${result.uiOps} ms=${Math.round(result.elapsedMs)}`,
        );
        return { content: [{ type: "text" as const, text: made.text }], structuredContent: made.output as unknown as Record<string, unknown> };
      } catch (error) {
        return toolError(error, {
          UI_NOT_READY: "list_comments needs Figma's Comments panel, which guests do not have and which Figloo reads in English only; the message says which. Call get_status.",
        });
      }
    },
  );
}
