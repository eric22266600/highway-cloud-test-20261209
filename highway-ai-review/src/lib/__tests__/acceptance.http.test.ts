import { test, beforeEach, afterEach } from "vitest";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { PDFDocument, PDFName } from "pdf-lib";
import { POST as login } from "@/app/api/session/route";
import { GET as readState, POST as reset } from "@/app/api/state/route";
import { GET as readPdf } from "@/app/api/files/[fileId]/route";
import { POST as precheck } from "@/app/api/submissions/precheck/route";
import { POST as submit } from "@/app/api/submissions/submit/route";
import { POST as decide } from "@/app/api/submissions/decision/route";
import { PATCH as patchFinding, POST as addFinding } from "@/app/api/findings/route";
import { POST as importContract } from "@/app/api/contracts/route";
import { GET as exportReview } from "@/app/api/export/route";
import type { AppDatabase, ReviewFinding } from "../types";
import { loadDatabase, readPdfBuffer } from "../storage";
import pageFixture from "../../../evaluation/corpus/page-index-v1/manifest.json";
import pageTruth from "../../../evaluation/corpus/page-index-v1/ground-truth.json";
import pair from "../../../evaluation/corpus/version-pair-v1/manifest.json";
import pairSource from "../../../evaluation/corpus/version-pair-v1/source.json";

const origin = "http://127.0.0.1:3000";
const password = crypto.randomUUID();
const basic = "Basic " + Buffer.from("acceptance:" + password).toString("base64");
const vendor1 = "vendor@abc-const.com.tw";
const vendor2 = "vendor2@xyz-const.com.tw";
const engineer = "eng.wang@freeway.gov.tw";
const originalFetch = globalThis.fetch;
const env = { ...process.env };
let directory: string;
let pdf: Uint8Array<ArrayBuffer>;

beforeEach(async () => {
  await fs.mkdir(".test-runs", { recursive: true });
  directory = await fs.mkdtemp(path.resolve(".test-runs", "http-"));
  process.env = { ...env, HIGHWAY_MODE: "demo", DEMO_ACCESS_USER: "acceptance", DEMO_ACCESS_PASSWORD: password,
    DEMO_SESSION_SECRET: crypto.randomUUID(), DEMO_STORAGE: "local", DEMO_LOCAL_DIR: directory,
    DEMO_ALLOW_RESET: "false", DEMO_ALLOW_GEMINI: "true", GEMINI_API_KEY: "fake-boundary-test" };
  for (const name of ["GOOGLE_SPREADSHEET_ID", "GOOGLE_PRIVATE_KEY", "GOOGLE_SERVICE_ACCOUNT_EMAIL",
    "DRIVE_CONTRACTS_FOLDER_ID", "DRIVE_SUBMISSIONS_FOLDER_ID"]) delete process.env[name];
  const doc = await PDFDocument.create();
  doc.addPage().drawText("Synthetic test document");
  pdf = Uint8Array.from(await doc.save());
});

afterEach(async () => {
  globalThis.fetch = originalFetch;
  process.env = { ...env };
  for (const file of await fs.readdir(directory)) await fs.unlink(path.join(directory, file));
  await fs.rmdir(directory);
});

function req(route: string, method = "GET", cookie = "", body?: Record<string, unknown> | FormData, gate = true) {
  const headers = new Headers({ origin, host: new URL(origin).host });
  if (gate) headers.set("Authorization", basic);
  if (cookie) headers.set("Cookie", cookie);
  if (body && !(body instanceof FormData)) headers.set("Content-Type", "application/json");
  return new Request(origin + route, { method, headers, body: body instanceof FormData ? body : body && JSON.stringify(body) });
}

async function session(email: string, role = "vendor") {
  const res = await login(req("/api/session", "POST", "", { email, role }));
  assert.equal(res.status, 200);
  const header = res.headers.get("set-cookie")!;
  assert.match(header, /HttpOnly; SameSite=Strict/);
  return header.split(";")[0];
}

async function state(cookie: string) {
  const res = await readState(req("/api/state", "GET", cookie));
  assert.equal(res.status, 200);
  return (await res.json()).data as AppDatabase;
}

function upload(fields: Record<string, string> = {}, bytes = pdf) {
  const form = new FormData();
  form.set("file", new File([bytes], "synthetic.pdf", { type: "application/pdf" }));
  for (const [key, value] of Object.entries({
    project_id: "PRJ-115-001", test_data: "yes", ai_consent: "yes", ...fields,
  })) form.set(key, value);
  return form;
}

function pdfHandler(id: string, cookie = "") {
  return readPdf(req("/api/files/" + id, "GET", cookie), { params: Promise.resolve({ fileId: id }) });
}

