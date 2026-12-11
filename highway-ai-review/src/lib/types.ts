export type RiskLevel = "RED" | "YELLOW" | "GREEN";
export type SubmissionStatus =
  | "Draft"
  | "Submitted"
  | "Reviewing"
  | "Rejected"
  | "Approved";
export type EngineerDecision = "PENDING" | "ADOPT" | "REJECT" | "MANUAL";
export type DiffFixStatus =
  | "FIXED"
  | "UNFIXED"
  | "UNAUTHORIZED_EDIT"
  | "LAYOUT_CHANGED"
  | "NEW_ISSUE";

export type UserRole = "engineer" | "vendor";

export interface SessionUser {
  role: UserRole;
  email: string;
  name: string;
  projectIds: string[];
}

export interface ReviewWorkspace {
  id: string;
  owner: string;
  label: string;
}

export interface Project {
  project_id: string;
  project_name: string;
  workspace_id?: string;
  procurement_number?: string;
  contract_number?: string;
  vendor_email: string;
  vendor_name: string;
  engineer_email: string;
  engineer_name: string;
}

export interface ContractClause {
  clause_id: string;
  project_id: string;
  doc_name: string;
  drive_file_id: string;
  clause_number: string;
  content_text: string;
  page_number: number;
  page_end?: number;
  allow_ai_reference?: boolean;
  ai_source_sha256?: string;
  document_type?: "contract" | "specification" | "manual" | "scope" | "sop" | "other";
  document_revision?: string;
  reference_audience?: "vendor" | "agency";
  application_conditions?: string;
}

export interface Submission {
  submission_id: string;
  project_id: string;
  doc_title: string;
  current_version: string;
  status: SubmissionStatus;
  submitted_at: string;
}

export interface SubmissionVersion {
  version_id: string;
  submission_id: string;
  version_label: string;
  drive_file_id: string;
  is_locked: boolean;
  ocr_confidence: number | null;
  analysis_status?: "gemini" | "local-ai" | "workers-ai" | "pending" | "demo";
  diff_status?: "gemini" | "local-ai" | "workers-ai" | "pending" | "demo";
  submitted_at?: string;
  page_count?: number;
  review_basis?: ContractClause[];
  source_draft_label?: string;
  archived_draft_file_id?: string;
  draft_comparison?: VersionDiffLog[];
  vendor_exception?: { reason: string; evidence: string; confirmed_at: string };
  demo_sample?: "vendor-v2";
  decision_at?: string;
  decided_by?: string;
  ai_review?: { model: string; model_version?: string; response_id?: string; prompt_version: string;
    document_sha256: string; latency_ms: number; attempts: number; total_tokens?: number; validator_version?: string };
  clause_review?: { clause_id: string; status: "COMPLIANT" | "CONCERN" | "UNRESOLVED";
    finding_ids: string[] }[];
  ai_failure?: "disabled" | "scope" | "quota" | "transport" | "invalid";
  uploaded_by: string;
  uploaded_at: string;
}

export interface ReviewFinding {
  finding_id: string;
  version_id: string;
  risk_level: RiskLevel;
  category: string;
  ai_description: string;
  vendor_page: number;
  ref_clause_id: string;
  vendor_reply: string;
  engineer_decision: EngineerDecision;
  engineer_comment: string;
  evidence_status?: "candidate" | "unconfirmed";
  ai_evidence?: { kind: "located" | "whole-document" | "unresolved"; physical_page: number | null;
    reported_anchor: string | null; reported_quote: string | null; reported_clause: string | null; verified_quote?: string };
  vendor_replied_at?: string;
  reviewed_at?: string;
  reviewed_by?: string;
}

export interface VersionDiffLog {
  diff_id: string;
  from_version_id: string;
  to_version_id: string;
  ref_finding_id: string;
  fix_status: DiffFixStatus;
  diff_summary: string;
  before?: { page: number; quote: string };
  after?: { page: number; quote: string };
}

export interface AppDatabase {
  demo_epoch?: string;
  gemini_usage?: { day: string; count: number; minuteStarts: number[] };
  projects: Project[];
  review_workspaces?: ReviewWorkspace[];
  contract_clauses: ContractClause[];
  agency_contract_clauses?: ContractClause[];
  submissions: Submission[];
  submission_versions: SubmissionVersion[];
  review_findings: ReviewFinding[];
  version_diff_logs: VersionDiffLog[];
}

export interface SystemConfigStatus {
  mode: "cloud" | "demo";
  hasGeminiKey: boolean;
  localMvp?: boolean;
  onlineTest?: boolean;
  websiteLogin?: boolean;
  publicWorkshop?: boolean;
  chunkedUpload?: boolean;
  hasR2Storage?: boolean;
  maxUploadBytes?: number;
  remainingWorkersAiCalls?: number;
  hasGoogleSheets: boolean;
  hasGoogleDrive: boolean;
  resetEnabled?: boolean;
}




