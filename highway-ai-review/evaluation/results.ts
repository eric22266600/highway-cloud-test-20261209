import { hash, identifier, instant, integer, list, nonblank, object, unique } from "./schema";
import type { Attempt, ModelCapture, Prediction, ReviewDataset, ReviewResults } from "./types";

function parsePrediction(value: unknown, label: string): Prediction {
  const row = object(value, label);
  const { riskLevel } = row;
  if (riskLevel !== "RED" && riskLevel !== "YELLOW" && riskLevel !== "GREEN") {
    throw new Error(label + ".riskLevel 不是有效的審查燈號");
  }
  return {
    findingId: identifier(row.findingId, label + ".findingId"),
    issueKey: row.issueKey === null ? null : identifier(row.issueKey, label + ".issueKey"),
    clauseId: row.clauseId === null ? null : nonblank(row.clauseId, label + ".clauseId"),
    vendorPage: row.vendorPage === null ? null : integer(row.vendorPage, label + ".vendorPage"),
    riskLevel,
    description: nonblank(row.description, label + ".description"),
  };
}

function parseAttempt(value: unknown, label: string, captured: boolean): Attempt {
  const row = object(value, label);
  const caseId = identifier(row.caseId, label + ".caseId");
  const { status, durationMs } = row;
  if (durationMs !== null && (typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs < 0)) {
    throw new Error(label + ".durationMs 必須為非負毫秒或 null");
  }
  const base = { caseId, durationMs };
  if (status === "not-run") {
    if (durationMs !== null || row.findings !== undefined || row.evidenceSha256 !== undefined) {
      throw new Error(label + " 未執行，不能包含結果或耗時");
    }
    return { ...base, status };
  }
  const evidenceSha256 = captured || row.evidenceSha256 !== undefined
    ? hash(row.evidenceSha256, label + ".evidenceSha256") : undefined;
  if (status === "failed") {
    if (row.findings !== undefined) throw new Error(label + " 失敗，不能包含缺失結果");
    return { ...base, status, evidenceSha256, errorCode: identifier(row.errorCode, label + ".errorCode") };
  }
  if (status !== "completed") throw new Error(label + ".status 不是有效的執行狀態");
  const findings = list(row.findings, label + ".findings", parsePrediction);
  unique(findings.map((item) => item.findingId), label + ".findings");
  return { ...base, status, evidenceSha256, findings };
}

function parseModelCapture(value: unknown): ModelCapture {
  const row = object(value, "provenance");
  return {
    provider: nonblank(row.provider, "provenance.provider"),
    model: nonblank(row.model, "provenance.model"),
    runId: identifier(row.runId, "provenance.runId"),
    capturedAt: instant(row.capturedAt, "provenance.capturedAt"),
    promptSha256: hash(row.promptSha256, "provenance.promptSha256"),
  };
}

export function parseResults(dataset: ReviewDataset, value: unknown): ReviewResults {
  const row = object(value, "匯入結果");
  if (dataset.truth.corpusSha256 !== dataset.corpusSha256) throw new Error("標準答案與資料集雜湊不符");
  if (row.schemaVersion !== 1 || row.corpusId !== dataset.truth.corpusId ||
      row.corpusSha256 !== dataset.corpusSha256) {
    throw new Error("匯入的資料集識別碼、雜湊或格式版本不符");
  }

  const source = row.source;
  if (source !== "offline-fixture" && source !== "model-capture") throw new Error("匯入的 source 未知");
  const caseIds = new Set(dataset.truth.cases.map((item) => item.caseId));
  const attempts = list(row.attempts, "attempts", (item, label) => parseAttempt(item, label, source === "model-capture"));
  unique(attempts.map((attempt) => attempt.caseId), "attempts");
  for (const attempt of attempts) {
    if (!caseIds.has(attempt.caseId)) throw new Error("匯入結果含資料集以外的案件：" + attempt.caseId);
  }
  if (source === "model-capture") return { source, attempts, provenance: parseModelCapture(row.provenance) };
  if (row.provenance !== undefined) throw new Error("離線向量不能帶入模型來源");
  return { source, attempts };
}
