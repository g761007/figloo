import { createServer, request as httpRequest, type IncomingMessage, type OutgoingHttpHeaders, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HANDED_OVER_CLOSE_CODE, PROTOCOL_VERSION, sessionLabel } from "@figloo/protocol";
import type { Bridge } from "../src/bridge.js";
import { buildStatusReport } from "../src/server.js";
import { TOKEN, hello, openFakeExtension, pairFakeExtension, runReconnectingExtension, sampleTab, startBridge } from "./helpers.js";

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function bridgeOn(port: number, project: string, overrides: Parameters<typeof startBridge>[0] = {}): Promise<Bridge> {
  const bridge = await startBridge({ port, project, ...overrides });
  cleanups.push(() => bridge.stop());
  return bridge;
}

function extensionOn(port: number, answer?: (op: string) => unknown, greeting?: Parameters<typeof runReconnectingExtension>[2]) {
  const extension = runReconnectingExtension(port, answer, greeting);
  cleanups.push(() => extension.stop());
  return extension;
}

async function until(check: () => boolean, timeoutMs = 3_000): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (!check()) {
    if (performance.now() > deadline) throw new Error("condition not met in time");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/** A holder whose extension is connected, plus a second server standing by on the same port. */
async function holderAndStandby(holderOverrides: Parameters<typeof startBridge>[0] = {}, answer?: (op: string) => unknown) {
  const alpha = await bridgeOn(0, "alpha", holderOverrides);
  const extension = extensionOn(alpha.port, answer);
  await until(() => alpha.connected);
  const beta = await bridgeOn(alpha.port, "beta");
  expect(beta.role).toBe("standby");
  return { alpha, beta, extension };
}

/** Listens on a free port with a plain HTTP server, standing in for something that is not a 0.2.0 holder. */
async function listenPlain(handler: (req: IncomingMessage, res: ServerResponse) => void): Promise<number> {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  return (server.address() as AddressInfo).port;
}

/** Calls the holder's endpoints the way another session's server, or a web page, would. */
function call(port: number, method: string, path: string, headers: OutgoingHttpHeaders, body?: unknown): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = httpRequest({ host: "127.0.0.1", port, method, path, agent: false, headers }, (res) => {
      let text = "";
      res.on("data", (chunk) => (text += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: text ? JSON.parse(text) : null }));
    });
    req.on("error", reject);
    req.end(payload);
  });
}

const auth = { authorization: `Bearer ${TOKEN}` };
const requester = { client: "Claude Code", project: "gamma", pid: 1, startedAt: 0, serverVersion: "test" };

