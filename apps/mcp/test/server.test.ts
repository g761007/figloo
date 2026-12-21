import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StatusReportSchema, sessionLabel } from "@figloo/protocol";
import { createServer as createHttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Bridge } from "../src/bridge.js";
import { createServer } from "../src/server.js";
import { hello, openFakeExtension, pairFakeExtension, runReconnectingExtension, sampleTab, startBridge } from "./helpers.js";

const bridges: Bridge[] = [];
const extensions: Array<{ stop: () => void }> = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const extension of extensions.splice(0)) extension.stop();
  await Promise.all(bridges.splice(0).map((bridge) => bridge.stop()));
});

/** An extension that stays paired with whichever server listens on `port`, and lists `tabs`. */
function reconnectingExtension(port: number, tabs = [sampleTab()]) {
  const extension = runReconnectingExtension(port, () => ({ tabs }));
  extensions.push(extension);
  return extension;
}

async function until(check: () => boolean, timeoutMs = 3_000): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (!check()) {
    if (performance.now() > deadline) throw new Error("condition not met in time");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function callGetStatus(bridge: Bridge, refreshTimeoutMs?: number) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await createServer({ bridge, version: "test", refreshTimeoutMs }).connect(serverTransport);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(clientTransport);
  const result = await client.callTool({ name: "get_status" });
  await client.close();
  return StatusReportSchema.parse(result.structuredContent);
}

async function callTool(bridge: Bridge, name: string, args: Record<string, unknown>) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await createServer({ bridge, version: "test" }).connect(serverTransport);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(clientTransport);
  const result = await client.callTool({ name, arguments: args });
  await client.close();
  return result as { isError?: boolean; content: Array<{ type: string; text: string }> };
}

describe("a Figma tool right after taking Figloo over", () => {
  it("tells the agent to retry, not to ask the user, while the extension is on its way", async () => {
    const holder = await startBridge({ project: "alpha" });
    bridges.push(holder);
    const standby = await startBridge({ port: holder.port, project: "beta", extensionWaitMs: 100 });
    bridges.push(standby);

    const result = await callTool(standby, "list_pages", { tabId: 7 });

    expect(result.isError).toBe(true);
    const { error } = JSON.parse(result.content[0]!.text) as { error: { code: string; retry: string; hint: string; message: string } };
    expect(error).toMatchObject({ code: "NOT_CONNECTED", retry: "yes", category: "connection" });
    expect(error.message).toContain(`took Figloo over from ${sessionLabel(holder.session)}`);
    expect(error.hint).toMatch(/reconnects on its own.*Call the tool again in a few seconds/);
  });
});

