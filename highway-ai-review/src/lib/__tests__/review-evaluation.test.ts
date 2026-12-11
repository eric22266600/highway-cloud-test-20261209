import { describe, expect, test, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PDFDocument } from "pdf-lib";
import { verifyCorpus } from "../../../evaluation/corpus";
import { scoreReview } from "../../../evaluation/score";
import type { GroundTruth, ReviewDataset } from "../../../evaluation/types";

const corpusSha256 = "a".repeat(64);
const truth: GroundTruth = {
  schemaVersion: 1,
  corpusId: "test-v1",
  corpusSha256,
  review: { state: "draft" },
  cases: [
    { caseId: "case-1", defects: [
      { issueKey: "strength.pier", clauseIds: ["E-C01"], pages: [2], evidence: "強度 245", rationale: "低於 280" },
      { issueKey: "quality.plan", clauseIds: ["E-C05"], pages: [0], evidence: "全部頁面未見附件", rationale: "要求提供品質計畫" },
    ] },
    { caseId: "case-2", defects: [] },
    { caseId: "case-3", defects: [
      { issueKey: "schedule.days", clauseIds: ["E-C04"], pages: [2], evidence: "工期 240 日", rationale: "超過 180 日" },
    ] },
    { caseId: "case-4", defects: [
      { issueKey: "curing.duration", clauseIds: ["E-C03"], pages: [3], evidence: "養護 3 日", rationale: "少於 7 日" },
    ] },
  ],
};
const dataset: ReviewDataset = { truth, corpusSha256 };

const specimen = (
  findingId: string, issueKey: string | null, clauseId: string | null, vendorPage: number | null,
  riskLevel: "RED" | "YELLOW" | "GREEN" = "RED"
) => ({ findingId, issueKey, clauseId, vendorPage, riskLevel, description: "離線驗證計分輸入" });
const input = (attempts: unknown[]) => ({
  schemaVersion: 1, corpusId: truth.corpusId, corpusSha256, source: "offline-fixture", attempts,
});
const completed = (caseId: string, findings: unknown[], durationMs: number | null) =>
  ({ caseId, status: "completed", findings, durationMs });

const fixtureDir = fileURLToPath(new URL("../../../evaluation/corpus/v1/", import.meta.url));

describe("EVAL-01–02 合成語料與標準答案", () => {
  test("B01 核對完整合成語料及答案草案", async () => {
    const result = await verifyCorpus(fixtureDir);
    expect(result.manifest.documents).toHaveLength(7);
    expect(result.truth.cases.reduce((sum, item) => sum + item.defects.length, 0)).toBe(8);
    expect(result.truth.cases.filter((item) => item.defects.length === 0)).toHaveLength(2);
    expect(result.truth.review.state).toBe("draft");
    for (const [index, file] of result.manifest.documents.entries()) {
      const code = String(index + 1).padStart(2, "0");
      expect(file.file).toBe("review-" + code + ".pdf");
      const pdf = await PDFDocument.load(await readFile(path.join(fixtureDir, "pdfs", file.file)), { updateMetadata: false });
      expect(pdf.getTitle()).toBe("合成送審文件 " + code);
    }
  });

  test("B01 拒絕已變更的 PDF、答案雜湊及不符的實體頁碼", async () => {
    const folder = await mkdtemp(path.join(tmpdir(), "highway-eval-"));
    try {
      await cp(fixtureDir, folder, { recursive: true });
      const pdf = path.join(folder, "pdfs", "review-04.pdf");
      const bytes = await readFile(pdf);
      await writeFile(pdf, Buffer.concat([bytes, Buffer.from("changed")]));
      await expect(verifyCorpus(folder)).rejects.toThrow(/review-04.pdf.*SHA-256/);
      await writeFile(pdf, bytes);

      const labels = path.join(folder, "ground-truth.json");
      const text = await readFile(labels, "utf8");
      const groundTruth = JSON.parse(text);
      await writeFile(labels, JSON.stringify({ ...groundTruth, corpusSha256: "b".repeat(64) }));
      await expect(verifyCorpus(folder)).rejects.toThrow(/標準答案.*雜湊/);

      const target = groundTruth.cases.find((item: { caseId: string }) => item.caseId === "schedule-offset");
      target.defects[0].pages = [99];
      await writeFile(labels, JSON.stringify(groundTruth));
      await expect(verifyCorpus(folder)).rejects.toThrow(/schedule-offset.*實體頁碼/);
    } finally {
      await rm(folder, { recursive: true });
    }
  });
});

