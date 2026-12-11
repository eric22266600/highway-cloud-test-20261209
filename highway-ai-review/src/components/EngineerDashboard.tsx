"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ContractClause,
  DiffFixStatus,
  EngineerDecision,
  Project,
  ReviewFinding,
  RiskLevel,
  Submission,
  SubmissionVersion,
  VersionDiffLog,
} from "@/lib/types";
import { evidenceKind, evidenceLabel } from "@/lib/pdf-index";
import ClauseReview from "./ClauseReview";
import ReviewPdfReader from "./ReviewPdfReader";

interface EngineerDashboardProps {
  onlineTest?: boolean;
  projects: Project[];
  clauses: ContractClause[];
  submissions: Submission[];
  versions: SubmissionVersion[];
  findings: ReviewFinding[];
  diffLogs: VersionDiffLog[];
  onRefresh: () => Promise<void>;
}

const STATUS_LABEL: Record<Submission["status"], string> = {
  Draft: "廠商草稿",
  Submitted: "待審查",
  Reviewing: "審查中",
  Rejected: "退回修正",
  Approved: "審查完成",
};

const RISKS: Record<RiskLevel, { label: string; dot: string; badge: string }> = {
  RED: { label: "不符", dot: "bg-red-600", badge: "bg-red-50 text-red-800" },
  YELLOW: { label: "疑義", dot: "bg-amber-500", badge: "bg-amber-50 text-amber-900" },
  GREEN: { label: "合格", dot: "bg-emerald-600", badge: "bg-emerald-50 text-emerald-800" },
};
const DECISION_LABEL: Record<EngineerDecision, string> = {
  PENDING: "待人工確認", ADOPT: "已採納", REJECT: "不採納", MANUAL: "人工新增",
};
const DIFF_META: Record<DiffFixStatus, { label: string; badge: string }> = {
  FIXED: { label: "已改善", badge: RISKS.GREEN.badge },
  UNFIXED: { label: "尚未改善", badge: RISKS.RED.badge },
  UNAUTHORIZED_EDIT: { label: "非退回範圍變更", badge: RISKS.RED.badge },
  LAYOUT_CHANGED: { label: "證據不足，待人工確認", badge: RISKS.YELLOW.badge },
  NEW_ISSUE: { label: "新增問題", badge: RISKS.RED.badge },
};

