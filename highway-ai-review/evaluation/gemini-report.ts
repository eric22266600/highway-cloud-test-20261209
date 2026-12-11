import { readFile } from "node:fs/promises";
import path from "node:path";
import { readJson } from "./corpus";
import { decodeResponse, pilotModels, pilotRounds, sha256, type Pilot } from "./gemini";
import { identifier, instant, integer, object } from "./schema";
import { ratio, scoreReview, timeSummary } from "./score";
import type { Attempt } from "./types";

async function optionalRead(file: string) {
  try {
    return await readFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function loadPilot(pilot: Pilot, directory: string) {
  const run = object(await readJson(path.join(directory, "run.json")), "擷取紀錄");
  const runId = identifier(run.runId, "runId");
  const capturedAt = instant(run.capturedAt, "capturedAt");
  const model = pilotModels.find((item) => item === run.model);
  const schedule = pilot.schedule.map(({ attemptId, round, file, caseId, requestSha256 }) =>
    ({ attemptId, round, file, caseId, requestSha256 }));
  if (run.schemaVersion !== 1 || !model || run.corpusSha256 !== pilot.corpus.corpusSha256 ||
      JSON.stringify(run.prompt) !== JSON.stringify(pilot.prompt) ||
      JSON.stringify(run.generationConfig) !== JSON.stringify(pilot.generationConfig) ||
      JSON.stringify(run.schedule) !== JSON.stringify(schedule)) {
    throw new Error("擷取紀錄的合成語料、Prompt、模型或請求雜湊不符");
  }
  const attempts = await Promise.all(pilot.schedule.map(async (item) => {
    const { attemptId, caseId, round, pages, file, requestSha256 } = item;
    const context = { attemptId, caseId, round, pages, file };
    const metaBytes = await optionalRead(path.join(directory, attemptId + ".json"));
    const raw = await optionalRead(path.join(directory, attemptId + ".raw"));
    if (!metaBytes) {
      const intent = await optionalRead(path.join(directory, attemptId + ".intent.json"));
      if (!intent && !raw) return { ...context, status: "not-run" as const };
      if (!intent) throw new Error(attemptId + " 缺少擷取紀錄");
      const evidence = object(JSON.parse(intent.toString("utf8")), attemptId);
      if (evidence.attemptId !== attemptId || evidence.requestSha256 !== requestSha256) {
        throw new Error(attemptId + " 請求雜湊不符");
      }
      return { ...context, status: "failed" as const, errorCode: "capture-interrupted", durationMs: null,
        modelVersion: null, usageMetadata: null, evidenceSha256: sha256(raw ?? intent) };
    }
    const meta = object(JSON.parse(metaBytes.toString("utf8")), attemptId);
    if (meta.attemptId !== attemptId || meta.requestSha256 !== requestSha256 || meta.rawSha256 !== (raw ? sha256(raw) : null)) {
      throw new Error(attemptId + " 請求或回應雜湊不符");
    }
    const durationMs = integer(meta.durationMs, attemptId + ".durationMs");
    const evidenceSha256 = raw ? sha256(raw) : sha256(metaBytes);
    const timing = { durationMs, evidenceSha256 };
    if (meta.errorCode !== null) {
      return { ...context, ...timing, status: "failed" as const, errorCode: identifier(meta.errorCode, attemptId + ".errorCode"),
        modelVersion: meta.modelVersion, usageMetadata: meta.usageMetadata };
    }
    if (!raw) throw new Error(attemptId + " 缺少原始模型回應");
    const data = decodeResponse(raw, attemptId);
    if (!data.findings) throw new Error(attemptId + " 原始回應無法解讀");
    return { ...context, ...timing, ...data, findings: data.findings, status: "completed" as const };
  }));
  return { attempts, runId, capturedAt, model };
}

export async function scorePilot(pilot: Pilot, directory: string, rawMapping: unknown) {
  const capture = await loadPilot(pilot, directory);
  const mapping = object(rawMapping, "人工映射");
  const alerts = capture.attempts.flatMap((attempt) =>
    attempt.status === "completed" ? attempt.findings.filter((finding) => finding.riskLevel !== "GREEN") : []);
  const alertIds = new Set(alerts.map((finding) => finding.findingId));
  if (Object.keys(mapping).some((id) => !alertIds.has(id)) ||
      alerts.some((finding) => !Object.hasOwn(mapping, finding.findingId) || mapping[finding.findingId] === "待覆核")) {
    throw new Error("人工映射須逐筆填寫所有紅黃燈識別碼。無對應使用 null");
  }

  const provenance = { provider: "Google Gemini Developer API", model: capture.model, runId: capture.runId,
    capturedAt: capture.capturedAt, promptSha256: pilot.prompt.sha256 };
  const corpus = pilot.corpus;
  const rounds = pilotRounds.map((round) => {
    const attempts: Attempt[] = capture.attempts.filter((item) => item.round === round).map((item) => {
      if (item.status === "not-run") return { caseId: item.caseId, durationMs: null, status: item.status };
      if (item.status === "failed") return item;
      const truth = corpus.truth.cases.find((row) => row.caseId === item.caseId)!;
      const findings = item.findings.map((finding) => {
        const mapped = finding.riskLevel === "GREEN" ? null : mapping[finding.findingId];
        if (mapped !== null && !truth.defects.some((defect) => defect.issueKey === mapped)) {
          throw new Error("人工映射指向案件未定義的缺失 " + finding.findingId);
        }
        return { ...finding, issueKey: mapped === null ? null : identifier(mapped, finding.findingId) };
      });
      return { ...item, findings };
    });
    const score = scoreReview(corpus, {
      schemaVersion: 1, corpusId: corpus.truth.corpusId, corpusSha256: corpus.corpusSha256,
      source: "model-capture", provenance, attempts,
    });
    return { round, ...score };
  });
  const cases = rounds.flatMap(({ cases }) => cases);
  const sum = (key: "expected" | "tp" | "fp" | "fn" | "informational") =>
    rounds.reduce((total, entry) => total + entry.counts[key], 0);
  const sumRatio = (key: keyof (typeof rounds)[number]["metrics"]) =>
    ratio(rounds.reduce((total, entry) => total + entry.metrics[key].numerator, 0),
      rounds.reduce((total, entry) => total + entry.metrics[key].denominator, 0));
  const times = (status: "completed" | "failed") => timeSummary(cases.flatMap((item) =>
    item.status === status && item.durationMs !== null ? [item.durationMs] : []));
  const completed = cases.filter((item) => item.status === "completed").length;
  const failed = cases.filter((item) => item.status === "failed").length;
  const validClauses = new Set(corpus.manifest.clauses.map((clause) => clause.clauseId));
  const anomalies = capture.attempts.flatMap((item) => item.status === "completed" ? item.findings.flatMap((finding) => {
    const unknownClause = finding.rawClause !== null && finding.rawClause !== "" && !validClauses.has(finding.clauseId ?? "");
    const invalidPage = finding.rawPage !== null && (finding.vendorPage === null || finding.vendorPage > item.pages);
    return unknownClause || invalidPage ? [{ findingId: finding.findingId, caseId: item.caseId, round: item.round,
      riskLevel: finding.riskLevel, unknownClause, invalidPage, rawClause: finding.rawClause, rawPage: finding.rawPage }] : [];
  }) : []);
  const consistency = corpus.truth.cases.map(({ caseId, defects }) => ({
    caseId,
    completedRounds: rounds.filter((row) => row.cases.find((item) => item.caseId === caseId)?.status === "completed").map((row) => row.round),
    falsePositiveCounts: rounds.map((row) => {
      const item = row.cases.find((entry) => entry.caseId === caseId);
      return item?.status === "completed" ? item.falsePositiveFindingIds.length : null;
    }),
    issues: defects.map(({ issueKey }) => ({
      issueKey,
      detectedRounds: rounds.filter((row) => row.cases.find((item) => item.caseId === caseId)?.matches
        .some((match) => match.issueKey === issueKey)).map((row) => row.round),
      evidenceByRound: rounds.map((row) => {
        const match = row.cases.find((item) => item.caseId === caseId)?.matches.find((item) => item.issueKey === issueKey);
        const attempt = capture.attempts.find((item) => item.caseId === caseId && item.round === row.round);
        const finding = attempt?.status === "completed" && match
          ? attempt.findings.find((item) => item.findingId === match.findingId) : undefined;
        return { round: row.round, findingId: finding?.findingId ?? null, clause: finding?.rawClause ?? null,
          page: finding?.rawPage ?? null, clauseCorrect: match?.clauseCorrect ?? null,
          pageCorrect: match?.pageCorrect ?? null, absenceCorrect: match?.absenceCorrect ?? null };
      }),
    })),
  }));
  const observedVersions = [...new Set(capture.attempts.flatMap((item) =>
    item.status !== "not-run" && typeof item.modelVersion === "string" ? [item.modelVersion] : []))];
  return {
    assessment: rounds[0].assessment, evidence: "local-response-integrity-only",
    provenance, promptVersion: pilot.prompt.version, corpusSha256: corpus.corpusSha256, truthSha256: corpus.truthSha256,
    groundTruthReview: corpus.truth.review, mappingSha256: sha256(JSON.stringify(mapping)), observedVersions,
    execution: { completed, failed, notRun: cases.length - completed - failed },
    counts: { expected: sum("expected"), tp: sum("tp"), fp: sum("fp"), fn: sum("fn"), informational: sum("informational") },
    metrics: {
      recall: sumRatio("recall"), precision: sumRatio("precision"), clauseAccuracy: sumRatio("clauseAccuracy"),
      pageAccuracy: sumRatio("pageAccuracy"), absenceAccuracy: sumRatio("absenceAccuracy"),
    },
    timing: { completed: times("completed"), failed: times("failed") },
    anomalies, consistency, rounds,
  };
}
