import { PDFArray, PDFDict, PDFDocument, PDFName, PDFObject, PDFStream } from "pdf-lib";
import { publicWorkshop } from "./demo-auth";
import { bodyObject, HttpError } from "./http";
import { onlinePageLimit, onlinePdfLimit, onlineTestEnabled } from "./online-test";
import { isWorkshopDigest, workshopFileDigest } from "./workshop-files";
import { maxUploadBytes } from "./workshop-upload-protocol";
import { chunkedUploadEnabled, workshopUpload, type WorkshopUpload } from "./workshop-uploads";

const maxFile = maxUploadBytes;
const forbidden = new Set(["JS", "JavaScript", "AA", "OpenAction", "Launch", "EmbeddedFiles", "EmbeddedFile",
  "XFA", "RichMedia", "SubmitForm", "GoToR", "GoToE", "URI", "ImportData", "Rendition", "Movie", "Sound"]);

export async function pdfPages(bytes: Buffer) {
  try {
    if (bytes.subarray(0, 5).toString() !== "%PDF-") {
      throw new HttpError(400, "檔案沒有標準 PDF 標頭。", { code: "PDF_HEADER" });
    }
    const doc = await PDFDocument.load(bytes, { throwOnInvalidObject: true, updateMetadata: false });
    const pages = doc.getPageCount();
    const limit = onlineTestEnabled() ? onlinePageLimit : 200;
    if (!pages || pages > limit) {
      throw new HttpError(400, "PDF 實體頁數為 " + pages + "，允許範圍為 1 至 " + limit + " 頁。", { code: "PDF_PAGE_LIMIT" });
    }
    const pending: PDFObject[] = doc.context.enumerateIndirectObjects().map(([, object]) => object);
    const seen = new Set<PDFObject>();
    while (pending.length) {
      const current = pending.pop()!;
      if (seen.has(current)) continue;
      seen.add(current);
      if (seen.size > 100_000) throw new HttpError(422, "PDF 內部結構超出安全掃描上限。", { code: "PDF_OBJECT_LIMIT" });
      if (current instanceof PDFName && forbidden.has(current.decodeText())) {
        const entry = current.decodeText();
        throw new HttpError(400, "PDF 含受限的內容標記 /" + entry + "。", { code: "PDF_ACTIVE_CONTENT", entry });
      }
      if (current instanceof PDFStream) pending.push(current.dict);
      if (current instanceof PDFArray) pending.push(...current.asArray());
      if (current instanceof PDFDict) {
        for (const [key, value] of current.entries()) pending.push(key, value);
      }
    }
    return pages;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    const name = error instanceof Error ? error.constructor.name : "Unknown";
    if (name === "EncryptedPDFError") throw new HttpError(400, "此 PDF 已加密，系統無法讀取原文。", { code: "PDF_ENCRYPTED" });
    console.warn("pdf-structure-rejected", name);
    throw new HttpError(400, "PDF 結構解析失敗。請回報問題代碼 PDF_STRUCTURE，表單內容已保留。", { code: "PDF_STRUCTURE" });
  }
}

export async function readPdfUpload(form: FormData) {
  const file = form.get("file");
  if (!(file instanceof File) || file.type !== "application/pdf" || !/\.pdf$/i.test(file.name) || !file.size) {
    throw new HttpError(400, "請選擇有效的 PDF 檔案");
  }
  const limit = onlineTestEnabled() ? onlinePdfLimit : maxFile;
  if (file.size > limit) throw new HttpError(413, "PDF 上限為 " + (limit / (1024 * 1024)) + " MiB。", { code: "PDF_BYTES" });
  const bytes = Buffer.from(await file.arrayBuffer());
  if (publicWorkshop() && !isWorkshopDigest(workshopFileDigest(bytes))) {
    throw new HttpError(422, "公開展示僅接受展示文件包內的核准 PDF。請選擇原始檔案。", { code: "WORKSHOP_PDF_SCOPE" });
  }
  return { file, bytes, pages: await pdfPages(bytes) };
}

type ProjectPdf = { file: { name: string }; pages: number; size: number } &
  ({ upload: WorkshopUpload; sha: string; bytes?: never } | { upload?: never; sha?: never; bytes: Buffer });

export async function readProjectPdf(form: FormData, project: string, role: string): Promise<ProjectPdf> {
  const uploadId = form.get("upload_id");
  if (chunkedUploadEnabled() && typeof uploadId === "string") {
    const upload = await workshopUpload(uploadId, project, role);
    if (!upload.ready) throw new HttpError(409, "PDF 上傳或索引尚未完成，可重新選取原檔續傳。");
    return { upload, file: { name: upload.name }, pages: upload.pages, size: upload.bytes, sha: upload.sha };
  }
  const legacy = await readPdfUpload(form);
  return { ...legacy, size: legacy.bytes.length };
}

export async function uploadForm(req: Request) {
  if (chunkedUploadEnabled() && req.headers.get("content-type")?.startsWith("application/json")) {
    const fields = await bodyObject(req);
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) {
      if (typeof value !== "string") throw new HttpError(400, "上傳欄位格式不正確");
      form.set(key, value);
    }
    if (!form.get("upload_id")) throw new HttpError(400, "缺少 PDF 分段上傳識別碼");
    return form;
  }

  const limit = onlineTestEnabled() ? onlinePdfLimit + 256 * 1024 : maxFile + 256 * 1024;
  const tooLarge = () => new HttpError(413, "上傳資料超過容量上限");
  if (Number(req.headers.get("content-length")) > limit) throw tooLarge();
  if (!req.body || !req.headers.get("content-type")?.startsWith("multipart/form-data;")) {
    throw new HttpError(400, "請使用檔案上傳表單");
  }
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel().catch(() => {});
        throw tooLarge();
      }
      chunks.push(value);
    }
    return await new Response(Buffer.concat(chunks, total), {
      headers: { "Content-Type": req.headers.get("content-type")! },
    }).formData();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "請使用檔案上傳表單");
  } finally {
    reader.releaseLock();
  }
}
