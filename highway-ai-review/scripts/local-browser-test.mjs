import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { access, copyFile, mkdir, mkdtemp, readdir } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

await mkdir(".test-runs", { recursive: true });
const resume = process.env.HIGHWAY_TEST_RESUME;
if (resume && (!process.argv.includes("--phase2-mobile") || !/^next-browser-[a-zA-Z0-9]+$/.test(resume))) {
  throw new Error("續跑只接受既有第二階段驗收目錄");
}
const dir = resume ? path.resolve(".test-runs", resume) : await mkdtemp(path.resolve(".test-runs", "next-browser-"));
if (resume) await access(path.join(dir, "phase2-actual-response.json"));
const port = process.env.HIGHWAY_TEST_PORT || "38241";
const mode = process.argv.includes("--dev") ? "dev" : "start";
const phase2 = process.argv.includes("--phase2-mobile");
const phase3 = process.argv.includes("--phase3-browser");
if (phase3) {
  const seedName = process.env.HIGHWAY_PHASE3_BROWSER_SEED;
  if (!seedName || !/^phase3-browser-seed-\d{6}$/.test(seedName)) throw new Error("第三階段需指定已驗收的合成案件快照");
  const seed = path.resolve(".test-runs", seedName);
  await access(path.join(seed, "db.json"));
  for (const filename of await readdir(seed)) {
    if (filename === "db.json" || /^pdf-[a-z0-9-]+\.pdf$/.test(filename)) {
      await copyFile(path.join(seed, filename), path.join(dir, filename));
    }
  }
}
if (phase2 && !resume && !process.env.GEMINI_API_KEY) throw new Error("第二階段驗收須注入已核准的 Gemini 測試金鑰");
const origin = "http://127.0.0.1:" + port;
const env = {
  ...process.env, HIGHWAY_MODE: "demo", DEMO_STORAGE: "local", DEMO_LOCAL_DIR: dir,
  DEMO_ACCESS_USER: "browser-check", DEMO_ACCESS_PASSWORD: randomBytes(24).toString("hex"),
  DEMO_SESSION_SECRET: randomBytes(32).toString("hex"), DEMO_ALLOW_RESET: "false", DEMO_ALLOW_GEMINI: phase2 && !resume ? "true" : "false",
  HIGHWAY_TEST_URL: origin, HIGHWAY_TEST_LABEL: path.basename(dir),
};
for (const key of ["GOOGLE_SPREADSHEET_ID", "GOOGLE_PRIVATE_KEY", "GOOGLE_SERVICE_ACCOUNT_EMAIL",
  "DRIVE_CONTRACTS_FOLDER_ID", "DRIVE_SUBMISSIONS_FOLDER_ID"]) delete env[key];
if (phase2) env.GEMINI_MODEL = "gemini-3.5-flash-lite";
else delete env.GEMINI_API_KEY;
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", mode, "-H", "127.0.0.1", "-p", port], {
  stdio: "inherit", env, windowsHide: true,
});
const stop = () => server.kill();
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
try {
  for (let attempt = 0; ; attempt++) {
    if (server.exitCode !== null || server.signalCode !== null || attempt === 90) throw new Error("Next.js 未成功啟動");
    const ready = await fetch(origin, { signal: AbortSignal.timeout(1500) }).catch(() => null);
    if (ready?.status === 401) break;
    await delay(1000);
  }
  const testEnv = { ...env };
  delete testEnv.GEMINI_API_KEY;
  const testScript = phase3 ? "scripts/phase3-browser.mjs" : phase2 ? "scripts/phase2-mobile.mjs" : "scripts/browser-acceptance.mjs";
  const test = spawn(process.execPath, [testScript], {
    env: testEnv, stdio: "inherit", windowsHide: true,
  });
  const outcome = await new Promise((resolve, reject) => { test.once("error", reject); test.once("exit", resolve); });
  process.exitCode = outcome ?? 1;
} finally {
  stop();
}
