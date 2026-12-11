
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { chromium } from "playwright-core";

const host = "https://highway-ai-review-test.eric22660.workers.dev";
const authorization = { username: "test-reviewer", password: process.env.HIGHWAY_TEST_PASSWORD, origin: host, send: "always" };
assert.ok(authorization.password);
const tag = process.env.HIGHWAY_RESUME_SYNTHETIC;
assert.match(tag, /^[0-9a-f]{8}$/);
const title = "合成雲端驗收 " + tag;
const report = { at: new Date().toISOString(), host, browser: "Edge InPrivate context", checks: {} };
const corpus = "evaluation/corpus/version-pair-v1/";
const manifest = JSON.parse(await fs.readFile(corpus + "manifest.json", "utf8"));
const truth = JSON.parse(await fs.readFile(corpus + "ground-truth.json", "utf8"));
const browser = await chromium.launch({ channel: "msedge" });
const makeContext = () => browser.newContext({ httpCredentials: authorization, acceptDownloads: true });
let exit = 0;

async function send(ctx, route, expected = 200, options = {}) {
  const response = await ctx.request.fetch(host + route, { timeout: 50_000, maxRedirects: 0, headers: { origin: host }, ...options });
  assert.equal(response.status(), expected, route + (response.status() === expected ? "" : " " + (await response.text()).slice(0, 250)));
  return response;
}
const state = async (ctx) => (await (await send(ctx, "/api/state")).json()).data;
const submit = (v, out, replies, expect = 200) => send(v, "/api/submissions/submit", expect, { method: "POST",
  data: { version_id: out.version.version_id, submission_id: out.submission.submission_id, replies } });
const findingReply = (out) => Object.fromEntries(out.findings.filter(x => x.risk_level === "RED")
  .map(x => [x.finding_id, "合成案件差異說明由驗收人員確認。"]));
