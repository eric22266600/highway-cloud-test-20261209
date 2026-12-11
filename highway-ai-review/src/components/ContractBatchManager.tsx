"use client";

import { useState } from "react";
import { postDocument } from "@/lib/workshop-upload-client";
import { maxUploadBytes, maxUploadMiB } from "@/lib/workshop-upload-protocol";
import ContractManager, { type QueueState } from "./ContractManager";
import type { ContractClause, Project } from "@/lib/types";

interface Entry {
  id: string;
  file: File;
  state: QueueState;
  detail?: string;
}

const fileLimit = 6;
const byteLimit = maxUploadBytes;

export default function ContractBatchManager({ projects, clauses, onRefresh, publicWorkshop = false, chunkedUpload = false }: {
  publicWorkshop?: boolean;
  chunkedUpload?: boolean;
  projects: Project[];
  clauses: ContractClause[];
  onRefresh: () => Promise<void>;
}) {
  const useChunked = chunkedUpload || publicWorkshop;
  const [entries, setEntries] = useState<Entry[]>([]);
  const [selected, setSelected] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [authorized, setAuthorized] = useState(false);
  const [busy, setBusy] = useState(false);

  function addFiles(files: FileList | null) {
    if (!files?.length || busy) return;
    const messages: string[] = [];
    const pending = [...entries];
    for (const file of Array.from(files)) {
      if (!/\.pdf$/i.test(file.name) || file.size === 0 || file.size > byteLimit) {
        messages.push(file.name + ` 未加入。請選擇 ${maxUploadMiB} MiB 內且非空的 PDF。`);
      } else if (pending.some(({ file: item }) => item.name === file.name && item.size === file.size && item.lastModified === file.lastModified)) {
        messages.push(file.name + " 已在佇列。");
      } else if (!publicWorkshop && pending.length >= fileLimit) {
        messages.push(file.name + " 未加入。每批最多 6 份，請先處理或移除已完成文件。");
      } else {
        pending.push({ id: crypto.randomUUID(), file, state: "待處理" });
      }
    }
    setEntries(pending);
    setErrors(messages);
    if (!selected && pending[0]) setSelected(pending[0].id);
  }

  function update(id: string, state: QueueState, detail?: string) {
    setEntries(items => items.map((entry) => entry.id === id ? { ...entry, state, detail } : entry));
  }

  async function inspectAll() {
    const project = projects[0];
    if (!project || !authorized || busy || entries.some((entry) => entry.state === "處理中")) return;
    setBusy(true);
    try {
      for (const entry of entries.filter(({ state }) => state === "待處理" || state === "處理失敗")) {
        update(entry.id, "處理中");
        try {
          const form = new FormData();
          form.set("file", entry.file);
          form.set("action", "inspect");
          form.set("project_id", project.project_id);
          form.set("online_authorized", "yes");
          const response = await postDocument("/api/contracts", form, useChunked,
            detail => update(entry.id, "處理中", detail), "正在核對文件索引…");
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || "文件檢查失敗");
          update(entry.id, "待擷取", data.pages + " 頁，" + data.text_pages + " 頁有文字層");
        } catch (error) {
          update(entry.id, "處理失敗", error instanceof Error ? error.message : "文件檢查失敗");
        }
      }
    } finally {
      setBusy(false);
    }
  }

  return <div className="space-y-4">
    <section className="space-y-3 rounded-lg border border-border-subtle bg-white p-4" aria-label="審查依據文件佇列"
      onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); addFiles(event.dataTransfer.files); }}>
      <h1 className="text-xl font-semibold">審查基準管理</h1>
      <label className="block rounded border border-dashed border-border-subtle p-3">
        選擇多份 PDF，或拖曳檔案至此
        <input className="mt-2 block max-w-full" type="file" accept="application/pdf,.pdf" multiple disabled={busy}
          onChange={(event) => { addFiles(event.currentTarget.files); event.currentTarget.value = ""; }} />
      </label>
      <p className="text-sm text-secondary">
        {useChunked ? `支援文字型 PDF 分段上傳至 Cloudflare R2（單檔上限 ${maxUploadMiB} MiB）。中斷後可重選原檔續傳。` : `每批最多 6 份，每份限 ${maxUploadMiB} MiB 和 120 頁的文字型 PDF。`}
        AI 擷取依文件分批執行，每案最多 40 條可供廠商 AI 預審。
      </p>
      {errors.length > 0 && <ul role="alert" className="text-sm text-red-800">{errors.map((error, index) => <li key={index}>{error}</li>)}</ul>}
      {entries.length > 0 && <>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-sm"><input type="checkbox" checked={authorized} onChange={(event) => setAuthorized(event.target.checked)} /> 確認這批文件已獲授權上傳</label>
          <button type="button" className="review-control" disabled={!authorized || busy ||
            entries.some((entry) => entry.state === "處理中") || !entries.some((entry) => entry.state === "待處理" || entry.state === "處理失敗")}
            onClick={() => void inspectAll()}>檢查佇列文件</button>
        </div>
        <ul className="divide-y divide-border-subtle rounded border border-border-subtle">
          {entries.map((entry) => <li key={entry.id} className="flex flex-wrap items-center gap-2 p-2">
            <button type="button" className="review-control" aria-pressed={entry.id === selected} onClick={() => setSelected(entry.id)}>
              {entry.file.name}
            </button>
            <span className="text-sm" role="status">{entry.state}{entry.detail && " · " + entry.detail}</span>
            {entry.state !== "處理中" && !busy && <button type="button" className="ml-auto review-control"
              aria-label={"從佇列移除 " + entry.file.name} onClick={() => {
                setEntries(items => items.filter((item) => item.id !== entry.id));
                if (selected === entry.id) setSelected(entries.find((item) => item.id !== entry.id)?.id ?? "");
              }}>{entry.state === "已匯入" ? "收起" : "移除佇列"}</button>}
          </li>)}
        </ul>
      </>}
    </section>
    {entries.map((entry) => <div key={entry.id} hidden={entry.id !== selected || busy}>
      <ContractManager localMvp onlineTest publicWorkshop={publicWorkshop} chunkedUpload={useChunked} projects={projects} clauses={clauses} onRefresh={onRefresh}
        queued={{ file: entry.file, confirmed: entry.state === "已匯入",
          onState: (state, detail) => update(entry.id, state, detail) }} />
    </div>)}
    <ContractManager onlineTest catalogOnly projects={projects} clauses={clauses} onRefresh={onRefresh} />
  </div>;
}