const response = (findings: object[]) => Response.json({
  candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(findings) }] } }],
});
const notes = "已補充差異說明並交由機關複核。";

test("AUTH-01 | 未登入的請求無法透過 role、email 或 ID 越權", async () => {
  const results = await Promise.all([
    readState(req("/api/state?role=engineer&email=" + engineer, "GET", "", undefined, false)),
    exportReview(req("/api/export?submission_id=SUB-2026-001", "GET", "", undefined, false)),
    patchFinding(req("/api/findings", "PATCH", "", { finding_id: "FND-001", engineer_decision: "REJECT" }, false)),
    pdfHandler("demo-contract-03310"),
  ]);
  assert.deepEqual(results.map((res) => res.status), [401, 401, 401, 401]);
  assert.equal((await pdfHandler("demo-contract-03310", "highway_demo_session=FAKE")).status, 401);
});

test("AUTH-01 | 兩個廠商、兩個機關角色、跨標案及跨角色端點", async () => {
  const otherVendor = await session(vendor2);
  const otherEngineer = await session("eng.lin@freeway.gov.tw", "engineer");
  const result = await state(otherVendor);
  assert.deepEqual(result.projects.map((p) => p.project_id), ["PRJ-115-002"]);
  assert.deepEqual((await state(otherEngineer)).projects.map((p) => p.project_id), ["PRJ-115-002"]);
  const invalid = await Promise.all([
    pdfHandler("demo-vendor-v1", otherVendor),
    pdfHandler("demo-contract-03310", otherEngineer),
    precheck(req("/api/submissions/precheck", "POST", otherVendor, upload())),
    patchFinding(req("/api/findings", "PATCH", otherVendor, { finding_id: "FND-001", vendor_reply: notes })),
    importContract(req("/api/contracts", "POST", otherVendor, upload())),
    decide(req("/api/submissions/decision", "POST", otherVendor, { version_id: "VER-001", action: "approve" })),
    exportReview(req("/api/export?submission_id=SUB-2026-001", "GET", otherEngineer)),
  ]);
  assert.deepEqual(invalid.map((res) => res.status), [404, 404, 404, 404, 403, 403, 404]);
});

test("AUTH-02 | 重置須為隔離 Demo 且啟用，可拒絕跨網站寫入", async () => {
  const host = await session(engineer, "engineer");
  const request = () => req("/api/state", "POST", host, { action: "reset-demo" });
  assert.equal((await reset(request())).status, 403);
  process.env.DEMO_ALLOW_RESET = "true";
  const wrongOrigin = request();
  wrongOrigin.headers.set("origin", "https://example.invalid");
  assert.equal((await reset(wrongOrigin)).status, 403);
  process.env.GOOGLE_SPREADSHEET_ID = "placeholder-test-id";
  assert.equal((await reset(request())).status, 401);
  delete process.env.GOOGLE_SPREADSHEET_ID;
  assert.equal((await reset(request())).status, 200);
});

test("PDF-01、AI-01 | Gemini 失敗，原檔仍保存且無虛構結果", async () => {
  const vendor = await session(vendor1);
  globalThis.fetch = async () => new Response("failed", { status: 503 });
  const res = await precheck(req("/api/submissions/precheck", "POST", vendor, upload({ uploaded_by: engineer })));
  assert.equal(res.status, 201);
  const data = await res.json();
  assert.deepEqual(data.findings, []);
  assert.equal(data.version.analysis_status, "pending");
  assert.equal(data.version.uploaded_by, vendor1);
  assert.equal(data.version.ocr_confidence, null);
  assert.equal((await state(vendor)).submission_versions.at(-1)?.version_id, data.version.version_id);
  const saved = await pdfHandler(data.version.drive_file_id, vendor);
  assert.equal(saved.status, 200);
  assert.deepEqual(new Uint8Array(await saved.arrayBuffer()), pdf);
  const blocked = await submit(req("/api/submissions/submit", "POST", vendor, {
    version_id: data.version.version_id, submission_id: data.submission.submission_id,
  }));
  assert.equal(blocked.status, 409);
});

