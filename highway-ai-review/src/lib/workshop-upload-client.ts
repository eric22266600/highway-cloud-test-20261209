import { normalizeEvidenceText } from "./pdf-index";
import { maxUploadBytes, maxUploadMiB, workshopIndexBatchBytes, workshopPartBytes } from "./workshop-upload-protocol";

type IndexPage = { page: number; lines: string[] };
type Progress = (message: string) => void;

const fileDigests = new WeakMap<File, Promise<string>>();
const completed = new WeakMap<File, Map<string, string>>();

async function digest(file: File) {
  let current = fileDigests.get(file);
  if (!current) {
    current = file.arrayBuffer().then(bytes => crypto.subtle.digest("SHA-256", bytes)).then(hash =>
      Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join(""));
    fileDigests.set(file, current);
    void current.catch(() => fileDigests.delete(file));
  }
  return current;
}

async function uploadRequest<T>(body: Record<string, unknown> | Blob, suffix = ""): Promise<T> {
  const part = body instanceof Blob;
  let response: Response | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      response = await fetch("/api/workshop-uploads" + suffix, {
        method: part ? "PUT" : "POST",
        headers: part ? { "Content-Type": "application/octet-stream" } : { "Content-Type": "application/json" },
        body: part ? body : JSON.stringify(body),
      });
      if (![502, 503, 504].includes(response.status)) break;
    } catch (error) {
      if (attempt === 2) throw new Error("連線中斷。可重新選取同一份 PDF 並續傳。", { cause: error });
    }
    if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 350 * 2 ** attempt));
  }
  const result = await response?.json().catch(() => null);
  if (!response?.ok) throw new Error(result?.error ?? "分段處理未完成。可重新選取同一份 PDF 並續傳。");
  return result as T;
}

