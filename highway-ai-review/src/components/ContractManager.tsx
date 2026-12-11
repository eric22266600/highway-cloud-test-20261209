"use client";

import React, { useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  FileText,
  Loader2,
  UploadCloud,
  X,
} from "lucide-react";
import { ContractClause, Project } from "@/lib/types";

import { postDocument } from "@/lib/workshop-upload-client";

export const documentTypeLabels = {
  contract: "工程契約", specification: "施工技術規範", manual: "養護手冊",
  scope: "工作說明書", sop: "SOP", other: "其他行政規定",
};
export type QueueState = "待處理" | "處理中" | "待擷取" | "待人工確認" | "已匯入" | "處理失敗";

interface ContractManagerProps {
  localMvp?: boolean;
  onlineTest?: boolean;
  publicWorkshop?: boolean;
  chunkedUpload?: boolean;
  projects: Project[];
  clauses: ContractClause[];
  onRefresh: () => Promise<void>;
  catalogOnly?: boolean;
  queued?: { file: File; confirmed: boolean; onState: (state: QueueState, detail?: string) => void };
}

export default function ContractManager({
  localMvp = false,
  onlineTest = false,
  publicWorkshop = false,
  chunkedUpload = false,
  projects,
  clauses,
  onRefresh,
  catalogOnly = false,
  queued,
}: ContractManagerProps) {
  const [selectedProjectId, setSelectedProjectId] = useState(
    projects[0]?.project_id || ""
  );
  const [docName, setDocName] = useState("");
  const [file, setFile] = useState<File | null>(queued?.file ?? null);
  const [documentType, setDocumentType] = useState<keyof typeof documentTypeLabels>("specification");
  const [documentRevision, setDocumentRevision] = useState("");
  const [audience, setAudience] = useState<"" | "vendor" | "agency">(queued ? "" : "vendor");
  const [uploading, setUploading] = useState(false);
  const [testData, setTestData] = useState(false);
  const [aiConsent, setAiConsent] = useState(false);
  const [allowReference, setAllowReference] = useState(false);
  type Candidate = Pick<ContractClause, "clause_number" | "content_text" | "page_number" | "page_end" | "application_conditions"> & { selected?: boolean };
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [message, setMessage] = useState<{ kind: "error" | "success" | "info"; text: string }>();
  const [fileInfo, setFileInfo] = useState<{ pages: number; text_pages: number }>();
  const [cursor, setCursor] = useState<number | null>(0);
  const [needsPageCheck, setNeedsPageCheck] = useState(false);
  const [rechecked, setRechecked] = useState(false);
  const [previewPdf, setPreviewPdf] = useState<{
    fileId: string;
    page: number;
  } | null>(null);

  const visibleClauses = clauses.filter(
    (c) => !selectedProjectId || c.project_id === selectedProjectId
  );

  const handleUpload = async (e: React.FormEvent, action: "preview" | "confirm" | "inspect") => {
    e.preventDefault();
    if (!file || !selectedProjectId) return;

    setUploading(true);
    queued?.onState("處理中");
    setMessage({ kind: "info", text: action === "preview" ? "正在讀取 PDF 並擷取這批條文…" : "正在核對 PDF 原文與實體頁碼…" });
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("action", action);
      fd.append(onlineTest ? "online_authorized" : localMvp ? "local_authorized" : "test_data", testData ? "yes" : "no");
      fd.append("ai_consent", aiConsent ? "yes" : "no");
      fd.append("allow_ai_reference", allowReference && audience !== "agency" ? "yes" : "no");
      if (queued && action !== "inspect") {
        fd.append("document_type", documentType);
        fd.append("document_revision", documentRevision.trim());
        fd.append("reference_audience", audience);
      }
      if (action === "confirm") fd.append("clauses", JSON.stringify(candidates.filter(row => row.selected !== false)));
      if (action === "preview" && onlineTest) fd.append("cursor", String(cursor ?? 0));
      fd.append("project_id", selectedProjectId);
      fd.append("doc_name", docName || file.name.replace(/\.pdf$/i, ""));

      const res = await postDocument("/api/contracts", fd, chunkedUpload || publicWorkshop,
        text => { setMessage({ kind: "info", text }); queued?.onState("處理中", text); },
        action === "preview" ? "Workers AI 正在擷取本批條文…" : "正在核對 PDF 原文與實體頁碼…");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "匯入失敗");

      if (action === "preview") {
        if (onlineTest) {
          setCandidates(rows => [...rows, ...data.candidates.map((row: Candidate) => ({ ...row, selected: false }))]);
          setCursor(data.next);
          queued?.onState("待人工確認", "已檢視 " + data.scanned + "／" + data.total + " 段，" +
            data.omitted + " 段需人工檢閱" + (data.next !== null ? "，仍有後續批次" : ""));
          setMessage({ kind: "info", text: "已檢視 " + data.scanned + "／" + data.total + " 個候選段落。此次找到 " +
            data.candidates.length + " 筆，另有 " + data.omitted + " 段過長或邊界待人工確認。請核對完整條件與例外後選取。" });
        } else {
          setCandidates(data.candidates);
          setMessage({ kind: "info", text: "已取得候選條文。請逐筆核對原文及實體頁碼。" });
        }
        return;
      }
      if (action === "inspect") {
        setFileInfo(data);
        queued?.onState("待擷取", data.pages + " 頁，" + data.text_pages + " 頁有文字層");
        setMessage({ kind: "info", text: "PDF 檢查完成。原檔會在匯入時保存。" });
        return;
      }
      setMessage({ kind: "success", text: "已保存原始 PDF 與 " + data.addedClauses.length + " 筆人工確認的條文。" });
      if (queued) {
        queued.onState("已匯入", "已確認 " + data.addedClauses.length + " 條");
        await onRefresh();
        return;
      }
      setFileInfo(undefined);
      setNeedsPageCheck(false);
      setRechecked(false);
      setCursor(0);
      setCandidates([]);
      setTestData(false);
      setAiConsent(false);
      setAllowReference(false);
      setDocName("");
      setFile(null);
      await onRefresh();
    } catch (err) {
      const detail = err instanceof Error ? err.message : "發生錯誤";
      queued?.onState("處理失敗", detail);
      setMessage({ kind: "error", text: detail });
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-6">
      {localMvp && !onlineTest && <details className="rounded border border-border-subtle p-4">
        <summary>新增測試標案</summary>
        <form className="mt-2 grid gap-2" onSubmit={async (event) => {
          event.preventDefault();
          const payload = Object.fromEntries(new FormData(event.currentTarget));
          try {
            const response = await fetch("/api/local-projects", { method: "POST",
              headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error);
            await onRefresh();
            setSelectedProjectId(result.project.project_id);
            setMessage({ kind: "success", text: "測試標案已建立。切換廠商身分時使用該標案的識別帳號。" });
          } catch (error) { setMessage({ kind: "error", text: error instanceof Error ? error.message : "建檔失敗" }); }
        }}>
          <label>標案名稱 <input name="project_name" required className="border px-2" /></label>
          <label>廠商名稱 <input name="vendor_name" required className="border px-2" /></label>
          <label>廠商識別帳號 <input name="vendor_email" type="email" required className="border px-2" /></label>
          <button className="underline" type="submit">建立測試標案</button>
        </form>
      </details>}
      {!catalogOnly && !queued?.confirmed && <div className="bg-surface-container-lowest rounded-lg border border-border-subtle p-6 shadow-xs">
        <h2 className="font-serif text-lg font-semibold text-on-surface flex items-center gap-2">
          <UploadCloud className="w-5 h-5 text-primary" />
          {queued ? "處理審查依據" : "上傳契約或規範"}
        </h2>
        <p className="text-xs text-secondary mt-1">對照 PDF 原文確認條文及頁碼，再匯入審查基準。{onlineTest ? "可由 Workers AI 擷取候選，或手動輸入。跨頁時請填起訖實體頁。" : localMvp ? "請人工輸入並核對條文原文。" : "可手動輸入或由 AI 擷取候選。"}</p>

        <form
          onSubmit={(e) => void handleUpload(e, "preview")}
          className="mt-4 grid md:grid-cols-4 gap-4 items-end"
        >
          {!queued && <div>
            <label className="block text-xs font-semibold text-on-surface-variant mb-1">
              所屬標案
            </label>
            <select
              value={selectedProjectId}
              onChange={(e) => { setSelectedProjectId(e.target.value); setMessage(undefined); }}
              className="w-full px-3 py-2 rounded border border-border-subtle text-xs bg-surface-container-low focus:outline-none focus:border-primary"
            >
              {projects.map((p) => (
                <option key={p.project_id} value={p.project_id}>
                  {p.project_name}{p.procurement_number ? " · " + p.procurement_number : ""}
                </option>
              ))}
            </select>
          </div>}

          <div>
            <label className="block text-xs font-semibold text-on-surface-variant mb-1">
              規範文件名稱
            </label>
            <input
              type="text"
              value={docName}
              onChange={(e) => setDocName(e.target.value)}
              placeholder="例：施工技術規範第03310章"
              className="w-full px-3 py-2 rounded border border-border-subtle text-xs bg-surface-container-low focus:outline-none focus:border-primary"
            />
          </div>

          {!queued && <div>
            <label className="block text-xs font-semibold text-on-surface-variant mb-1">
              選擇契約/規範 PDF
            </label>
            <input
              type="file"
              accept="application/pdf"
              disabled={uploading}
              onChange={(e) => {
                setFile(e.target.files?.[0] || null);
                setMessage(undefined);
                setFileInfo(undefined);
                setCursor(0);
                setRechecked(false);
                setNeedsPageCheck(candidates.length > 0);
                setCandidates(rows => rows.map(row => ({ ...row, selected: false })));
                setTestData(false);
                setAiConsent(false);
              }}
              className="w-full text-xs text-secondary file:mr-3 file:py-1.5 file:px-3 file:rounded file:border file:border-border-subtle file:bg-surface-container file:text-primary file:font-semibold cursor-pointer"
            />
          </div>}

          {queued && <>
            <label className="grid gap-1 text-sm">文件類型
              <select className="review-control" value={documentType} onChange={(event) => setDocumentType(event.target.value as typeof documentType)}>
                {Object.entries(documentTypeLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-sm">文件版本
              <input className="review-control" placeholder="例如 112 年 9 月版" value={documentRevision}
                onChange={(event) => setDocumentRevision(event.target.value)} maxLength={100} />
            </label>
            <label className="grid gap-1 text-sm">適用對象
              <select className="review-control" value={audience} onChange={(event) => {
                const value = event.target.value;
                setAudience(value === "agency" || value === "vendor" ? value : "");
                if (value !== "vendor") setAllowReference(false);
              }}>
                <option value="">請選擇適用對象</option>
                <option value="vendor">廠商契約義務</option>
                <option value="agency">機關內部程序</option>
              </select>
            </label>
            {audience === "agency" && <p className="text-sm text-secondary md:col-span-4">
              此文件僅供機關查閱，會排除於廠商查閱與 AI 預審基準。
            </p>}
          </>}

          <button
            type="submit"
            disabled={(queued && (!documentRevision.trim() || !audience)) || (localMvp && !onlineTest) || !file || uploading || !testData || !aiConsent || (onlineTest && cursor === null)}
            className="px-4 py-2 rounded bg-primary hover:bg-primary-container disabled:opacity-50 text-on-primary text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {uploading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> AI 解析條文中...
              </>
            ) : (
              onlineTest ? (cursor === 0 ? "以 Workers AI 擷取條文" : cursor === null ? "本次候選已檢視完畢" : "繼續擷取下一批") : "以 AI 擷取條文"
            )}
          </button>
          <div className="md:col-span-4 flex flex-wrap gap-4 text-xs">
            <label><input type="checkbox" checked={testData} onChange={(e) => setTestData(e.target.checked)} /> {onlineTest ? (chunkedUpload || publicWorkshop) ? "確認文件已獲授權上傳至 Cloudflare R2（單檔 100 MiB 內，支援分段上傳）" : "確認文件已獲授權上傳至 Cloudflare 測試站（文字 PDF，100 MiB、120 頁內）" : localMvp ? "確認文件已獲授權於本機處理" : "確認這是獲准用於 Demo 的測試 PDF"}</label>
            {onlineTest && <label><input type="checkbox" checked={aiConsent} onChange={(e) => setAiConsent(e.target.checked)} /> 同意將候選原文片段交給 Workers AI 擷取</label>}
            {!localMvp && <label><input type="checkbox" checked={aiConsent} onChange={(e) => setAiConsent(e.target.checked)} /> 同意由 AI 解析已核准的合成條文</label>}
            <label><input type="checkbox" checked={allowReference} disabled={audience !== "vendor"} onChange={(e) => setAllowReference(e.target.checked)} /> {onlineTest ? "同意將所選條文原文交給 Cloudflare Workers AI 比對" : localMvp ? "允許已核對的條文供本機模型比對" : "同意已確認的測試條文供 AI 預審比對"}</label>
          </div>
          {file && <div className="md:col-span-4 space-y-3">
            <p className="text-sm">{file.name} · {(file.size / (1024 * 1024)).toFixed(2)} MiB
              {fileInfo && " · " + fileInfo.pages + " 實體頁，" + fileInfo.text_pages + " 頁有可讀文字層"}</p>
            {onlineTest && <button type="button" className="underline" disabled={!testData || uploading}
              onClick={(e) => void handleUpload(e, "inspect")}>檢查頁數與文字層</button>}
            {needsPageCheck && <label className="block"><input type="checkbox" checked={rechecked}
              onChange={(e) => setRechecked(e.target.checked)} /> 已以新 PDF 重新核對選取條文及實體頁碼，原草稿已保留。</label>}
            {queued && cursor !== null && cursor > 0 && <p role="status" className="text-sm text-secondary">
              還有未擷取批次。可繼續擷取，或明確確認僅匯入已核對選取的條文。
            </p>}
            {onlineTest && candidates.length > 0 && <div className="flex gap-3">
              <button type="button" onClick={() => setCandidates(rows => rows.map(row => ({ ...row, selected: true })))}>全選</button>
              <button type="button" onClick={() => setCandidates(rows => rows.map(row => ({ ...row, selected: false })))}>取消全選</button>
              <span>已選 {candidates.filter(row => row.selected !== false).length} 筆</span>
            </div>}
            {candidates.map((candidate, index) => (
              <fieldset key={index} className="flex flex-wrap gap-2 p-2 border border-border-subtle">
                {onlineTest && <label><input type="checkbox" checked={candidate.selected !== false} onChange={(e) =>
                  setCandidates(rows => rows.map((row, i) => i === index ? { ...row, selected: e.target.checked } : row))} /> 匯入此條</label>}
                <label>條文名稱或條號 <input aria-label="章節條號" className="border px-2" value={candidate.clause_number} onChange={(e) =>
                  setCandidates((rows) => rows.map((row, i) => i === index ? { ...row, clause_number: e.target.value } : row))} /></label>
                <label>起始實體頁 <input aria-label="原文頁碼" type="number" min={1} className="border px-2 w-20" value={candidate.page_number} onChange={(e) =>
                  setCandidates((rows) => rows.map((row, i) => i === index ? { ...row, page_number: Number(e.target.value) } : row))} /></label>
                {onlineTest && <label>結束實體頁 <input aria-label="結束實體頁" type="number" min={candidate.page_number}
                  placeholder="同頁可留空" className="border px-2 w-28" value={candidate.page_end ?? ""} onChange={(e) =>
                    setCandidates(rows => rows.map((row, i) => i === index ? { ...row, page_end: e.target.value ? Number(e.target.value) : undefined } : row))} /></label>}
                <label className="grow min-w-48">規範原文（含適用條件與例外）<textarea aria-label="條文原文" className="border p-2 grow min-w-48" value={candidate.content_text} onChange={(e) =>
                  setCandidates((rows) => rows.map((row, i) => i === index ? { ...row, content_text: e.target.value } : row))} /></label>
                {queued && <label className="grow min-w-48">人工確認的適用條件（選填）
                  <input className="review-control w-full" value={candidate.application_conditions ?? ""} maxLength={500}
                    onChange={(event) => setCandidates(rows => rows.map((row, i) =>
                      i === index ? { ...row, application_conditions: event.target.value } : row))} />
                </label>}
                <button type="button" onClick={() => setCandidates((rows) => rows.filter((_, i) => i !== index))}>移除此列</button>
              </fieldset>
            ))}
            <button type="button" className="underline mr-4" onClick={() =>
              setCandidates((rows) => [...rows, { clause_number: "", content_text: "", page_number: 1 }])}>手動新增條文</button>
            {!!candidates.length && <button type="button" className="underline" disabled={uploading || !testData || (queued && (!documentRevision.trim() || !audience)) || (needsPageCheck && !rechecked) || !candidates.some(row => row.selected !== false)}
              onClick={(e) => void handleUpload(e, "confirm")}>已人工核對，確認匯入</button>}
          </div>}
        </form>

        {message && (
          <div role={message.kind === "error" ? "alert" : "status"}
            className={"mt-4 p-3 rounded border text-sm " + (message.kind === "error"
              ? "bg-red-50 border-red-300 text-red-900" : "bg-primary-fixed/40 border-primary-fixed-dim text-on-primary-fixed")}>
            {message.kind === "success" && <CheckCircle2 className="inline w-4 h-4 mr-2" />}
            {message.text}
          </div>
        )}
      </div>}

      {!queued && <div className="grid lg:grid-cols-12 gap-6">
        <div
          className={`${
            previewPdf ? "lg:col-span-7" : "lg:col-span-12"
          } bg-surface-container-lowest rounded-lg border border-border-subtle overflow-hidden shadow-xs`}
        >
          <div className="px-5 py-3.5 border-b border-border-subtle bg-surface-container-low flex items-center justify-between">
            <span className="font-serif font-semibold text-sm text-on-surface flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-primary" />
              已匯入的審查基準（共 {visibleClauses.length} 條）
            </span>
          </div>
          <div className="divide-y divide-border-subtle max-h-[540px] overflow-y-auto">
            {visibleClauses.map((c) => (
              <div
                key={c.clause_id}
                className="p-4 hover:bg-surface-container-low/60 transition flex items-start justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-on-surface">
                      {c.doc_name} · {c.clause_number}
                    </span>
                    <span className="font-mono text-[11px] text-secondary">
                      P.{c.page_number}{c.page_end && "–" + c.page_end}
                    </span>
                  </div>
                  <p className="text-xs text-secondary">
                    {c.document_type && documentTypeLabels[c.document_type]} {c.document_revision}
                    {c.reference_audience && " · " + (c.reference_audience === "agency" ? "機關內部程序" : "廠商契約義務")}
                  </p>
                  <p className="text-sm text-on-surface-variant leading-relaxed">{c.content_text}</p>
                  {c.application_conditions && <p className="text-sm text-secondary">人工確認適用條件：{c.application_conditions}</p>}
                  <details className="text-xs text-secondary">
                    <summary className="cursor-pointer">詳細資訊</summary>
                    <p className="break-all">{c.clause_id}</p>
                  </details>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setPreviewPdf({
                      fileId: c.drive_file_id,
                      page: c.page_number,
                    })
                  }
                  className="shrink-0 px-3 py-1.5 rounded border border-border-subtle bg-surface-container-low hover:bg-surface-container text-on-surface text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-primary" /> 原文 P.{c.page_number}{c.page_end && "–" + c.page_end}
                </button>
              </div>
            ))}
          </div>
        </div>

        {previewPdf && (
          <div className="lg:col-span-5 bg-surface-container-lowest rounded-lg border border-border-subtle overflow-hidden shadow-xs flex flex-col">
            <div className="px-4 py-2.5 bg-inverse-surface text-inverse-on-surface text-xs font-semibold flex items-center justify-between">
              <span className="font-mono">
                契約 PDF 原文預覽（第 {previewPdf.page} 頁）
              </span>
              <button
                type="button"
                onClick={() => setPreviewPdf(null)}
                className="text-inverse-on-surface/70 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <iframe
              key={`${previewPdf.fileId}-${previewPdf.page}`}
              src={`/api/files/${previewPdf.fileId}#page=${previewPdf.page}`}
              className="w-full h-[520px] border-0 bg-white"
              title="Contract PDF Preview"
            />
          </div>
        )}
      </div>}
    </div>
  );
}