describe("EVAL-03–07 評分與報告", () => {
  test("B02–B07 分別計算檢出、重複、引用、實體頁、失敗及耗時", () => {
    const network = vi.fn();
    vi.stubGlobal("fetch", network);
    try {
      const report = scoreReview(dataset, input([
        completed("case-1", [
          specimen("f1", "strength.pier", "E-C02", 1),
          specimen("f2", "strength.pier", "E-C01", 2),
          specimen("f3", "quality.plan", "E-C05", 0, "YELLOW"),
        ], 20),
        completed("case-2", [
          specimen("f4", null, null, null, "YELLOW"),
          specimen("f5", null, null, null, "GREEN"),
        ], 30),
        { caseId: "case-3", status: "failed", durationMs: 90, errorCode: "test-timeout" },
      ]));
      expect(report.counts).toEqual({ expected: 4, tp: 2, fp: 2, fn: 2, informational: 1 });
      expect(report.metrics.recall).toEqual({ numerator: 2, denominator: 4, value: 0.5 });
      expect(report.metrics.precision).toEqual({ numerator: 2, denominator: 4, value: 0.5 });
      expect(report.metrics.clauseAccuracy).toEqual({ numerator: 1, denominator: 2, value: 0.5 });
      expect(report.metrics.pageAccuracy).toEqual({ numerator: 0, denominator: 1, value: 0 });
      expect(report.metrics.absenceAccuracy).toEqual({ numerator: 1, denominator: 1, value: 1 });
      expect(report.execution).toEqual({ completed: 2, failed: 1, notRun: 1 });
      expect(report.timing.completed).toEqual({ count: 2, meanMs: 25, p50Ms: 20, p95Ms: 30 });
      expect(report.timing.failed).toEqual({ count: 1, meanMs: 90, p50Ms: 90, p95Ms: 90 });
      expect(report.cases[0].falsePositiveFindingIds).toEqual(["f2"]);
      expect(report.cases[3].missedIssueKeys).toEqual(["curing.duration"]);
      expect(report.source).toBe("offline-fixture");
      expect(report.assessment).toBe("scorer-verification-only");
      expect(report.groundTruthReview.state).toBe("draft");
      expect(network).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("B06 無預測與無預期缺失時，分母與耗時空值維持明確", () => {
    const emptyDataset = { ...dataset, truth: { ...truth, cases: [{ caseId: "case-2", defects: [] }] } };
    const report = scoreReview(emptyDataset, input([completed("case-2", [], null)]));
    expect(report.metrics.recall.value).toBeNull();
    expect(report.metrics.precision.value).toBeNull();
    expect(report.metrics.clauseAccuracy.value).toBeNull();
    expect(report.timing.completed).toEqual({ count: 0, meanMs: null, p50Ms: null, p95Ms: null });
  });

  test("B08 拒絕無來源的模型聲明、錯誤資料集、重複與外部案件", () => {
    expect(() => scoreReview(dataset, { ...input([]), source: "model-capture" })).toThrow(/provenance/);
    expect(() => scoreReview(dataset, { ...input([]), corpusSha256: "b".repeat(64) })).toThrow(/雜湊/);
    expect(() => scoreReview(dataset, input([completed("not-in-corpus", [], null)]))).toThrow(/資料集以外/);
    expect(() => scoreReview(dataset, input([completed("case-1", [], 1), completed("case-1", [], 2)])))
      .toThrow(/重複/);
    expect(() => scoreReview(dataset, input([{
      caseId: "case-1", status: "failed", durationMs: null, errorCode: "test-timeout", findings: [],
    }]))).toThrow(/失敗/);
  });

  test("B07–B08 匯入的模型來源仍須另行核實且標籤草案僅作探索", () => {
    const provenance = {
      provider: "test-only", model: "schema-test", runId: "metadata-test",
      capturedAt: "2026-11-25T00:00:00Z", promptSha256: "b".repeat(64),
    };
    const attempt = completed("case-1", [], 15);
    const claimed = { ...input([attempt]), source: "model-capture", provenance };
    expect(() => scoreReview(dataset, claimed)).toThrow(/evidenceSha256/);
    const withHash = { ...claimed, attempts: [{ ...attempt, evidenceSha256: "c".repeat(64) }] };
    const report = scoreReview(dataset, withHash);
    expect(report.assessment).toBe("exploratory-ground-truth-draft");
    expect(report.evidence.verification).toBe("supplier-origin-not-verified");
    expect(report.timing.source).toBe("imported-model-duration");
  });

  test("B01–B07 CLI 逐一驗證合成 PDF 並輸出可重現的離線分數", () => {
    const project = fileURLToPath(new URL("../../../", import.meta.url));
    const stdout = execFileSync(process.execPath, ["--import", "tsx", "evaluation/cli.ts",
      "score", "evaluation/offline-fixture.json"], { cwd: project, encoding: "utf8", timeout: 10000 });
    const report = JSON.parse(stdout);
    expect(report.assessment).toBe("scorer-verification-only");
    expect(report.evidence.verification).toBe("no-model-called");
    expect(report.counts).toEqual({ expected: 8, tp: 5, fp: 3, fn: 3, informational: 1 });
    expect(report.metrics.recall.value).toBe(0.625);
    expect(report.metrics.precision.value).toBe(0.625);
    expect(report.metrics.clauseAccuracy.value).toBe(0.6);
    expect(report.metrics.pageAccuracy.value).toBe(0.5);
    expect(report.timing.completed.p50Ms).toBe(280);
    expect(report.timing.completed.p95Ms).toBe(420);
    expect(report.timing.failed.count).toBe(1);
    expect(report.truthSha256).toMatch(/^[a-f0-9]{64}$/);
  });
});
