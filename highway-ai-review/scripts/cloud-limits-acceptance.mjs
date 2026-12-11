
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { PDFDocument } from "pdf-lib";

const url = "https://highway-ai-review-test.eric22660.workers.dev";
const password = process.env.HIGHWAY_TEST_PASSWORD;
assert.ok(password);
const authorization = "Basic " + Buffer.from("test-reviewer:" + password).toString("base64");
const corpus = "evaluation/corpus/version-pair-v1/";
const manifest = JSON.parse(await fs.readFile(corpus + "manifest.json", "utf8"));
const contract = await fs.readFile(corpus + "pdfs/" + manifest.contract.file);
const report = { at: new Date().toISOString(), checks: {} };
async function request(route, status, { method = "GET", json, data, cookies, auth = true } = {}) {
  const res = await fetch(url + route, { method, redirect: "error", signal: AbortSignal.timeout(45_000),
    headers: { origin: url, ...(auth && { authorization }), ...(cookies && { cookie: cookies }),
      ...(json && { "content-type": "application/json" }) },
    body: json ? JSON.stringify(json) : data });
  const detail = res.status === status ? "" : (await res.clone().text()).slice(0, 230);
  assert.equal(res.status, status, route + " " + detail);
  return res;
}
const cookie = async (email, role) => (await request("/api/session", 200, { method: "POST", json: { email, role } })).headers.get("set-cookie").split(";")[0];
const tag = randomUUID().slice(0, 8);
try {
  await request("/BUILD_ID", 401, { auth: false });
  report.checks.assetGate = "PASS";
  const engineer = await cookie("eng.wang@freeway.gov.tw", "engineer");
  const vendorEmail = "limits-" + tag + "@example.test";
  const { project } = await (await request("/api/local-projects", 201, { method: "POST", cookies: engineer,
    json: { project_name: "合成上傳容量 " + tag, vendor_name: "合成廠商", vendor_email: vendorEmail },
  })).json();
  const vendor = await cookie(vendorEmail, "vendor");
  const [first] = manifest.clauses;
  const form = (bytes, consent = true) => {
    const data = new FormData();
    data.set("file", new Blob([bytes], { type: "application/pdf" }), "synthetic-limit.pdf");
    data.set("doc_name", "容量及頁數合成 PDF");
    data.set("project_id", project.project_id);
    data.set("action", "confirm");
    if (consent) data.set("online_authorized", "yes");
    data.set("allow_ai_reference", "yes");
    data.set("clauses", JSON.stringify([{ clause_number: first.clauseId, page_number: first.physicalPage, content_text: first.text }]));
    return data;
  };
  const put = (bytes, expect, consent) => request("/api/contracts", expect,
    { method: "POST", cookies: engineer, data: form(bytes, consent) });
  await put(contract, 400, false);
  report.checks.uploadConsent = "PASS";
  await put(Buffer.concat([contract, Buffer.alloc(512 * 1024)]), 413);
  report.checks.byteCap = "PASS";
  const blank = await PDFDocument.create();
  blank.addPage();
  await put(Buffer.from(await blank.save()), 422);
  report.checks.noText = "PASS";
  for (let i = 1; i < 13; i++) blank.addPage();
  await put(Buffer.from(await blank.save()), 400);

  report.checks.pageCap = "PASS";
  const onePage = await PDFDocument.load(contract);
  const atLimit = await PDFDocument.create();
  for (const page of await atLimit.copyPages(onePage, Array(12).fill(0))) atLimit.addPage(page);
  const twelve = Buffer.from(await atLimit.save());
  const twelveResult = await (await put(twelve, 201)).json();
  const twelveRead = await request("/api/files/" + twelveResult.driveFileId, 200, { cookies: vendor });
  assert.deepEqual(Buffer.from(await twelveRead.arrayBuffer()), twelve);
  report.checks.twelvePagesReadback = "PASS";

  const split = contract.lastIndexOf(Buffer.from("startxref"));
  assert.ok(split > 0);
  const pad = Buffer.alloc(512 * 1024 - contract.length, 0x20);
  for (let i = 0; i + 2 < pad.length; i += 72) { pad[i] = 0x25; pad[i + 71] = 10; }
  pad[pad.length - 1] = 10;
  const padded = Buffer.concat([contract.subarray(0, split), pad, contract.subarray(split)]);
  report.bytes = padded.length;
  const t = performance.now();
  const { driveFileId } = await (await put(padded, 201)).json();
  report.uploadMs = Math.round(performance.now() - t);
  const fetched = await request("/api/files/" + driveFileId, 200, { cookies: vendor });
  assert.deepEqual(Buffer.from(await fetched.arrayBuffer()), padded);
  report.checks.twoChunkReadback = "PASS";
  const draft = new FormData();
  const v1 = await fs.readFile(corpus + "pdfs/" + manifest.documents[0].file);
  draft.set("file", new Blob([v1], { type: "application/pdf" }), "synthetic-no-model.pdf");
  draft.set("project_id", project.project_id);
  draft.set("online_authorized", "yes");
  const output = await (await request("/api/submissions/precheck", 201, { method: "POST", cookies: vendor, data: draft })).json();
  assert.equal(output.usedAi, false);
  assert.equal(output.version.analysis_status, "pending");
  await request("/api/submissions/submit", 409, { method: "POST", cookies: vendor,
    json: { version_id: output.version.version_id, submission_id: output.submission.submission_id, replies: {} } });
  report.checks.aiConsentAndPendingGuard = "PASS";
} catch (e) {
  report.error = e.message;
  process.exitCode = 1;
} finally {
  const name = "cloud-limits-" + tag + ".json";
  await fs.writeFile("../../evidence/" + name, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ name, ...report }));
}
