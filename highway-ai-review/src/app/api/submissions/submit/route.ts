import { approvedReferences } from "@/lib/ai-synthetic";
import { AiUnavailable, runV2DiffWithAi } from "@/lib/ai";
import { authorize, bodyObject, endpoint, HttpError, isObject, json, requiredText, versionFor } from "@/lib/http";
import { documentMvpRequest, traceLocalChanges } from "@/lib/local-mvp";
import { sampleDiff } from "@/lib/demo-sample";
import { readPdfBuffer } from "@/lib/storage";
import type { AppDatabase, SubmissionVersion, VersionDiffLog } from "@/lib/types";
import { commit, requireCurrentDraft, versionsFor } from "@/lib/workflow";
import { vendorExceptionReason } from "@/lib/submission-policy";

export const POST = endpoint(async (req) => {
  const { user, db } = await authorize(req, "vendor");
  const body = await bodyObject(req);
  const id = requiredText(body.version_id, "版次");
  const submissionId = requiredText(body.submission_id, "案件");
  const { submission, version } = versionFor(db, user, id);
  if (submission.submission_id !== submissionId) throw new HttpError(404, "案件與版次不符");
  requireCurrentDraft(db, submission, version);
  const local = documentMvpRequest(req);

  if (body.file !== undefined || (body.document_sha256 !== undefined && !(
      typeof body.document_sha256 === "string" && body.document_sha256 === version.ai_review?.document_sha256))) {
    throw new HttpError(409, "正式提送須使用最後一次預審的原檔。文件已變更時，請先上傳並重新預審。");
  }
  const replies = body.replies ?? {};
  if (!isObject(replies)) throw new HttpError(400, "廠商異議或補充說明格式不正確");
  const exception = body.exception;
  const checkDraft = (current: AppDatabase, target: SubmissionVersion, findings: AppDatabase["review_findings"]) => {
    if (target.analysis_status !== "gemini" && target.analysis_status !== "demo" &&
        !(local && (target.analysis_status === "local-ai" || target.analysis_status === "workers-ai" || target.analysis_status === "pending"))) {
      throw new HttpError(409, "目前草稿尚無可提送的預審紀錄");
    }
    const allowed = new Set(findings.map((item) => item.finding_id));
    for (const [key, value] of Object.entries(replies)) {
      if (!allowed.has(key) || typeof value !== "string" || value.length > 4000) {
        throw new HttpError(400, "廠商異議或補充說明含無效項目或超過 4000 字元");
      }
    }
    const activeClauses = current.contract_clauses.filter((clause) => clause.project_id === submission.project_id && clause.reference_audience !== "agency");
    const basis = local ? activeClauses.filter((clause) => clause.allow_ai_reference) : approvedReferences(activeClauses);
    if ((local && !target.review_basis) || (target.review_basis && JSON.stringify(target.review_basis) !== JSON.stringify(basis))) {
      throw new HttpError(409, "審查基準已更新或欠缺紀錄，請先重新上傳執行預審");
    }
    const reply = (f: typeof findings[number]) =>
      (Object.hasOwn(replies, f.finding_id) ? replies[f.finding_id] as string : f.vendor_reply).trim();
    const exceptionReason = vendorExceptionReason(target.analysis_status, findings, local);
    if (exceptionReason && !isObject(exception)) {
      throw new HttpError(422, exceptionReason === "uncertain"
        ? "本版有待確認項目。請填寫理由及佐證後提送人工審查。"
        : "本版仍有不符項目。請先修正並重新預審，或填寫理由及佐證後例外提送。", { exceptionRequired: true });
    }
    if (exception === undefined) return { reply };
    if (!isObject(exception) || exception.confirmed !== true) throw new HttpError(422, "請確認例外提送");
    return { reply, exception: { reason: requiredText(exception.reason, "例外提送理由", 4000),
      evidence: requiredText(exception.evidence, "例外提送佐證或出處", 4000) } };
  };
  checkDraft(db, version, db.review_findings.filter((finding) => finding.version_id === id));

  const previous = versionsFor(db, submission).filter((item) => item.is_locked).at(-1);
  let logs: VersionDiffLog[] = [];
  let diffStatus: "gemini" | "local-ai" | "workers-ai" | "pending" | "demo" | undefined;
  if (previous) {
    diffStatus = "pending";
    if (local && [version.analysis_status, previous.analysis_status].every(
      (status) => status === "local-ai" || status === "workers-ai" || status === "pending"
    )) {
      logs = traceLocalChanges(db.review_findings.filter((finding) => finding.version_id === previous.version_id),
        db.review_findings.filter((finding) => finding.version_id === id), previous.version_id, id);
      if (previous.analysis_status === version.analysis_status &&
          (version.analysis_status === "local-ai" || version.analysis_status === "workers-ai")) {
        diffStatus = version.analysis_status;
      }
    } else if (version.demo_sample === "vendor-v2" && previous.drive_file_id === "demo-vendor-v1") {
      const demo = sampleDiff(db.review_findings.filter((f) => f.version_id === previous.version_id &&
        ["ADOPT", "MANUAL"].includes(f.engineer_decision)), previous.version_id, id);
      logs = demo.logs;
      diffStatus = demo.pending ? "pending" : "demo";
    } else if (version.analysis_status === "gemini" && ["gemini", "demo"].includes(previous.analysis_status ?? "")) {
      try {
        const [original, revised] = await Promise.all([readPdfBuffer(previous.drive_file_id), readPdfBuffer(version.drive_file_id)]);
        if (!original || !revised) throw new AiUnavailable();
        logs = await runV2DiffWithAi(original, revised, db.review_findings.filter((finding) =>
          finding.version_id === previous.version_id && ["ADOPT", "MANUAL"].includes(finding.engineer_decision)
        ), previous.version_id, id, version.review_basis ?? db.contract_clauses.filter((clause) => clause.project_id === submission.project_id));
        diffStatus = "gemini";
      } catch (error) {
        if (!(error instanceof AiUnavailable)) throw error;
      }
    }
  }

  const result = await commit((current) => {
    const { submission: saved, version: target } = versionFor(current, user, id);
    if (current.demo_epoch !== db.demo_epoch) throw new HttpError(409, "Demo 資料已重置");
    requireCurrentDraft(current, saved, target);
    const findings = current.review_findings.filter((finding) => finding.version_id === id);
    const checked = checkDraft(current, target, findings);
    const now = new Date().toISOString();
    for (const finding of findings) {
      if (finding.vendor_reply !== checked.reply(finding)) {
        finding.vendor_reply = checked.reply(finding);
        finding.vendor_replied_at = now;
      }
    }
    // The public file key stays with the formal version. Both records reference the same immutable bytes.
    const draftId = "VER-" + crypto.randomUUID();
    const draftLabel = target.version_label.replace(/^Draft_/, "D");
    const archive: SubmissionVersion = {
      ...target, version_id: draftId, version_label: draftLabel,
      archived_draft_file_id: target.drive_file_id, drive_file_id: "",
      draft_comparison: target.draft_comparison?.map((row) => ({ ...row, to_version_id: draftId })),
    };
    const archivedFindings = new Map(findings.map((finding) => [finding.finding_id, {
      ...finding, finding_id: "FND-" + crypto.randomUUID(), version_id: draftId,
    }]));
    archive.clause_review = target.clause_review?.map((row) => ({
      ...row, finding_ids: row.finding_ids.flatMap((fid) => {
        const finding = archivedFindings.get(fid);
        return finding ? [finding.finding_id] : [];
      }),
    }));
    const number = versionsFor(current, saved).filter((item) => item.is_locked).length + 1;
    const formalLabel = "V" + number;
    current.submission_versions.splice(current.submission_versions.indexOf(target), 0, archive);
    current.review_findings.push(...archivedFindings.values());
    delete target.draft_comparison;
    Object.assign(target, { version_label: formalLabel, source_draft_label: draftLabel, is_locked: true, submitted_at: now, diff_status: diffStatus,
      vendor_exception: checked.exception && { ...checked.exception, confirmed_at: now } });
    Object.assign(saved, { status: "Submitted", current_version: formalLabel, submitted_at: now });
    current.version_diff_logs.push(...logs);
    return { formalLabel, diffStatus, diffCount: logs.length, version: target };
  });
  return json(result);
});


