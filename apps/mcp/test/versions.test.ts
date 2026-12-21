import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { builtVersion } from "../src/versions.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A package folder like apps/mcp: package.json with `version`, and an empty dist/. */
function packageDir(version: string): string {
  const dir = mkdtempSync(join(tmpdir(), "figloo-version-"));
  dirs.push(dir);
  writeFileSync(join(dir, "package.json"), JSON.stringify({ version }));
  mkdirSync(join(dir, "dist"));
  return dir;
}

const distModule = (dir: string) => pathToFileURL(join(dir, "dist", "index.js")).href;

describe("the version a build reports", () => {
  it("is what package.json said when the build ran, even after package.json changes", () => {
    const dir = packageDir("1.2.3");
    mkdirSync(join(dir, "scripts"));
    copyFileSync(new URL("../scripts/write-version.mjs", import.meta.url), join(dir, "scripts", "write-version.mjs"));
    execFileSync(process.execPath, [join(dir, "scripts", "write-version.mjs")]);
    expect(JSON.parse(readFileSync(join(dir, "dist", "version.json"), "utf8"))).toEqual({ version: "1.2.3" });

    // The checkout moves to another commit without a rebuild.
    writeFileSync(join(dir, "package.json"), JSON.stringify({ version: "2.0.0" }));
    expect(builtVersion(distModule(dir))).toBe("1.2.3");
  });

  it("falls back to package.json for a build without version.json", () => {
    const dir = packageDir("0.9.0");
    expect(builtVersion(distModule(dir))).toBe("0.9.0");
  });
});
