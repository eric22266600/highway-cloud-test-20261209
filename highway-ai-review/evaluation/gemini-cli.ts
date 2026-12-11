import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readJson } from "./corpus";
import { capturePilot, pilotModels, preparePilot, writeJson } from "./gemini";
import { loadPilot, scorePilot } from "./gemini-report";

const folder = fileURLToPath(new URL("./corpus/v1/", import.meta.url));

function csvCell(value: unknown) {
  const plain = value === null ? "" : typeof value === "string" ? value : JSON.stringify(value);
  const text = /^\s*[=+@-]/.test(plain) ? "'" + plain : plain;
  return '"' + text.replaceAll('"', '""') + '"';
}

async function main() {
  const [action, arg, extra, unexpected] = process.argv.slice(2);
  if (unexpected) throw new Error("參數過多");
  const pilot = await preparePilot(folder);
  if (action === "plan" && !arg) {
    console.log(JSON.stringify({
      execution: "no-model-called", authorizedSyntheticFiles: pilot.corpus.manifest.documents.length,
      contractInput: "verified-synthetic-clause-text", promptVersion: pilot.prompt.version,
      promptSha256: pilot.prompt.sha256, settings: pilot.generationConfig, supportedModels: pilotModels,
      schedule: pilot.schedule.map(({ file, attemptId, requestSha256 }) => ({ file, attemptId, requestSha256 })),
    }, null, 2));
    return;
  }
  if (action === "capture" && arg) {
    const key = process.env.GEMINI_API_KEY?.trim();
    if (!key) throw new Error("未提供 GEMINI_API_KEY");
    await mkdir(".test-runs", { recursive: true });
    const directory = extra ?? path.join(".test-runs", "gemini-" + new Date().toISOString().replace(/[:.]/g, "-"));
    if (path.dirname(path.resolve(directory)) !== path.resolve(".test-runs") ||
        !/^gemini-[a-zA-Z0-9-]+$/.test(path.basename(directory))) {
      throw new Error("擷取目錄須為 .test-runs 內的 Gemini 執行目錄");
    }
    console.log("本機擷取目錄 " + directory);
    const result = await capturePilot(pilot, await readJson(arg), key, directory, { progress: console.log });
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.failed || result.notRun ? 2 : 0;
    return;
  }
  if (action === "review" && arg && !extra) {
    const capture = await loadPilot(pilot, arg);
    const findings = capture.attempts.flatMap((item) => item.status !== "completed" ? [] :
      item.findings.filter((row) => row.riskLevel !== "GREEN").map((row) => ({ ...row, file: item.file, round: item.round })));
    const rows = [
      ["審查意見識別碼", "輪次", "送審文件", "燈號", "原始描述", "原始條款", "原始頁碼", "審查者一", "審查者二", "裁定與理由"],
      ...findings.map((item) => [item.findingId, item.round, item.file, item.riskLevel, item.description, item.rawClause, item.rawPage, "", "", ""]),
    ];
    await writeJson(path.join(arg, "mapping-template.json"),
      Object.fromEntries(findings.map((row) => [row.findingId, "待覆核"])));
    await writeFile(path.join(arg, "findings-review.csv"),
      "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n",
      { encoding: "utf8", flag: "wx" });
    console.log("已產生 findings-review.csv 與 mapping-template.json");
    return;
  }
  if (action === "score" && arg && extra) {
    const report = await scorePilot(pilot, arg, await readJson(extra));
    await writeJson(path.join(arg, "score.json"), report);
    console.log(JSON.stringify({
      assessment: report.assessment, execution: report.execution, observedVersions: report.observedVersions,
      counts: report.counts, metrics: report.metrics, timing: report.timing,
    }, null, 2));
    return;
  }
  throw new Error("用法：gemini-cli.ts plan | capture <quota.json> [擷取目錄] | review <擷取目錄> | score <擷取目錄> <映射 JSON>");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Gemini 驗證工具失敗");
  process.exitCode = 1;
});