export default function EngineerDashboard({
  onlineTest = false,
  projects,
  clauses,
  submissions,
  versions,
  findings,
  diffLogs,
  onRefresh,
}: EngineerDashboardProps) {
  const [selectedSubId, setSelectedSubId] = useState<string>(
    submissions.find((s) => s.status !== "Draft")?.submission_id ||
      submissions[0]?.submission_id ||
      ""
  );
  const [selectedVersionId, setSelectedVersionId] = useState("");
  const [riskFilter, setRiskFilter] = useState<RiskLevel | "ALL">("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "PENDING" | "REVIEWED">("ALL");
  const [selectedFindingId, setSelectedFindingId] = useState<string>("");
  const [leftPage, setLeftPage] = useState<number>(1);
  const [midPage, setMidPage] = useState<number>(1);
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [saveState, setSaveState] = useState<string>("");
  const saveTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const [polishingId, setPolishingId] = useState<string | null>(null);
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualForm, setManualForm] = useState({
    risk_level: "RED" as RiskLevel,
    category: "機關審查意見",
    vendor_page: 1,
    ref_clause_id: "",
    engineer_comment: "",
  });
  const [decisionBusy, setDecisionBusy] = useState(false);

  const projectMap = useMemo(
    () => new Map(projects.map((p) => [p.project_id, p])),
    [projects]
  );
  const selectedSub = submissions.find((s) => s.submission_id === selectedSubId) ?? submissions[0];
  const subVersions = useMemo(
    () => versions.filter((v) => v.submission_id === selectedSub?.submission_id),
    [versions, selectedSub]
  );
  const latestFormal = subVersions.at(-1);
  const currentVersion = subVersions.find((v) => v.version_id === selectedVersionId) ?? latestFormal;
  const canReview = currentVersion === latestFormal && ["Submitted", "Reviewing"].includes(selectedSub?.status ?? "");
  const currentFindings = useMemo(
    () => findings.filter((f) => f.version_id === currentVersion?.version_id),
    [findings, currentVersion]
  );
  const currentDiffs = useMemo(
    () => diffLogs.filter((d) => d.to_version_id === currentVersion?.version_id),
    [diffLogs, currentVersion]
  );

  const projectClauses = useMemo(
    () => currentVersion?.review_basis ?? clauses.filter((c) => c.project_id === selectedSub?.project_id),
    [clauses, selectedSub?.project_id, currentVersion?.review_basis]
  );
  const clauseMap = useMemo(() => new Map(projectClauses.map((clause) => [clause.clause_id, clause])), [projectClauses]);
  const visibleFindings = currentFindings.filter((finding) =>
    (riskFilter === "ALL" || finding.risk_level === riskFilter) &&
    (statusFilter === "ALL" || (finding.engineer_decision === "PENDING") === (statusFilter === "PENDING")));
  const reviewedCount = currentFindings.filter((finding) => finding.engineer_decision !== "PENDING").length;
  const activeFinding = visibleFindings.find(finding => finding.finding_id === selectedFindingId) ?? visibleFindings[0];
  const activeClause = activeFinding ? clauseMap.get(activeFinding.ref_clause_id) : projectClauses[0];
  const evidencePage = activeFinding && evidenceKind(activeFinding) === "located" ? Math.max(1, activeFinding.vendor_page) : 1;
  const clausePage = activeClause?.page_number ?? 1;

  useEffect(() => {
    setLeftPage(evidencePage);
    setMidPage(clausePage);
    setShowManualForm(false);
  }, [activeFinding?.finding_id, currentVersion?.version_id, evidencePage, clausePage]);

  const handleSelectFinding = (finding: ReviewFinding) => {
    setSelectedFindingId(finding.finding_id);
    setLeftPage(evidenceKind(finding) === "located" ? Math.max(1, finding.vendor_page) : 1);
    setMidPage(clauseMap.get(finding.ref_clause_id)?.page_number ?? 1);
  };

  const persistFinding = async (
    findingId: string,
    payload: {
      engineer_decision?: EngineerDecision;
      engineer_comment?: string;
    }
  ) => {
    if (!canReview) return;
    clearTimeout(saveTimers.current[findingId]);
    setSaveState("儲存中…");
    try {
      const res = await fetch("/api/findings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          finding_id: findingId,
          submission_id: selectedSub?.submission_id,
          ...payload,
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error);
      setSaveState("意見已儲存");
      await onRefresh();
      setCommentDrafts(previous => {
        if (previous[findingId] !== payload.engineer_comment) return previous;
        const next = { ...previous };
        delete next[findingId];
        return next;
      });
    } catch {
      setSaveState("存檔失敗，請重試");
    }
  };

  // T3.3: 2-second debounce auto-save
  const handleCommentChange = (findingId: string, value: string) => {
    setCommentDrafts((prev) => ({ ...prev, [findingId]: value }));
    setSaveState("輸入中…（停止 2 秒自動存檔）");
    if (saveTimers.current[findingId]) {
      clearTimeout(saveTimers.current[findingId]);
    }
    saveTimers.current[findingId] = setTimeout(() => {
      void persistFinding(findingId, { engineer_comment: value });
    }, 2000);
  };

  const handleQuickDecision = async (
    f: ReviewFinding,
    decision: EngineerDecision
  ) => {
    const existingText = (commentDrafts[f.finding_id] ?? f.engineer_comment).trim();
    const nextComment =
      decision === "ADOPT" && !existingText
        ? f.ai_description
        : commentDrafts[f.finding_id] ?? f.engineer_comment;

    setCommentDrafts((prev) => ({ ...prev, [f.finding_id]: nextComment }));
    await persistFinding(f.finding_id, {
      engineer_decision: decision,
      engineer_comment: nextComment,
    });
  };

  const handlePolishTone = async (f: ReviewFinding) => {
    if (!canReview || !window.confirm("同意將此測試審查意見交由 AI 潤飾？")) return;
    setPolishingId(f.finding_id);
    try {
      const res = await fetch("/api/findings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          finding_id: f.finding_id,
          raw_note: (commentDrafts[f.finding_id] ?? f.engineer_comment) || f.ai_description,
          ai_consent: true,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.text) throw new Error(data.error ?? "意見潤飾失敗");
      setCommentDrafts((prev) => ({ ...prev, [f.finding_id]: data.text }));
      setSaveState("已產生潤飾草稿，請核對後儲存。");
    } catch (error) {
      setSaveState(error instanceof Error ? error.message : "意見潤飾失敗");
    } finally {
      setPolishingId(null);
    }
  };

  const handleAddManualFinding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canReview || !currentVersion || !manualForm.engineer_comment.trim()) return;

    const res = await fetch("/api/findings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        version_id: currentVersion.version_id,
        ...manualForm,
      }),
    });
    if (res.ok) {
      setManualForm({
        risk_level: "RED",
        category: "機關審查意見",
        vendor_page: 1,
        ref_clause_id: projectClauses[0]?.clause_id || "",
        engineer_comment: "",
      });
      setShowManualForm(false);
      await onRefresh();
    } else {
      setSaveState((await res.json()).error ?? "新增意見失敗");
    }
  };

  const handleCaseDecision = async (action: "reject" | "approve") => {
    if (!selectedSub || !currentVersion) return;
    setDecisionBusy(true);
    try {
      const res = await fetch("/api/submissions/decision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          submission_id: selectedSub.submission_id,
          version_id: currentVersion.version_id,
          action,
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "無法完成裁決");
      setSaveState(action === "reject" ? "已退回修正" : "已記錄審查完成");
      await onRefresh();
    } catch (error) {
      setSaveState(error instanceof Error ? error.message : "無法完成裁決");
    } finally {
      setDecisionBusy(false);
    }
  };


  const selectedProject = selectedSub ? projectMap.get(selectedSub.project_id) : undefined;
  const riskGroups = (["RED", "YELLOW", "GREEN"] as const).map(risk => ({
    risk, items: visibleFindings.filter(finding => finding.risk_level === risk),
  }));
  const activeEvidence = activeFinding?.ai_evidence?.verified_quote;
  const currentDiffSource = subVersions.find(version => version.version_id === currentDiffs[0]?.from_version_id);
  const contractPageLabel = activeClause?.page_end
    ? "實體第 " + activeClause.page_number + "–" + activeClause.page_end + " 頁"
    : "實體第 " + activeClause?.page_number + " 頁";

  if (!selectedSub || !currentVersion) {
    return (
      <section className="rounded-lg border border-border-subtle bg-white p-8 text-center" aria-label="文件審查">
        <h1 className="text-xl font-semibold">送審文件審查</h1>
        <p className="mt-2 text-sm text-secondary">目前標案尚無正式提送的文件。</p>
      </section>
    );
  }

  const params = new URLSearchParams({ submission_id: selectedSub.submission_id, version_id: currentVersion.version_id });
  const exportUrl = "/api/export?" + params.toString();
  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-border-subtle bg-white px-3 py-3 sm:px-4" aria-label="案件與版次">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold">送審文件審查</h1>
            <p className="mt-1 break-words text-sm text-secondary">
              {selectedProject?.vendor_name} <span className="mx-1">·</span> {STATUS_LABEL[selectedSub.status] ?? selectedSub.status}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a className="review-control" href={exportUrl + "&format=docx"}>匯出 Word 意見表</a>
            <a className="review-control" href={exportUrl + "&format=csv"}>匯出 CSV</a>
            <button type="button" className="review-control" disabled={decisionBusy || !canReview}
              onClick={() => void handleCaseDecision("reject")}>退回修正</button>
            <button type="button" className="review-control review-primary" disabled={decisionBusy || !canReview}
              onClick={() => void handleCaseDecision("approve")}>記錄審查完成</button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
            送審文件
            <select className="review-control w-full min-w-0" aria-label="送審文件" value={selectedSub.submission_id} onChange={event => {
              setSelectedSubId(event.target.value);
              setSelectedVersionId("");
              setSelectedFindingId("");
            }}>
              {submissions.map(item => <option key={item.submission_id} value={item.submission_id}>{item.doc_title}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            正式版次
            <select className="review-control" aria-label="正式版次" value={currentVersion.version_id} onChange={event => {
              setSelectedVersionId(event.target.value);
              setSelectedFindingId("");
            }}>
              {subVersions.map(version => <option value={version.version_id} key={version.version_id}>{version.version_label}</option>)}
            </select>
          </label>
          {currentDiffs.length > 0 && <a className="review-control" href="#review-version-differences">版本差異比對</a>}
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm text-secondary">
          <div className="flex flex-wrap items-center gap-3">
            {currentVersion.analysis_status === "demo" && <span>展示範例</span>}
            {currentVersion.analysis_status === "workers-ai" && <span>Workers AI 預審</span>}
            {currentVersion.analysis_status === "pending" && <span>AI 預審待人工確認</span>}
            {currentVersion.analysis_status === "local-ai" && <span>本機 AI 預審</span>}
            {currentVersion.analysis_status === "gemini" && <span>AI 預審</span>}
            {currentVersion.diff_status === "pending" && <span>版本差異待確認</span>}
            {!canReview && <span>此版次唯讀</span>}
          </div>
          <p role="status">{saveState}</p>
        </div>
      </section>

      {currentVersion.vendor_exception && <section aria-label="本版例外提送" className="rounded-lg border border-border-subtle bg-white p-3 text-sm">
        <h2 className="font-semibold">本版廠商異議或補充說明</h2>
        <p className="mt-1 whitespace-pre-wrap break-words">{currentVersion.vendor_exception.reason}</p>
        <p className="mt-1 whitespace-pre-wrap break-words text-secondary">佐證：{currentVersion.vendor_exception.evidence}</p>
      </section>}

      <div className="review-workbench grid min-w-0 items-start gap-4">
        <aside aria-label="審查項目清單" className="review-item-list min-w-0 rounded-lg border border-border-subtle bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-3 py-2.5">
            <h2 className="font-semibold">審查項目 <span className="text-sm font-normal text-secondary">{currentFindings.length}</span></h2>
            <button type="button" aria-expanded={showManualForm} className="review-control" disabled={!canReview}
              onClick={() => setShowManualForm(value => !value)}>{showManualForm ? "取消新增" : "新增意見"}</button>
          </div>
          <div className="space-y-2 border-b border-border-subtle p-3 text-sm">
            <p>審查進度 {reviewedCount}／{currentFindings.length}</p>
            <div className="flex flex-wrap gap-2">
              <select aria-label="依 AI 判定篩選" className="review-control" value={riskFilter}
                onChange={(event) => setRiskFilter(event.target.value as typeof riskFilter)}>
                <option value="ALL">全部判定</option>
                {Object.entries(RISKS).map(([risk, info]) => <option key={risk} value={risk}>{info.label}</option>)}
              </select>
              <select aria-label="依人工狀態篩選" className="review-control" value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}>
                <option value="ALL">全部狀態</option><option value="PENDING">待人工確認</option><option value="REVIEWED">已處理</option>
              </select>
            </div>
          </div>
          <div className="review-item-scroll space-y-3 p-2">
            {riskGroups.map(({ risk, items }) => (
              <section key={risk} aria-label={RISKS[risk].label}>
                <h3 className="flex items-center gap-2 px-2 pb-1 text-sm font-semibold">
                  <span className={"size-2 rounded-full " + RISKS[risk].dot} aria-hidden />
                  {RISKS[risk].label} <span className="text-secondary">{items.length}</span>
                </h3>
                {items.length ? (
                  <ul className="space-y-1">
                    {items.map(item => (
                      <li key={item.finding_id}>
                        <button type="button" onClick={() => handleSelectFinding(item)}
                          aria-pressed={item.finding_id === activeFinding?.finding_id}
                          className="review-item block w-full rounded-md border px-2.5 py-2 text-left">
                          <span className="block break-words text-sm font-semibold">
                            {clauseMap.get(item.ref_clause_id)?.clause_number || item.category}
                          </span>
                          <span className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-secondary">
                            <span>{evidenceLabel(item)}</span>
                            <span>{DECISION_LABEL[item.engineer_decision]}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : <p className="px-2 py-0.5 text-sm text-secondary">無</p>}
              </section>
            ))}
          </div>
        </aside>

        <div className="min-w-0 space-y-3">
          {showManualForm && canReview && (
            <form onSubmit={handleAddManualFinding} className="space-y-3 rounded-lg border border-border-subtle bg-white p-3">
              <h2 className="font-semibold">新增機關審查意見</h2>
              <div className="grid gap-2 sm:grid-cols-3">
                <label className="grid gap-1 text-sm">分類
                  <select className="review-control" value={manualForm.risk_level}
                    onChange={event => setManualForm(values => ({ ...values, risk_level: event.target.value as RiskLevel }))}>
                    <option value="RED">不符</option><option value="YELLOW">疑義</option>
                  </select>
                </label>
                <label className="grid gap-1 text-sm">送審文件實體頁碼
                  <input type="number" min={0} max={currentVersion.page_count} value={manualForm.vendor_page}
                    className="review-control" onChange={event => setManualForm(values => ({ ...values, vendor_page: Number(event.target.value) }))} />
                </label>
                <label className="grid min-w-0 gap-1 text-sm">契約或規範
                  <select className="review-control min-w-0" value={manualForm.ref_clause_id}
                    onChange={event => setManualForm(values => ({ ...values, ref_clause_id: event.target.value }))}>
                    <option value="">不指定</option>
                    {projectClauses.map(clause => <option key={clause.clause_id} value={clause.clause_id}>{clause.clause_number}</option>)}
                  </select>
                </label>
              </div>
              <label className="grid gap-1 text-sm">機關審查意見
                <textarea required rows={3} value={manualForm.engineer_comment} className="review-textarea"
                  onChange={event => setManualForm(values => ({ ...values, engineer_comment: event.target.value }))} />
              </label>
              <button type="submit" className="review-control review-primary">儲存新增意見</button>
            </form>
          )}

          {activeFinding && (
            <section aria-label="目前審查意見" className="rounded-lg border border-border-subtle bg-white p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-base font-semibold">審查意見</h2>
                  <a href="#review-pdf" className="mt-1 block text-sm text-primary underline">目前審查位置 · {evidenceLabel(activeFinding)}</a>
                  <p className="mt-1 flex flex-wrap gap-2 text-sm">
                    <span className={"rounded px-2 py-0.5 font-semibold " + RISKS[activeFinding.risk_level].badge}>
                      {RISKS[activeFinding.risk_level].label}
                    </span>
                    <span className="self-center break-words font-semibold">{activeClause?.clause_number || activeFinding.category}</span>
                    <span className="self-center text-secondary">{DECISION_LABEL[activeFinding.engineer_decision]}</span>
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="review-control review-primary" disabled={!canReview || activeFinding.engineer_decision === "MANUAL"}
                    aria-pressed={activeFinding.engineer_decision === "ADOPT"}
                    onClick={() => void handleQuickDecision(activeFinding, "ADOPT")}>採納此意見</button>
                  <button type="button" className="review-control" disabled={!canReview || activeFinding.engineer_decision === "MANUAL"}
                    aria-pressed={activeFinding.engineer_decision === "REJECT"}
                    onClick={() => void handleQuickDecision(activeFinding, "REJECT")}>不採納此意見</button>
                </div>
              </div>
              {activeFinding.ai_description && <p className="mt-2 break-words text-sm leading-relaxed">
                <strong>AI 審查結果與理由</strong> {activeFinding.ai_description}
              </p>}
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                <div className="min-w-0 rounded-md border border-border-subtle bg-surface-container-low px-3 py-2 text-sm">
                  <h3 className="font-semibold">文件證據 <span className="ml-1 font-normal text-secondary">{evidenceLabel(activeFinding)}</span></h3>
                  {activeEvidence ? <blockquote className="mt-1 break-words leading-relaxed">{activeEvidence}</blockquote> : (
                    <p className="mt-1 text-secondary">
                      {evidenceKind(activeFinding) === "whole-document" ? "疑似全件缺漏，請核對完整文件。"
                        : evidenceKind(activeFinding) === "unresolved" ? "原文尚未定位，請人工核對。"
                        : "請以對應實體頁的 PDF 原文核對。"}
                    </p>
                  )}
                </div>
                <div className="min-w-0 rounded-md border border-border-subtle bg-surface-container-low px-3 py-2 text-sm">
                  <h3 className="font-semibold">契約及規範原文 {activeClause && <span className="ml-1 font-normal text-secondary">{contractPageLabel}</span>}</h3>
                  {activeClause ? <>
                    <blockquote className="mt-1 break-words leading-relaxed">{activeClause.content_text}</blockquote>
                    {activeClause.application_conditions && <p className="mt-1 text-secondary">人工確認適用條件：{activeClause.application_conditions}</p>}
                  </>
                    : <p className="mt-1 text-secondary">待確認適用條款</p>}
                </div>
              </div>
              <section aria-label="廠商異議或補充說明" className="mt-2 rounded-md border border-border-subtle px-3 py-2 text-sm">
                <h3 className="font-semibold">廠商異議或補充說明</h3>
                <p className="mt-1 whitespace-pre-wrap break-words text-secondary">{activeFinding.vendor_reply || "本項無補充說明。"}</p>
              </section>
              <details className="mt-2 rounded-md border border-border-subtle px-3 py-2 text-sm">
                <summary className="cursor-pointer font-semibold">機關審查意見{(commentDrafts[activeFinding.finding_id] ?? activeFinding.engineer_comment).trim() ? "（已有內容）" : ""}</summary>
                <textarea aria-label="機關審查意見" className="review-textarea mt-2 w-full" rows={3} readOnly={!canReview}
                  value={commentDrafts[activeFinding.finding_id] ?? activeFinding.engineer_comment}
                  onChange={event => handleCommentChange(activeFinding.finding_id, event.target.value)} />
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" className="review-control" disabled={!canReview}
                    onClick={() => void persistFinding(activeFinding.finding_id, {
                      engineer_comment: commentDrafts[activeFinding.finding_id] ?? activeFinding.engineer_comment,
                    })}>立即儲存</button>
                  {!onlineTest && <button type="button" className="review-control" disabled={!canReview || polishingId === activeFinding.finding_id}
                    onClick={() => void handlePolishTone(activeFinding)}>{polishingId ? "處理中" : "潤飾意見"}</button>}
                </div>
              </details>
              <details className="mt-2 text-xs text-secondary">
                <summary className="cursor-pointer">詳細資訊</summary>
                <dl className="mt-1 grid gap-1 break-all">
                  <div>意見識別碼：{activeFinding.finding_id}</div>
                  {activeClause && <div>條款識別碼：{activeClause.clause_id}</div>}
                  <div>版次識別碼：{currentVersion.version_id}</div>
                </dl>
              </details>
            </section>
          )}

          <ReviewPdfReader
            submission={{ name: "廠商文件", id: currentVersion.drive_file_id, page: leftPage,
              pageCount: currentVersion.page_count, setPage: setLeftPage }}
            contract={activeClause ? { name: "契約及規範原文", id: activeClause.drive_file_id, page: midPage,
              setPage: setMidPage } : undefined}
          />
          <ClauseReview version={currentVersion} clauses={clauseMap} />

          {currentDiffs.length > 0 && (
            <section id="review-version-differences" aria-label="版本差異比對" className="scroll-mt-20 rounded-lg border border-border-subtle bg-white p-3">
              <h2 className="font-semibold">版本差異比對 <span className="ml-1 text-sm font-normal text-secondary">
                {currentDiffSource?.version_label} → {currentVersion.version_label}
              </span></h2>
              {currentVersion.diff_status === "workers-ai" && <p className="mt-1 text-sm text-secondary">核對前後版的原文及改善狀態。</p>}
              {currentDiffs.some((row) => row.fix_status === "FIXED") && currentDiffs.some((row) => row.fix_status === "UNFIXED") &&
                <p className="mt-2 text-sm font-semibold">部分改善，請核對各項結果。</p>}
              <ul className="mt-2 divide-y divide-border-subtle">
                {currentDiffs.map(item => (
                  <li key={item.diff_id} className="py-2 text-sm">
                    <strong className={"rounded px-2 py-0.5 " + DIFF_META[item.fix_status].badge}>{DIFF_META[item.fix_status].label}</strong>
                    <p className="mt-1 break-words">{item.diff_summary}</p>
                    <div className="mt-1 grid gap-2 md:grid-cols-2">
                      {(["before", "after"] as const).map(side => {
                        const evidence = item[side];
                        const id = side === "before" ? item.from_version_id : item.to_version_id;
                        const version = subVersions.find(source => source.version_id === id);
                        if (!evidence || !version) return null;
                        return (
                          <div key={side} className="rounded-md bg-surface-container-low p-2">
                            <a className="text-primary underline" target="_blank" rel="noopener noreferrer"
                              href={"/api/files/" + encodeURIComponent(version.drive_file_id) + "#page=" + evidence.page}>
                              {version.version_label} 實體第 {evidence.page} 頁
                            </a>
                            <blockquote className="mt-1 break-words">{evidence.quote}</blockquote>
                          </div>
                        );
                      })}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
