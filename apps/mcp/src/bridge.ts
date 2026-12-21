import { randomUUID, timingSafeEqual } from "node:crypto";
import { createServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import { z } from "zod";
import {
  ExtensionMessageSchema,
  HANDED_OVER_CLOSE_CODE,
  PROTOCOL_VERSION,
  SessionIdentitySchema,
  TabStatusSchema,
  protocolCompatible,
  sessionLabel,
  type BridgeErrorCode,
  type BridgeOp,
  type ErrorCode,
  type ServerMessage,
  type SessionIdentity,
  type TabStatus,
} from "@figloo/protocol";
import type { ErrorInfo } from "./errors.js";
import { compareVersions } from "./versions.js";

export interface BridgeOptions {
  port: number;
  token: string;
  allowedExtensionIds: string[];
  serverVersion: string;
  /** Folder name of the project this session works in, shown to the user. */
  project: string;
  heartbeatIntervalMs?: number;
  heartbeatTimeoutMs?: number;
  /** How long after its last request the holder still counts as busy and keeps the extension. */
  idleGraceMs?: number;
  /** How long a standby server waits for the holder to answer. */
  handoverTimeoutMs?: number;
  /** After a call made this server take the port, how long the call waits for the extension to connect. */
  extensionWaitMs?: number;
  log?: (message: string) => void;
}

export interface ExtensionInfo {
  extensionVersion: string;
  userAgent: string;
  connectedAt: number;
}

export class BridgeError extends Error {
  constructor(
    readonly code: BridgeErrorCode | ErrorCode,
    message: string,
    /** Retry advice and hint for this case, where they differ from the code's usual ones. */
    readonly advice?: Pick<ErrorInfo, "retry" | "hint">,
  ) {
    super(message);
    this.name = "BridgeError";
  }
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

/** What the holder reports about itself on GET /holder and in answer to POST /handover. */
export const HolderInfoSchema = z.object({
  session: SessionIdentitySchema,
  busy: z.boolean(),
  lastActivityAt: z.number().nullable(),
  /** The tabs the extension last pushed to the holder, so a standby session can name a tabId. */
  tabs: z.array(TabStatusSchema).default([]),
  /** The connected extension's version, or null without one; holders before 0.5.0 leave it out. */
  extensionVersion: z.string().nullable().optional(),
  /** About how long until the holder counts as idle: 0 when it does, null while a request runs; older holders leave it out. */
  idleInMs: z.number().nullable().optional(),
});
type HolderInfo = z.infer<typeof HolderInfoSchema>;

type HolderAnswer = { status: number; body: unknown } | "unreachable" | "timeout";

const HANDSHAKE_TIMEOUT_MS = 5_000;
/** After the holder let go, how long the new holder keeps trying to listen. */
const RELISTEN_WINDOW_MS = 2_000;
/** After a call took the port, how long it waits for the extension to connect. */
const EXTENSION_WAIT_MS = 12_000;
/**
 * How long after a call took the port the server still expects the extension to arrive, and waits
 * for it: extensions up to 0.9.0 retry a lost connection after up to 30 s, and a rejected one after 60 s, and
 * the browser wakes an extension it has put to sleep about once a minute.
 */
const RECENT_CLAIM_MS = 65_000;
/** The idle grace holders use by default, for holders that do not say when they will be idle. */
const DEFAULT_IDLE_GRACE_MS = 10_000;
/** Advice for a call that took the port but has not seen the extension yet; the extension reconnects on its own. */
const RECONNECTING_ADVICE: Pick<ErrorInfo, "retry" | "hint"> = {
  retry: "yes",
  hint: "Figloo just took the extension over for this session, and the extension reconnects on its own within seconds; it can take up to a minute when the browser has put the extension to sleep, or with an extension from Figloo 0.9.0 or earlier. Call the tool again in a few seconds; get_status says how it stands.",
};
const MAX_BODY_BYTES = 4_096;

/**
 * Loopback WebSocket endpoint the extension connects to. Exactly one authenticated
 * extension connection is kept; a newer valid handshake replaces the previous one.
 *
 * Several agent sessions each run a server, but only one, the holder, listens on the port.
 * The others stand by without watching the port: when one of their tools or get_status needs
 * the extension, they take the port if it is free, or ask an idle holder to hand it over.
 */
export class Bridge {
  port: number;
  listening = false;
  listenError: string | null = null;
  lastDisconnectAt: number | null = null;
  lastError: string | null = null;
  /** The last extension this bridge turned away for its protocol version, until an extension connects; one without the pairing token is not recorded. */
  rejected: { reason: "protocol"; extensionVersion: string; protocolVersion: string } | null = null;
  /** When a call of this session last made it take the port, and from whom; null after it handed the port over. */
  claim: Claim | null = null;
  /** This server's session; index.ts fills in `client` once the MCP client initialized. */
  readonly session: SessionIdentity;

  private readonly options: BridgeOptions &
    Required<Pick<BridgeOptions, "heartbeatIntervalMs" | "heartbeatTimeoutMs" | "idleGraceMs" | "handoverTimeoutMs" | "extensionWaitMs" | "log">>;
  private http: Server | null = null;
  private wss: WebSocketServer | null = null;
  private client: WebSocket | null = null;
  private info: ExtensionInfo | null = null;
  private tabs: TabStatus[] = [];
  private tabsUpdatedAt: number | null = null;
  private lastSeen = 0;
  private heartbeat: NodeJS.Timeout | null = null;
  private readonly pending = new Map<string, Pending>();
  /** The session holding the port while this server stands by, when known, and its tabs. */
  private otherHolder: SessionIdentity | null = null;
  private otherTabs: TabStatus[] = [];
  /** While standing by: about how long until the holder that refused a handover counts as idle, null while its request runs. */
  private otherIdleInMs: number | null | undefined = undefined;
  private inflight = 0;
  private lastActivityAt: number | null = null;
  private rejectedAt: number | null = null;
  private listenAttempt: Promise<boolean> | null = null;
  private acquiring: Promise<void> | null = null;
  private releasing: Promise<void> | null = null;
  private stopped = false;

  constructor(options: BridgeOptions) {
    this.options = {
      heartbeatIntervalMs: 20_000,
      heartbeatTimeoutMs: 45_000,
      idleGraceMs: DEFAULT_IDLE_GRACE_MS,
      handoverTimeoutMs: 2_000,
      extensionWaitMs: EXTENSION_WAIT_MS,
      log: (message) => console.error(`[figloo] ${message}`),
      ...options,
    };
    this.port = options.port;
    this.session = { client: null, project: options.project, pid: process.pid, startedAt: Date.now(), serverVersion: options.serverVersion };
  }

  get role(): "holder" | "standby" {
    return this.listening ? "holder" : "standby";
  }

  /** The session the extension serves: this one while it holds the port. */
  get holder(): SessionIdentity | null {
    return this.listening ? this.session : this.otherHolder;
  }

  get connected(): boolean {
    return this.client !== null && this.client.readyState === WebSocket.OPEN && this.info !== null;
  }

  get extension(): ExtensionInfo | null {
    return this.info;
  }

  /**
   * While standing by after a holder refused to hand over: about how long until it counts as idle,
   * or null while its request runs; undefined when no holder refused.
   */
  get holderIdleInMs(): number | null | undefined {
    return this.listening ? undefined : this.otherIdleInMs;
  }

  /** While standing by, the holder's tabs as of the last refused handover. */
  getTabs(): { tabs: TabStatus[]; updatedAt: number | null } {
    if (!this.listening) return { tabs: this.otherTabs, updatedAt: null };
    return { tabs: this.tabs, updatedAt: this.tabsUpdatedAt };
  }

  /**
   * Takes the port when it is free, or stands by when another session holds it; `listenError` records why.
   * A standby server does not watch the port: it takes it when one of its calls needs the extension.
   */
  async start(): Promise<void> {
    if (await this.tryListen()) return;
    this.options.log(`bridge on standby: ${this.listenError}; takes the port when this session needs Figma`);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    await this.closeServer(1001, "server shutting down");
  }

  /**
   * Sends a request to the extension and resolves with its `result`. A standby server first
   * asks the holder to hand over the port; a busy holder makes this fail with BUSY.
   */
  async request(op: BridgeOp, params?: Record<string, unknown>, timeoutMs = 3_000, tabId?: number): Promise<unknown> {
    this.inflight += 1;
    const startedAt = Date.now();
    try {
      await this.prepare();
      if (!this.connected) throw this.notConnected(startedAt);
      const id = randomUUID();
      const message: ServerMessage = { type: "request", id, op, ...(tabId !== undefined ? { tabId } : {}), ...(params ? { params } : {}) };
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new BridgeError("TIMEOUT", `${op} timed out after ${timeoutMs}ms`));
        }, timeoutMs);
        this.pending.set(id, { resolve, reject, timer });
        this.send(message);
      });
    } finally {
      this.inflight -= 1;
      this.lastActivityAt = Date.now();
    }
  }

  /**
   * For get_status: takes the port and waits for the extension the way a tool call does, and counts
   * as one, but returns what stopped it, such as a busy holder, for the report instead of throwing.
   */
  async claimForStatus(): Promise<BridgeError | null> {
    this.inflight += 1;
    try {
      await this.prepare();
      return null;
    } catch (error) {
      if (error instanceof BridgeError) return error;
      throw error;
    } finally {
      this.inflight -= 1;
      this.lastActivityAt = Date.now();
    }
  }

  /** Whether a call made this server take the port recently enough that the extension may still be on its way. */
  get recentlyClaimed(): boolean {
    return this.listening && this.claim !== null && Date.now() - this.claim.at < RECENT_CLAIM_MS;
  }

  /** Becomes the holder, and after a recent takeover gives the extension time to connect. */
  private async prepare(): Promise<void> {
    if (this.releasing) await this.releasing;
    if (!this.listening) await this.takeOver();
    if (!this.connected && this.recentlyClaimed) await this.waitForExtension();
  }

  /** Waits for the extension, but not past the port being let go or the extension being turned away. */
  private async waitForExtension(): Promise<void> {
    const rejectedAt = this.rejectedAt;
    const deadline = Date.now() + this.options.extensionWaitMs;
    while (!this.connected && this.listening && this.rejectedAt === rejectedAt && Date.now() < deadline) await sleep(50);
  }

  /** Why a call that started at `startedAt` cannot reach the extension, with advice that fits how recently this server took the port. */
  private notConnected(startedAt: number): BridgeError {
    // Turned away during this call: say why rather than that it is not connected.
    if (this.rejected && this.rejectedAt !== null && this.rejectedAt >= startedAt && this.lastError) {
      return new BridgeError("PROTOCOL_MISMATCH", this.lastError);
    }
    if (!this.listening) return new BridgeError("NOT_CONNECTED", `this session does not hold port ${this.port}; call get_status`);
    if (this.recentlyClaimed && this.claim) {
      const seconds = Math.round((Date.now() - this.claim.at) / 1000);
      const what = this.claim.from ? `took Figloo over from ${sessionLabel(this.claim.from)}` : `took the free port ${this.port}`;
      return new BridgeError("NOT_CONNECTED", `this session ${what} ${seconds} s ago, and the extension has not connected yet`, RECONNECTING_ADVICE);
    }
    return new BridgeError("NOT_CONNECTED", "extension is not connected");
  }

  /** About how long until this holder counts as idle: 0 when it does, null while a request runs. */
  private get idleInMs(): number | null {
    if (this.inflight > 0) return null;
    if (this.lastActivityAt === null) return 0;
    return Math.max(0, this.lastActivityAt + this.options.idleGraceMs - Date.now());
  }

  private get busy(): boolean {
    return this.idleInMs !== 0;
  }

  private holderInfo(): HolderInfo {
    return {
      session: this.session,
      busy: this.busy,
      lastActivityAt: this.lastActivityAt,
      tabs: this.tabs,
      extensionVersion: this.connected ? (this.info?.extensionVersion ?? null) : null,
      idleInMs: this.idleInMs,
    };
  }

  /** Listens on the port once; concurrent callers share the attempt. */
  private tryListen(): Promise<boolean> {
    if (this.listening) return Promise.resolve(true);
    if (this.stopped) return Promise.resolve(false);
    this.listenAttempt ??= this.openServer().finally(() => {
      this.listenAttempt = null;
    });
    return this.listenAttempt;
  }

  private openServer(): Promise<boolean> {
    return new Promise((resolve) => {
      const http = createServer((req, res) => this.handleHttp(req, res));
      const wss = new WebSocketServer({ noServer: true });
      http.on("upgrade", (req, socket, head) => this.handleUpgrade(wss, req, socket, head));
      http.on("error", (error: NodeJS.ErrnoException) => {
        if (this.http === http) {
          this.lastError = error.message;
          return;
        }
        this.listenError = error.code === "EADDRINUSE" ? `port ${this.port} is already in use by another process` : error.message;
        wss.close();
        resolve(false);
      });
      http.listen(this.port, "127.0.0.1", () => {
        if (this.stopped) {
          http.close();
          resolve(false);
          return;
        }
        this.port = (http.address() as AddressInfo).port;
        this.http = http;
        this.wss = wss;
        this.listening = true;
        this.listenError = null;
        this.otherHolder = null;
        this.otherTabs = [];
        this.otherIdleInMs = undefined;
        this.options.log(`bridge listening on ws://127.0.0.1:${this.port}`);
        resolve(true);
      });
    });
  }

  /** Stops listening: no new connections, then every socket closes with `code`. */
  private async closeServer(code: number, reason: string): Promise<void> {
    const http = this.http;
    const wss = this.wss;
    this.http = null;
    this.wss = null;
    this.listening = false;
    this.stopHeartbeat();
    if (!http) return;
    const closed = new Promise<void>((resolve) => http.close(() => resolve()));
    await Promise.all([...(wss?.clients ?? [])].map((ws) => closeSocket(ws, code, reason)));
    wss?.close();
    http.closeAllConnections();
    await closed;
  }

  private takeOver(): Promise<void> {
    this.acquiring ??= this.acquire().finally(() => {
      this.acquiring = null;
    });
    return this.acquiring;
  }

  /** Takes the port, free or from an idle holder; the caller then waits for the extension. */
  private async acquire(): Promise<void> {
    let from: HolderInfo | null = null;
    // Two rounds: a third server may grab the port between the holder letting go and this one listening.
    for (let round = 0; round < 2 && !(await this.tryListen()); round++) {
      const answer = await this.askHolder("POST", "/handover", this.session);
      const info = typeof answer === "object" ? HolderInfoSchema.safeParse(answer.body) : null;
      if (typeof answer === "object" && answer.status === 409 && info?.success) {
        this.otherHolder = info.data.session;
        this.otherTabs = info.data.tabs;
        this.otherIdleInMs = idleInOf(info.data);
        throw new BridgeError("BUSY", `Figloo is working for ${sessionLabel(info.data.session)}; ${whenIdle(this.otherIdleInMs)}`);
      }
      // Any other answer: what an earlier refusal said about the holder and its tabs no longer holds.
      this.otherHolder = null;
      this.otherTabs = [];
      this.otherIdleInMs = undefined;
      if (answer === "unreachable") continue;
      if (typeof answer === "object" && answer.status === 503) throw new BridgeError("BUSY", "Figloo is switching to another session; try again in a few seconds.");
      if (typeof answer !== "object" || answer.status !== 200) throw this.holderProblem(answer);
      if (info?.success) from = info.data;
      const deadline = Date.now() + RELISTEN_WINDOW_MS;
      while (!(await this.tryListen()) && Date.now() < deadline) await sleep(100);
    }
    if (!this.listening) {
      throw new BridgeError("NOT_CONNECTED", `could not take port ${this.port} from the session holding it; call get_status`, {
        retry: "yes",
        hint: "Another session's server took the port first. Call get_status, which takes Figloo over once that session is idle.",
      });
    }
    const now = Date.now();
    this.claim = from
      ? { at: now, from: from.session, fromIdleMs: now - (from.lastActivityAt ?? from.session.startedAt), fromExtensionVersion: from.extensionVersion ?? null }
      : { at: now, from: null, fromIdleMs: null, fromExtensionVersion: null };
    this.options.log(from ? `took over the bridge on port ${this.port} from ${sessionLabel(from.session)}` : `took the free port ${this.port}`);
  }

  /** Explains an answer from the port's holder that is neither a handover nor a busy holder. */
  private holderProblem(answer: HolderAnswer): BridgeError {
    if (answer === "timeout") {
      return new BridgeError("NOT_CONNECTED", `the session holding Figloo on port ${this.port} did not answer; ask the user to close that session`);
    }
    if (answer !== "unreachable" && answer.status === 404) {
      return new BridgeError(
        "NOT_CONNECTED",
        `port ${this.port} is held by another session running an older Figloo that cannot hand over; ask the user to restart that session`,
      );
    }
    if (answer !== "unreachable" && answer.status === 401) {
      return new BridgeError("NOT_CONNECTED", `the session holding port ${this.port} rejected this session's pairing token; its Figloo uses another config`);
    }
    return new BridgeError("NOT_CONNECTED", `unexpected answer from the session holding port ${this.port}: ${answer === "unreachable" ? "unreachable" : `HTTP ${answer.status}`}`);
  }

  private askHolder(method: "GET" | "POST", path: string, body?: unknown): Promise<HolderAnswer> {
    return new Promise((resolve) => {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const req = httpRequest(
        {
          host: "127.0.0.1",
          port: this.port,
          method,
          path,
          agent: false,
          headers: {
            authorization: `Bearer ${this.options.token}`,
            ...(payload ? { "content-type": "application/json", "content-length": Buffer.byteLength(payload) } : {}),
          },
        },
        (res) => {
          let text = "";
          res.setEncoding("utf8");
          res.on("data", (chunk: string) => (text += chunk));
          res.on("end", () => {
            clearTimeout(timer);
            resolve({ status: res.statusCode ?? 0, body: parseJson(text) });
          });
        },
      );
      const timer = setTimeout(() => {
        resolve("timeout");
        req.destroy();
      }, this.options.handoverTimeoutMs);
      req.on("error", () => {
        clearTimeout(timer);
        resolve("unreachable");
      });
      req.end(payload);
    });
  }

  /** GET /holder and POST /handover for other sessions' servers; anything else is 404 as before. */
  private handleHttp(req: IncomingMessage, res: ServerResponse): void {
    const route = `${req.method} ${(req.url ?? "/").split("?")[0]}`;
    if (route !== "GET /holder" && route !== "POST /handover") return reply(res, 404);
    // Browsers always send Origin on these requests, so a web page cannot use them even with the token.
    if (req.headers.origin !== undefined) return reply(res, 403, { error: "requests from web pages are refused" });
    const auth = req.headers.authorization ?? "";
    if (!auth.startsWith("Bearer ") || !tokenMatches(auth.slice("Bearer ".length), this.options.token)) {
      return reply(res, 401, { error: "pairing token rejected" });
    }
    if (route === "GET /holder") return reply(res, 200, this.holderInfo());

    let text = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => {
      text += chunk;
      if (text.length > MAX_BODY_BYTES) req.destroy();
    });
    req.on("end", () => {
      const requester = SessionIdentitySchema.safeParse(parseJson(text));
      if (!requester.success) return reply(res, 400, { error: "the body must be the requesting session" });
      if (!this.listening || this.releasing) return reply(res, 503, { error: "already handing over" });
      if (this.busy) {
        this.options.log(`kept the bridge: ${sessionLabel(requester.data)} asked for it while this session is busy`);
        return reply(res, 409, this.holderInfo());
      }
      const handover = new Promise<void>((resolve) => {
        // Keep the port when the answer never went out, for example because the requester gave up.
        res.on("close", () => (res.writableFinished ? void this.handOver(requester.data).finally(resolve) : resolve()));
      });
      this.releasing = handover.finally(() => {
        this.releasing = null;
      });
      reply(res, 200, this.holderInfo());
    });
  }

  private async handOver(to: SessionIdentity): Promise<void> {
    this.options.log(`handing the bridge over to ${sessionLabel(to)}`);
    this.otherHolder = to;
    this.claim = null;
    await this.closeServer(HANDED_OVER_CLOSE_CODE, "handed over to another session");
    this.listenError = null;
  }

  /**
   * Lets go of the port after the extension turned this server away for speaking an older protocol, so
   * that a session running a newer Figloo can serve it. Listens again only for this session's own calls.
   */
  private yieldPort(): void {
    if (!this.listening || this.releasing || this.connected) return;
    this.options.log(`letting go of port ${this.port}: the extension speaks a newer protocol than this server; this session takes the port again only for its own calls`);
    this.otherHolder = null;
    this.otherTabs = [];
    this.releasing = this.closeServer(1001, "server too old for the extension").finally(() => {
      this.releasing = null;
    });
  }

  private handleUpgrade(wss: WebSocketServer, req: IncomingMessage, socket: Duplex, head: Buffer): void {
    const origin = req.headers.origin ?? "";
    const allowed = this.options.allowedExtensionIds.some((id) => origin === `chrome-extension://${id}`);
    if (!allowed) {
      this.options.log(`rejected connection from origin "${origin}"`);
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => this.handleConnection(ws));
  }

  private handleConnection(ws: WebSocket): void {
    let authenticated = false;
    const handshakeTimer = setTimeout(() => {
      if (!authenticated) this.fail(ws, "UNAUTHORIZED", "no hello within the handshake timeout", 4008);
    }, HANDSHAKE_TIMEOUT_MS);

    ws.on("message", (data) => {
      let json: unknown;
      try {
        json = JSON.parse(data.toString());
      } catch {
        this.fail(ws, "BAD_MESSAGE", "message is not JSON", 4002);
        return;
      }
      const parsed = ExtensionMessageSchema.safeParse(json);
      if (!parsed.success) {
        this.fail(ws, "BAD_MESSAGE", "message does not match the protocol schema", 4002);
        return;
      }
      const message = parsed.data;
      if (!authenticated) {
        if (message.type !== "hello") {
          this.fail(ws, "UNAUTHORIZED", "first message must be hello", 4003);
          return;
        }
        // First, so that a local process without the pairing token cannot change what get_status
        // reports, cut short a wait for the extension, or make this server let go of the port.
        if (!tokenMatches(message.token, this.options.token)) {
          this.refuse(ws, "UNAUTHORIZED", "pairing token rejected", 4003);
          return;
        }
        if (!protocolCompatible(message.protocolVersion, PROTOCOL_VERSION)) {
          this.rejected = { reason: "protocol", extensionVersion: message.extensionVersion, protocolVersion: message.protocolVersion };
          this.rejectedAt = Date.now();
          const serverOlder = compareVersions(message.protocolVersion, PROTOCOL_VERSION) > 0;
          const detail = `extension ${message.extensionVersion} speaks protocol ${message.protocolVersion}, server ${this.options.serverVersion} speaks ${PROTOCOL_VERSION}; update ${serverOlder ? "the MCP server" : "the extension"}`;
          this.fail(ws, "PROTOCOL_MISMATCH", detail, 4001);
          if (serverOlder) this.yieldPort();
          return;
        }
        authenticated = true;
        clearTimeout(handshakeTimer);
        this.adopt(ws, { extensionVersion: message.extensionVersion, userAgent: message.userAgent, connectedAt: Date.now() });
        return;
      }
      if (this.client !== ws) return; // A replaced connection must not touch shared state.
      this.lastSeen = Date.now();
      switch (message.type) {
        case "ping":
          this.send({ type: "pong", t: message.t });
          return;
        case "tabs":
          this.tabs = message.tabs;
          this.tabsUpdatedAt = Date.now();
          return;
        case "response": {
          const pending = this.pending.get(message.id);
          if (!pending) return;
          this.pending.delete(message.id);
          clearTimeout(pending.timer);
          if (message.ok) pending.resolve(message.result);
          else pending.reject(new BridgeError(message.error?.code ?? "INTERNAL", message.error?.message ?? "request failed"));
          return;
        }
        default:
          return;
      }
    });

    ws.on("close", (code, reason) => {
      clearTimeout(handshakeTimer);
      if (this.client === ws) this.dropClient(`connection closed (${code} ${reason.toString()})`.trim());
    });
    ws.on("error", (error) => {
      this.lastError = error.message;
    });
  }

  private adopt(ws: WebSocket, info: ExtensionInfo): void {
    if (this.client && this.client !== ws) {
      const previous = this.client;
      this.client = null;
      previous.close(4000, "replaced by a newer connection");
      this.options.log("replaced the previous extension connection");
    }
    this.client = ws;
    this.info = info;
    this.lastSeen = Date.now();
    this.lastError = null;
    this.rejected = null;
    this.send({
      type: "welcome",
      protocolVersion: PROTOCOL_VERSION,
      serverVersion: this.options.serverVersion,
      heartbeatIntervalMs: this.options.heartbeatIntervalMs,
      session: this.session,
    });
    this.startHeartbeat();
    this.options.log(`extension ${info.extensionVersion} connected`);
  }

  private dropClient(reason: string): void {
    this.stopHeartbeat();
    this.client = null;
    this.info = null;
    this.tabs = [];
    this.tabsUpdatedAt = null;
    this.lastDisconnectAt = Date.now();
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(new BridgeError("NOT_CONNECTED", reason));
      this.pending.delete(id);
    }
    this.options.log(`extension disconnected: ${reason}`);
  }

  private fail(ws: WebSocket, code: BridgeErrorCode, message: string, closeCode: number): void {
    this.lastError = message;
    this.refuse(ws, code, message, closeCode);
  }

  /** Closes a connection with `code` without recording it as the bridge's last error. */
  private refuse(ws: WebSocket, code: BridgeErrorCode, message: string, closeCode: number): void {
    this.options.log(`closing connection: ${code} ${message}`);
    const error: ServerMessage = { type: "error", code, message };
    try {
      ws.send(JSON.stringify(error));
    } catch {
      // The socket may already be gone; closing below is enough.
    }
    ws.close(closeCode, code);
  }

  private send(message: ServerMessage): void {
    if (this.client?.readyState === WebSocket.OPEN) this.client.send(JSON.stringify(message));
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeat = setInterval(() => {
      if (!this.client) return;
      if (Date.now() - this.lastSeen > this.options.heartbeatTimeoutMs) {
        this.options.log("extension heartbeat timed out");
        this.client.terminate();
        return;
      }
      this.send({ type: "ping", t: Date.now() });
    }, this.options.heartbeatIntervalMs);
  }

  private stopHeartbeat(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
  }
}

