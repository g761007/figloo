// Records the version of the code being built next to the build. A server run from dist/ reports it,
// so it stays right when package.json changes afterwards, for example when the checkout moves to
// another commit without a rebuild.
import { readFileSync, writeFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
writeFileSync(new URL("../dist/version.json", import.meta.url), `${JSON.stringify({ version })}\n`);
