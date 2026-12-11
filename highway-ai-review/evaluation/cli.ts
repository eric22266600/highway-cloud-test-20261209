import { fileURLToPath } from "node:url";
import { verifyCorpus, readJson } from "./corpus";
import { scoreReview } from "./score";

const defaultCorpus = fileURLToPath(new URL("./corpus/v1/", import.meta.url));

async function main() {
  const [action, ...args] = process.argv.slice(2);
  if (action === "verify" && args.length <= 1) {
    const corpus = await verifyCorpus(args[0] ?? defaultCorpus);
    const { manifest, truth, corpusSha256, truthSha256 } = corpus;
    console.log(JSON.stringify({
      corpusId: manifest.corpusId, corpusSha256, truthSha256, groundTruthReview: truth.review,
      files: manifest.documents.length + 1,
      defects: truth.cases.reduce((sum, item) => sum + item.defects.length, 0),
    }, null, 2));
    return;
  }
  if (action === "score" && args.length >= 1 && args.length <= 2) {
    const [results, folder] = args;
    const corpus = await verifyCorpus(folder ?? defaultCorpus);
    const report = scoreReview(corpus, await readJson(results));
    console.log(JSON.stringify({ ...report, truthSha256: corpus.truthSha256 }, null, 2));
    return;
  }
  throw new Error("用法：tsx evaluation/cli.ts verify [corpus] 或 score <結果 JSON> [corpus]");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
