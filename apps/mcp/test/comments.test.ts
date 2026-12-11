import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import { ListCommentsOutputSchema, type CommentThread, type ListCommentsResult, type RequestMessage } from "@figloo/protocol";
import type { Bridge } from "../src/bridge.js";
import { MAX_THREAD_TEXT, NOT_READ_LINE } from "../src/comment-tools.js";
import { MAX_OUTPUT_BYTES } from "../src/exploration.js";
import { createServer } from "../src/server.js";
import { pairFakeExtension, startBridge } from "./helpers.js";

const identity = { pageId: "page-1", fileKey: "abc", page: "Page 1" };
const thread = (number: number, overrides: Partial<CommentThread> = {}): CommentThread => ({
  number,
  page: "Page 1",
  author: "Tester A",
  time: "2 days ago",
  text: `Sample feedback ${number}`,
  replies: 0,
  unread: false,
  ...overrides,
});
const result = (overrides: Partial<ListCommentsResult> = {}): ListCommentsResult => ({
  identity,
  threads: [thread(31, { unread: true, replies: 3, text: "Sample feedback 31\n• Sample item 1" }), thread(30, { author: "Tester B", replies: 1, time: "1 week ago" })],
  leftOut: 0,
  outOfScope: 0,
  complete: true,
  unreadable: 0,
  resolvedIncluded: "unknown",
  toolbarUnread: 1,
  restored: { tab: true, tool: true, view: true, selection: true },
  uiOps: 9,
  elapsedMs: 420,
  ...overrides,
});

type Reply = { ok: true; result: unknown } | { ok: false; error: { code: string; message: string } };

const bridges: Bridge[] = [];
const clients: Client[] = [];
const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
  await Promise.all(bridges.splice(0).map((bridge) => bridge.stop()));
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** The server and a fake extension that answers list_comments with `answer`, the whole chain but Figma. */
async function setup(answer: (request: RequestMessage) => Reply, commentsEnabled = () => true) {
  const bridge = await startBridge();
  bridges.push(bridge);
  const ext = await pairFakeExtension(bridge.port);
  const requests: RequestMessage[] = [];
  ext.ws.on("message", (data) => {
    const message = JSON.parse(data.toString()) as { type: string };
    if (message.type !== "request") return;
    const request = message as RequestMessage;
    requests.push(request);
    ext.send({ type: "response", id: request.id, ...answer(request) } as never);
  });
  const logs: string[] = [];
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await createServer({ bridge, version: "test", log: (line) => logs.push(line), commentsEnabled }).connect(serverTransport);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(clientTransport);
  clients.push(client);
  const call = async (args: Record<string, unknown> = {}) => {
    const reply = await client.callTool({ name: "list_comments", arguments: { tabId: 7, ...args } });
    const text = (reply.content as { type: string; text: string }[])[0]!.text;
    return { reply, text, output: reply.isError ? null : ListCommentsOutputSchema.parse(reply.structuredContent), error: reply.isError && text.startsWith("{") ? (JSON.parse(text) as { error: { code: string; hint: string } }).error : null };
  };
  return { call, requests, logs };
}

