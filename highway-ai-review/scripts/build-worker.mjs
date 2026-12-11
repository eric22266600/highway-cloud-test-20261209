import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../node_modules/@opennextjs/cloudflare/dist/cli/index.js", import.meta.url));
const env = { ...process.env };
if (process.platform === "win32") {
  // OpenNext's Windows config loader constructs file URLs directly. Use a directory without #.
  const scratch = path.resolve(".test-runs", "opennext-tmp");
  mkdirSync(scratch, { recursive: true });
  Object.assign(env, { TEMP: scratch, TMP: scratch });
}
const build = spawnSync(process.execPath, [cli, "build", ...process.argv.slice(2)], { stdio: "inherit", env });
if (build.error) throw build.error;
process.exitCode = build.status ?? 1;
