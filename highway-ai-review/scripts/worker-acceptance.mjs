import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

const port = process.env.HIGHWAY_TEST_PORT ?? "38263";
const origin = "http://127.0.0.1:" + port;
const username = "worker-local-check";
const password = randomBytes(24).toString("hex");
const secret = randomBytes(32).toString("hex");
const auth = "Basic " + Buffer.from(username + ":" + password).toString("base64");
await mkdir(".test-runs", { recursive: true });
const directory = await mkdtemp(path.resolve(".test-runs", "worker-"));
const envFile = path.join(directory, "test.vars");
await writeFile(envFile,
  "DEMO_ACCESS_USER=" + username + "\nDEMO_ACCESS_PASSWORD=" + password +
  "\nDEMO_SESSION_SECRET=" + secret + "\n", { flag: "wx", mode: 0o600 });

function wrangler(...args) {
  return spawn(process.execPath, ["node_modules/wrangler/bin/wrangler.js", ...args], {
    stdio: "inherit", windowsHide: true, env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
  });
}

async function send(endpoint, { method = "GET", cookie, body, status = 200, authenticated = true } = {}) {
  const headers = new Headers({ origin });
  if (authenticated) headers.set("authorization", auth);
  if (cookie) headers.set("cookie", cookie);
  if (body && !(body instanceof FormData)) headers.set("content-type", "application/json");
  const res = await fetch(origin + endpoint, {
    method, headers, signal: AbortSignal.timeout(20000),
    body: body instanceof FormData ? body : body && JSON.stringify(body),
  });
  if (status !== null) assert.equal(res.status, status, endpoint + " " + await (res.ok ? "" : res.clone().text()));
  return res;
}

async function login(role, email) {
  const result = await send("/api/session", { method: "POST", body: { role, email } });
  return result.headers.get("set-cookie").split(";")[0];
}

async function start() {
  const server = wrangler("dev", "--local", "--ip", "127.0.0.1", "--port", port, "--persist-to", directory, "--env-file", envFile);
  for (let attempt = 0; attempt < 60; attempt++) {
    if (server.exitCode !== null || server.signalCode !== null) throw new Error("Wrangler 未成功啟動");
    const probe = await fetch(origin, { signal: AbortSignal.timeout(1500) }).catch(() => null);
    if (probe?.status === 401) return server;
    await delay(1000);
  }
  server.kill();
  throw new Error("Wrangler 本機預覽逾時");
}

async function stop(server) {
  if (server?.exitCode === null && server.signalCode === null) {
    const exited = once(server, "exit");
    server.kill();
    await exited;
  }
}