describe("handover between sessions", () => {
  it("hands the extension over from an idle holder to the session whose tool needs it", async () => {
    const { alpha, beta, extension } = await holderAndStandby();

    await expect(beta.request("refresh_tabs")).resolves.toEqual({ tabs: [] });

    expect(beta.role).toBe("holder");
    expect(beta.connected).toBe(true);
    expect(alpha.role).toBe("standby");
    expect(alpha.holder).toEqual(beta.session);
    // The extension learns why it was dropped and greets the new holder, which says who it is.
    expect(extension.closes[0]).toBe(HANDED_OVER_CLOSE_CODE);
    expect(extension.welcomes.at(-1)?.session).toEqual(beta.session);
  });

  it("answers BUSY with the holder's name while the holder has a request running", async () => {
    let answerLater: (() => void) | undefined;
    const { alpha, beta, extension } = await holderAndStandby({}, () => new Promise((resolve) => (answerLater = () => resolve({ tabs: [] }))));
    const running = alpha.request("refresh_tabs", undefined, 5_000);
    await until(() => answerLater !== undefined);

    await expect(beta.request("refresh_tabs")).rejects.toMatchObject({ code: "BUSY", message: expect.stringContaining(sessionLabel(alpha.session)) });

    answerLater!();
    await expect(running).resolves.toEqual({ tabs: [] });
    expect(alpha.role).toBe("holder");
    expect(beta.holder).toEqual(alpha.session);
    expect(extension.closes).toEqual([]);
  });

  it("keeps the extension for the idle grace after the holder's last request, then hands it over", async () => {
    const { alpha, beta } = await holderAndStandby({ idleGraceMs: 300 });
    await alpha.request("refresh_tabs");

    await expect(beta.request("refresh_tabs")).rejects.toMatchObject({ code: "BUSY" });
    await new Promise((resolve) => setTimeout(resolve, 350));
    await expect(beta.request("refresh_tabs")).resolves.toEqual({ tabs: [] });
    expect(beta.role).toBe("holder");
  });

  it("uses a 10 second grace by default", async () => {
    const { alpha, beta } = await holderAndStandby();
    vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
    await alpha.request("refresh_tabs");

    vi.setSystemTime(Date.now() + 9_500);
    await expect(beta.request("refresh_tabs")).rejects.toMatchObject({ code: "BUSY" });
    vi.setSystemTime(Date.now() + 600);
    await expect(beta.request("refresh_tabs")).resolves.toEqual({ tabs: [] });
  });

  it("names the busy holder and about when it will be idle", async () => {
    const { alpha, beta } = await holderAndStandby({ idleGraceMs: 5_000 });
    await alpha.request("refresh_tabs");

    const busy = beta.request("refresh_tabs");
    await expect(busy).rejects.toMatchObject({ code: "BUSY", message: expect.stringContaining(sessionLabel(alpha.session)) });
    await expect(busy).rejects.toMatchObject({ message: expect.stringMatching(/idle in about [45] s/) });
    expect(beta.holderIdleInMs).toBeGreaterThan(3_000);
    expect(beta.holderIdleInMs).toBeLessThanOrEqual(5_000);
    expect(beta.holder).toEqual(alpha.session);
  });

  it("says a request is running when the holder cannot tell when it will be idle", async () => {
    let answerLater: (() => void) | undefined;
    const { alpha, beta } = await holderAndStandby({}, () => new Promise((resolve) => (answerLater = () => resolve({ tabs: [] }))));
    const running = alpha.request("refresh_tabs", undefined, 5_000);
    await until(() => answerLater !== undefined);

    await expect(beta.request("refresh_tabs")).rejects.toMatchObject({ code: "BUSY", message: expect.stringContaining("a request is running there") });
    expect(beta.holderIdleInMs).toBeNull();
    answerLater!();
    await running;
  });

  it("estimates when a 0.9.0 holder, which does not say, will be idle from its last request", async () => {
    const session = { client: "Codex", project: "old", pid: 2, startedAt: 0, serverVersion: "0.9.0" };
    const port = await listenPlain((req, res) => {
      req.resume();
      res.statusCode = 409;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ session, busy: true, lastActivityAt: Date.now() - 3_000, tabs: [], extensionVersion: "0.9.0" }));
    });
    const beta = await bridgeOn(port, "beta");

    await expect(beta.request("refresh_tabs")).rejects.toMatchObject({ code: "BUSY", message: expect.stringMatching(/Codex · old.*idle in about [67] s/) });
  });

  it("does not watch the port while standing by: after the holder exits, the next call takes the free port", async () => {
    const alpha = await bridgeOn(0, "alpha");
    const extension = extensionOn(alpha.port);
    await until(() => alpha.connected);
    const beta = await bridgeOn(alpha.port, "beta");

    await alpha.stop();
    // Servers up to 0.9.0 retried every 3 s; this one leaves the port alone until it needs it.
    await new Promise((resolve) => setTimeout(resolve, 3_500));
    expect(beta.role).toBe("standby");
    expect(extension.welcomes.every((welcome) => welcome.session?.project === "alpha")).toBe(true);

    await expect(beta.request("refresh_tabs")).resolves.toEqual({ tabs: [] });
    expect(beta.role).toBe("holder");
    expect(beta.claim).toMatchObject({ from: null });
    expect(extension.welcomes.at(-1)?.session).toEqual(beta.session);
  }, 10_000);

  it("does not take the port back after handing it over until its own next call", async () => {
    const { alpha, beta } = await holderAndStandby({ idleGraceMs: 100 });
    await new Promise((resolve) => setTimeout(resolve, 150));
    await beta.request("refresh_tabs");
    await beta.stop();

    await new Promise((resolve) => setTimeout(resolve, 3_500));
    expect(alpha.role).toBe("standby");
    await expect(alpha.request("refresh_tabs")).resolves.toEqual({ tabs: [] });
    expect(alpha.role).toBe("holder");
  }, 10_000);

  it("waits for an extension that reconnects slowly after a takeover", async () => {
    const alpha = await bridgeOn(0, "alpha");
    const beta = await bridgeOn(alpha.port, "beta");
    // An extension in its backoff connects a few seconds after the takeover; 0.9.0 servers gave up after 5.
    setTimeout(() => extensionOn(alpha.port), 1_500);

    await expect(beta.request("refresh_tabs")).resolves.toEqual({ tabs: [] });
    expect(beta.claim).toMatchObject({ from: alpha.session, fromExtensionVersion: null });
  });

  it("says the extension is on its way, and that retrying helps, when it does not arrive in time after a takeover", async () => {
    const alpha = await bridgeOn(0, "alpha");
    const beta = await bridgeOn(alpha.port, "beta", { extensionWaitMs: 200 });

    const error = await beta.request("refresh_tabs").catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: "NOT_CONNECTED", message: expect.stringContaining(`took Figloo over from ${sessionLabel(alpha.session)}`), advice: { retry: "yes" } });
    expect(beta.role).toBe("holder");

    // Long after the takeover the extension is no longer on its way: the usual advice applies.
    vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
    vi.setSystemTime(Date.now() + 70_000);
    const later = await beta.request("refresh_tabs").catch((caught: unknown) => caught);
    expect(later).toMatchObject({ code: "NOT_CONNECTED", message: "extension is not connected" });
    expect((later as { advice?: unknown }).advice).toBeUndefined();
  });

  it.each([
    [503, /switching to another session/],
    [401, /rejected this session's pairing token/],
  ])("forgets what a busy holder said about itself once a later handover answers %i", async (status, message) => {
    const session = { client: "Codex", project: "old", pid: 2, startedAt: 0, serverVersion: "test" };
    let calls = 0;
    const port = await listenPlain((req, res) => {
      req.resume();
      calls += 1;
      res.setHeader("content-type", "application/json");
      res.statusCode = calls === 1 ? 409 : status;
      res.end(JSON.stringify(calls === 1 ? { session, busy: true, lastActivityAt: Date.now(), tabs: [sampleTab()], extensionVersion: "test", idleInMs: 8_000 } : { error: "no" }));
    });
    const beta = await bridgeOn(port, "beta");
    await expect(beta.request("refresh_tabs")).rejects.toMatchObject({ code: "BUSY" });
    expect(beta.holder).toEqual(session);

    const report = await buildStatusReport(beta);

    expect(report.bridge.error).toMatch(message);
    expect(report.bridge.holder).toBeNull();
    expect(report.bridge.holderIdleInMs ?? null).toBeNull();
    expect(report.tabs).toEqual([]);
  });

  it("lets one of two standbys that call at once take over, and the other reports no stale holder", async () => {
    const alpha = await bridgeOn(0, "alpha", { idleGraceMs: 300 });
    const ext = await pairFakeExtension(alpha.port);
    cleanups.push(() => ext.ws.close());
    ext.send({ type: "tabs", tabs: [sampleTab()] });
    void ext.next((m) => m.type === "request").then((request) => {
      ext.send({ type: "response", id: (request as { id: string }).id, ok: true, result: { tabs: [sampleTab()] } });
    });
    await alpha.request("refresh_tabs");
    const beta = await bridgeOn(alpha.port, "beta", { extensionWaitMs: 300 });
    const gamma = await bridgeOn(alpha.port, "gamma", { extensionWaitMs: 300 });
    // Both learn while alpha is busy that it holds Figloo, and which tabs it has.
    for (const standby of [beta, gamma]) {
      await expect(standby.request("refresh_tabs")).rejects.toMatchObject({ code: "BUSY" });
      expect(standby.holder).toEqual(alpha.session);
    }
    await new Promise((resolve) => setTimeout(resolve, 350));

    const reports = await Promise.all([buildStatusReport(beta), buildStatusReport(gamma)]);

    const holders = reports.filter((report) => report.bridge.role === "holder");
    expect(holders).toHaveLength(1);
    const loser = reports.find((report) => report.bridge.role === "standby")!;
    expect(loser.status).toBe("BUSY");
    expect(loser.bridge.holder).not.toEqual(alpha.session);
    expect(loser.tabs).toEqual([]);
    expect(alpha.role).toBe("standby");
  });

  it("asks for a restart when the port's holder is an older Figloo that cannot hand over", async () => {
    const port = await listenPlain((_req, res) => {
      res.statusCode = 404;
      res.end();
    });
    const beta = await bridgeOn(port, "beta");

    await expect(beta.request("refresh_tabs")).rejects.toMatchObject({ code: "NOT_CONNECTED", message: expect.stringMatching(/older Figloo.*restart that session/) });
    expect(beta.role).toBe("standby");
  });

  it("asks to close a holder that does not answer", async () => {
    const port = await listenPlain(() => {});
    const beta = await bridgeOn(port, "beta", { handoverTimeoutMs: 200 });

    await expect(beta.request("refresh_tabs")).rejects.toMatchObject({ code: "NOT_CONNECTED", message: expect.stringMatching(/did not answer.*close that session/) });
  });
});

