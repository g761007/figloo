import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { EXTENSION_ID } from "@figloo/protocol";
import { DEFAULT_SNAPSHOT_TTL_HOURS } from "./snapshots.js";

export const DEFAULT_PORT = 47129;

export interface Config {
  token: string;
  port: number;
  allowedExtensionIds: string[];
  /** How long a page snapshot is used before it is read from Figma again. */
  snapshotTtlHours: number;
}

/**
 * Whether the user turned list_comments on with "comments": true in the config file. Off by default,
 * since comments are other people's words and names. Read on every call, so no restart is needed.
 */
export function commentsEnabled(): boolean {
  try {
    return (JSON.parse(readFileSync(configPath(), "utf8")) as { comments?: unknown }).comments === true;
  } catch {
    return false;
  }
}

export function configDir(): string {
  return process.env.FIGLOO_CONFIG_DIR ?? join(homedir(), ".figloo");
}

export function configPath(): string {
  return join(configDir(), "config.json");
}

/** Folder name of the project the agent session works in, which tells sessions apart for the user. */
export function projectName(): string {
  return basename(process.env.CLAUDE_PROJECT_DIR || process.cwd());
}

/** Reads ~/.figloo/config.json, creating it with a fresh pairing token on first run. */
export function loadOrCreateConfig(): Config {
  const path = configPath();
  let stored: Partial<Config> = {};
  try {
    stored = JSON.parse(readFileSync(path, "utf8")) as Partial<Config>;
  } catch {
    // Missing or unreadable: fall through and create a new file.
  }
  const config: Config = {
    token: typeof stored.token === "string" && stored.token.length > 0 ? stored.token : randomBytes(24).toString("base64url"),
    port: typeof stored.port === "number" ? stored.port : DEFAULT_PORT,
    allowedExtensionIds: Array.isArray(stored.allowedExtensionIds) ? stored.allowedExtensionIds : [EXTENSION_ID],
    snapshotTtlHours: typeof stored.snapshotTtlHours === "number" && stored.snapshotTtlHours > 0 ? stored.snapshotTtlHours : DEFAULT_SNAPSHOT_TTL_HOURS,
  };
  if (process.env.FIGLOO_PORT) config.port = Number(process.env.FIGLOO_PORT);
  if (stored.token !== config.token || stored.port === undefined || stored.allowedExtensionIds === undefined) {
    mkdirSync(configDir(), { recursive: true, mode: 0o700 });
    // Settings the user added, such as snapshotTtlHours, stay as they are.
    writeFileSync(path, JSON.stringify({ ...stored, token: config.token, port: stored.port ?? DEFAULT_PORT, allowedExtensionIds: config.allowedExtensionIds }, null, 2) + "\n", { mode: 0o600 });
    chmodSync(path, 0o600);
  }
  return config;
}
