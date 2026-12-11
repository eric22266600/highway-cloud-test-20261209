import { AiUnavailable, polishCommentWithAi, riskLevels } from "@/lib/ai";
import { authorize, bodyObject, endpoint, HttpError, json, requiredText, versionFor } from "@/lib/http";
import type { AppDatabase, ReviewFinding, RiskLevel } from "@/lib/types";
import { commit, requireCurrentDraft, requireReview } from "@/lib/workflow";

function findingFor(db: AppDatabase, id: string) {
  const finding = db.review_findings.find((item) => item.finding_id === id);
  if (!finding) throw new HttpError(404, "找不到審查項目");
  return finding;
}

function optionalNote(value: unknown) {
  if (typeof value !== "string" || value.length > 4000) throw new HttpError(400, "說明格式不正確或超過 4000 字元");
  return value.trim();
}

export const PATCH = endpoint(async (req) => {
  const { user } = await authorize(req);
  const body = await bodyObject(req);
  const id = requiredText(body.finding_id, "審查項目");
  const finding = await commit((db) => {
    const item = findingFor(db, id);
    const { version, submission } = versionFor(db, user, item.version_id);
    const now = new Date().toISOString();
    if (user.role === "vendor") {
      if (body.engineer_decision !== undefined || body.engineer_comment !== undefined) {
        throw new HttpError(403, "廠商無權裁決審查意見");
      }
      requireCurrentDraft(db, submission, version);
      item.vendor_reply = optionalNote(body.vendor_reply);
      item.vendor_replied_at = now;
    } else {
      if (body.vendor_reply !== undefined) throw new HttpError(403, "機關無權編輯廠商異議或補充說明");
      requireReview(db, submission, version);
      const decision = body.engineer_decision;
      if (decision !== undefined) {
        if ((decision !== "ADOPT" && decision !== "REJECT") || item.engineer_decision === "MANUAL") {
          throw new HttpError(400, "無效的個別裁決");
        }
        item.engineer_decision = decision;
      }
      if (body.engineer_comment !== undefined) item.engineer_comment = optionalNote(body.engineer_comment);
      if (decision === undefined && body.engineer_comment === undefined) throw new HttpError(400, "請輸入審查意見");
      item.reviewed_at = now;
      item.reviewed_by = user.email;
      submission.status = "Reviewing";
    }
    return item;
  });
  return json({ ok: true, finding });
});

export const POST = endpoint(async (req) => {
  const { user } = await authorize(req, "engineer");
  const body = await bodyObject(req);
  const id = requiredText(body.version_id, "版次");
  const opinion = requiredText(body.engineer_comment, "審查意見", 4000);
  const risk = body.risk_level as RiskLevel;
  if (!riskLevels.includes(risk)) throw new HttpError(400, "無效的風險燈號");
  const page = body.vendor_page;
  const ref = body.ref_clause_id === "" ? "" : requiredText(body.ref_clause_id, "條款");
  const finding = await commit((db) => {
    const { version, submission } = versionFor(db, user, id);
    requireReview(db, submission, version);
    if (typeof page !== "number" || !Number.isInteger(page) || page < 0 || page > (version.page_count ?? 200)) {
      throw new HttpError(400, "請核對原始文件頁碼");
    }
    if (ref && !(version.review_basis ?? db.contract_clauses).some((c) => c.clause_id === ref && c.project_id === submission.project_id)) {
      throw new HttpError(404, "找不到該標案內的條款");
    }
    const item: ReviewFinding = {
      finding_id: "FND-" + crypto.randomUUID(), version_id: id, risk_level: risk,
      category: requiredText(body.category, "意見類別"), ai_description: "",
      vendor_page: page, ref_clause_id: ref, vendor_reply: "",
      engineer_decision: "MANUAL", engineer_comment: opinion, reviewed_at: new Date().toISOString(), reviewed_by: user.email,
    };
    db.review_findings.push(item);
    submission.status = "Reviewing";
    return item;
  });
  return json({ ok: true, finding }, 201);
});

export const PUT = endpoint(async (req) => {
  const { user, db } = await authorize(req, "engineer");
  const body = await bodyObject(req);
  const item = findingFor(db, requiredText(body.finding_id, "審查項目"));
  const { version, submission } = versionFor(db, user, item.version_id);
  requireReview(db, submission, version);
  if (body.ai_consent !== true) throw new HttpError(400, "請先確認可由 AI 處理測試意見");
  const note = requiredText(body.raw_note || item.engineer_comment || item.ai_description, "待潤飾文字", 4000);
  const clause = db.contract_clauses.find((c) => c.clause_id === item.ref_clause_id && c.project_id === submission.project_id);
  try {
    return json(await polishCommentWithAi(note, clause, item.vendor_page));
  } catch (error) {
    if (!(error instanceof AiUnavailable)) throw error;
    throw new HttpError(503, "AI 潤飾失敗，已保留原始意見");
  }
});