describe("a holder older than the extension", () => {
  const newer = { protocolVersion: bumpMinor(PROTOCOL_VERSION), extensionVersion: "9.9.9" };

  it("lets go of the port when the extension turns it away, and keeps away until its own call", async () => {
    const alpha = await bridgeOn(0, "alpha");
    const port = alpha.port;
    const ext = await openFakeExtension(port);
    ext.send(hello(newer));
    expect((await ext.closed).code).toBe(4001);

    await until(() => !alpha.listening);
    await new Promise((resolve) => setTimeout(resolve, 3_500));
    expect(alpha.role).toBe("standby");
    // The port is free for a session with a newer Figloo.
    const gamma = await bridgeOn(port, "gamma");
    expect(gamma.role).toBe("holder");
  }, 10_000);

  it("takes the port again for its own call, and reports the mismatch when the extension turns it away again", async () => {
    const alpha = await bridgeOn(0, "alpha");
    const port = alpha.port;
    extensionOn(port, undefined, newer);
    await until(() => !alpha.listening);

    const error = alpha.request("refresh_tabs");
    await expect(error).rejects.toMatchObject({ code: "PROTOCOL_MISMATCH", message: expect.stringContaining("update the MCP server") });
    await until(() => !alpha.listening);
  });

  it("ignores a newer protocol from a connection without the pairing token: keeps the port and what it reports", async () => {
    const alpha = await bridgeOn(0, "alpha");
    // An older extension was turned away before, which get_status reports.
    const older = await openFakeExtension(alpha.port);
    older.send(hello({ protocolVersion: "0.1.0", extensionVersion: "0.1.0" }));
    expect((await older.closed).code).toBe(4001);
    const before = { lastError: alpha.lastError, rejected: alpha.rejected };
    expect(before.rejected).toMatchObject({ reason: "protocol", extensionVersion: "0.1.0" });

    const stranger = await openFakeExtension(alpha.port);
    stranger.send(hello({ ...newer, token: "wrong" }));
    expect(await stranger.next((m) => m.type === "error")).toMatchObject({ code: "UNAUTHORIZED", message: "pairing token rejected" });
    expect((await stranger.closed).code).toBe(4003);

    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(alpha.listening).toBe(true);
    expect({ lastError: alpha.lastError, rejected: alpha.rejected }).toEqual(before);
  });

  it("keeps waiting for the extension after a takeover when a connection without the pairing token arrives first", async () => {
    const alpha = await bridgeOn(0, "alpha");
    const beta = await bridgeOn(alpha.port, "beta");
    const port = alpha.port;
    setTimeout(() => {
      void openFakeExtension(port).then((stranger) => stranger.send(hello({ ...newer, token: "wrong" })));
      setTimeout(() => extensionOn(port), 700);
    }, 300);

    await expect(beta.request("refresh_tabs")).resolves.toEqual({ tabs: [] });
    expect(beta.lastError).toBeNull();
  });

  it("keeps the port when the extension is the older side", async () => {
    const alpha = await bridgeOn(0, "alpha");
    const ext = await openFakeExtension(alpha.port);
    ext.send(hello({ protocolVersion: "0.1.0", extensionVersion: "0.1.0" }));
    expect((await ext.closed).code).toBe(4001);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(alpha.listening).toBe(true);
  });
});