async function stage(file: File, project_id: string, report: Progress) {
  if (!/\.pdf$/i.test(file.name) || !file.size) throw new Error("請選擇非空的 PDF 檔案。");
  if (file.size > maxUploadBytes) throw new Error("PDF 上限為 " + maxUploadMiB + " MiB。");
  const existing = completed.get(file)?.get(project_id);
  if (existing) return existing;

  report("正在開啟 PDF 並核對檔案…");
  const readerModule = new URL("/workshop-pdf/pdfjs.mjs", window.location.href).href;
  const pdfjs: typeof import("unpdf/pdfjs") = await import(/* webpackIgnore: true */ readerModule);
  let failRange: (error: unknown) => void = () => {};
  const rangeFailed = new Promise<never>((_resolve, reject) => { failRange = reject; });
  void rangeFailed.catch(() => {});
  const head = new Uint8Array(await file.slice(0, 65_536).arrayBuffer());
  if (new TextDecoder().decode(head.subarray(0, 5)) !== "%PDF-") throw new Error("檔案沒有標準 PDF 標頭。");
  class LocalFileRange extends pdfjs.PDFDataRangeTransport {
    requestDataRange(begin: number, end: number) {
      void file.slice(begin, end).arrayBuffer().then(bytes => this.onDataRange(begin, new Uint8Array(bytes))).catch(failRange);
    }
  }
  const document = pdfjs.getDocument({
    range: new LocalFileRange(file.size, head, true),
    disableStream: true,
    disableAutoFetch: true,
    useWorkerFetch: false,
    useSystemFonts: false,
    disableFontFace: true,
    stopAtErrors: true,
    enableXfa: false,
  });
  try {
    const pdf = await Promise.race([document.promise, rangeFailed]).catch((error: unknown) => {
      if (error instanceof Error && error.name === "PasswordException") throw new Error("PDF 已加密，無法建立頁面索引。");
      throw new Error("無法讀取 PDF 結構。請確認能在瀏覽器開啟原檔。", { cause: error });
    });
    const [actions, attachments, initialAction, sha] = await Promise.race([
      Promise.all([pdf.getJSActions(), pdf.getAttachments(), pdf.getOpenAction(), digest(file)]), rangeFailed,
    ]);
    if ((actions && (actions instanceof Map ? actions.size : Object.keys(actions).length)) ||
        (attachments && (attachments instanceof Map ? attachments.size : Object.keys(attachments).length)) ||
        (initialAction && "action" in initialAction && Boolean((initialAction as { action?: unknown }).action)) || pdf.isPureXfa) {
      throw new Error("PDF 含程式動作、內嵌附件或 XFA 表單，系統不處理。");
    }
    const uploaded = await uploadRequest<{ id: string; ready?: boolean; parts?: number[]; indexed?: number[]; partBytes?: number }>(
      { action: "begin", project_id, name: file.name, bytes: file.size, pages: pdf.numPages, sha });
    const id = uploaded.id;
    if (!uploaded.ready) {
      const partBytes = uploaded.partBytes ?? workshopPartBytes;
      const count = Math.ceil(file.size / partBytes);
      const available = new Set(uploaded.parts);
      let saved = available.size;
      for (let start = 0; start < count; start += 4) {
        const work = [];
        for (let part = start; part < Math.min(count, start + 4); part++) {
          if (available.has(part)) continue;
          const query = new URLSearchParams({ project: project_id, id, part: String(part) });
          work.push(uploadRequest(file.slice(part * partBytes, (part + 1) * partBytes), "?" + query));
        }
        if (work.length) await Promise.all(work);
        saved += work.length;
        report("上傳原始 PDF · " + saved + "／" + count + " 段");
      }
      const indexed = new Set(uploaded.indexed);
      let pending: IndexPage[] = [];
      let pendingSize = 2;
      async function flush() {
        if (!pending.length) return;
        await uploadRequest({ action: "index", project_id, id, items: pending });
        pending = [];
        pendingSize = 2;
      }
      const encoder = new TextEncoder();
      for (let n = 1; n <= pdf.numPages; n++) {
        if (indexed.has(n)) continue;
        const page = await Promise.race([pdf.getPage(n), rangeFailed]);
        try {
          const extracted = await Promise.race([page.getTextContent(), rangeFailed]);
          const lines = extracted.items.flatMap(item => "str" in item ? [item.str + (item.hasEOL ? "\n" : "")] : [])
            .join("").split("\n").map(normalizeEvidenceText).filter(Boolean);
          if (lines.some(line => line.includes("\uFFFD"))) throw new Error("第 " + n + " 頁含無法辨識的文字。");
          const row = { page: n, lines };
          const size = encoder.encode(JSON.stringify(row)).length + 1;
          if (size + 2 > workshopIndexBatchBytes) throw new Error("第 " + n + " 頁文字量超過單頁索引處理容量。");
          if (pending.length === 16 || pendingSize + size > workshopIndexBatchBytes) await flush();
          pending.push(row);
          pendingSize += size;
        } finally { page.cleanup(); }
        report("建立實體頁碼索引 · " + n + "／" + pdf.numPages + " 頁");
      }
      await flush();
      await uploadRequest({ action: "finish", project_id, id });
    }
    const byProject = completed.get(file) ?? new Map<string, string>();
    byProject.set(project_id, id);
    completed.set(file, byProject);
    return id;
  } finally { await document.destroy(); }
}

export async function postDocument(
  path: string, form: FormData, useChunkedUpload: boolean, report: Progress, nextMessage: string,
) {
  if (!useChunkedUpload) return fetch(path, { method: "POST", body: form });
  const file = form.get("file");
  if (!(file instanceof File)) throw new Error("請選擇 PDF 檔案。");
  const authorized = form.get("online_authorized") === "yes" ||
    form.get("local_authorized") === "yes" ||
    form.get("test_data") === "yes";
  if (!authorized) throw new Error("請確認文件已獲授權上傳。");
  const project = String(form.get("project_id") ?? "");
  const upload_id = await stage(file, project, report);
  const fields = Object.fromEntries(Array.from(form.entries()).filter(([key]) => key !== "file"));
  report(nextMessage);
  return fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...fields, upload_id }),
  });
}
