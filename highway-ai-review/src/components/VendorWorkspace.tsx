"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  BookMarked,
  Check,
  CheckCircle2,
  Download,
  FileText,
  HelpCircle,
  Layers,
  Loader2,
  Lock,
  Plus,
  Save,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Upload,
  Zap,
} from "lucide-react";
import {
  ContractClause,
  Project,
  ReviewFinding,
  RiskLevel,
  SessionUser,
  Submission,
  SubmissionVersion,
  VersionDiffLog,
} from "@/lib/types";
import { evidenceLabel } from "@/lib/pdf-index";
import { vendorExceptionReason } from "@/lib/submission-policy";
import ClauseReview from "./ClauseReview";

import { postDocument } from "@/lib/workshop-upload-client";

interface VendorWorkspaceProps {
  localMvp?: boolean;
  onlineTest?: boolean;
  publicWorkshop?: boolean;
  chunkedUpload?: boolean;
  user: SessionUser;
  projects: Project[];
  clauses: ContractClause[];
  submissions: Submission[];
  versions: SubmissionVersion[];
  findings: ReviewFinding[];
  diffLogs: VersionDiffLog[];
  onRefresh: () => Promise<void>;
}

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  Draft: {
    label: "預審草稿",
    cls: "bg-tertiary-container text-on-tertiary-container",
  },
  Submitted: {
    label: "已正式提送",
    cls: "bg-primary-fixed text-on-primary-fixed",
  },
  Reviewing: {
    label: "機關審查中",
    cls: "bg-secondary-fixed text-on-secondary-fixed",
  },
  Rejected: {
    label: "退回修正",
    cls: "bg-tertiary text-on-tertiary",
  },
  Approved: {
    label: "審查完成",
    cls: "bg-primary text-on-primary",
  },
};

const DIFF_STATUS_LABEL: Record<VersionDiffLog["fix_status"], string> = {
  FIXED: "已改善",
  UNFIXED: "尚未改善",
  UNAUTHORIZED_EDIT: "非退回範圍變更",
  LAYOUT_CHANGED: "證據不足，待人工確認",
  NEW_ISSUE: "新增問題",
};