test("PDF-01 | 拒絕偽裝檔與主動動作，僅人工確認有效頁碼才可匯入", async () => {
  const vendor = await session(vendor1);
  const host = await session(engineer, "engineer");
  const doc = await PDFDocument.create();
  doc.addPage();
  doc.catalog.set(PDFName.of("OpenAction"), doc.context.obj({ S: "Launch" }));
  const invalid = [
    upload({}, Uint8Array.from(Buffer.from("non-PDF"))),
    upload({}, Uint8Array.from(await doc.save())),
  ];
  for (const form of invalid) assert.equal((await precheck(req("/api/submissions/precheck", "POST", vendor, form))).status, 400);
  const manual = (page: number) => importContract(req("/api/contracts", "POST", host, upload({
    action: "confirm", doc_name: "測試規範", clauses: JSON.stringify([
      { clause_number: "第 1 條", content_text: "Synthetic test document", page_number: page },
    ]),
  })));
  assert.equal((await manual(9)).status, 400);
  const imported = await manual(1);
  assert.equal(imported.status, 201);
  const { driveFileId } = await imported.json();
  assert.equal((await state(vendor)).contract_clauses.at(-1)?.drive_file_id, driveFileId);
  assert.deepEqual(new Uint8Array(await (await pdfHandler(driveFileId, vendor)).arrayBuffer()), pdf);
});

test("FLOW-01 | 紅燈可例外提送、並行成功一次、草稿隔離與正式版鎖定", async () => {
  const vendor = await session(vendor2);
  const existing = (await state(vendor)).review_findings[0];
  const engineerCookie = await session("eng.lin@freeway.gov.tw", "engineer");
  const exception = { confirmed: true, reason: "測試項目有規範適用疑義", evidence: "原檔實體第 1 頁及契約第 2 條" };
  const send = (reply: string, ack?: object, documentSha?: string) => submit(req("/api/submissions/submit", "POST", vendor, {
    submission_id: "SUB-2026-002", version_id: "VER-002", replies: { [existing.finding_id]: reply },
    exception: ack, document_sha256: documentSha,
  }));
  const getOriginal = async () => new Uint8Array(await (await pdfHandler("demo-vendor-prj2", vendor)).arrayBuffer());
  const original = await getOriginal();
  assert.equal((await pdfHandler("demo-vendor-prj2", engineerCookie)).status, 404);
  assert.equal((await send("", exception, "different-document-sha")).status, 409);
  const blocked = await send(notes);
  assert.equal(blocked.status, 422);
  assert.equal((await blocked.json()).exceptionRequired, true);
  assert.equal((await send("", { ...exception, evidence: "" })).status, 400);
  const concurrent = await Promise.all([send("", exception), send("", exception)]);
  assert.deepEqual(concurrent.map((res) => res.status).sort(), [200, 409]);
  assert.equal((await patchFinding(req("/api/findings", "PATCH", vendor, {
    finding_id: existing.finding_id, vendor_reply: "不可修改的說明",
  }))).status, 409);
  assert.equal((await precheck(req("/api/submissions/precheck", "POST", vendor,
    upload({ project_id: "PRJ-115-002", submission_id: "SUB-2026-002" })))).status, 409);
  assert.deepEqual(await getOriginal(), original);
  const db = await state(vendor);
  assert.deepEqual(db.submission_versions.map((version) => version.version_label), ["D1", "V1"]);
  assert.equal(db.submission_versions[0].is_locked, false);
  const formal = db.submission_versions[1];
  assert.equal(formal.is_locked, true);
  assert.equal(formal.vendor_exception?.evidence, exception.evidence);
  assert.ok(formal.submitted_at);
  assert.equal(db.review_findings[0].vendor_reply, "");
  assert.deepEqual((await state(engineerCookie)).submission_versions.filter((v) => v.submission_id === "SUB-2026-002")
    .map((v) => v.version_label), ["V1"]);
  assert.equal((await pdfHandler("demo-vendor-prj2", engineerCookie)).status, 200);
});

