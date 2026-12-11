import { AiUnavailable, extractOnlineContract, parseContractPdfWithAi } from "@/lib/ai";
import { approvedContract, pdfSha256 } from "@/lib/ai-synthetic";
import { authorize, endpoint, HttpError, isObject, json, projectFor, requiredText } from "@/lib/http";
import { readProjectPdf, uploadForm } from "@/lib/pdf";
import { documentMvpRequest, localPdfIndex, PdfIndexError } from "@/lib/local-mvp";
import { onlineTestRequest } from "@/lib/online-test";
import { verifyContractExcerpt } from "@/lib/contract-index";
import { commit } from "@/lib/workflow";
import { workshopFile, workshopIndex } from "@/lib/workshop-uploads";
import type { ContractClause } from "@/lib/types";

const documentTypes = ["contract", "specification", "manual", "scope", "sop", "other"] as const;

export const POST = endpoint(async (req) => {
  const { user, db } = await authorize(req, "engineer");
  const form = await uploadForm(req);
  const projectId = requiredText(form.get("project_id"), "標案");
  projectFor(db, user, projectId);
  const local = documentMvpRequest(req);
  const online = onlineTestRequest(req);
  if (form.get(online ? "online_authorized" : local ? "local_authorized" : "test_data") !== "yes") throw new HttpError(400, "請確認使用獲准的測試資料");
  const document = await readProjectPdf(form, projectId, user.role);
  const { file, pages } = document;
  const title = requiredText(form.get("doc_name") || file.name.replace(/\.pdf$/i, ""), "規範名稱");
  const action = form.get("action");
  const index = document.upload ? await workshopIndex(document.upload) : local ? await localPdfIndex(document.bytes!).catch((error) => {
    if (error instanceof PdfIndexError) throw new HttpError(422, error.message, { code: error.code });
    throw error;
  }) : undefined;
  if (index && index.length !== pages) throw new HttpError(422, "兩套 PDF 解析器對實體頁數判讀不同。", { code: "PDF_PAGE_MISMATCH" });
  if (action === "inspect" && online) {
    return json({ pages, bytes: document.size, text_pages: index?.filter((page) => page.text).length ?? 0 });
  }
  if (action === "preview") {
    if (online && index) {
      if (form.get("ai_consent") !== "yes") throw new HttpError(400, "請先確認可由 Workers AI 處理此文件的文字片段");
      const cursor = Number(form.get("cursor") ?? 0);
      if (!Number.isSafeInteger(cursor) || cursor < 0 || (!document.upload && cursor > 2000)) throw new HttpError(400, "條文擷取進度格式不正確");
      try { return json(await extractOnlineContract(index, cursor)); }
      catch (error) {
        if (!(error instanceof AiUnavailable)) throw error;
        throw new HttpError(error.reason === "quota" ? 429 : 503, error.reason === "quota"
          ? "今日 Workers AI 推論額度已用完或暫時無法確認。已保留草稿。"
          : "Workers AI 未能完成目前這批擷取。已保留草稿，可重試這一批。");
      }
    }
    if (local) throw new HttpError(400, "請依原始 PDF 人工確認條文後匯入");
    if (form.get("ai_consent") !== "yes") throw new HttpError(400, "請先確認可由 Gemini 處理此測試文件");
    try {
      return json({ candidates: await parseContractPdfWithAi(document.bytes!, title, pages) });
    } catch (error) {
      if (!(error instanceof AiUnavailable)) throw error;
      throw new HttpError(503, "Gemini 無法解析。請對照原文後，手動輸入條文。");
    }
  }

  if (action !== "confirm") throw new HttpError(400, "請先人工核對並確認條文");
  const fileId = "pdf-" + crypto.randomUUID();
  let rows: unknown;
  try { rows = JSON.parse(String(form.get("clauses") ?? "")); } catch {
    throw new HttpError(400, "條文格式不正確");
  }
  if (!Array.isArray(rows) || !rows.length || rows.length > (online ? 40 : 200)) throw new HttpError(400, "請確認 1 至 " + (online ? 40 : 200) + " 筆條文");
  const requestedType = form.get("document_type");
  const documentType = documentTypes.find((type) => type === requestedType);
  if (requestedType != null && !documentType) throw new HttpError(400, "請選擇文件類型");
  const revision = form.get("document_revision");
  const documentRevision = revision == null ? undefined : requiredText(revision, "文件版本", 100);
  const audience = form.get("reference_audience");
  if (audience != null && audience !== "vendor" && audience !== "agency") throw new HttpError(400, "請確認適用對象");
  const referenceAudience: ContractClause["reference_audience"] = audience === "agency" ? "agency" : audience === "vendor" ? "vendor" : undefined;
  const allowReference = form.get("allow_ai_reference") === "yes" && referenceAudience !== "agency";
  const sha = allowReference ? document.sha ?? pdfSha256(document.bytes!) : undefined;
  const approvedSha = sha && approvedContract(sha) ? sha : undefined;
  const clauses = rows.map((row: unknown) => {
    if (!isObject(row) || typeof row.page_number !== "number" || !Number.isInteger(row.page_number) ||
      row.page_number < 1 || row.page_number > pages) throw new HttpError(400, "請核對條文所在頁碼");
    const content = requiredText(row.content_text, "條文原文", 4000);
    const end = row.page_end ?? row.page_number;
    if (typeof end !== "number" || !Number.isInteger(end) || end < row.page_number || end > pages) {
      throw new HttpError(400, "請核對條文的起訖實體頁碼");
    }
    if (index && !verifyContractExcerpt(index, row.page_number, end, content)) {
      throw new HttpError(422, "條文原文與所填實體頁不符。請從 PDF 複製正確原文。");
    }
    const condition = row.application_conditions == null || row.application_conditions === "" ? undefined
      : requiredText(row.application_conditions, "人工確認的適用條件", 500);
    return {
      document_type: documentType, document_revision: documentRevision, reference_audience: referenceAudience,
      application_conditions: condition,
      clause_id: "CLS-" + crypto.randomUUID(), project_id: projectId,
      doc_name: title, drive_file_id: fileId, allow_ai_reference: allowReference, ai_source_sha256: approvedSha,
      clause_number: requiredText(row.clause_number, "章節條號"),
      content_text: content, page_number: row.page_number, ...(end > row.page_number && { page_end: end }),
    };
  });
  await commit((current) => {
    projectFor(current, user, projectId);
    if (current.demo_epoch !== db.demo_epoch) throw new HttpError(409, "Demo 資料已重置，請重新匯入");
    if (online && allowReference && current.contract_clauses.filter(c => c.project_id === projectId && c.allow_ai_reference && c.reference_audience !== "agency").length + clauses.length > 40) {
      throw new HttpError(422, "每案最多使用 40 條 AI 比對基準；可取消 AI 比對同意，僅匯入供人工使用的條文。");
    }
    if (referenceAudience === "agency") {
      // Older Workers ignore this collection, so rolling back continues to isolate agency PDFs.
      (current.agency_contract_clauses ??= []).push(...clauses);
    } else {
      current.contract_clauses.push(...clauses);
    }
  }, workshopFile(fileId, document));
  return json({ ok: true, driveFileId: fileId, addedClauses: clauses }, 201);
});

