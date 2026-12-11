import { AiUnavailable, runOnlinePrecheck, runPrecheckWithAi, runPrecheckWithLocalModel } from "@/lib/ai";
import { approvedReferences } from "@/lib/ai-synthetic";
import { authorize, endpoint, HttpError, json, projectFor, requiredText, submissionFor } from "@/lib/http";
import { samplePrecheck } from "@/lib/demo-sample";
import { readPdfBuffer } from "@/lib/storage";
import { readProjectPdf, uploadForm } from "@/lib/pdf";
import type { ReviewFinding, Submission, SubmissionVersion } from "@/lib/types";
import { onlineTestRequest } from "@/lib/online-test";
import { documentMvpRequest, localPdfIndex, PdfIndexError, traceLocalChanges } from "@/lib/local-mvp";
import { commit, versionsFor } from "@/lib/workflow";
import { workshopFile, workshopIndex } from "@/lib/workshop-uploads";

export const POST = endpoint(async (req) => {
  const { user, db } = await authorize(req, "vendor");
  const form = await uploadForm(req);
  const local = documentMvpRequest(req);
  const online = onlineTestRequest(req);
  if (form.get(online ? "online_authorized" : local ? "local_authorized" : "test_data") !== "yes") throw new HttpError(400, "請確認使用獲准的測試資料");
  const projectId = requiredText(form.get("project_id"), "標案");
  const project = projectFor(db, user, projectId);
  const rawId = form.get("submission_id");
  const submissionId = rawId ? requiredText(rawId, "案件") : "SUB-" + crypto.randomUUID();
  const existing = rawId ? submissionFor(db, user, submissionId) : null;
  if (existing && (existing.project_id !== projectId || !["Draft", "Rejected"].includes(existing.status))) {
    throw new HttpError(409, "只能上傳未提送草稿或退件修正版");
  }
  const previous = existing && versionsFor(db, existing).at(-1);
  const projectClauses = db.contract_clauses.filter((clause) => clause.project_id === projectId && clause.reference_audience !== "agency");
  const clauses = local ? projectClauses.filter((clause) => clause.allow_ai_reference) : approvedReferences(projectClauses);
  const document = await readProjectPdf(form, projectId, user.role);
  const { file, pages } = document;
  const indexed = document.upload ? await workshopIndex(document.upload) : online ? await localPdfIndex(document.bytes!).catch((error) => {
    if (error instanceof PdfIndexError) throw new HttpError(422, error.message, { code: error.code });
    throw error;
  }) : undefined;
  if (indexed && indexed.length !== pages) throw new HttpError(422, "兩套 PDF 解析器對實體頁數判讀不同。", { code: "PDF_PAGE_MISMATCH" });
  const title = existing?.doc_title ?? requiredText(form.get("doc_title") || file.name.replace(/\.pdf$/i, ""), "文件名稱");
  const version: SubmissionVersion = {
    version_id: "VER-" + crypto.randomUUID(), submission_id: submissionId,
    version_label: "D" + ((existing ? versionsFor(db, existing).filter((v) => !v.is_locked).length : 0) + 1),
    drive_file_id: "pdf-" + crypto.randomUUID(), is_locked: false, ocr_confidence: null, page_count: pages,
    analysis_status: "pending", review_basis: clauses, uploaded_by: user.email, uploaded_at: new Date().toISOString(),
  };

  let findings: ReviewFinding[] = [];
  let notice = "尚未建立允許 AI 引用的審查基準。原檔已保存，請洽機關確認。";
  if (local) {
    notice = "原檔已保存。請同意執行預審並確認已匯入可引用的條文。";
    if (form.get("ai_consent") === "yes" && clauses.length) {
      try {
        const result = document.upload
          ? await runOnlinePrecheck(document.upload.sha, clauses, version.version_id, indexed!)
          : await runPrecheckWithLocalModel(document.bytes!, clauses, version.version_id, indexed);
        findings = result.findings;
        version.clause_review = result.clauses;
        if (result.ranModel) version.ai_review = result.review;
        if (result.ranModel && findings.some((finding) => finding.evidence_status === "candidate")) {
          version.analysis_status = online ? "workers-ai" : "local-ai";
        } else notice = "原檔已保存。未得到可核驗的原文與條款關聯，請人工確認。";
      } catch (error) {
        if (!(error instanceof AiUnavailable)) throw error;
        version.ai_failure = error.reason;
        notice = online ? (error.reason === "quota" ? "原檔已保存。今日線上預審額度已達上限或無法確認。"
          : "原檔已保存。Workers AI 無法完成預審，請確認文件與上限後重試。") : error.reason === "scope" ? "原檔已保存。請核對文字層、60 頁及 8 條引用上限。"
          : "原檔已保存。本機模型無法完成預審，請確認服務狀態後重試。";
      }
    }
  } else if (form.get("demo_sample") === "yes") {
    const sample = await readPdfBuffer("demo-vendor-v2");
    const formal = existing && versionsFor(db, existing).filter((item) => item.is_locked).at(-1);
    if (existing?.submission_id !== "SUB-2026-001" || existing.status !== "Rejected" ||
      formal?.drive_file_id !== "demo-vendor-v1" || !document.bytes || !sample?.equals(document.bytes)) {
      throw new HttpError(422, "離線展示僅適用指定案件及原版 Demo 修正範本。其他文件請執行 Gemini 預檢。");
    }
    findings = samplePrecheck(version.version_id);
    version.demo_sample = "vendor-v2";
    version.analysis_status = "demo";
  } else if (clauses.length && form.get("ai_consent") === "yes") {
    try {
      const result = await runPrecheckWithAi(document.bytes!, pages, project.project_name, clauses, version.version_id);
      findings = result.findings;
      version.ai_review = result.review;
      version.clause_review = result.clauses;
      if (findings.length) version.analysis_status = "gemini";
      else notice = "Gemini 未提供逐條審查證據。原檔已保存，請交由人工確認。";
    } catch (error) {
      if (!(error instanceof AiUnavailable)) throw error;
      version.ai_failure = error.reason;
      notice = "Gemini 無法完成預檢。原檔已保存，請重新上傳預檢或洽機關人工確認。";
      if (error.reason === "scope") notice = "此 PDF 未納入已核准合成文件索引。原檔已保存，請交由人工確認。";
      if (error.reason === "quota") notice = "Gemini 免費請求額度已達上限或目前無法確認。原檔已保存。";
    }
  } else if (clauses.length) {
    notice = "尚未授權將此測試檔交給 Gemini。原檔已保存，預檢待確認。";
  }

  if (local && previous?.ai_review && version.ai_review && !previous.is_locked) {
    version.draft_comparison = traceLocalChanges(
      db.review_findings.filter((finding) => finding.version_id === previous.version_id),
      findings, previous.version_id, version.version_id, "draft");
  }

  const submission = await commit((current) => {
    projectFor(current, user, projectId);
    if (db.demo_epoch !== current.demo_epoch) throw new HttpError(409, "Demo 資料已重置，請重新上傳");
    if (existing) {
      const saved = submissionFor(current, user, submissionId);
      if (saved.status !== existing.status || versionsFor(current, saved).at(-1)?.version_id !== previous?.version_id) {
        throw new HttpError(409, "版本已更新，請重新整理後再試");
      }
    }
    const next: Submission = existing ?? { submission_id: submissionId, project_id: projectId, doc_title: title,
      status: "Draft", current_version: "Draft", submitted_at: "" };
    if (!existing) current.submissions.push(next);
    current.submission_versions.push(version);
    current.review_findings.push(...findings);
    return next;
  }, workshopFile(version.drive_file_id, document));
  return json({ submission, version, findings, usedAi: ["gemini", "local-ai", "workers-ai"].includes(version.analysis_status ?? ""),
    notice: version.analysis_status === "pending" ? notice : undefined }, 201);
});