test("FLOW-02、FLOW-03 | 人工採納、駁回與新增、真實匯出、退件、V2 追蹤", async () => {
  const vendor = await session(vendor1);
  const host = await session(engineer, "engineer");
  const readReview = (format: string, version = "VER-001") => exportReview(req(
    "/api/export?submission_id=SUB-2026-001&format=" + format + "&version_id=" + version, "GET", host
  ));
  const pending = await readReview("csv");
  assert.equal(pending.status, 200);
  const first = (await state(host)).review_findings[0];
  assert.ok(!(await pending.text()).includes(first.ai_description));
  const reject = () => decide(req("/api/submissions/decision", "POST", host, {
    submission_id: "SUB-2026-001", version_id: "VER-001", action: "reject",
  }));
  assert.equal((await reject()).status, 422);
  const findings = (await state(host)).review_findings;
  for (const [index, finding] of findings.entries()) {
    const result = await patchFinding(req("/api/findings", "PATCH", host, {
      finding_id: finding.finding_id, engineer_decision: index ? "REJECT" : "ADOPT",
      engineer_comment: index ? "駁回意見不匯出" : "請人工確認已補正的數值",
    }));
    assert.equal(result.status, 200);
  }
  const manual = await addFinding(req("/api/findings", "POST", host, {
    version_id: "VER-001", engineer_comment: "=測試公式字首", risk_level: "YELLOW", category: "測試",
    vendor_page: 1, ref_clause_id: "CLS-001",
  }));
  assert.equal(manual.status, 201);
  const csv = await readReview("csv");
  const csvBytes = new Uint8Array(await csv.arrayBuffer());
  assert.deepEqual(Array.from(csvBytes.subarray(0, 3)), [0xef, 0xbb, 0xbf]);
  const csvText = new TextDecoder().decode(csvBytes);
  assert.match(csvText, /請人工確認已補正的數值/);
  assert.match(csvText, /'=測試公式字首/);
  assert.doesNotMatch(csvText, /駁回意見不匯出/);
  const word = new Uint8Array(await (await readReview("docx")).arrayBuffer());
  assert.deepEqual(Array.from(word.subarray(0, 4)), [80, 75, 3, 4]);
  assert.equal((await readReview("csv", "VER-002")).status, 404);
  assert.equal((await reject()).status, 200);
  const firstVersion = (await state(vendor)).submission_versions[0];

  globalThis.fetch = async () => { throw new Error("固定展示不應呼叫 Gemini"); };
  const sample = Uint8Array.from((await readPdfBuffer("demo-vendor-v2"))!);
  const draft = await precheck(req("/api/submissions/precheck", "POST", vendor,
    upload({ submission_id: "SUB-2026-001", demo_sample: "yes" }, sample)));
  assert.equal(draft.status, 201);
  const data = await draft.json();
  assert.equal(data.version.analysis_status, "demo");
  assert.equal((await pdfHandler(data.version.drive_file_id, host)).status, 404);
  const formal = await submit(req("/api/submissions/submit", "POST", vendor, {
    submission_id: "SUB-2026-001", version_id: data.version.version_id,
    exception: { confirmed: true, reason: notes, evidence: "依合成測試檔案內文" },
    replies: Object.fromEntries((data.findings as ReviewFinding[]).filter((f) => f.risk_level === "RED").map((f) => [f.finding_id, notes])),
  }));
  assert.equal(formal.status, 200);
  assert.equal((await formal.json()).diffCount, 3);
  const saved = await state(host);
  assert.equal(saved.submission_versions.at(-1)?.version_label, "V2");
  assert.equal(saved.submission_versions[0].drive_file_id, firstVersion.drive_file_id);
  assert.equal(saved.version_diff_logs.length, 3);
  assert.equal(saved.review_findings.find((f) => f.finding_id === first.finding_id)?.reviewed_by, engineer);
  assert.equal((await pdfHandler(data.version.drive_file_id, host)).status, 200);
});

test("AI-02～05 | 頁錨引文、審查來源與原始 PDF 在正式路由保存", async () => {
  const vendor = await session(vendor1);
  const host = await session(engineer, "engineer");
  const file = async (name: string) => Uint8Array.from(await fs.readFile(path.join("evaluation", "corpus", "page-index-v1", "pdfs", name)));
  const canonical = pageFixture.clauses[0];
  const imported = await importContract(req("/api/contracts", "POST", host, upload({ action: "confirm", allow_ai_reference: "yes",
    clauses: JSON.stringify([{ clause_number: canonical.clauseId, content_text: canonical.text, page_number: canonical.physicalPage }]),
  }, await file(pageFixture.contract.file))));
  assert.equal(imported.status, 201);
  const clauseId = (await imported.json()).addedClauses[0].clause_id;
  const quote = pageTruth.cases[0].defects[0].evidence;
  globalThis.fetch = async () => response([{ risk_level: "RED", category: "間距", ai_description: "間距超過上限",
    ref_clause_id: clauseId, evidence_kind: "QUOTE", page_anchor: "P002", evidence_quote: quote }]);
  const pdf = await file(pageFixture.documents[0].file);
  const draft = await precheck(req("/api/submissions/precheck", "POST", vendor, upload({ doc_title: "頁標驗收" }, pdf)));
  assert.equal(draft.status, 201);
  const data = await draft.json();
  assert.equal(data.usedAi, true);
  assert.equal(data.version.ai_review.document_sha256, pageFixture.documents[0].sha256);
  assert.equal(data.findings[0].vendor_page, 2);
  assert.equal(data.findings[0].ai_evidence.verified_quote, quote);
  assert.deepEqual(new Uint8Array(await (await pdfHandler(data.version.drive_file_id, vendor)).arrayBuffer()), pdf);
  const saved = await state(vendor);
  assert.equal(saved.review_findings.find((f) => f.finding_id === data.findings[0].finding_id)?.ai_evidence?.physical_page, 2);
});

test("第三階段影像 PDF | 未確認 OCR 或無文字索引時保存原件而不送出 Gemini", async () => {
  const contractor = await session(vendor1);
  let outbound = false;
  globalThis.fetch = async () => { outbound = true; throw new Error("影像 PDF 不應送出"); };
  const raster = await PDFDocument.create();
  const image = await raster.embedPng(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAYoz4+MAAAAASUVORK5CYII=", "base64"));
  raster.addPage().drawImage(image, { width: 50, height: 50 });
  const bytes = Uint8Array.from(await raster.save());
  const saved = await precheck(req("/api/submissions/precheck", "POST", contractor, upload({}, bytes)));
  assert.equal(saved.status, 201);
  const data = await saved.json();
  assert.equal(data.version.ocr_confidence, null);
  assert.equal(data.version.analysis_status, "pending");
  assert.deepEqual(data.findings, []);
  assert.deepEqual(new Uint8Array(await (await pdfHandler(data.version.drive_file_id, contractor)).arrayBuffer()), bytes);
  assert.equal(outbound, false);
});

test("第三階段一般案件 | 契約匯入、預檢、人審、匯出、退件、V2 與跨版差異", async () => {
  const live = env.HIGHWAY_PHASE3_LIVE === "1";
  const replay = env.HIGHWAY_PHASE3_REPLAY;
  const seed = env.HIGHWAY_PHASE3_BROWSER_SEED;
  const vendor = await session(vendor1);
  const otherVendor = await session(vendor2);
  const host = await session(engineer, "engineer");
  const pdfFile = async (name: string) => Uint8Array.from(await fs.readFile(path.join("evaluation", "corpus", "version-pair-v1", "pdfs", name)));
  const contractFile = await pdfFile(pair.contract.file);
  const originals = await Promise.all(pair.documents.map(({ file }) => pdfFile(file)));
  const canonical = pair.clauses.map((clause) => ({
    clause_number: clause.clauseId, content_text: clause.text, page_number: clause.physicalPage,
  }));
  const audit = live ? path.resolve(env.HIGHWAY_PHASE3_EVIDENCE || ".test-runs/phase3-live") : undefined;
  const [beforeSource, afterSource] = pairSource.documents;
  const [oldSpacing, oldLight] = beforeSource.pages[0].lines;
  const [oldDuration, moved] = beforeSource.pages[1].lines;
  const [newSpacing, newLight] = afterSource.pages[1].lines;
  const [newDuration] = afterSource.pages[2].lines;
  let wireCount = 0;
  let approved: string[] = [];
  const providerFinding = (clause: number, anchor: string, quote: string, risk_level: "RED" | "GREEN") => ({
    risk_level, category: "合成查驗", ai_description: risk_level === "GREEN" ? "數值等於契約規定" : "數值與契約不一致",
    ref_clause_id: approved[clause], evidence_kind: "QUOTE", page_anchor: anchor, evidence_quote: quote,
  });
  if (live) {
    assert.ok(env.GEMINI_API_KEY, "真實驗收必須在程序環境注入已核准免費專案金鑰");
    assert.ok(audit);
    await fs.mkdir(audit);
    process.env.GEMINI_API_KEY = env.GEMINI_API_KEY;
    process.env.GEMINI_MODEL = "gemini-3.5-flash-lite";
  }
  globalThis.fetch = async (url, options) => {
    assert.equal(String(url), "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent");
    wireCount++;
    assert.ok(wireCount <= 4, "單次第三階段真人流程最多四筆模型請求");
    const request = JSON.parse(String(options?.body));
    const text = request.contents[0].parts[0].text;
    assert.ok(!text.includes(notes) && !text.includes("人工評語不得外送") && !text.includes("第三階段一般案件"));
    if (live && audit) {
      const start = performance.now();
      const actual = await originalFetch(url, options);
      await fs.writeFile(path.join(audit, `provider-${wireCount}.json`), await actual.clone().text(), "utf8");
      await fs.writeFile(path.join(audit, `request-${wireCount}.json`), JSON.stringify({ request, status: actual.status,
        elapsedMs: Math.round(performance.now() - start) }, null, 2), "utf8");
      return actual;
    }
    if (replay) {
      const raw = JSON.parse(await fs.readFile(path.join(replay, `provider-${wireCount}.json`), "utf8"));
      if (wireCount === 2 || wireCount === 3) {
        const recorded = JSON.parse(await fs.readFile(path.join(replay, `request-${wireCount}.json`), "utf8")).request;
        const actual = JSON.parse(text);
        const expected = JSON.parse(recorded.contents[0].parts[0].text);
        assert.deepEqual(actual.pages, expected.pages);
        assert.deepEqual(actual.clauses.map(({ text }: { text: string }) => text),
          expected.clauses.map(({ text }: { text: string }) => text));
        const ids = new Map(expected.clauses.map(({ id }: { id: string }, index: number) => [id, actual.clauses[index].id]));
        const part = raw.candidates[0].content.parts.find((entry: { thought?: boolean }) => !entry.thought);
        part.text = JSON.stringify(JSON.parse(part.text).map((row: { ref_clause_id: string }) =>
          ({ ...row, ref_clause_id: ids.get(row.ref_clause_id) ?? row.ref_clause_id })));
      }
      return Response.json(raw);
    }
    if (wireCount === 1) return response(canonical);
    if (wireCount === 2) return response([providerFinding(0, "P001", oldSpacing, "RED"),
      providerFinding(1, "P001", oldLight, "RED"), providerFinding(2, "P002", oldDuration, "GREEN")]);
    if (wireCount === 3) return response([providerFinding(0, "P002", newSpacing, "GREEN"),
      providerFinding(1, "P002", newLight, "RED"), providerFinding(2, "P003", newDuration, "RED")]);
    const change = (item: string, status: string, before_anchor: string, before_quote: string, after_anchor: string, after_quote: string) =>
      ({ item, status, summary: "檢查前後原文、數值及適用條款", before_anchor, before_quote, after_anchor, after_quote });
    return response([change("R1", "FIXED", "P001", oldSpacing, "P002", newSpacing),
      change("R2", "UNFIXED", "P001", oldLight, "P002", newLight),
      change("NONE", "UNAUTHORIZED_EDIT", "P002", oldDuration, "P003", newDuration),
      change("NONE", "UNAUTHORIZED_EDIT", "P002", moved, "P002", moved)]);
  };

  const preview = await importContract(req("/api/contracts", "POST", host, upload({ action: "preview" }, contractFile)));
  assert.equal(preview.status, 200, JSON.stringify(await preview.clone().json()));
  const candidates = (await preview.json()).candidates as typeof canonical;
  assert.deepEqual([...candidates].sort((a, b) => a.clause_number.localeCompare(b.clause_number)), canonical);
  const imported = await importContract(req("/api/contracts", "POST", host, upload({ action: "confirm", allow_ai_reference: "yes",
    clauses: JSON.stringify(candidates) }, contractFile)));
  assert.equal(imported.status, 201);
  const savedContract = await imported.json();
  approved = pair.clauses.map(({ clauseId }) => savedContract.addedClauses.find((row: { clause_number: string }) =>
    row.clause_number === clauseId).clause_id);

  const analyze = async (i: number, submissionId?: string) => {
    const saved = await precheck(req("/api/submissions/precheck", "POST", vendor, upload({
      doc_title: "第三階段一般案件", ...(submissionId ? { submission_id: submissionId } : {}),
    }, originals[i])));
    assert.equal(saved.status, 201, JSON.stringify(await saved.clone().json()));
    const data = await saved.json() as { usedAi: boolean; notice?: string; submission: AppDatabase["submissions"][number];
      version: AppDatabase["submission_versions"][number]; findings: ReviewFinding[] };
    assert.equal(data.usedAi, true, data.notice);
    assert.equal(data.version.analysis_status, "gemini");
    assert.equal(data.version.clause_review?.length, 3);
    assert.equal((await pdfHandler(data.version.drive_file_id, otherVendor)).status, 404);
    return data;
  };
  const send = async (data: Awaited<ReturnType<typeof analyze>>) => {
    const result = await submit(req("/api/submissions/submit", "POST", vendor, {
      submission_id: data.submission.submission_id, version_id: data.version.version_id,
      exception: { confirmed: true, reason: notes, evidence: "依合成測試檔案內文" },
      replies: Object.fromEntries(data.findings.filter(({ risk_level }) => risk_level === "RED").map(({ finding_id }) => [finding_id, notes])),
    }));
    assert.equal(result.status, 200, JSON.stringify(await result.clone().json()));
    return result.json();
  };
  const firstResponse = await precheck(req("/api/submissions/precheck", "POST", vendor, upload({
    doc_title: "第三階段一般案件", ai_consent: "no",
  }, originals[0])));
  assert.equal(firstResponse.status, 201);
  const first = await firstResponse.json();
  const id = first.submission.submission_id;
  assert.equal(first.version.version_label, "D1");
  assert.equal((await state(host)).submissions.some((row) => row.submission_id === id), false);
  const v1 = await analyze(0, id);
  assert.equal(v1.version.version_label, "D2");
  assert.equal((await submit(req("/api/submissions/submit", "POST", vendor, {
    submission_id: id, version_id: first.version.version_id,
  }))).status, 409);
  assert.equal((await send(v1)).formalLabel, "V1");
  assert.deepEqual((await state(vendor)).submission_versions.filter((v) => v.submission_id === id)
    .map((v) => v.version_label), ["D1", "D2", "V1"]);
  assert.equal((await state(host)).submission_versions.find((v) => v.version_id === v1.version.version_id)?.review_basis?.length, 3);
  const links = approved.map((ref) => v1.findings.find((finding) => finding.ref_clause_id === ref));
  assert.ok(links.every(Boolean));
  for (const finding of v1.findings) {
    const adopted = finding.risk_level === "RED";
    assert.equal((await patchFinding(req("/api/findings", "PATCH", host, {
      finding_id: finding.finding_id, engineer_decision: adopted ? "ADOPT" : "REJECT",
      engineer_comment: adopted ? "人工評語不得外送。請修正此項合成契約差異。" : "合成符合摘要，不列入退件意見。",
    }))).status, 200);
  }
  const url = "/api/export?submission_id=" + id + "&version_id=" + v1.version.version_id;
  const csv = await exportReview(req(url + "&format=csv", "GET", host));
  assert.equal(csv.status, 200);
  const csvText = await csv.text();
  assert.match(csvText, /V-P01[\s\S]+V-P02|V-P02[\s\S]+V-P01/);
  const word = await exportReview(req(url + "&format=docx", "GET", host));
  const wordBytes = Buffer.from(await word.arrayBuffer());
  assert.equal(wordBytes.subarray(0, 4).toString("hex"), "504b0304");
  assert.equal((await decide(req("/api/submissions/decision", "POST", host,
    { submission_id: id, version_id: v1.version.version_id, action: "reject" }))).status, 200);

  const v2 = await analyze(1, id);
  const formal = await send(v2);
  assert.equal(formal.formalLabel, "V2");
  assert.equal(formal.diffStatus, "gemini");
  const saved = await state(host);
  const logs = saved.version_diff_logs.filter((row) => row.to_version_id === v2.version.version_id);
  if (audit) await fs.writeFile(path.join(audit, "result.json"), JSON.stringify({ id, v1, v2, formal, logs }, null, 2), "utf8");
  const fixed = logs.find(({ ref_finding_id }) => ref_finding_id === links[0]?.finding_id);
  const unfixed = logs.find(({ ref_finding_id }) => ref_finding_id === links[1]?.finding_id);
  assert.equal(fixed?.fix_status, "FIXED");
  assert.equal(fixed?.after?.page, 2);
  assert.equal(unfixed?.fix_status, "UNFIXED");
  assert.equal(unfixed?.after?.page, 2);
  const outside = logs.find(({ diff_summary, fix_status, after }) => fix_status === "UNAUTHORIZED_EDIT" &&
    (diff_summary.includes("工期") || after?.quote.includes("105")));
  assert.equal(outside?.before?.page, 2);
  assert.equal(outside?.after?.page, 3);
  assert.equal(logs.some(({ before, after }) => before?.quote === moved && after?.quote === moved), false);
  for (const [i, version] of [v1.version, v2.version].entries()) {
    const persisted = saved.submission_versions.find(({ version_id }) => version_id === version.version_id);
    assert.equal(persisted?.is_locked, true);
    assert.ok(persisted?.uploaded_at.endsWith("Z") && persisted.submitted_at?.endsWith("Z"));
    assert.ok(persisted?.uploaded_at != null && persisted.submitted_at != null && persisted.uploaded_at <= persisted.submitted_at);
    assert.deepEqual(new Uint8Array(await (await pdfHandler(version.drive_file_id, host)).arrayBuffer()), originals[i]);
  }
  assert.equal(wireCount, 4);
  if (seed) {
    await fs.mkdir(seed);
    for (const file of await fs.readdir(directory)) await fs.copyFile(path.join(directory, file), path.join(seed, file));
    await fs.writeFile(path.join(seed, "v1.csv"), csvText, "utf8");
    await fs.writeFile(path.join(seed, "v1.docx"), wordBytes);
  }
}, 90_000);


test("KB-02 | 機關內部文件即使勾選 AI 比對，也不得成為廠商基準或被廠商讀取", async () => {
  const host = await session(engineer, "engineer");
  const vendor = await session(vendor1);
  const official = await importContract(req("/api/contracts", "POST", host, upload({
    action: "confirm", doc_name: "合成機關程序", document_type: "sop", document_revision: "展示第 1 版",
    reference_audience: "agency", allow_ai_reference: "yes",
    clauses: JSON.stringify([{ clause_number: "機關收文", content_text: "Synthetic test document", page_number: 1,
      application_conditions: "機關承辦人辦理" }]),
  })));
  assert.equal(official.status, 201);
  const { addedClauses, driveFileId } = await official.json();
  assert.equal(addedClauses[0].document_revision, "展示第 1 版");
  assert.equal(addedClauses[0].application_conditions, "機關承辦人辦理");
  assert.equal(addedClauses[0].allow_ai_reference, false);
  const stored = await loadDatabase();
  assert.ok(stored.agency_contract_clauses?.some((row) => row.drive_file_id === driveFileId));
  assert.equal(stored.contract_clauses.some((row) => row.drive_file_id === driveFileId), false);
  assert.equal((await state(host)).contract_clauses.some((row) => row.drive_file_id === driveFileId), true);
  assert.equal((await state(vendor)).contract_clauses.some((row) => row.drive_file_id === driveFileId), false);
  assert.equal((await pdfHandler(driveFileId, host)).status, 200);
  assert.equal((await pdfHandler(driveFileId, vendor)).status, 404);
});


test("FLOW-02 | 預審待確認可憑理由及佐證正式提送，V1、V2 均須由機關確認", async () => {
  process.env.HIGHWAY_LOCAL_MVP = "true";
  process.env.DEMO_ALLOW_GEMINI = "false";
  const vendor = await session(vendor1);
  const staff = await session(engineer, "engineer");
  const uploadDraft = async (submission_id?: string) => {
    const result = await precheck(req("/api/submissions/precheck", "POST", vendor,
      upload({ local_authorized: "yes", ai_consent: "no", ...(submission_id ? { submission_id } : {}) })));
    assert.equal(result.status, 201);
    const data = await result.json();
    assert.equal(data.version.analysis_status, "pending");
    return data;
  };
  const first = await uploadDraft();
  const submission_id = first.submission.submission_id;
  const draft = { submission_id, version_id: first.version.version_id };
  const exception = { confirmed: true, reason: "請人工核對測試文件內容。", evidence: "PDF 實體第 1 頁" };
  assert.ok(!(await state(staff)).submissions.some((item) => item.submission_id === submission_id));
  assert.equal((await submit(req("/api/submissions/submit", "POST", vendor, draft))).status, 422);
  assert.equal((await submit(req("/api/submissions/submit", "POST", vendor,
    { ...draft, exception: { ...exception, evidence: " " } }))).status, 400);
  assert.equal((await submit(req("/api/submissions/submit", "POST", vendor,
    { ...draft, exception, document_sha256: "not-the-original" }))).status, 409);
  const firstSubmit = await submit(req("/api/submissions/submit", "POST", vendor, { ...draft, exception }));
  assert.equal(firstSubmit.status, 200);
  const v1 = (await firstSubmit.json()).version;
  assert.equal(v1.version_label, "V1");
  assert.equal(v1.source_draft_label, "D1");
  assert.equal(v1.analysis_status, "pending");
  assert.equal(v1.vendor_exception.evidence, exception.evidence);
  assert.equal(v1.is_locked, true);
  assert.equal((await readPdfBuffer(v1.drive_file_id))?.equals(Buffer.from(pdf)), true);
  assert.equal((await decide(req("/api/submissions/decision", "POST", staff,
    { ...draft, action: "approve" }))).status, 422);
  const manual = await addFinding(req("/api/findings", "POST", staff,
    { version_id: v1.version_id, vendor_page: 1, risk_level: "YELLOW", ref_clause_id: "", category: "文件查核", engineer_comment: notes }));
  assert.equal(manual.status, 201);
  assert.equal((await exportReview(req("/api/export?format=docx&submission_id=" + submission_id, "GET", staff))).status, 200);
  assert.equal((await decide(req("/api/submissions/decision", "POST", staff,
    { ...draft, action: "reject" }))).status, 200);
  const second = await uploadDraft(submission_id);
  const result = await submit(req("/api/submissions/submit", "POST", vendor,
    { submission_id, version_id: second.version.version_id, exception }));
  assert.equal(result.status, 200);
  const v2 = (await result.json()).version;
  assert.equal(v2.version_label, "V2");
  assert.equal(v2.source_draft_label, "D2");
  assert.equal(v2.diff_status, "pending");
  const db = await state(staff);
  assert.equal(db.version_diff_logs.find((item) => item.to_version_id === v2.version_id)?.fix_status, "LAYOUT_CHANGED");
  assert.deepEqual(db.submission_versions.filter((item) => item.submission_id === submission_id).map((item) => item.version_label),
    ["V1", "V2"]);
});
