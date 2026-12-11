import type { ReviewFinding, SubmissionVersion } from "./types";

export function vendorExceptionReason(
  analysis: SubmissionVersion["analysis_status"],
  findings: readonly Pick<ReviewFinding, "risk_level">[],
  documentWorkflow: boolean,
): "noncompliant" | "uncertain" | null {
  if (documentWorkflow && analysis === "pending") return "uncertain";
  if (findings.some(({ risk_level }) => risk_level === "RED")) return "noncompliant";
  return documentWorkflow && findings.some(({ risk_level }) => risk_level === "YELLOW") ? "uncertain" : null;
}