describe("list_comments", () => {
  it("asks the tab for the shown page's threads by default and returns them as text, with the fields beside", async () => {
    const { call, requests } = await setup(() => ({ ok: true, result: result() }));
    const { text, output } = await call();
    expect(requests[0]).toMatchObject({ op: "list_comments", tabId: 7, params: { scope: "page", limit: 50, authors: false } });
    expect(text.split("\n")).toEqual([
      `Comments on page "Page 1": 2 threads shown (1 unread). Read from Figma's Comments panel; times are as Figma shows them.`,
      "Figloo cannot tell whether resolved threads are among these.",
      "",
      "#31 · Page 1 · Tester A · 2 days ago · unread · 3 replies",
      "Sample feedback 31",
      "• Sample item 1",
      "",
      "#30 · Page 1 · Tester B · 1 week ago · 1 reply",
      "Sample feedback 30",
      "",
      NOT_READ_LINE,
    ]);
    expect(output).toMatchObject({ tabId: 7, fileKey: "abc", page: "Page 1", scope: "page", unread: 1, complete: true, truncated: false, unreadable: 0, resolvedIncluded: "unknown" });
    expect(output!.threads).toHaveLength(2);
  });

  it("passes scope, limit, and authors on", async () => {
    const { call, requests } = await setup(() => ({ ok: true, result: result() }));
    await call({ scope: "file", limit: 200, authors: true });
    expect(requests[0]!.params).toEqual({ scope: "file", limit: 200, authors: true });
  });

  it("is off until the user turns it on, and says how and why without asking Figma", async () => {
    const { call, requests } = await setup(() => ({ ok: true, result: result() }), () => false);
    const { error, text } = await call();
    expect(error).toMatchObject({ code: "COMMENTS_DISABLED", hint: expect.stringMatching(/"comments": true.*config\.json/) });
    expect(text).toMatch(/other people's words and names/);
    expect(requests).toHaveLength(0);
  });

  it("refuses a limit above 200 before asking Figma", async () => {
    const { call, requests } = await setup(() => ({ ok: true, result: result() }));
    const { reply } = await call({ limit: 201 });
    expect(reply.isError).toBe(true);
    expect(requests).toHaveLength(0);
  });

  it("says that the panel shows no comments, rather than returning nothing", async () => {
    const { call } = await setup(() => ({ ok: true, result: result({ threads: [], toolbarUnread: null }) }));
    const { text, output } = await call();
    expect(text).toContain("The Comments panel shows no comments.");
    expect(text.endsWith(NOT_READ_LINE)).toBe(true);
    expect(output).toMatchObject({ threads: [], unread: 0, truncated: false });
  });

  it("names rows it could not read, threads on other pages, threads left out, and a panel it did not finish", async () => {
    const { call } = await setup(() => ({ ok: true, result: result({ unreadable: 2, outOfScope: 3, leftOut: 4, complete: false }) }));
    const { text, output } = await call({ limit: 2 });
    expect(text).toContain("2 threads in the panel could not be read.");
    expect(text).toContain('3 more threads are on other pages; scope "file" lists them.');
    // leftOut is a lower bound: the panel is read only until limit is passed.
    expect(text).toContain("At least 4 more threads were left out for limit 2.");
    expect(text).toContain("there may be more threads than these");
    expect(output).toMatchObject({ complete: false, truncated: true, unreadable: 2 });
  });

  it("tells the agent what it could not put back, such as Comment mode", async () => {
    const { call } = await setup(() => ({ ok: true, result: result({ restored: { tab: true, tool: false, view: true, selection: true } }) }));
    const { text, output } = await call();
    expect(text).toMatch(/could not put back the tool \(Figma may still be in Comment mode/);
    expect(output!.restored.tool).toBe(false);
  });

  it("passes UI_NOT_READY on with a hint about guests and the English UI", async () => {
    const { call } = await setup(() => ({ ok: false, error: { code: "UI_NOT_READY", message: "Figma shows no Comments tab; guest sessions have none, so sign in to Figma to read comments" } }));
    const { error } = await call();
    expect(error).toMatchObject({ code: "UI_NOT_READY", hint: expect.stringMatching(/guests.*English/) });
  });

  it("passes USER_INTERRUPTED on", async () => {
    const { call } = await setup(() => ({ ok: false, error: { code: "USER_INTERRUPTED", message: "the user stopped Figloo" } }));
    expect((await call()).error).toMatchObject({ code: "USER_INTERRUPTED" });
  });

  it("fits 200 long threads into one result and says how many it left out", async () => {
    const long = Array.from({ length: 200 }, (_, i) => thread(i + 1, { text: "Sample feedback ".repeat(200) }));
    const huge = thread(999, { text: "Sample long feedback ".repeat(1_000) });
    const { call } = await setup(() => ({ ok: true, result: result({ threads: [huge, ...long] }) }));
    const { text, output, reply } = await call({ limit: 200 });
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(MAX_OUTPUT_BYTES);
    expect(Buffer.byteLength(JSON.stringify(reply.structuredContent))).toBeLessThanOrEqual(MAX_OUTPUT_BYTES);
    expect(output!.truncated).toBe(true);
    expect(output!.threads[0]!.text.length).toBeLessThan(MAX_THREAD_TEXT + 40);
    expect(output!.threads[0]!.text).toMatch(/\(cut short to fit\)$/);
    expect(text).toMatch(new RegExp(`${201 - output!.threads.length} more threads were left out to fit one result`));
    expect(text.endsWith(NOT_READ_LINE)).toBe(true);
  });

  it("logs counts only, never an author, a text, or a page name", async () => {
    const { call, logs } = await setup(() => ({ ok: true, result: result() }));
    await call();
    expect(logs.filter((line) => line.startsWith("list_comments"))).toEqual(["list_comments tab=7 scope=page threads=2/2 unread=1 complete=true unreadable=0 uiOps=9 ms=420"]);
    expect(logs.join("\n")).not.toMatch(/Tester|Sample|Page 1/);
  });

  it("saves nothing under the Figloo folder", async () => {
    const dir = mkdtempSync(join(tmpdir(), "figloo-comments-"));
    dirs.push(dir);
    const previous = process.env.FIGLOO_CONFIG_DIR;
    process.env.FIGLOO_CONFIG_DIR = dir;
    try {
      const { call } = await setup(() => ({ ok: true, result: result() }));
      await call();
      await call({ scope: "file" });
      expect(readdirSync(dir, { recursive: true })).toEqual([]);
    } finally {
      if (previous === undefined) delete process.env.FIGLOO_CONFIG_DIR;
      else process.env.FIGLOO_CONFIG_DIR = previous;
    }
  });
});
