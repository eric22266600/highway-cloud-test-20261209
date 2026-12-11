import { parseResults } from "./results";
import type { Attempt, ReviewDataset, TruthCase } from "./types";

export function ratio(numerator: number, denominator: number) {
  return { numerator, denominator, value: denominator === 0 ? null : numerator / denominator };
}

export function timeSummary(samples: number[]) {
  const sorted = samples.toSorted((a, b) => a - b);
  const count = sorted.length;
  const percentile = (fraction: number) => count ? sorted[Math.ceil(count * fraction) - 1] : null;
  return {
    count,
    meanMs: count ? sorted.reduce((total, value) => total + value / count, 0) : null,
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
  };
}

function scoreCase(truth: TruthCase, attempt: Attempt | undefined) {
  const remaining = new Map(truth.defects.map((defect) => [defect.issueKey, defect]));
  const matches: {
    findingId: string;
    issueKey: string;
    clauseCorrect: boolean;
    pageCorrect: boolean | null;
    absenceCorrect: boolean | null;
  }[] = [];
  const falsePositiveFindingIds: string[] = [];
  const ignoredInformationalFindingIds: string[] = [];

  for (const item of attempt?.status === "completed" ? attempt.findings : []) {
    if (item.riskLevel === "GREEN") {
      ignoredInformationalFindingIds.push(item.findingId);
      continue;
    }
    const defect = item.issueKey === null ? undefined : remaining.get(item.issueKey);
    if (!defect) {
      falsePositiveFindingIds.push(item.findingId);
      continue;
    }
    remaining.delete(defect.issueKey);
    const wholeDocument = defect.pages[0] === 0;
    matches.push({
      findingId: item.findingId,
      issueKey: defect.issueKey,
      clauseCorrect: item.clauseId !== null && defect.clauseIds.includes(item.clauseId),
      pageCorrect: wholeDocument ? null : item.vendorPage !== null && defect.pages.includes(item.vendorPage),
      absenceCorrect: wholeDocument ? item.vendorPage === 0 : null,
    });
  }

  return {
    caseId: truth.caseId,
    status: attempt?.status ?? "not-run",
    durationMs: attempt?.durationMs ?? null,
    errorCode: attempt?.status === "failed" ? attempt.errorCode : undefined,
    evidenceSha256: attempt?.evidenceSha256,
    expected: truth.defects.length,
    matches,
    falsePositiveFindingIds,
    missedIssueKeys: [...remaining.keys()],
    ignoredInformationalFindingIds,
  } as const;
}

export function scoreReview(dataset: ReviewDataset, input: unknown) {
  const results = parseResults(dataset, input);
  const attempts = new Map(results.attempts.map((attempt) => [attempt.caseId, attempt]));
  const cases = dataset.truth.cases.map((truth) => scoreCase(truth, attempts.get(truth.caseId)));
  const matches = cases.flatMap((item) => item.matches);
  const expected = cases.reduce((sum, item) => sum + item.expected, 0);
  const tp = matches.length;
  const fp = cases.reduce((sum, item) => sum + item.falsePositiveFindingIds.length, 0);
  const informational = cases.reduce((sum, item) => sum + item.ignoredInformationalFindingIds.length, 0);
  const completed = cases.filter((item) => item.status === "completed");
  const failed = cases.filter((item) => item.status === "failed");
  const durationsWithValues = (items: typeof cases) => items.flatMap((item) => item.durationMs ?? []);
  const physicalPages = matches.filter((item) => item.pageCorrect !== null);
  const wholeDocument = matches.filter((item) => item.absenceCorrect !== null);
  const offline = results.source === "offline-fixture";

  return {
    schemaVersion: 1,
    corpusId: dataset.truth.corpusId,
    corpusSha256: dataset.corpusSha256,
    groundTruthReview: dataset.truth.review,
    source: results.source,
    assessment: offline ? "scorer-verification-only"
      : dataset.truth.review.state === "draft" ? "exploratory-ground-truth-draft" : "imported-model-results",
    evidence: results.source === "model-capture"
      ? { provenance: results.provenance, verification: "supplier-origin-not-verified" }
      : { verification: "no-model-called" },
    counts: { expected, tp, fp, fn: expected - tp, informational },
    metrics: {
      recall: ratio(tp, expected),
      precision: ratio(tp, tp + fp),
      clauseAccuracy: ratio(matches.filter((item) => item.clauseCorrect).length, tp),
      pageAccuracy: ratio(physicalPages.filter((item) => item.pageCorrect).length, physicalPages.length),
      absenceAccuracy: ratio(wholeDocument.filter((item) => item.absenceCorrect).length, wholeDocument.length),
    },
    execution: { completed: completed.length, failed: failed.length, notRun: cases.length - completed.length - failed.length },
    timing: {
      source: offline ? "synthetic-values" : "imported-model-duration",
      completed: timeSummary(durationsWithValues(completed)),
      failed: timeSummary(durationsWithValues(failed)),
    },
    cases,
  };
}