const getFile = (f) => fs.readFile(corpus + "pdfs/" + f);
async function analyze(v, projectId, file, submissionId, docTitle) {
  return (await send(v, "/api/submissions/precheck", 201, { method: "POST", multipart: {
    ...(submissionId && { submission_id: submissionId }), project_id: projectId, doc_title: docTitle, online_authorized: "yes", ai_consent: "yes",
    file: { name: "synthetic.pdf", mimeType: "application/pdf", buffer: file },
  } })).json();
}
function score(out, index, ids, bytes) {
  const rows = out.findings.map(x => ({ id: ids.get(x.ref_clause_id), risk: x.risk_level, page: x.vendor_page, kind: x.ai_evidence?.kind, quote: x.ai_evidence?.verified_quote }));
  report["v" + (index + 1)] = { rows, meta: out.version.ai_review, failure: out.version.ai_failure, notice: out.notice };
  assert.equal(out.version.analysis_status, "workers-ai");
  assert.equal(out.version.ai_review.model, "@cf/qwen/qwen3.8-27b");
  assert.equal(out.version.ai_review.document_sha256, createHash("sha256").update(bytes).digest("hex"));
  assert.equal(rows.length, truth.cases[index].defects.length + 1);
  assert.equal(new Set(rows.map(x => x.id)).size, rows.length);
  for (const row of rows) {
    assert.ok(row.id);
    const defect = truth.cases[index].defects.find(d => d.clauseIds.includes(row.id));
    assert.equal(row.risk, defect ? "RED" : "GREEN", row.id);
    if (defect) assert.ok(defect.pages.includes(row.page), row.id);
    assert.equal(row.kind, "located");
    assert.ok(row.quote);
  }
}
async function checkOriginal(ctx, version, bytes) {
  const response = await send(ctx, "/api/files/" + version.drive_file_id);
  assert.match(response.headers()["content-type"], /application\/pdf/);
  assert.deepEqual(await response.body(), bytes);
}
try {
  const e = await makeContext();
  const v = await makeContext();
  const b = await makeContext();
  await send(e, "/api/session", 200, { method: "POST", data: { email: "eng.wang@freeway.gov.tw", role: "engineer" } });
  await send(v, "/api/session", 200, { method: "POST", data: { email: "vendor-" + tag + "@example.test", role: "vendor" } });
  await send(b, "/api/session", 200, { method: "POST", data: { email: "vendor@abc-const.com.tw", role: "vendor" } });
  const db = await state(e);
  const submission = db.submissions.find(x => x.doc_title === title);
  assert.ok(submission);
  const projectId = submission.project_id;
  const clauses = db.contract_clauses.filter(x => x.project_id === projectId);
  const ids = new Map(clauses.map(x => [x.clause_id, x.clause_number]));
  const version = db.submission_versions.find(x => x.submission_id === submission.submission_id && x.version_label === "V1");
  const v1 = { submission, version, findings: db.review_findings.filter(x => x.version_id === version.version_id) };
  report.projectId = projectId;
  report.priorHumanAdoption = v1.findings.some(x => x.engineer_decision === "ADOPT" && x.reviewed_at);
  const v1Bytes = await getFile(manifest.documents[0].file);
  score(v1, 0, ids, v1Bytes);
  await checkOriginal(e, version, v1Bytes);
  await send(b, "/api/files/" + version.drive_file_id, 404);
  await send(b, "/api/files/" + clauses[0].drive_file_id, 404);
  await send(v, "/api/local-projects", 403, { method: "POST", data: {} });
  await send(e, "/api/state", 403, { method: "POST", data: { action: "reset-demo" } });
  await send(e, "/api/state", 403, { method: "POST", headers: { origin: "https://example.test" }, data: {} });
  report.checks.rolesOriginAndLockedV1 = "PASS";
  console.log("V1 verified in a fresh Edge context");

  const query = "?submission_id=" + submission.submission_id + "&version_id=" + version.version_id;
  await send(v, "/api/export" + query, 403);
  if (["Submitted", "Reviewing"].includes(submission.status) && !(await state(e)).submission_versions.some(x =>
    x.submission_id === submission.submission_id && x.version_label === "V2")) {
    for (const x of v1.findings) {
      if (x.engineer_decision !== "PENDING") continue;
      const response = await send(e, "/api/findings", 200, { method: "PATCH", data: { finding_id: x.finding_id,
        engineer_decision: x.risk_level === "RED" ? "ADOPT" : "REJECT",
        engineer_comment: x.risk_level === "RED" ? "採納合成案件意見，請依原文修正。" : "",
      } });
      const updated = (await response.json()).finding;
      assert.equal(updated.engineer_decision, x.risk_level === "RED" ? "ADOPT" : "REJECT");
    }
  }
  for (const format of ["csv", "docx"]) {
    const out = await send(e, "/api/export" + query + "&format=" + format);
    const bytes = await out.body();
    assert.match(out.headers()["content-disposition"], /attachment/);
    if (format === "csv") assert.match(bytes.toString("utf8"), /採納|ADOPT/);
    else assert.equal(bytes.subarray(0, 2).toString(), "PK");
    report[format + "Bytes"] = bytes.length;
  }
  report.checks.humanReviewAndBothExports = "PASS";
  console.log("Both exports returned valid attachments");

  let version2 = (await state(e)).submission_versions.find(x => x.submission_id === submission.submission_id && x.version_label === "V2");
  const v2Bytes = await getFile(manifest.documents[1].file);
  if (!version2) {
    if ((await state(e)).submissions.find(x => x.submission_id === submission.submission_id).status !== "Rejected") {
      const reject = await send(e, "/api/submissions/decision", 200, { method: "POST", data: {
        submission_id: submission.submission_id, version_id: version.version_id, action: "reject",
      } });
      assert.equal((await reject.json()).submission.status, "Rejected");
    }
    report.checks.returnForRevision = "PASS";
    const current = await state(v);
    const draft = current.submission_versions.filter(x => x.submission_id === submission.submission_id && !x.is_locked).at(-1);
    let v2 = draft?.analysis_status === "workers-ai"
      ? { submission, version: draft, findings: current.review_findings.filter(x => x.version_id === draft.version_id) }
      : await analyze(v, projectId, v2Bytes, submission.submission_id, title);
    report.v2Attempts = [{ status: v2.version.analysis_status, failure: v2.version.ai_failure }];
    if (v2.version.ai_failure === "transport") {
      await new Promise(resolve => setTimeout(resolve, 1800));
      v2 = await analyze(v, projectId, v2Bytes, submission.submission_id, title);
      report.v2Attempts.push({ status: v2.version.analysis_status, failure: v2.version.ai_failure });
    }
    score(v2, 1, ids, v2Bytes);
    await submit(v, v2, {}, 422);
    const saved = await (await submit(v, v2, findingReply(v2))).json();
    assert.equal(saved.formalLabel, "V2");
    assert.equal(saved.diffStatus, "workers-ai");
    version2 = saved.version;
  }
  const persisted = await state(e);
  const locked = persisted.submission_versions.filter(x => x.submission_id === submission.submission_id && x.is_locked);
  assert.deepEqual(locked.map(x => x.version_label), ["V1", "V2"]);
  const v2 = { submission, version: version2, findings: persisted.review_findings.filter(x => x.version_id === version2.version_id) };
  score(v2, 1, ids, v2Bytes);
  report.changes = persisted.version_diff_logs.filter(x => x.to_version_id === version2.version_id);
  assert.deepEqual(report.changes.map(x => x.fix_status).sort(), ["FIXED", "UNAUTHORIZED_EDIT", "UNFIXED"]);
  await checkOriginal(e, version2, v2Bytes);
  report.checks.realAiV2AndVersionDiff = "PASS";
  console.log("V2 and version differences verified");
  const insufficient = await analyze(v, projectId, await fs.readFile("evaluation/corpus/page-index-v1/pdfs/review-02.pdf"), null, "合成資料不足 " + tag);
  const missing = insufficient.findings.find(x => ids.get(x.ref_clause_id) === "V-P03");
  assert.equal(missing?.ai_evidence?.kind, "unresolved");
  assert.equal(missing.vendor_page, 0);
  report.checks.insufficientEvidence = "PASS";
} catch (error) {
  report.error = error.message;
  exit = 1;
} finally {
  const file = "../../evidence/cloud-core-" + tag + "-" + Date.now() + ".json";
  await fs.writeFile(file, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ path: file, ...report }));
  await Promise.race([browser.close(), new Promise(resolve => setTimeout(resolve, 3000))]);
  process.exit(exit);
}
