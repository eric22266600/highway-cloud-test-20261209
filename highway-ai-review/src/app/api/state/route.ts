import { documentMvpRequest } from "@/lib/local-mvp";
import { onlineTestRequest } from "@/lib/online-test";
import { formLoginEnabled, publicWorkshop, readSession } from "@/lib/demo-auth";
import { bodyObject, endpoint, HttpError, identify, json, authorize } from "@/lib/http";
import { getConfigStatus, loadDatabase, remainingWorkersAiCalls, resetDemoDatabase } from "@/lib/storage";

export const GET = endpoint(async (req) => {
  const config = { ...getConfigStatus(), localMvp: documentMvpRequest(req), onlineTest: onlineTestRequest(req), websiteLogin: formLoginEnabled(), publicWorkshop: publicWorkshop() };
  const db = await loadDatabase();
  const session = await readSession(req);
  const user = session && identify(db, session.email, session.role);
  if (!user) return json({ config, user: null, allAccounts: db.projects, data: null });

  const remaining = config.onlineTest ? await remainingWorkersAiCalls().catch(() => undefined) : undefined;
  const allowed = new Set(user.projectIds);
  const projects = db.projects.filter((project) => allowed.has(project.project_id));
  const submissions = db.submissions.filter((s) => allowed.has(s.project_id) &&
    (user.role !== "engineer" || s.status !== "Draft"));
  const submissionIds = new Set(submissions.map((s) => s.submission_id));
  const submission_versions = db.submission_versions.filter((v) =>
    submissionIds.has(v.submission_id) && (user.role === "vendor" || v.is_locked)).map((v) =>
      user.role === "vendor" && v.archived_draft_file_id ? { ...v, drive_file_id: v.archived_draft_file_id } : v);
  const versionIds = new Set(submission_versions.map((v) => v.version_id));
  const review_findings = db.review_findings.filter((f) => versionIds.has(f.version_id)).map((f) =>
    user.role === "vendor" && submissions.some((s) => ["Submitted", "Reviewing"].includes(s.status) &&
      submission_versions.some((v) => v.version_id === f.version_id && v.submission_id === s.submission_id && v.version_label === s.current_version))
      ? { ...f, engineer_decision: "PENDING", engineer_comment: "", reviewed_by: undefined, reviewed_at: undefined }
      : f);
  const contractClauses = user.role === "engineer" ? [...db.contract_clauses, ...(db.agency_contract_clauses ?? [])]
    : db.contract_clauses.filter((clause) => clause.reference_audience !== "agency");
  return json({
    config: { ...config, remainingWorkersAiCalls: remaining }, user, allAccounts: [],
    data: {
      projects, submissions, submission_versions, review_findings,
      review_workspaces: user.role === "engineer" ? db.review_workspaces?.filter((workspace) => workspace.owner === user.email) : undefined,
      contract_clauses: contractClauses.filter((clause) => allowed.has(clause.project_id)),
      version_diff_logs: db.version_diff_logs.filter((d) => versionIds.has(d.from_version_id) && versionIds.has(d.to_version_id)),
    },
  });
});

export const POST = endpoint(async (req) => {
  const { user } = await authorize(req, "engineer");
  if (process.env.DEMO_ALLOW_RESET !== "true" || user.email !== "eng.wang@freeway.gov.tw") {
    throw new HttpError(403, "此環境或帳號未開放重置");
  }
  if ((await bodyObject(req)).action !== "reset-demo") throw new HttpError(400, "未知操作");
  await resetDemoDatabase();
  return json({ ok: true });
});