function bumpMinor(version: string): string {
  const [major, minor] = version.split(".");
  return `${major}.${Number(minor) + 1}.0`;
}

describe("holder endpoints", () => {
  it("reports the holder's session, whether it is busy, and when it will be idle", async () => {
    const alpha = await bridgeOn(0, "alpha", { idleGraceMs: 5_000 });
    expect(await call(alpha.port, "GET", "/holder", auth)).toEqual({ status: 200, body: { session: alpha.session, busy: false, lastActivityAt: null, tabs: [], extensionVersion: null, idleInMs: 0 } });
    await expect(alpha.request("refresh_tabs")).rejects.toMatchObject({ code: "NOT_CONNECTED" });
    const body = (await call(alpha.port, "GET", "/holder", auth)).body as { idleInMs: number };
    expect(body).toMatchObject({ busy: true, lastActivityAt: expect.any(Number), idleInMs: expect.any(Number) });
    expect(body.idleInMs).toBeGreaterThan(4_000);
  });

  it("refuses a handover request with a wrong token", async () => {
    const { alpha, extension } = await holderAndStandby();
    const answer = await call(alpha.port, "POST", "/handover", { authorization: "Bearer wrong" }, requester);

    expect(answer.status).toBe(401);
    expect(alpha.role).toBe("holder");
    expect(alpha.connected).toBe(true);
    expect(extension.closes).toEqual([]);
  });

  it("refuses a handover request that carries an Origin, even with the right token", async () => {
    const { alpha, extension } = await holderAndStandby();
    const answer = await call(alpha.port, "POST", "/handover", { ...auth, origin: "https://example.com" }, requester);

    expect(answer.status).toBe(403);
    expect(alpha.role).toBe("holder");
    expect(extension.closes).toEqual([]);
  });

  it("still answers 404 to anything else", async () => {
    const alpha = await bridgeOn(0, "alpha");
    expect((await call(alpha.port, "GET", "/", auth)).status).toBe(404);
    expect((await call(alpha.port, "GET", "/handover", auth)).status).toBe(404);
  });
});