export default function VendorWorkspace({
  localMvp = false,
  onlineTest = false,
  publicWorkshop = false,
  chunkedUpload = false,
  user,
  projects,
  clauses,
  submissions,
  versions,
  findings,
  diffLogs,
  onRefresh,
}: VendorWorkspaceProps) {
  const [selectedSubId, setSelectedSubId] = useState<string>(
    submissions[0]?.submission_id || ""
  );
  const [selectedVersionId, setSelectedVersionId] = useState("");
  const [exceptionReason, setExceptionReason] = useState("");
  const [exceptionEvidence, setExceptionEvidence] = useState("");
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [creatingNew, setCreatingNew] = useState(submissions.length === 0);
  const [newDocTitle, setNewDocTitle] = useState("");
  const [selectedProjectId, setSelectedProjectId] = useState(
    projects[0]?.project_id || ""
  );
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [testData, setTestData] = useState(false);
  const [aiConsent, setAiConsent] = useState(false);
  const [demoSample, setDemoSample] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [riskFilter, setRiskFilter] = useState<"ALL" | RiskLevel>("ALL");
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [savedToastId, setSavedToastId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    type: "error" | "success" | "info";
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (
      submissions.length > 0 &&
      !submissions.some((s) => s.submission_id === selectedSubId)
    ) {
      setSelectedSubId(submissions[0].submission_id);
      setCreatingNew(false);
    }
  }, [submissions, selectedSubId]);

  const currentSub = submissions.find((s) => s.submission_id === selectedSubId);
  const subVersions = useMemo(
    () => versions.filter((v) => v.submission_id === currentSub?.submission_id),
    [versions, currentSub]
  );
  const latestVersion = subVersions.at(-1);
  const displayVersion = subVersions.find((version) => version.version_id === selectedVersionId) ?? latestVersion;
  const editable = displayVersion === latestVersion && !!displayVersion && !displayVersion.is_locked &&
    !displayVersion.archived_draft_file_id && ["Draft", "Rejected"].includes(currentSub?.status ?? "");

  useEffect(() => {
    setExceptionReason("");
    setExceptionEvidence("");
    setConfirmSubmit(false);
  }, [latestVersion?.version_id]);

  const pdfLink = (file: string, page?: number) =>
    "/api/files/" + encodeURIComponent(file) + (page && page > 0 ? "#page=" + page : "");
  const versionName = (label: string) => label.replace(/^Draft_/, "D");

  const versionFindings = useMemo(
    () => findings.filter((f) => f.version_id === displayVersion?.version_id),
    [findings, displayVersion]
  );

  const clauseMap = useMemo(() =>
    new Map((displayVersion?.review_basis ?? clauses).map((clause) => [clause.clause_id, clause])),
    [clauses, displayVersion]);

  const counts = useMemo(
    () => ({
      RED: versionFindings.filter((f) => f.risk_level === "RED").length,
      YELLOW: versionFindings.filter((f) => f.risk_level === "YELLOW").length,
      GREEN: versionFindings.filter((f) => f.risk_level === "GREEN").length,
    }),
    [versionFindings]
  );

  const documentWorkflow = onlineTest || localMvp;
  const exceptionReasonKind = vendorExceptionReason(displayVersion?.analysis_status, versionFindings, documentWorkflow);
  const requiresException = exceptionReasonKind !== null;
  const submitBlocked = !documentWorkflow && displayVersion?.analysis_status === "pending";

  const filteredFindings = versionFindings.filter(
    (f) => riskFilter === "ALL" || f.risk_level === riskFilter
  );

  const relatedDiffs = useMemo(
    () => displayVersion?.draft_comparison ?? diffLogs.filter((d) => d.to_version_id === displayVersion?.version_id),
    [diffLogs, displayVersion]
  );

  const handleUploadPrecheck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile) return;

    setUploading(true);
    setBanner(null);
    try {
      const fd = new FormData();
      fd.append("file", uploadFile);
      fd.append(
        "project_id",
        creatingNew
          ? selectedProjectId
          : currentSub?.project_id || selectedProjectId
      );
      if (!creatingNew && currentSub) {
        fd.append("submission_id", currentSub.submission_id);
        fd.append("doc_title", currentSub.doc_title);
      } else {
        fd.append(
          "doc_title",
          newDocTitle.trim() || uploadFile.name.replace(/\.pdf$/i, "")
        );
      }
      fd.append(onlineTest ? "online_authorized" : localMvp ? "local_authorized" : "test_data", testData ? "yes" : "no");
      if (!localMvp && demoSample && !creatingNew && currentSub?.submission_id === "SUB-2026-001" && currentSub.status === "Rejected") fd.append("demo_sample", "yes");
      fd.append("ai_consent", aiConsent ? "yes" : "no");

      const res = await postDocument("/api/submissions/precheck", fd, chunkedUpload || publicWorkshop,
        text => setBanner({ type: "info", text }), aiConsent ? "Workers AI 正在依審查基準擷取證據並分批比對…" : "正在儲存草稿…");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "預審失敗");

      await onRefresh();
      setSelectedSubId(data.submission.submission_id);
      setSelectedVersionId("");
      setCreatingNew(false);
      setNewDocTitle("");
      setUploadFile(null);
      setDemoSample(false);
      setBanner({
        type: data.notice ? "info" : "success",
        text: data.notice ?? (data.usedAi ? (onlineTest ? "已取得 Workers AI 預審，請核對原文與條款。" : localMvp ? "已取得 LM Studio 本機預審，請核對原文與條款。" : "已保存草稿並取得 AI 建議，請核對原文與條款。") : "已保存草稿並載入固定 Demo 範本的展示意見。"),
      });
    } catch (err) {
      setBanner({
        type: "error",
        text: err instanceof Error ? err.message : "上傳失敗",
      });
    } finally {
      setUploading(false);
    }
  };

  const handleSaveReply = async (findingId: string, showToast = false) => {
    if (!editable) return;
    const res = await fetch("/api/findings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        finding_id: findingId,
        vendor_reply: replies[findingId] ?? "",
      }),
    });
    if (res.ok && showToast) {
      setSavedToastId(findingId);
      setTimeout(() => setSavedToastId(null), 2000);
      await onRefresh();
    }
  };

  const handleFormalSubmit = async () => {
    if (!currentSub || !latestVersion || !editable || uploadFile || !confirmSubmit) return;
    setSubmitting(true);
    setBanner(null);

    try {
      const res = await fetch("/api/submissions/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          submission_id: currentSub.submission_id,
          version_id: latestVersion.version_id,
          document_sha256: latestVersion.ai_review?.document_sha256,
          replies: Object.fromEntries(versionFindings.flatMap((finding) => {
            const value = replies[finding.finding_id];
            return value === undefined ? [] : [[finding.finding_id, value]];
          })),
          exception: requiresException ? { confirmed: true, reason: exceptionReason, evidence: exceptionEvidence } : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({
          type: "error",
          text: data.error || "無法送出",
        });
        return;
      }

      setBanner({
        type: "success",
        text:
          data.diffStatus === "pending"
            ? `已正式提送 ${data.formalLabel} 並鎖定。跨版次差異待人工確認。`
            : data.diffCount > 0
            ? `已正式提送 ${data.formalLabel} 並鎖定。可查看 ${data.diffCount} 項版本差異。`
            : `已正式提送 ${data.formalLabel}，文件已鎖定並等待機關審查。`,
      });
      await onRefresh();
      setSelectedVersionId("");
    } catch (err) {
      setBanner({
        type: "error",
        text: err instanceof Error ? err.message : "正式提送失敗",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const canUploadNewDraft =
    creatingNew ||
    !latestVersion ||
    !latestVersion.is_locked ||
    currentSub?.status === "Rejected";

  const downloadReview = () => {
    if (!displayVersion || !currentSub) return;
    const text = [currentSub.doc_title + " · " + versionName(displayVersion.version_label), "AI 預審結果（供人工確認）",
      ...versionFindings.map((finding) => {
        const clause = clauseMap.get(finding.ref_clause_id);
        return [finding.category, finding.ai_description, evidenceLabel(finding),
          finding.ai_evidence?.verified_quote, clause && "審查依據：" + clause.doc_name + " " + clause.clause_number,
          clause?.content_text, finding.vendor_reply && "廠商異議或補充說明：" + finding.vendor_reply,
          finding.engineer_comment && "機關審查意見：" + finding.engineer_comment].filter(Boolean).join("\n");
      })].join("\n\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = versionName(displayVersion.version_label) + "-審查結果.txt";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const activeProject = projects.find(
    (p) => p.project_id === (currentSub?.project_id || selectedProjectId)
  );

  return (
    <div className="space-y-6">
      <section id="vendor-projects" className="scroll-mt-16 w-full bg-surface-container-low rounded-lg border border-border-subtle p-4 shadow-xs">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-medium text-on-surface">
              {activeProject?.project_name || "尚無指派標案"}
            </h2>
            {activeProject?.procurement_number && (
              <span className="text-sm text-secondary">{activeProject.procurement_number}</span>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {submissions.map((s) => {
              const st = STATUS_BADGE[s.status] || STATUS_BADGE.Draft;
              const active = !creatingNew && s.submission_id === selectedSubId;
              return (
                <button
                  key={s.submission_id}
                  type="button"
                  onClick={() => {
                    setCreatingNew(false);
                    setSelectedSubId(s.submission_id);
                    setSelectedVersionId("");
                    setUploadFile(null);
                    setBanner(null);
                  }}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded text-xs font-semibold border transition-all cursor-pointer ${
                    active
                      ? "bg-primary-fixed border-primary/30 text-on-surface shadow-xs"
                      : "bg-surface-container border-border-subtle text-on-surface-variant hover:bg-surface-container-high"
                  }`}
                >
                  <FileText className="w-3.5 h-3.5 text-secondary" />
                  <span className="truncate max-w-[190px]">
                    {s.doc_title}{s.status !== "Draft" ? " (" + s.current_version + ")" : ""}
                  </span>
                  <span className={`px-1.5 py-0.5 rounded text-[11px] ${st.cls}`}>
                    {st.label}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setCreatingNew(true);
                setUploadFile(null);
                setBanner(null);
              }}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded text-xs font-semibold border transition-all cursor-pointer ${
                creatingNew
                  ? "bg-primary text-on-primary border-primary"
                  : "bg-surface-container-high hover:bg-surface-container-highest text-on-surface-variant border-border-subtle"
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>新增送審文件</span>
            </button>
          </div>
        </div>
      </section>

      {/* 2. Gatekeeper Callout / Submit Banner */}
      {banner && (
        <section
          className={`w-full rounded-lg p-5 border shadow-xs ${
            banner.type === "error"
              ? "bg-tertiary-fixed/40 border-tertiary/40"
              : "bg-primary-fixed/40 border-primary/40"
          }`}
        >
          <div className="flex items-start gap-3">
            <div
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                banner.type === "error"
                  ? "bg-tertiary text-on-tertiary"
                  : "bg-primary text-on-primary"
              }`}
            >
              {banner.type === "error" ? (
                <AlertTriangle className="w-5 h-5" />
              ) : (
                <CheckCircle2 className="w-5 h-5" />
              )}
            </div>
            <div className="space-y-2 text-sm">
              <p
                className={`font-serif font-semibold ${
                  banner.type === "error" ? "text-tertiary" : "text-primary"
                }`}
              >
                {banner.text}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Rejected Status Callout + V2 Sample PDF Download */}
      {!creatingNew && currentSub?.status === "Rejected" && (
        <section className="w-full bg-surface-container-high/80 border border-ochre/40 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-on-surface">
            <AlertTriangle className="w-5 h-5 text-ochre shrink-0 mt-0.5" />
            <div className="text-xs space-y-1">
              <p className="font-serif font-semibold text-sm text-tertiary">
                本案已退回修正。請先查看前次機關審查意見，再上傳修正草稿並重新預審。
              </p>
              <p className="text-secondary">
                確認修正後正式提送，才會產生下一份正式版次並進行版本差異比對。
              </p>
            </div>
          </div>
          {!onlineTest && currentSub.submission_id === "SUB-2026-001" && <a
            href="/api/files/demo-vendor-v2"
            download="橋梁下部結構施工計畫書_V2修正版範本.pdf"
            className="px-3.5 py-2 rounded bg-ochre hover:bg-ochre-dark text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            下載示範修正範本 PDF
          </a>}
        </section>
      )}

      {/* 3. Upload Dropzone + Telemetry Column (8:4 Grid) */}
      {canUploadNewDraft && (
        <section id="vendor-draft" className="scroll-mt-16 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <form
            onSubmit={handleUploadPrecheck}
            className="lg:col-span-8 bg-surface-container-lowest rounded-lg border border-border-subtle p-6 flex flex-col justify-between shadow-xs"
          >
            <div className="flex items-center justify-between pb-3 border-b border-border-subtle">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-primary" />
                <h3 className="font-serif text-base font-semibold text-on-surface">
                  草稿預審
                </h3>
              </div>
              <span className="font-mono text-xs text-secondary">
                文字型 PDF
              </span>
            </div>

            {creatingNew && (
              <div className="grid sm:grid-cols-2 gap-3 pt-4">
                <div>
                  <label className="block text-[11px] font-semibold text-secondary mb-1">
                    所屬標案
                  </label>
                  <select
                    value={selectedProjectId}
                    onChange={(e) => setSelectedProjectId(e.target.value)}
                    className="w-full px-3 py-2 rounded border border-border-subtle bg-surface-container-low text-xs focus:outline-none focus:border-primary"
                  >
                    {projects.map((p) => (
                      <option key={p.project_id} value={p.project_id}>
                        {p.project_name}{p.procurement_number ? ` · ${p.procurement_number}` : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-secondary mb-1">
                    文件名稱
                  </label>
                  <input
                    aria-label="文件名稱"
                    type="text"
                    value={newDocTitle}
                    onChange={(e) => setNewDocTitle(e.target.value)}
                    placeholder="例：橋梁上部結構施工計畫書"
                    className="w-full px-3 py-2 rounded border border-border-subtle bg-surface-container-low text-xs focus:outline-none focus:border-primary"
                  />
                </div>
              </div>
            )}

            {/* Cotton-Paper Textured Drop Zone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const dropped = e.dataTransfer.files?.[0];
                if (dropped && dropped.type === "application/pdf") {
                  setUploadFile(dropped);
                }
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`my-4 p-8 rounded border border-dashed transition-all flex flex-col items-center justify-center text-center cursor-pointer ${
                dragActive
                  ? "bg-primary-fixed/30 border-primary"
                  : "bg-surface-container-low/75 border-outline-variant hover:bg-surface-container-low"
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf"
                className="hidden"
                onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
              />
              <div className="w-12 h-12 rounded-full bg-surface-container-high flex items-center justify-center text-secondary mb-3">
                <Upload className="w-5 h-5" />
              </div>
              <p className="font-serif text-base font-medium text-on-surface mb-1">
                {uploadFile
                  ? `已選取：${uploadFile.name}（${(uploadFile.size / (1024 * 1024)).toFixed(2)} MiB）`
                  : "拖放最新版計畫書 PDF 至此，或點擊選取檔案"}
              </p>
              <p className="text-xs text-on-surface-variant max-w-md">
                支援章節自動對齊核對、各工法規範切片比對與契約頁碼關聯定位。
              </p>
              <div className="mt-4">
                <button
                  type="submit"
                  disabled={!uploadFile || uploading || !testData}
                  onClick={(e) => e.stopPropagation()}
                  className="px-5 py-2.5 rounded bg-primary hover:bg-primary-container disabled:opacity-50 text-on-primary text-xs font-semibold inline-flex items-center gap-2 shadow-xs transition-colors cursor-pointer"
                >
                  {uploading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>AI 執行比對預審中...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      <span>上傳並執行 AI 預審</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-4 text-xs">
              <label><input type="checkbox" checked={testData} onChange={(e) => setTestData(e.target.checked)} /> {onlineTest ? (chunkedUpload || publicWorkshop) ? "確認文件已獲授權上傳至 Cloudflare R2（單檔 100 MiB 內，支援分段上傳）" : "確認文件已獲授權上傳至 Cloudflare 測試站（文字 PDF，100 MiB、120 頁內）" : localMvp ? "確認文件已獲授權於本機處理" : "確認這是獲准用於 Demo 的測試 PDF"}</label>
              {!localMvp && !creatingNew && currentSub?.status === "Rejected" && currentSub.submission_id === "SUB-2026-001" &&
                <label><input type="checkbox" checked={demoSample} onChange={(e) => setDemoSample(e.target.checked)} /> 使用固定 Demo 範本離線展示</label>}
              <label><input type="checkbox" checked={aiConsent} onChange={(e) => setAiConsent(e.target.checked)} /> {onlineTest ? "同意將逐頁文字片段交給 Cloudflare Workers AI 執行預審" : localMvp ? "以 LM Studio 在本機執行預審" : "同意由 AI 預審核准合成 PDF 的文字"}</label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border-subtle text-xs text-on-surface-variant">
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-primary" />
                {latestVersion?.drive_file_id ? (
                  <details>
                    <summary className="cursor-pointer">檔案詳細資訊</summary>
                    <code className="break-all">{latestVersion.drive_file_id}</code>
                  </details>
                ) : <span>尚未上傳</span>}
              </div>
              <span className="font-mono text-secondary">
                {latestVersion?.uploaded_at
                  ? `更新於 ${latestVersion.uploaded_at}`
                  : "等待上傳"}
              </span>
            </div>
          </form>

          {/* Telemetry Column */}
          <div className="lg:col-span-4 bg-surface-container rounded-lg border border-border-subtle p-5 flex flex-col justify-between shadow-xs">
            <div>
              <div className="flex items-center justify-between pb-3">
                <span className="text-[11px] uppercase tracking-widest text-on-surface-variant font-semibold">
                  預審參考資訊
                </span>
                <span className="font-mono text-xs text-primary font-semibold">
                  Demo 測試環境
                </span>
              </div>
              <div className="space-y-3 mt-1">
                <div className="bg-surface-container-lowest p-3.5 rounded border border-border-subtle flex items-center justify-between">
                  <div>
                    <span className="text-[11px] text-secondary block">
                      契約條文基準數
                    </span>
                    <span className="font-serif text-xl font-medium text-on-surface">
                      {clauses.length}{" "}
                      <span className="text-xs font-sans text-secondary">
                        條規範
                      </span>
                    </span>
                  </div>
                  <div className="w-9 h-9 rounded-full bg-secondary-fixed flex items-center justify-center text-on-secondary-fixed">
                    <Zap className="w-4 h-4" />
                  </div>
                </div>

                <div className="bg-surface-container-lowest p-3.5 rounded border border-border-subtle flex items-center justify-between">
                  <div>
                    <span className="text-[11px] text-secondary block">
                      最新掃描清晰度
                    </span>
                    <span className="font-serif text-xl font-medium text-on-surface">
                      未評估
                    </span>
                  </div>
                  <div className="w-9 h-9 rounded-full bg-emerald-50 flex items-center justify-center text-emerald-800">
                    <ScanLine className="w-4 h-4" />
                  </div>
                </div>

                <div className="bg-surface-container-lowest p-3.5 rounded border border-border-subtle flex items-center justify-between">
                  <div>
                    <span className="text-[11px] text-secondary block">
                      契約基準與技術規範
                    </span>
                    <span className="text-xs font-semibold text-on-surface">
                      高公局施工技術規範第 03310 章
                    </span>
                  </div>
                  <div className="w-9 h-9 rounded-full bg-surface-container-high flex items-center justify-center text-secondary">
                    <BookMarked className="w-4 h-4" />
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-4 p-3 rounded bg-surface-container-high/70 border border-border-subtle flex items-start gap-2">
              <HelpCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
              <p className="text-xs text-on-surface-variant leading-relaxed">
                預審結果僅供參考。請自行修正原始文件後上傳新草稿，或提供適用疑義及佐證。
              </p>
            </div>
          </div>
        </section>
      )}

      {/* 4. AI 預審審查意見與清單 */}
      {!creatingNew && currentSub && displayVersion && (
        <section id="audit-list" className="space-y-4">
          {/* Header Bar */}
          <div className="bg-surface-container-lowest rounded-lg border border-border-subtle p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="text-lg font-semibold">審查結果及修正紀錄</h3>
              <select aria-label="檢視版次" className="review-control" value={displayVersion.version_id}
                onChange={(event) => setSelectedVersionId(event.target.value)}>
                {subVersions.map((version) => <option key={version.version_id} value={version.version_id}>
                  {versionName(version.version_label)} · {version.is_locked ? "正式版" : "廠商草稿"}
                </option>)}
              </select>
              <a className="review-control" href={pdfLink(displayVersion.drive_file_id)} target="_blank" rel="noreferrer">另開文件原文</a>
              <button type="button" className="review-control" onClick={downloadReview}>下載審查結果</button>
            </div>
            <span role="status" className="text-sm text-secondary">
              {displayVersion.analysis_status === "workers-ai" ? "Workers AI 實際預審" :
                displayVersion.analysis_status === "pending" ? "原檔已保存，預審待人工確認" :
                displayVersion.analysis_status === "demo" ? "示範資料" : "AI 預審結果"}
            </span>
          </div>

          <section id="vendor-submit" className="scroll-mt-16 rounded-lg border border-border-subtle bg-white p-4 text-sm space-y-2">
            <h3 className="font-semibold">正式送審</h3>
            {displayVersion.is_locked ? <p>本版已正式提送並鎖定{displayVersion.source_draft_label && "，來源草稿 " + displayVersion.source_draft_label}。</p> :
              !editable ? <p>請切換至最新草稿後操作。</p> :
              <div className="space-y-2">
                <p>提送將鎖定目前已預審的 PDF、審查基準與回覆。核章與正式效力依機關程序辦理。</p>
                {requiresException && <div className="space-y-2 rounded border border-border-subtle bg-surface-container-low p-3">
                  {exceptionReasonKind === "uncertain" ? <>
                    <p className="font-semibold">本版有待人工確認項目</p>
                    <p>請說明待確認事項並指出原檔頁碼、適用條款或佐證來源，供機關核對。</p>
                  </> : <>
                    <p className="font-semibold text-red-900">仍有 {counts.RED} 項 AI 判定不符。可修正的問題請改正文件並重新預審。</p>
                    <p>如認為判定有誤，或規範適用有疑義，可提供理由及佐證供機關確認。</p>
                  </>}
                  <label className="grid gap-1">例外提送理由<textarea className="review-textarea" rows={2} maxLength={4000}
                    value={exceptionReason} onChange={(event) => setExceptionReason(event.target.value)} /></label>
                  <label className="grid gap-1">例外提送佐證或出處<textarea className="review-textarea" rows={2} maxLength={4000}
                    placeholder="例如送審 PDF 實體第幾頁、契約條款或佐證文件名稱"
                    value={exceptionEvidence} onChange={(event) => setExceptionEvidence(event.target.value)} /></label>
                </div>}
                {uploadFile && <p role="status">已選擇尚未預審的替換檔，請先上傳並重新預審。</p>}
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={confirmSubmit} onChange={(event) => setConfirmSubmit(event.target.checked)} />
                  {requiresException ? "我已核對原檔、說明及佐證，確認提送機關審查" : "我已核對原檔及預審結果"}
                </label>
                <button type="button" className="review-control review-primary" onClick={() => void handleFormalSubmit()}
                  disabled={submitting || uploading || !!uploadFile || !confirmSubmit ||
                    submitBlocked || (requiresException && (!exceptionReason.trim() || !exceptionEvidence.trim()))}>
                  {submitting ? "提送中…" : exceptionReasonKind === "uncertain" ? "提送人工審查" : requiresException ? "例外提送" : "正式提送"}
                </button>
              </div>}
            {displayVersion.vendor_exception && <div className="rounded bg-surface-container-low p-2">
              <strong>廠商異議或補充說明</strong>
              <p className="whitespace-pre-wrap">{displayVersion.vendor_exception.reason}</p>
              <p className="whitespace-pre-wrap">佐證：{displayVersion.vendor_exception.evidence}</p>
            </div>}
          </section>

          {/* 4 Editorial Metric Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => setRiskFilter("ALL")}
              className={`p-4 rounded-lg border text-left transition-all cursor-pointer ${
                riskFilter === "ALL"
                  ? "bg-inverse-surface text-inverse-on-surface border-inverse-surface"
                  : "bg-surface-container-lowest border-border-subtle hover:bg-surface-container-low"
              }`}
            >
              <span className="text-[11px] uppercase tracking-wider opacity-80 block">
                全部預審項目
              </span>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="font-serif text-3xl font-semibold">
                  {versionFindings.length}
                </span>
                <span className="text-xs opacity-75">條驗證條目</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setRiskFilter("RED")}
              className={`p-4 rounded-lg border text-left transition-all cursor-pointer ${
                riskFilter === "RED"
                  ? "bg-tertiary text-on-tertiary border-tertiary"
                  : "bg-tertiary-fixed/25 border-tertiary/25 text-tertiary hover:bg-tertiary-fixed/40"
              }`}
            >
              <span className="text-[11px] uppercase tracking-wider font-semibold block">
                嚴重不符 / 守門阻擋
              </span>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="font-serif text-3xl font-bold">
                  {counts.RED}
                </span>
                <span className="text-xs opacity-85">項紅燈異常</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setRiskFilter("YELLOW")}
              className={`p-4 rounded-lg border text-left transition-all cursor-pointer ${
                riskFilter === "YELLOW"
                  ? "bg-ochre text-white border-ochre"
                  : "bg-secondary-fixed/50 border-border-subtle text-on-surface hover:bg-secondary-fixed"
              }`}
            >
              <span className="text-[11px] uppercase tracking-wider font-semibold block">
                疑似差異 / 建請複查
              </span>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="font-serif text-3xl font-semibold">
                  {counts.YELLOW}
                </span>
                <span className="text-xs opacity-75">項建議標記</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setRiskFilter("GREEN")}
              className={`p-4 rounded-lg border text-left transition-all cursor-pointer ${
                riskFilter === "GREEN"
                  ? "bg-primary text-on-primary border-primary"
                  : "bg-primary-fixed/35 border-primary/25 text-primary hover:bg-primary-fixed/55"
              }`}
            >
              <span className="text-[11px] uppercase tracking-wider font-semibold block">
                符合規範條款
              </span>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="font-serif text-3xl font-bold">
                  {counts.GREEN}
                </span>
                <span className="text-xs opacity-85">項驗收合規</span>
              </div>
            </button>
          </div>

          {/* Audit Stream Cards */}
          {displayVersion && <ClauseReview version={displayVersion} clauses={clauseMap} />}
          <div className="space-y-4">
            {filteredFindings.map((f) => {
              const clause = clauseMap.get(f.ref_clause_id);
              const barColor =
                f.risk_level === "RED"
                  ? "bg-tertiary"
                  : f.risk_level === "YELLOW"
                  ? "bg-ochre"
                  : "bg-primary";

              if (f.risk_level === "GREEN") {
                return (
                  <div
                    key={f.finding_id}
                    className="bg-surface-container-lowest/90 rounded-lg border border-border-subtle p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 relative overflow-hidden"
                  >
                    <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-primary" />
                    <div className="flex items-start gap-3 pl-2">
                      <div className="w-7 h-7 rounded-full bg-emerald-50 flex items-center justify-center text-emerald-800 shrink-0 mt-0.5">
                        <Check className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 text-[11px] font-semibold">
                            規範符合
                          </span>
                          <details className="text-xs text-secondary">
                            <summary className="cursor-pointer">詳細資訊</summary>
                            <span className="break-all">{f.finding_id}</span>
                          </details>
                          <span className="text-xs text-on-surface-variant">
                            第 {f.vendor_page} 頁
                          </span>
                        </div>
                        <p className="text-sm text-on-surface mt-1">
                          {f.ai_description}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-xs text-primary font-semibold shrink-0">
                      有符合證據
                    </span>
                  </div>
                );
              }

              return (
                <div
                  key={f.finding_id}
                  className="bg-surface-container-lowest rounded-lg border border-border-subtle p-5 shadow-xs flex flex-col lg:flex-row gap-5 relative overflow-hidden"
                >
                  <div
                    className={`absolute left-0 top-0 bottom-0 w-1.5 ${barColor}`}
                  />

                  {/* Left Details */}
                  <div className="flex-1 space-y-2.5 pl-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold tracking-wide ${
                          f.risk_level === "RED"
                            ? "bg-tertiary text-on-tertiary"
                            : "bg-secondary-fixed text-on-secondary-fixed"
                        }`}
                      >
                        {f.risk_level === "RED"
                          ? "AI 判定不符 · 請核對"
                          : "疑似差異 · 建議補充"}
                      </span>
                      <details className="text-xs text-secondary">
                        <summary className="cursor-pointer">詳細資訊</summary>
                        <span className="break-all">{f.finding_id}</span>
                      </details>
                      <span className="text-secondary text-xs">·</span>
                      <span className="text-xs font-semibold text-on-surface-variant">
                        {evidenceLabel(f)}{" "}
                        / {f.category}
                      </span>
                    </div>

                    <p className="font-serif text-base font-semibold text-on-surface leading-snug">
                      {f.ai_description || "機關新增審查意見"}
                    </p>
                    {f.ai_evidence?.verified_quote && <blockquote className="text-sm">
                      <a className="text-primary underline" href={pdfLink(displayVersion.drive_file_id, f.vendor_page)}
                        target="_blank" rel="noreferrer">文件證據 · {evidenceLabel(f)}</a>
                      <p>{f.ai_evidence.verified_quote}</p>
                    </blockquote>}

                    {clause && (
                      <div className="bg-surface-container-low p-3.5 rounded border border-border-subtle space-y-2">
                        <div className="flex items-center justify-between text-[11px] text-secondary">
                          <span>
                            {clause.doc_name} {clause.clause_number} 條款對照
                          </span>
                          <a className="text-primary underline" href={pdfLink(clause.drive_file_id, clause.page_number)} target="_blank" rel="noreferrer">
                            原文 · 實體第 {clause.page_number} 頁
                          </a>
                        </div>
                        <p className="font-serif text-xs text-on-surface italic pl-3 relative leading-relaxed">
                          <span
                            className={`absolute left-0 top-0 bottom-0 w-0.5 ${barColor}`}
                          />
                          「{clause.content_text}」
                        </p>
                      </div>
                    )}

                    {f.engineer_comment && (
                      <div className="p-3 rounded bg-primary/10 border border-primary/25 text-xs text-on-surface">
                        <strong className="text-primary">機關審查意見：</strong>
                        {f.engineer_comment}
                      </div>
                    )}
                  </div>

                  {/* Right Contractor Justification Form */}
                  <div className="lg:w-[400px] shrink-0 bg-surface-container-low p-4 rounded border border-border-subtle flex flex-col justify-between gap-3">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-on-surface">
                          廠商異議或補充說明
                        </span>
                        <span
                          className={`text-[11px] font-semibold ${
                            ((editable ? replies[f.finding_id] : undefined) ?? f.vendor_reply).trim()
                              ? "text-primary"
                              : f.risk_level === "RED"
                              ? "text-tertiary"
                              : "text-secondary"
                          }`}
                        >
                          {((editable ? replies[f.finding_id] : undefined) ?? f.vendor_reply).trim()
                            ? "已填寫"
                            : "選填"}
                        </span>
                      </div>
                      <textarea
                        rows={4}
                        disabled={!editable}
                        value={(editable ? replies[f.finding_id] : undefined) ?? f.vendor_reply}
                        onChange={(e) =>
                          setReplies((prev) => ({
                            ...prev,
                            [f.finding_id]: e.target.value,
                          }))
                        }
                        placeholder="請填寫規範適用理由、異議及佐證頁碼"
                        className="w-full p-2.5 rounded bg-surface-container-lowest disabled:bg-surface-container text-on-surface text-xs border border-border-subtle focus:outline-none focus:border-primary resize-none"
                      />
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <span className="font-mono text-[11px] text-secondary">
                        {savedToastId === f.finding_id
                          ? "已暫存說明"
                          : displayVersion.is_locked
                          ? "已鎖定唯讀"
                          : "草稿"}
                      </span>
                      {editable && (
                        <button
                          type="button"
                          onClick={() => handleSaveReply(f.finding_id, true)}
                          className={`px-3.5 py-1.5 rounded text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                            savedToastId === f.finding_id
                              ? "bg-primary text-on-primary"
                              : "bg-secondary hover:bg-on-surface text-on-secondary"
                          }`}
                        >
                          {savedToastId === f.finding_id ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>已暫存說明</span>
                            </>
                          ) : (
                            <>
                              <Save className="w-3.5 h-3.5" />
                              <span>暫存此項說明</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {relatedDiffs.length > 0 && (
            <div className="bg-surface-container-low rounded-lg border border-border-subtle p-4 space-y-2">
              <h4 className="font-serif text-sm font-semibold text-on-surface">
                {displayVersion.is_locked ? "版本差異比對" : "草稿改善比對"}（{relatedDiffs.length} 項）
              </h4>
              {relatedDiffs.some((row) => row.fix_status === "FIXED") && relatedDiffs.some((row) => row.fix_status === "UNFIXED") &&
                <p className="text-sm">部分改善，請檢查各項對照結果。</p>}
              <div className="grid md:grid-cols-2 gap-2.5">
                {relatedDiffs.map((d) => (
                  <div
                    key={d.diff_id}
                    className="p-3 rounded bg-surface-container-lowest border border-border-subtle text-xs space-y-1"
                  >
                    <span className="font-mono font-bold text-primary">
                      {DIFF_STATUS_LABEL[d.fix_status]}
                    </span>
                    <p className="text-on-surface-variant">{d.diff_summary}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}



