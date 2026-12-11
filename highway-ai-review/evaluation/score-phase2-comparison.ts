import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readJson, verifyCorpus } from "./corpus";
import { ratio, scoreReview, timeSummary } from "./score";
import { indexedPromptSha256 } from "../src/lib/ai";

async function main() {
  const directory = process.argv[2];
  if (!directory) throw new Error("請指定實測擷取目錄");
  const folder = fileURLToPath(new URL("./corpus/page-index-v1/", import.meta.url));
  const corpus = await verifyCorpus(folder);
  const byId = await readJson(path.join(directory, "mapping.json")) as Record<string, string | null>;
  const configuration = await readJson(path.join(directory, "configuration.json")) as { corpus: string; model: string; control: object };
  if (configuration.corpus !== corpus.corpusSha256) throw new Error("語料不符");
  const started = (await stat(path.join(directory, "configuration.json"))).mtime.toISOString();
  const collected = new Set<string>();
  const data = [];
  for (const arm of ["control", "indexed"]) {
    const latencies: number[] = [];
    const scores: ReturnType<typeof scoreReview>[] = [];
    for (const round of [1, 2, 3]) {
      const attempts = [];
      for (const item of corpus.manifest.documents) {
        const stem = `r${round}-${item.file.replace(/\.pdf$/, "")}-${arm}`;
        const file = path.join(directory, stem + ".json");
        if (!existsSync(file)) continue;
        const bytes = await readFile(file);
        const status = JSON.parse(bytes.toString("utf8"));
        const evidenceSha256 = createHash("sha256").update(bytes).digest("hex");
        const durationMs = status.latency_ms ?? status.review?.latency_ms ?? null;
        if (status.status !== "completed") {
          attempts.push({ caseId: item.caseId, status: "failed", durationMs, errorCode: "request-failure", evidenceSha256 });
          continue;
        }
        if (durationMs !== null) latencies.push(durationMs);
        const findings = status.findings.map((row: Record<string, unknown>, index: number) => {
          const id = stem + "/" + (index + 1);
          const risk = row.risk_level;
          if (risk !== "GREEN" && !Object.hasOwn(byId, id)) throw new Error("未人工映射的警示 " + id);
          if (risk !== "GREEN") collected.add(id);
          return { findingId: stem + "-f" + (index + 1), riskLevel: risk, description: row.ai_description,
            issueKey: risk === "GREEN" ? null : byId[id], clauseId: row.ref_clause_id || null,
            vendorPage: typeof row.vendor_page === "number" ? row.vendor_page : null };
        });
        attempts.push({ caseId: item.caseId, status: "completed", durationMs, findings, evidenceSha256 });
      }
      // 兩組清楚保存設定指紋，原始案級回應另存於 provider 檔。
      scores.push(scoreReview(corpus, {
        schemaVersion: 1, corpusId: corpus.truth.corpusId, corpusSha256: corpus.corpusSha256,
        source: "model-capture", attempts,
        provenance: { provider: "Google Gemini API", model: configuration.model, runId: arm + "-round-" + round,
          capturedAt: started, promptSha256: arm === "indexed" ? indexedPromptSha256 :
            createHash("sha256").update(JSON.stringify(configuration.control)).digest("hex") },
      }));
    }
    const sum = (name: keyof (typeof scores)[number]["counts"]) => scores.reduce((acc, score) => acc + score.counts[name], 0);
    const metrics = Object.fromEntries((["recall", "precision", "clauseAccuracy", "pageAccuracy", "absenceAccuracy"] as const)
      .map((key) => [key, ratio(scores.reduce((acc, score) => acc + score.metrics[key].numerator, 0),
        scores.reduce((acc, score) => acc + score.metrics[key].denominator, 0))]));
    data.push({ arm, completed: latencies.length, tp: sum("tp"), fp: sum("fp"), fn: sum("fn"), metrics,
      coverage: ratio(metrics.pageAccuracy.numerator, corpus.truth.cases.flatMap((item) => item.defects)
        .filter((defect) => defect.pages[0] !== 0).length * 3), latency: timeSummary(latencies), scores });
  }
  if (Object.keys(byId).some((key) => !collected.has(key))) throw new Error("存在未對得上的人工映射");
  await writeFile(path.join(directory, "score.json"), JSON.stringify({
    corpus: corpus.corpusSha256, truth: corpus.truthSha256, assessment: "exploratory-ground-truth-draft", data,
  }, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify(data.map(({ scores, ...entry }) => entry), null, 2));
}

main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
