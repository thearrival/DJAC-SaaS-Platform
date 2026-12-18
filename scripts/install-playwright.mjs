import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("../", import.meta.url));
// @playwright/test is already a pinned devDependency; install the browser
// binaries rather than adding a duplicate `playwright` package.
const install = execSync("pnpm exec playwright install chromium", {
  cwd: repoRoot,
  stdio: "inherit",
});
void install;
console.log("playwright browsers installed");
