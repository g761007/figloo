import { HANDED_OVER_CLOSE_CODE } from "@figloo/protocol";
import { describe, expect, it } from "vitest";
import { reconnectDelay } from "../src/background/reconnect.js";

/** The waits of `count` failed attempts in a row, starting from none. */
function waits(code: number, count: number): number[] {
  const delays: number[] = [];
  let attempts = 0;
  for (let i = 0; i < count; i++) {
    const next = reconnectDelay(code, false, attempts);
    delays.push(next.delayMs);
    attempts = next.attempts;
  }
  return delays;
}

describe("reconnect delays", () => {
  it("never waits more than 3 s for a server that is not there, since a session that just took the port waits for the extension", () => {
    // 1006 is what an unreachable port or a dropped connection closes with.
    expect(waits(1006, 8)).toEqual([1_000, 2_000, 3_000, 3_000, 3_000, 3_000, 3_000, 3_000]);
    expect(Math.max(...waits(1001, 20))).toBe(3_000);
  });

  it("comes back after 1 s when a working connection drops", () => {
    expect(reconnectDelay(1006, true, 5)).toEqual({ delayMs: 1_000, attempts: 5 });
  });

  it("reconnects at once to the session a server handed over to", () => {
    expect(reconnectDelay(HANDED_OVER_CLOSE_CODE, true, 0).delayMs).toBe(200);
  });

  it("retries a protocol mismatch after 5 s, since another session's server may take the port", () => {
    expect(waits(4001, 3)).toEqual([5_000, 5_000, 5_000]);
  });

  it("still retries a refused pairing token slowly", () => {
    expect(reconnectDelay(4003, false, 0).delayMs).toBe(60_000);
  });
});
