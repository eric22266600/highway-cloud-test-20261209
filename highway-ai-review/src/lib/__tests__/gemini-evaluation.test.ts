import { describe, expect, it, vi } from "vitest";
import { fileURLToPath } from "node:url";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { preparePilot, capturePilot, parseFreeQuota, sha256, type FreeQuota } from "../../../evaluation/gemini";
import { scorePilot } from "../../../evaluation/gemini-report";

const folder = fileURLToPath(new URL("../../../evaluation/corpus/v1/", import.meta.url));
const quota: FreeQuota = { model: "gemini-3.5-flash-lite", tier: "free-no-billing",
  project: "test-only", checkedAt: new Date().toISOString(), rpm: 2, availableInputTpm: 20_000, remainingRpd: 21 };
const now = new Date(quota.checkedAt);
const output = (rows: object[]) => JSON.stringify({
  modelVersion: "fake-transport-version", responseId: "fake-response",
  usageMetadata: { promptTokenCount: 90, candidatesTokenCount: 10, totalTokenCount: 100 },
  candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(rows) }] } }],
});
const findings = [{
  risk_level: "RED", ai_description: "橋墩柱強度不足", ref_clause_id: "不存在的條款", vendor_page: 99,
}];
const key = "test-placeholder-not-a-key";

describe("本機 Gemini 驗證工具，HTTP 層使用測試替身", () => {
  it("B09 封存七案三輪，請求只含送審 PDF、既有提示及合成條款", async () => {
    const pilot = await preparePilot(folder);
    expect(pilot.schedule).toHaveLength(21);
    expect(pilot.schedule.slice(0, 7).map((row) => row.file)).toEqual(pilot.schedule.slice(7, 14).map((row) => row.file));
    expect(pilot.schedule[1].body).not.toContain("strength.pier");
    expect(pilot.schedule[1].body).not.toContain("low-strength-frequency");
    const payload = JSON.parse(pilot.schedule[1].body);
    expect(payload.contents).toHaveLength(1);
    expect(payload.contents[0].parts[0].inlineData.mimeType).toBe("application/pdf");
    expect(sha256(Buffer.from(payload.contents[0].parts[0].inlineData.data, "base64"))).toBe(pilot.corpus.manifest.documents[1].sha256);
    expect(payload.generationConfig.temperature).toBe(0.1);
  });

  it("B09 免費餘額或方案未證實時拒絕並維持零呼叫", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const pilot = await preparePilot(folder);
    expect(() => parseFreeQuota({ ...quota, tier: "paid" }, now)).toThrow();
    expect(() => parseFreeQuota({ ...quota, remainingRpd: 0 }, now)).toThrow();
    expect(() => parseFreeQuota({ ...quota, availableInputTpm: 19999 }, now)).toThrow();
    expect(() => parseFreeQuota({ ...quota, checkedAt: "2020-01-01T00:00:00Z" }, now)).toThrow();
    await expect(capturePilot(pilot, { ...quota, remainingRpd: 0 }, key, "unused", { fetcher })).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("B13 用完當批額度後保留原始回應，只續跑尚未嘗試的案件", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "gemini-batches-"));
    const run = path.join(directory, "attempt");
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => new Response(output([])));
    const options = { fetcher, wait: async () => {} };
    try {
      const pilot = await preparePilot(folder);
      const first = await capturePilot(pilot, { ...quota, remainingRpd: 2 }, key, run, options);
      expect(first).toMatchObject({ requests: 2, completed: 2, notRun: 19, stopped: "daily-quota" });
      const raw = await readFile(path.join(run, "r1-review-01.raw"));
      const spent = await capturePilot(pilot, { ...quota, remainingRpd: 2 }, key, run, options);
      expect(spent).toMatchObject({ batchRequests: 0, requests: 2, stopped: "daily-quota" });
      await expect(capturePilot(pilot, { ...quota, project: "another-project" }, key, run, options)).rejects.toThrow(/同一/);
      expect(fetcher).toHaveBeenCalledTimes(2);
      const remaining = await capturePilot(pilot, quota, key, run, options);
      expect(remaining).toMatchObject({ batchRequests: 19, requests: 21, completed: 21, notRun: 0, stopped: null });
      expect(fetcher).toHaveBeenCalledTimes(21);
      expect(await readFile(path.join(run, "r1-review-01.raw"))).toEqual(raw);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("B10 保留原始位元組、來源、用量，HTTP 429 後停止", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "gemini-eval-"));
    const run = path.join(directory, "attempt");
    const response = output([]);
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(response))
      .mockResolvedValueOnce(new Response('{"error":{"status":"RESOURCE_EXHAUSTED"}}', { status: 429 }));
    try {
      const pilot = await preparePilot(folder);
      const result = await capturePilot(pilot, quota, key, run, { fetcher, wait: async () => {} });
      expect(fetcher).toHaveBeenCalledTimes(2);
      expect(fetcher.mock.calls[0][0]).not.toContain(key);
      expect(fetcher.mock.calls[0][1]?.redirect).toBe("error");
      expect(result).toMatchObject({ requests: 2, stopped: "http-429" });
      const raw = await readFile(path.join(run, "r1-review-01.raw"), "utf8");
      expect(raw).toBe(response);
      const meta = JSON.parse(await readFile(path.join(run, "r1-review-01.json"), "utf8"));
      expect(meta).toMatchObject({ modelVersion: "fake-transport-version", rawSha256: sha256(raw),
        usageMetadata: { totalTokenCount: 100 }, durationMs: expect.any(Number) });
      expect(JSON.stringify(meta)).not.toContain(key);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("B11、B12 驗證三輪原始回應與映射，保留無效條款及頁碼", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "gemini-eval-"));
    const run = path.join(directory, "attempt");
    try {
      const pilot = await preparePilot(folder);
      let calls = 0;
      const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => new Response(output(calls++ % 7 === 1 ? findings : [])));
      await capturePilot(pilot, quota, key, run, { fetcher, wait: async () => {} });
      expect(fetcher).toHaveBeenCalledTimes(21);
      await expect(scorePilot(pilot, run, {})).rejects.toThrow(/人工映射/);
      const mapping = Object.fromEntries([1, 2, 3].map((round) => [`r${round}-review-02-f01`, "strength.pier"]));
      const report = await scorePilot(pilot, run, mapping);
      expect(report.assessment).toBe("exploratory-ground-truth-draft");
      expect(report.counts).toMatchObject({ tp: 3, fp: 0, fn: 21, expected: 24 });
      expect(report.metrics.clauseAccuracy).toMatchObject({ numerator: 0, denominator: 3 });
      expect(report.metrics.pageAccuracy).toMatchObject({ numerator: 0, denominator: 3 });
      expect(report.timing.completed.count).toBe(21);
      expect(report.anomalies).toHaveLength(3);
      expect(report.consistency.find((row) => row.caseId === "low-strength-frequency")?.issues[0].detectedRounds).toEqual([1, 2, 3]);
      await writeFile(path.join(run, "r1-review-01.raw"), "{}");
      await expect(scorePilot(pilot, run, mapping)).rejects.toThrow(/雜湊/);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
