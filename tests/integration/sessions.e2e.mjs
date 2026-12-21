// Several agent sessions sharing Figloo, with real figloo-mcp processes over stdio and a stand-in
// for the extension: no browser and no Figma. Run with `pnpm test:sessions` after `pnpm build`.
// Every server gets a temporary config folder and a free port, never the one the user's sessions use.
//
// FIGLOO_E2E_OLD_MCP_ENTRY may point at an older server bundle, such as figloo-mcp-0.9.0.mjs from
// that release, to also check that the servers hand over to and from it.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { EXTENSION_ID, PROTOCOL_VERSION } from "../../packages/protocol/dist/index.js";

const ROOT = resolve(import.meta.dirname, "../..");
const MCP_ENTRY = process.env.FIGLOO_E2E_MCP_ENTRY ?? join(ROOT, "apps/mcp/dist/index.js");
const OLD_MCP_ENTRY = process.env.FIGLOO_E2E_OLD_MCP_ENTRY;
const { WebSocket } = createRequire(join(ROOT, "apps/mcp/package.json"))("ws");
const TOKEN = `sessions-${Math.random().toString(36).slice(2)}`;
const TAB = { tabId: 7, windowId: 1, url: "https://www.figma.com/design/abc/Name", title: "Name – Figma", fileKey: "abc", fileName: "Name", nodeIdFromUrl: null, readiness: "READY", access: "view", uiLocale: "en", capabilities: { layersPanel: true, focusTarget: true, propertiesPanel: true, mirrorDom: true, uiCollapsed: false }, layerRowCount: 1, visible: true, probedAt: 1, detail: null };

const log = (...args) => console.log("[sessions]", ...args);
const assert = (condition, message) => {
  if (!condition) throw new Error(`assertion failed: ${message}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function freePort() {
  return new Promise((resolvePort) => {
    const server = createServer();
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolvePort(port));
    });
  });
}

/** Whether anything listens on the port. */
function listening(port) {
  return new Promise((resolveListening) => {
    const socket = connect(port, "127.0.0.1");
    socket.once("connect", () => {
      socket.destroy();
      resolveListening(true);
    });
    socket.once("error", () => resolveListening(false));
  });
}

const clients = [];

/** Starts a server the way an agent session in the project folder `project` would. */
async function startSession(port, project, entry = MCP_ENTRY) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [entry],
    env: { ...process.env, FIGLOO_CONFIG_DIR: configDir, FIGLOO_PORT: String(port), CLAUDE_PROJECT_DIR: `/figloo-sessions/${project}` },
    stderr: "pipe",
  });
  const lines = [];
  transport.stderr?.on("data", (chunk) => lines.push(...String(chunk).trim().split("\n")));
  const client = new Client({ name: `sessions-${project}`, version: "0" });
  await client.connect(transport);
  const session = {
    project,
    lines,
    status: async () => (await client.callTool({ name: "get_status" })).structuredContent,
    /** list_pages on the stand-in's tab: the result, or the error body. */
    listPages: async () => {
      const result = await client.callTool({ name: "list_pages", arguments: { tabId: TAB.tabId } });
      return result.isError ? JSON.parse(result.content[0].text).error : { ok: true, ...result.structuredContent };
    },
    close: () => client.close(),
  };
  clients.push(session);
  return session;
}

/**
 * Stays paired with whichever server listens on `port`, the way the extension does: reconnects 200 ms
 * after a handover and every `retryMs` otherwise, pushes its tab on welcome, and answers requests.
 */
function standInExtension(port, { protocolVersion = PROTOCOL_VERSION, retryMs = 1_000 } = {}) {
  const state = { welcomes: [], closes: [], stopped: false, ws: null, timer: null };
  const open = () => {
    if (state.stopped) return;
    const ws = new WebSocket(`ws://127.0.0.1:${port}/`, { headers: { origin: `chrome-extension://${EXTENSION_ID}` } });
    state.ws = ws;
    ws.on("open", () => ws.send(JSON.stringify({ type: "hello", protocolVersion, token: TOKEN, extensionVersion: "stand-in", userAgent: "stand-in" })));
    ws.on("message", (data) => {
      const message = JSON.parse(String(data));
      if (message.type === "welcome") {
        state.welcomes.push(message.session?.project);
        ws.send(JSON.stringify({ type: "tabs", tabs: [TAB] }));
      }
      if (message.type === "ping") ws.send(JSON.stringify({ type: "pong", t: message.t }));
      if (message.type === "request") {
        const result = message.op === "refresh_tabs" ? { tabs: [TAB] } : { fileKey: "abc", pages: [{ name: "Page 1", current: true }], complete: true };
        ws.send(JSON.stringify({ type: "response", id: message.id, ok: true, result }));
      }
    });
    ws.on("error", () => {});
    ws.on("close", (code) => {
      state.closes.push(code);
      if (!state.stopped) state.timer = setTimeout(open, code === 4010 ? 200 : retryMs);
    });
  };
  open();
  return {
    state,
    get connectedTo() {
      return state.ws?.readyState === WebSocket.OPEN ? state.welcomes.at(-1) : null;
    },
    stop: () => {
      state.stopped = true;
      clearTimeout(state.timer);
      state.ws?.close();
    },
  };
}