describe("get_status", () => {
  it("reports DISCONNECTED with a pairing hint while no extension is connected", async () => {
    const bridge = await startBridge();
    bridges.push(bridge);
    vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
    vi.setSystemTime(Date.now() + 20_000);
    const report = await callGetStatus(bridge);
    expect(report.status).toBe("DISCONNECTED");
    expect(report.bridge).toEqual({ listening: true, port: bridge.port, error: null, role: "holder", holder: bridge.session });
    expect(report.hint).toBe("The Figloo extension has not connected. Install it, run `figloo-mcp pair`, and paste the token and port into the extension options page.");
  });

  it("right after the session started, says the extension may still connect within seconds, and how to pair it if not", async () => {
    const bridge = await startBridge();
    bridges.push(bridge);
    const report = await callGetStatus(bridge);
    expect(report.status).toBe("DISCONNECTED");
    expect(report.hint).toMatch(new RegExp(`started listening on port ${bridge.port} \\d+ s ago, so the extension may connect within a few seconds: call get_status again\\..*figloo-mcp pair`));
  });

  it("asks the extension for fresh tabs and reports READY", async () => {
    const bridge = await startBridge();
    bridges.push(bridge);
    const ext = await pairFakeExtension(bridge.port);
    void ext.next((m) => m.type === "request").then((request) => {
      ext.send({ type: "response", id: (request as { id: string }).id, ok: true, result: { tabs: [sampleTab()] } });
    });

    const report = await callGetStatus(bridge);

    expect(report.status).toBe("READY");
    expect(report.tabsFresh).toBe(true);
    expect(report.tabs).toHaveLength(1);
    expect(report.tabs[0]?.fileKey).toBe("abc");
    expect(report.extension.connected).toBe(true);
    expect(report.hint).toBeNull();
    ext.ws.close();
  });

  it("falls back to the last pushed tabs when the refresh times out", async () => {
    const bridge = await startBridge();
    bridges.push(bridge);
    const ext = await pairFakeExtension(bridge.port);
    ext.send({ type: "tabs", tabs: [sampleTab({ readiness: "DEGRADED", detail: "guest session cannot select layers; sign in to Figma" })] });
    await new Promise((r) => setTimeout(r, 20));

    const report = await callGetStatus(bridge, 50);

    expect(report.status).toBe("DEGRADED");
    expect(report.tabsFresh).toBe(false);
    expect(report.extension.lastError).toMatch(/timed out/);
    expect(report.hint).toMatch(/guest session/);
    ext.ws.close();
  });

  it("says which side to update when the extension and the server speak different protocol versions", async () => {
    const bridge = await startBridge({ serverVersion: "0.5.0", extensionWaitMs: 100 });
    bridges.push(bridge);
    const older = await openFakeExtension(bridge.port);
    older.send(hello({ protocolVersion: "0.2.0", extensionVersion: "0.3.1" }));
    await older.closed;
    let report = await callGetStatus(bridge);
    expect(report.extension.rejected).toEqual({ reason: "protocol", extensionVersion: "0.3.1", protocolVersion: "0.2.0" });
    expect(report.hint).toMatch(/extension 0\.3\.1 speaks bridge protocol 0\.2\.0, and the server 0\.5\.0 speaks .*update the extension to 0\.5\.0/);

    const newer = await openFakeExtension(bridge.port);
    newer.send(hello({ protocolVersion: "9.0.0", extensionVersion: "9.1.0" }));
    await newer.closed;
    // This server lets go of the port for a newer one; get_status takes it back to look, and waits briefly for the extension.
    await until(() => !bridge.listening);
    report = await callGetStatus(bridge);
    expect(report.hint).toMatch(/update the Figloo plugin or server to 9\.1\.0/);
  });

  it("after the extension turned this server away as too old, says so and that the port is left free", async () => {
    const bridge = await startBridge({ extensionWaitMs: 2_000 });
    bridges.push(bridge);
    const newer = runReconnectingExtension(bridge.port, undefined, { protocolVersion: "9.0.0", extensionVersion: "9.1.0" });
    extensions.push(newer);
    await until(() => !bridge.listening);

    const report = await callGetStatus(bridge);

    // get_status took the port, the extension came back and turned it away again, so it let go once more.
    expect(report.bridge).toMatchObject({ listening: false, role: "standby" });
    expect(report.status).toBe("DISCONNECTED");
    expect(report.hint).toMatch(/update the Figloo plugin or server to 9\.1\.0.*leaves port \d+ free for a session running a newer Figloo/);
  });

  it("records nothing about a connection with a token the server does not accept, and still says how to pair", async () => {
    const bridge = await startBridge();
    bridges.push(bridge);
    const wrong = await openFakeExtension(bridge.port);
    wrong.send(hello({ token: "old-token" }));
    await wrong.closed;
    // Anything local can offer a wrong token, so it must not change what get_status reports.
    vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
    vi.setSystemTime(Date.now() + 20_000);
    const disconnected = await callGetStatus(bridge);
    expect(disconnected.extension).toMatchObject({ rejected: null, lastError: null });
    expect(disconnected.hint).toMatch(/has not connected\. Install it, run `figloo-mcp pair`/);
    vi.useRealTimers();

    const ext = await pairFakeExtension(bridge.port);
    void ext.next((m) => m.type === "request").then((request) => {
      ext.send({ type: "response", id: (request as { id: string }).id, ok: true, result: { tabs: [] } });
    });
    expect((await callGetStatus(bridge)).extension.rejected).toBeNull();
    ext.ws.close();
  });

  it("takes Figloo over from an idle session and reports the extension's fresh tabs", async () => {
    const holder = await startBridge({ project: "alpha" });
    bridges.push(holder);
    reconnectingExtension(holder.port);
    await until(() => holder.connected);
    const standby = await startBridge({ port: holder.port, project: "beta" });
    bridges.push(standby);

    const report = await callGetStatus(standby);

    expect(report.status).toBe("READY");
    expect(report.bridge).toMatchObject({ listening: true, role: "holder", holder: standby.session, error: null });
    expect(report.extension.connected).toBe(true);
    expect(report.tabsFresh).toBe(true);
    expect(report.tabs.map((tab) => tab.tabId)).toEqual([7]);
    expect(report.hint).toBeNull();
    expect(holder.role).toBe("standby");
  });

  it("reports BUSY with the busy session's name, when it will be idle, and its tabs, without taking over", async () => {
    const holder = await startBridge({ project: "alpha" });
    bridges.push(holder);
    const ext = await pairFakeExtension(holder.port);
    ext.send({ type: "tabs", tabs: [sampleTab()] });
    void ext.next((m) => m.type === "request").then((request) => {
      ext.send({ type: "response", id: (request as { id: string }).id, ok: true, result: { tabs: [sampleTab()] } });
    });
    await holder.request("refresh_tabs");
    const standby = await startBridge({ port: holder.port, project: "beta" });
    bridges.push(standby);

    const report = await callGetStatus(standby);

    expect(report.status).toBe("BUSY");
    expect(report.bridge).toMatchObject({ listening: false, role: "standby", holder: holder.session });
    expect(report.bridge.holderIdleInMs).toBeGreaterThan(5_000);
    expect(report.bridge.holderIdleInMs).toBeLessThanOrEqual(10_000);
    expect(report.hint).toMatch(new RegExp(`Figloo is working for ${escape(sessionLabel(holder.session))}; it counts as idle in about \\d+ s.*get_status or the Figma tool you need takes Figloo over`));
    // The holder's tabs give the agent a tabId for when it is its turn.
    expect(report.tabs.map((tab) => tab.tabId)).toEqual([7]);
    expect(report.tabsFresh).toBe(false);
    expect(holder.role).toBe("holder");
    expect(holder.connected).toBe(true);
    ext.ws.close();
  });

  it("after taking over from a session with no extension, says the extension is on its way and why it may be slow", async () => {
    const holder = await startBridge({ project: "alpha", serverVersion: "0.7.0" });
    bridges.push(holder);
    const standby = await startBridge({ port: holder.port, project: "beta", serverVersion: "0.9.1", extensionWaitMs: 100 });
    bridges.push(standby);

    const report = await callGetStatus(standby);

    expect(report.status).toBe("DISCONNECTED");
    expect(report.bridge).toMatchObject({ role: "holder", holder: standby.session });
    expect(report.hint).toMatch(
      new RegExp(`took Figloo over from ${escape(sessionLabel(holder.session))}, which had been idle for \\d+ s, \\d+ s ago, and the extension has not connected yet.*call get_status again.*Figloo 0\\.7\\.0 \\(older than this session's 0\\.9\\.1\\)`),
    );
  });

  it("asks for a restart while an older Figloo that cannot hand over holds the port", async () => {
    const old = createHttpServer((_req, res) => {
      res.statusCode = 404;
      res.end();
    });
    await new Promise<void>((resolve) => old.listen(0, "127.0.0.1", resolve));
    const standby = await startBridge({ port: (old.address() as AddressInfo).port });
    bridges.push(standby);

    const report = await callGetStatus(standby);

    expect(report.bridge).toMatchObject({ role: "standby", holder: null });
    expect(report.hint).toMatch(/older Figloo.*restart that session/);
    await new Promise((resolve) => old.close(resolve));
  });

  it("asks which file to use when several design tabs are open", async () => {
    const bridge = await startBridge();
    bridges.push(bridge);
    const ext = await pairFakeExtension(bridge.port);
    void ext.next((m) => m.type === "request").then((request) => {
      const tabs = [sampleTab(), sampleTab({ tabId: 8, fileKey: "def" }), sampleTab({ tabId: 9, readiness: "LOADING" })];
      ext.send({ type: "response", id: (request as { id: string }).id, ok: true, result: { tabs } });
    });

    const report = await callGetStatus(bridge);

    expect(report.status).toBe("READY");
    expect(report.hint).toBe("2 Figma design tabs are open: use the tabId in the prompt the user pasted, or ask the user which file to work on.");
    ext.ws.close();
  });

  it("lists what each tab cannot do, the tools that fail or do less there, and what the user can do", async () => {
    const bridge = await startBridge();
    bridges.push(bridge);
    const ext = await pairFakeExtension(bridge.port);
    const capabilities = sampleTab().capabilities;
    void ext.next((m) => m.type === "request").then((request) => {
      const tabs = [
        sampleTab({ readiness: "DEGRADED", access: "guest" }),
        sampleTab({ tabId: 8, readiness: "DEGRADED", access: "edit" }),
        sampleTab({ tabId: 9, uiLocale: "zh-TW", capabilities: { ...capabilities, mirrorDom: false } }),
        sampleTab({ tabId: 10, readiness: "DEGRADED", capabilities: { ...capabilities, layersPanel: false, uiCollapsed: true, mirrorDom: false } }),
        sampleTab({ tabId: 11 }),
        sampleTab({ tabId: 12, readiness: "LOADING", capabilities: { ...capabilities, mirrorDom: false } }),
        sampleTab({ tabId: 13, missingAnchors: ["rightSidebar", "pagesList"] }),
        sampleTab({ tabId: 14, readiness: "DEGRADED", access: "guest", missingAnchors: ["rightSidebar", "propertiesPanel"] }),
      ];
      ext.send({ type: "response", id: (request as { id: string }).id, ok: true, result: { tabs } });
    });

    const report = await callGetStatus(bridge);
    const codes = (tabId: number) => report.tabs.find((tab) => tab.tabId === tabId)!.limitations.map((limit) => limit.code);
    expect(codes(7)).toEqual(["GUEST"]);
    expect(codes(8)).toEqual(["EDIT_ACCESS"]);
    expect(codes(9)).toEqual(["NO_SCREEN_READER_MIRROR", "NOT_ENGLISH"]);
    // A minimized UI hides the rest, so nothing else is claimed for it.
    expect(codes(10)).toEqual(["UI_MINIMIZED"]);
    expect(codes(11)).toEqual([]);
    expect(codes(12)).toEqual([]);
    // A signed-in session without the right sidebar points at a change in Figma; a guest never has one.
    expect(codes(13)).toEqual(["UI_CHANGED"]);
    expect(report.tabs.find((tab) => tab.tabId === 13)!.limitations[0]!.detail).toMatch(/cannot find rightSidebar/);
    expect(codes(14)).toEqual(["GUEST"]);
    const guest = report.tabs[0]!.limitations[0]!;
    expect(guest.tools).toContain("inspect_nodes");
    expect(guest.tools).not.toContain("get_neighbors");
    expect(guest.fix).toMatch(/sign in/);
    expect(report.tabs[1]!.limitations[0]).toMatchObject({ tools: ["inspect_nodes", "snapshot_layer", "export_asset", "export_assets"], fix: null });
    ext.ws.close();
  });

  it("says what the one open file cannot do even when it is READY", async () => {
    const bridge = await startBridge();
    bridges.push(bridge);
    const ext = await pairFakeExtension(bridge.port);
    void ext.next((m) => m.type === "request").then((request) => {
      const tabs = [sampleTab({ capabilities: { ...sampleTab().capabilities, mirrorDom: false } })];
      ext.send({ type: "response", id: (request as { id: string }).id, ok: true, result: { tabs } });
    });

    const report = await callGetStatus(bridge);
    expect(report.status).toBe("READY");
    expect(report.hint).toMatch(/screen reader mirror is off.*get_visual_neighbors fails.*Adapt content for screen readers/);
    ext.ws.close();
  });

  it("reports NO_DESIGN_TAB when the extension is connected without Figma tabs", async () => {
    const bridge = await startBridge();
    bridges.push(bridge);
    const ext = await pairFakeExtension(bridge.port);
    void ext.next((m) => m.type === "request").then((request) => {
      ext.send({ type: "response", id: (request as { id: string }).id, ok: true, result: { tabs: [] } });
    });
    const report = await callGetStatus(bridge);
    expect(report.status).toBe("NO_DESIGN_TAB");
    expect(report.hint).toMatch(/Open a file/);
    ext.ws.close();
  });
});

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
