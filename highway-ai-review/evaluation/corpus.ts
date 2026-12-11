import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { hash, identifier, instant, integer, list, nonblank, object, unique } from "./schema";
import type { Defect, GroundTruth, TruthReview } from "./types";

function pdfEntry(value: unknown, label: string) {
  const row = object(value, label);
  const file = nonblank(row.file, label + ".file");
  const pages = integer(row.pages, label + ".pages");
  if (!/^[a-z0-9][a-z0-9-]*\.pdf$/.test(file) || pages < 1) throw new Error(label + " PDF 路徑或頁數無效");
  return { file, pages, sha256: hash(row.sha256, label + ".sha256") };
}

function sha256(bytes: string | Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}

export async function readJson(filename: string): Promise<unknown> {
  return JSON.parse((await readFile(filename, "utf8")).replace(/^\uFEFF/, ""));
}

async function verifyPdf(folder: string, entry: ReturnType<typeof pdfEntry>) {
  const bytes = await readFile(path.join(folder, "pdfs", entry.file));
  if (sha256(bytes) !== entry.sha256) throw new Error(entry.file + " SHA-256 不符");
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  if (document.getPageCount() !== entry.pages) throw new Error(entry.file + " 實際頁數不符");
}

function parseManifest(value: unknown) {
  const raw = object(value, "manifest");
  if (raw.schemaVersion !== 1) throw new Error("manifest 版本不符");
  const corpusId = identifier(raw.corpusId, "corpusId");
  const contract = pdfEntry(raw.contract, "contract");
  const clauses = list(raw.clauses, "clauses", (item, label) => {
    const clause = object(item, label);
    const physicalPage = integer(clause.physicalPage, label + ".physicalPage");
    if (!physicalPage || physicalPage > contract.pages) throw new Error(label + " 契約頁碼無效");
    return { clauseId: identifier(clause.clauseId, label + ".clauseId"), physicalPage,
      text: nonblank(clause.text, label + ".text") };
  });
  const documents = list(raw.documents, "documents", (item, label) => {
    const row = object(item, label);
    return { caseId: identifier(row.caseId, label + ".caseId"), ...pdfEntry(row, label) };
  });
  if (!documents.length || !clauses.length) throw new Error("manifest 缺少案件或條款");
  unique(clauses.map((item) => item.clauseId), "clauses");
  unique(documents.map((item) => item.caseId), "documents");
  unique([contract.file, ...documents.map((item) => item.file)], "PDF");
  return { corpusId, contract, clauses, documents };
}

function parseReview(value: unknown): TruthReview {
  const row = object(value, "review");
  if (row.state === "draft") return { state: "draft" };
  if (row.state !== "human-verified") throw new Error("標準答案缺少有效覆核狀態");
  const reviewers = list(row.reviewers, "review.reviewers", identifier);
  unique(reviewers, "reviewers");
  if (reviewers.length < 2) throw new Error("標準答案真人覆核需要兩個不同的審查者代號");
  return { state: row.state, reviewers, verifiedAt: instant(row.verifiedAt, "review.verifiedAt") };
}

function parseTruth(value: unknown, manifest: ReturnType<typeof parseManifest>, corpusSha256: string): GroundTruth {
  const raw = object(value, "ground-truth");
  if (raw.schemaVersion !== 1 || raw.corpusId !== manifest.corpusId) throw new Error("標準答案資料集不符");
  if (raw.corpusSha256 !== corpusSha256) throw new Error("標準答案與目前 PDF 清單雜湊不符");
  const pageLimits = new Map(manifest.documents.map((item) => [item.caseId, item.pages]));
  const clauseIds = new Set(manifest.clauses.map((item) => item.clauseId));
  const cases = list(raw.cases, "cases", (item, label) => {
    const row = object(item, label);
    const caseId = identifier(row.caseId, label + ".caseId");
    const pageCount = pageLimits.get(caseId);
    if (pageCount === undefined) throw new Error(caseId + " 不在 PDF 清單中");
    const defects = list<Defect>(row.defects, caseId + ".defects", (value, key) => {
      const defect = object(value, key);
      const issueKey = identifier(defect.issueKey, key + ".issueKey");
      const ids = list(defect.clauseIds, key + ".clauseIds", identifier);
      const pages = list(defect.pages, key + ".pages", integer);
      unique(ids, key + " 條款");
      unique(pages.map(String), key + " 頁碼");
      if (!ids.length || ids.some((id) => !clauseIds.has(id))) throw new Error(key + " 未知條款");
      if (!pages.length || pages.some((page) => page > pageCount) || (pages.includes(0) && pages.length !== 1)) {
        throw new Error(key + " 實體頁碼無效");
      }
      return { issueKey, clauseIds: ids, pages,
        evidence: nonblank(defect.evidence, key + ".evidence"),
        rationale: nonblank(defect.rationale, key + ".rationale") };
    });
    unique(defects.map((defect) => defect.issueKey), caseId + " 缺失");
    return { caseId, defects };
  });
  unique(cases.map((item) => item.caseId), "標準答案");
  if (cases.length !== pageLimits.size) throw new Error("標準答案缺少案件，包括無缺失者");
  return { schemaVersion: 1, corpusId: manifest.corpusId, corpusSha256, review: parseReview(raw.review), cases };
}

export async function verifyCorpus(folder: string) {
  const rawManifest = await readJson(path.join(folder, "manifest.json"));
  const manifest = parseManifest(rawManifest);
  const corpusSha256 = sha256(JSON.stringify(rawManifest));
  const truth = parseTruth(await readJson(path.join(folder, "ground-truth.json")), manifest, corpusSha256);
  await Promise.all([manifest.contract, ...manifest.documents].map((entry) => verifyPdf(folder, entry)));
  return { manifest, truth, corpusSha256, truthSha256: sha256(JSON.stringify(truth)) };
}