async function until(check, label, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`);
    await sleep(100);
  }
}

const configDir = mkdtempSync(join(tmpdir(), "figloo-sessions-"));
// FIGLOO_PORT sets each server's port; a port in the file keeps the servers from rewriting it at start.
writeFileSync(join(configDir, "config.json"), JSON.stringify({ token: TOKEN, port: 0, allowedExtensionIds: [EXTENSION_ID] }), { mode: 0o600 });

async function closeAll() {
  for (const session of clients.splice(0)) await session.close().catch(() => {});
}

async function getStatusTakesOverAndReportsBusy() {
  const port = await freePort();
  const first = await startSession(port, "first");
  const extension = standInExtension(port);
  await until(() => extension.connectedTo === "first", "the extension to pair with the first session");
  const idle = await Promise.all([1, 2, 3].map((n) => startSession(port, `idle${n}`)));
  const second = await startSession(port, "second");

  const firstRead = await first.listPages();
  assert(firstRead.ok, `the first session reads the tab (got ${JSON.stringify(firstRead)})`);
  const busy = await second.status();
  assert(busy.status === "BUSY" && busy.bridge.holder?.project === "first" && busy.bridge.holderIdleInMs > 0, `get_status reports BUSY with the holder and when it will be idle (got ${busy.status} ${JSON.stringify(busy.bridge)})`);
  assert(busy.hint.includes("first") && /idle in about \d+ s/.test(busy.hint), `the hint names the holder and when to retry (got ${busy.hint})`);
  log(`BUSY: ${busy.hint}`);

  await sleep(busy.bridge.holderIdleInMs + 300);
  let started = Date.now();
  const taken = await second.status();
  assert(taken.status === "READY" && taken.bridge.role === "holder" && taken.tabsFresh && taken.tabs[0]?.tabId === TAB.tabId, `get_status takes over and lists fresh tabs (got ${taken.status} ${JSON.stringify(taken.bridge)} ${taken.hint})`);
  log(`get_status took over from the idle holder in ${Date.now() - started} ms`);

  // Idle standbys never take the port: hand it back and forth a few times.
  for (let round = 0; round < 3; round++) {
    await sleep(10_300);
    const [from, to] = round % 2 === 0 ? [second, first] : [first, second];
    const answer = await to.listPages();
    assert(answer.ok, `round ${round}: ${to.project} takes over from ${from.project} (got ${JSON.stringify(answer)})`);
    assert(extension.connectedTo === to.project, `round ${round}: the extension serves ${to.project}, not an idle standby (got ${extension.connectedTo})`);
  }
  for (const session of idle) assert(!session.lines.some((line) => line.includes("bridge listening") || line.includes("took")), `${session.project} never took the port`);

  // The holder exits: nobody takes the port until a session needs Figma.
  const holder = extension.connectedTo === "first" ? first : second;
  const other = holder === first ? second : first;
  await holder.close();
  clients.splice(clients.indexOf(holder), 1);
  await sleep(4_000);
  assert(!(await listening(port)), "the port stays free after the holder exits");
  started = Date.now();
  const back = await other.listPages();
  assert(back.ok, `the next call takes the free port and reaches the tab (got ${JSON.stringify(back)})`);
  log(`after the holder exited, ${other.project}'s call took the free port and reached the tab in ${Date.now() - started} ms`);
  extension.stop();
  await closeAll();
}

