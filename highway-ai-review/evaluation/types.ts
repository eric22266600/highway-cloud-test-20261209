export interface Defect {
  issueKey: string;
  clauseIds: string[];
  pages: number[];
  evidence: string;
  rationale: string;
}

export interface TruthCase {
  caseId: string;
  defects: Defect[];
}

export type TruthReview =
  | { state: "draft" }
  | { state: "human-verified"; reviewers: string[]; verifiedAt: string };

export interface GroundTruth {
  schemaVersion: 1;
  corpusId: string;
  corpusSha256: string;
  review: TruthReview;
  cases: TruthCase[];
}

export interface ReviewDataset {
  truth: GroundTruth;
  corpusSha256: string;
}

export interface Prediction {
  findingId: string;
  issueKey: string | null;
  clauseId: string | null;
  vendorPage: number | null;
  riskLevel: "RED" | "YELLOW" | "GREEN";
  description: string;
}

export type Attempt = {
  caseId: string;
  durationMs: number | null;
  evidenceSha256?: string;
} & (
  | { status: "completed"; findings: Prediction[] }
  | { status: "failed"; errorCode: string }
  | { status: "not-run" }
);

export interface ModelCapture {
  provider: string;
  model: string;
  runId: string;
  capturedAt: string;
  promptSha256: string;
}

export type ReviewResults = { attempts: Attempt[] } & (
  | { source: "offline-fixture" }
  | { source: "model-capture"; provenance: ModelCapture }
);
