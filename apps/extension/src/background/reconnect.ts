import { HANDED_OVER_CLOSE_CODE } from "@figloo/protocol";

/**
 * Waits between attempts to reach the MCP server. The server is on loopback, so trying often costs
 * little, and a session that just took the port waits for the extension: keep the longest wait short.
 */
export const BACKOFF_MS = [1_000, 2_000, 3_000];
/** The session that took over listens within moments, and its tool call is waiting for this extension. */
export const HANDOVER_RETRY_MS = 200;
/**
 * After a server turned the extension away for its protocol. Another session's server, which may speak
 * the extension's protocol, can take the port at any time, and an older one lets go of it.
 */
export const PROTOCOL_RETRY_MS = 5_000;
/** After a server refused the pairing token: slowly, so a bad token does not hammer it. */
export const UNAUTHORIZED_RETRY_MS = 60_000;

/** How long to wait before reconnecting after a close with `code`, and the failed-attempt count to keep. */
export function reconnectDelay(code: number, wasConnected: boolean, attempts: number): { delayMs: number; attempts: number } {
  if (code === HANDED_OVER_CLOSE_CODE) return { delayMs: HANDOVER_RETRY_MS, attempts };
  if (code === 4001) return { delayMs: PROTOCOL_RETRY_MS, attempts };
  if (code === 4003) return { delayMs: UNAUTHORIZED_RETRY_MS, attempts };
  if (wasConnected) return { delayMs: BACKOFF_MS[0]!, attempts };
  return { delayMs: BACKOFF_MS[Math.min(attempts, BACKOFF_MS.length - 1)]!, attempts: attempts + 1 };
}