/** A call that took the port: when, and from which session, how long it had been idle, and its extension. */
export interface Claim {
  at: number;
  from: SessionIdentity | null;
  /** How long that session had gone without a request, or since it started when it never had one. */
  fromIdleMs: number | null;
  fromExtensionVersion: string | null;
}

/** About how long until a holder counts as idle, for holders that do not say so with the default grace. */
function idleInOf(info: HolderInfo): number | null {
  if (info.idleInMs !== undefined) return info.idleInMs;
  if (!info.busy) return 0;
  const left = info.lastActivityAt === null ? 0 : info.lastActivityAt + DEFAULT_IDLE_GRACE_MS - Date.now();
  // Busy past the grace means a request is still running.
  return left > 0 ? left : null;
}

/** When a busy holder will let go, for messages. */
function whenIdle(idleInMs: number | null | undefined): string {
  if (idleInMs === null || idleInMs === undefined) return "a request is running there, so try again in a few seconds.";
  return `it counts as idle in about ${Math.max(1, Math.ceil(idleInMs / 1000))} s, so try again then.`;
}

function tokenMatches(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function reply(res: ServerResponse, status: number, body?: unknown): void {
  res.statusCode = status;
  res.setHeader("connection", "close");
  if (body === undefined) {
    res.end();
    return;
  }
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(body));
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Closes a socket with `code`, waiting briefly for the peer so the code arrives before the server goes away. */
function closeSocket(ws: WebSocket, code: number, reason: string): Promise<void> {
  if (ws.readyState === WebSocket.CLOSED) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      ws.terminate();
      resolve();
    }, 1_000);
    ws.once("close", () => {
      clearTimeout(timer);
      resolve();
    });
    ws.close(code, reason);
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