async function slowExtensionAfterTakeover() {
  const port = await freePort();
  const first = await startSession(port, "first");
  const second = await startSession(port, "second");
  // The holder has no extension; one in a long backoff arrives 8 s after the takeover. 0.9.0 gave up after 5 s.
  const take = second.listPages();
  await sleep(8_000);
  const extension = standInExtension(port);
  const answer = await take;
  assert(answer.ok, `the call waits for an extension that arrives 8 s after the takeover (got ${JSON.stringify(answer)})`);
  extension.stop();
  await first.close();
  await closeAll();
}

async function notConnectedAfterTakeoverIsRetryable() {
  const port = await freePort();
  await startSession(port, "first");
  const second = await startSession(port, "second");
  const error = await second.listPages();
  assert(error.code === "NOT_CONNECTED" && error.retry === "yes" && error.message.includes("took Figloo over from"), `NOT_CONNECTED right after a takeover is retryable (got ${JSON.stringify(error)})`);
  const status = await second.status();
  assert(status.status === "DISCONNECTED" && /took Figloo over from .*first.*call get_status again/.test(status.hint), `get_status says the extension is on its way (got ${status.hint})`);
  log(`after a takeover without an extension: ${status.hint}`);
  await closeAll();
}

async function olderHolderLetsGo() {
  const port = await freePort();
  const first = await startSession(port, "first");
  const [major, minor] = PROTOCOL_VERSION.split(".");
  const newer = standInExtension(port, { protocolVersion: `${major}.${Number(minor) + 1}.0`, retryMs: 5_000 });
  await until(() => newer.state.closes.includes(4001), "the newer extension to refuse the server");
  await until(async () => !(await listening(port)), "the server to let go of the port");
  await sleep(4_000);
  assert(!(await listening(port)), "the server does not take the port back on its own");
  const status = await first.status();
  assert(status.bridge.role === "standby" && /update the Figloo plugin or server/.test(status.hint) && /free for a session running a newer Figloo/.test(status.hint), `get_status says to update the server and leaves the port free (got ${JSON.stringify(status.bridge)} ${status.hint})`);
  log(`older server: ${status.hint}`);
  newer.stop();
  await closeAll();
}

async function mixedWithOlderServers() {
  if (!OLD_MCP_ENTRY) {
    log("FIGLOO_E2E_OLD_MCP_ENTRY is not set; skipping the checks against an older server");
    return;
  }
  const port = await freePort();
  const old = await startSession(port, "old", OLD_MCP_ENTRY);
  const extension = standInExtension(port);
  await until(() => extension.connectedTo === "old", "the extension to pair with the older server");
  const fresh = await startSession(port, "new");
  await sleep(10_300);
  const taken = await fresh.status();
  assert(taken.status === "READY" && taken.bridge.role === "holder" && extension.connectedTo === "new", `the new get_status takes over from an idle older holder (got ${taken.status} ${taken.hint})`);
  assert((await old.listPages()).code === "BUSY", "the older server hears BUSY from the new holder");
  await sleep(10_300);
  assert((await old.listPages()).ok, "the older server takes over from the idle new holder");
  assert((await fresh.listPages()).code === "BUSY", "the new server hears BUSY from the older holder");
  const busy = await fresh.status();
  assert(busy.status === "BUSY" && /idle in about \d+ s/.test(busy.hint), `the new get_status estimates when the older holder will be idle (got ${busy.hint})`);
  await sleep(10_300);
  await fresh.status();
  // The older server still watches the port: when the new holder exits, it takes the port within seconds.
  await fresh.close();
  clients.splice(clients.indexOf(fresh), 1);
  await until(() => extension.connectedTo === "old", "the older server to take the free port on its own", 10_000);
  log("mixed: the new server and an older one hand over both ways, and the older one still takes a free port");
  extension.stop();
  await closeAll();
}

try {
  for (const check of [getStatusTakesOverAndReportsBusy, slowExtensionAfterTakeover, notConnectedAfterTakeoverIsRetryable, olderHolderLetsGo, mixedWithOlderServers]) {
    const started = Date.now();
    await check();
    log(`PASS ${check.name} (${Math.round((Date.now() - started) / 1000)} s)`);
  }
  log("PASS");
} catch (error) {
  for (const session of clients) console.error(`[${session.project}]`, session.lines.join("\n  "));
  throw error;
} finally {
  await closeAll();
  rmSync(configDir, { recursive: true, force: true });
}
