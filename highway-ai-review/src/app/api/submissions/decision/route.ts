import { authorize, bodyObject, endpoint, HttpError, json, requiredText, versionFor } from "@/lib/http";
import { commit, requireReview } from "@/lib/workflow";

export const POST = endpoint(async (req) => {
  const { user } = await authorize(req, "engineer");
  const body = await bodyObject(req);
  const id = requiredText(body.version_id, "版次");
  const submissionId = requiredText(body.submission_id, "案件");
  if (body.action !== "approve" && body.action !== "reject") throw new HttpError(400, "無效的裁決");
  const reject = body.action === "reject";
  const result = await commit((db) => {
    const { submission, version } = versionFor(db, user, id);
    if (submission.submission_id !== submissionId) throw new HttpError(404, "案件與版次不符");
    requireReview(db, submission, version);
    const findings = db.review_findings.filter((f) => f.version_id === id);
    const addressed = findings.filter((f) => f.engineer_decision === "ADOPT" || f.engineer_decision === "MANUAL");
    if (findings.some((f) => f.engineer_decision === "PENDING") || addressed.some((f) => !f.engineer_comment.trim())) {
      throw new HttpError(422, "請先確認所有審查項目，並填寫採納的機關審查意見");
    }
    if (version.analysis_status === "pending" && !findings.length) {
      throw new HttpError(422, "本版預審待人工確認，請核對原檔並新增機關審查意見");
    }
    if (reject && !addressed.length) throw new HttpError(422, "退回修正前請填寫至少一項機關審查意見");
    submission.status = reject ? "Rejected" : "Approved";
    version.decision_at = new Date().toISOString();
    version.decided_by = user.email;
    return submission;
  });
  return json({ ok: true, submission: result });
});
