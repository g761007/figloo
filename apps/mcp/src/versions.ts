import { createRequire } from "node:module";

/** Compares dotted version numbers such as "0.3.0" part by part: negative when `a` is older. */
export function compareVersions(a: string, b: string): number {
  const [pa, pb] = [a, b].map((version) => version.split(".").map((part) => Number.parseInt(part, 10) || 0));
  for (let i = 0; i < Math.max(pa!.length, pb!.length); i += 1) {
    const diff = (pa![i] ?? 0) - (pb![i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * The version the build next to `moduleUrl` came from, which `pnpm build` writes to version.json
 * beside it; for older builds, and when run from src/, the package.json one folder up.
 */
export function builtVersion(moduleUrl: string): string {
  const require = createRequire(moduleUrl);
  try {
    return (require("./version.json") as { version: string }).version;
  } catch {
    return (require("../package.json") as { version: string }).version;
  }
}