const migration = wrangler("d1", "migrations", "apply", "DEMO_DB", "--local", "--persist-to", directory);
assert.equal((await once(migration, "exit"))[0], 0);
const phase3 = process.env.HIGHWAY_PHASE3_BROWSER_SEED;
let paired;
if (phase3) {
  if (!/^phase3-browser-seed-\d{6}$/.test(phase3)) throw new Error("第三階段 Worker 僅接受隔離驗收快照");
  const seed = path.resolve(".test-runs", phase3);
  const data = (await readFile(path.join(seed, "db.json"), "utf8"));
  const snapshot = JSON.parse(data);
  const files = new Map();
  const quote = (value) => "'" + value.replaceAll("'", "''") + "'";
  const statements = [`UPDATE demo_state SET revision=1, document=${quote(data)} WHERE id=1;`];
  for (const filename of await readdir(seed)) {
    if (!/^pdf-[a-z0-9-]+\.pdf$/.test(filename)) continue;
    const id = filename.slice(0, -4);
    const bytes = await readFile(path.join(seed, filename));
    files.set(id, bytes);
    statements.push(`INSERT INTO demo_files (file_id, part, bytes) VALUES (${quote(id)},0,${quote(bytes.toString("base64"))});`);
  }
  const seedFile = path.join(directory, "phase3-seed.sql");
  await writeFile(seedFile, statements.join("\n"), { flag: "wx" });
  const importSeed = wrangler("d1", "execute", "DEMO_DB", "--local", "--persist-to", directory, "--file", seedFile);
  assert.equal((await once(importSeed, "exit"))[0], 0);
  const ordinary = snapshot.submissions.find(({ doc_title }) => doc_title === "第三階段一般案件");
  const versions = snapshot.submission_versions.filter(({ submission_id }) => submission_id === ordinary.submission_id);
  paired = { files, versions };
}
let server;
try {
  server = await start();
  if (paired) {
    const engineer = await login("engineer", "eng.wang@freeway.gov.tw");
    const [v1, v2] = paired.versions;
    const current = (await (await send("/api/state", { cookie: engineer })).json()).data;
    const newFinding = current.review_findings.find(({ version_id }) => version_id === v2.version_id);
    await send("/api/findings", { method: "PATCH", cookie: engineer, body: { finding_id: newFinding.finding_id,
      engineer_decision: "ADOPT", engineer_comment: "第三階段 Worker 本機儲存驗收。" } });
    await stop(server);
    server = await start();
    const saved = (await (await send("/api/state", { cookie: engineer })).json()).data;
    assert.equal(saved.review_findings.find(({ finding_id }) => finding_id === newFinding.finding_id).engineer_decision, "ADOPT");
    const logs = saved.version_diff_logs.filter(({ to_version_id }) => to_version_id === v2.version_id);
    assert.deepEqual(logs.map(({ fix_status }) => fix_status).sort(), ["FIXED", "UNAUTHORIZED_EDIT", "UNFIXED"]);
    for (const { drive_file_id } of [v1, v2]) {
      const bytes = Buffer.from(await (await send("/api/files/" + drive_file_id, { cookie: engineer })).arrayBuffer());
      assert.deepEqual(bytes, paired.files.get(drive_file_id));
    }
    console.log("PASS 第三階段 workerd／D1｜一般案件兩版、差異及覆核寫入在重啟後可查回");
  } else {
  await send("/", { status: 401, authenticated: false });
  await send("/_next/static/test.js", { status: 401, authenticated: false });
  const homepage = await (await send("/")).text();
  const asset = homepage.match(/<script\b[^>]*\bsrc="(\/_next\/static\/[^"]+)"/)?.[1];
  assert.ok(asset, "首頁應引用實際 Next.js 靜態程式");
  await send(asset, { status: 401, authenticated: false });
  await send(asset);
  const eng = await login("engineer", "eng.wang@freeway.gov.tw");
  const second = await login("vendor", "vendor2@xyz-const.com.tw");
  const first = await login("vendor", "vendor@abc-const.com.tw");
  await send("/api/files/demo-vendor-v1", { cookie: second, status: 404 });
  await send("/api/files/demo-contract-03310", { cookie: first });
  const old = Buffer.from(await (await send("/api/files/demo-vendor-v1", { cookie: eng })).arrayBuffer());
  const goodReply = "本段為 Worker 驗收的合成差異說明。";
  const secondSub = { submission_id: "SUB-2026-002", version_id: "VER-002" };
  await send("/api/submissions/submit", { method: "POST", cookie: second, body: secondSub, status: 422 });
  const concurrent = await Promise.all([0, 1].map(() => send("/api/submissions/submit", {
    method: "POST", cookie: second, body: { ...secondSub, replies: { "FND-008": goodReply } }, status: null,
  })));
  assert.deepEqual(concurrent.map((res) => res.status).sort(), [200, 409]);

  for (let index = 1; index <= 7; index++) {
    await send("/api/findings", { method: "PATCH", cookie: eng, body: {
      finding_id: "FND-00" + index, engineer_decision: index === 1 ? "ADOPT" : "REJECT",
      engineer_comment: index === 1 ? "Worker 實際儲存的人工意見" : "",
    } });
  }
  const word = await send("/api/export?submission_id=SUB-2026-001&format=docx", { cookie: eng });
  assert.equal(Buffer.from(await word.arrayBuffer()).subarray(0, 4).toString("hex"), "504b0304");
  const csv = await send("/api/export?submission_id=SUB-2026-001&format=csv", { cookie: eng });
  assert.match(await csv.text(), /Worker 實際儲存的人工意見/);
  await send("/api/submissions/decision", { method: "POST", cookie: eng, body: {
    submission_id: "SUB-2026-001", version_id: "VER-001", action: "reject",
  } });

  const testPdf = await readFile("fixtures/demo-pdfs/vendor_v2_plan.pdf");
  const form = new FormData();
  form.append("file", new File([testPdf], "demo-v2.pdf", { type: "application/pdf" }));
  for (const [key, value] of Object.entries({
    project_id: "PRJ-115-001", submission_id: "SUB-2026-001", test_data: "yes", demo_sample: "yes",
  })) form.set(key, value);
  const upload = await send("/api/submissions/precheck", { method: "POST", cookie: first, body: form, status: 201 });
  const { version, findings } = await upload.json();
  assert.equal(version.analysis_status, "demo");
  assert.equal(version.ocr_confidence, null);
  await send("/api/files/" + version.drive_file_id, { cookie: eng, status: 404 });
  const submit = await send("/api/submissions/submit", { method: "POST", cookie: first, body: {
    submission_id: "SUB-2026-001", version_id: version.version_id,
    replies: Object.fromEntries(findings.filter((finding) => finding.risk_level === "RED").map((finding) => [finding.finding_id, goodReply])),
  } });
  assert.deepEqual((await submit.json()).diffStatus, "demo");
  console.log("PASS DEP-01 | workerd 運行正式 API、標案隔離、D1 並行寫入、PDF、Word、CSV、V1/V2");
  await stop(server);
  server = await start();
  const saved = (await (await send("/api/state", { cookie: eng })).json()).data;
  assert.equal(saved.submissions.find((s) => s.submission_id === "SUB-2026-001").current_version, "V2");
  assert.equal(saved.version_diff_logs.filter((log) => log.to_version_id === version.version_id).length, 3);
  const afterV1 = Buffer.from(await (await send("/api/files/demo-vendor-v1", { cookie: eng })).arrayBuffer());
  const afterV2 = Buffer.from(await (await send("/api/files/" + version.drive_file_id, { cookie: eng })).arrayBuffer());
  assert.deepEqual(afterV1, old);
  assert.deepEqual(afterV2, testPdf);
  console.log("PASS DEP-01、PDF-01 | 重啟後 D1 案件、差異紀錄及兩版 PDF 位元組一致");
  }
} finally {
  await stop(server);
}

