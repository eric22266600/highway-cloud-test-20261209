import { publicWorkshop } from "./demo-auth";
import { HttpError } from "./http";
import { onlineTestEnabled } from "./online-test";
import { normalizeEvidenceText, type IndexedPage } from "./pdf-index";
import { r2Bucket, servePdfFromR2 } from "./r2-storage";
import { d1, requireWorkshop, type NewFile } from "./storage";
import { workshopPartBytes } from "./workshop-upload-protocol";

export interface WorkshopUpload {
  id: string;
  name: string;
  bytes: number;
  sha: string;
  pages: number;
  ready: number;
  r2_key?: string | null;
  r2_upload_id?: string | null;
}

export function chunkedUploadEnabled() {
  if (publicWorkshop()) return true;
  return process.env.DEMO_STORAGE === "d1" && (Boolean(r2Bucket()) || onlineTestEnabled());
}

export function workshopUploads() {
  if (!chunkedUploadEnabled()) throw new HttpError(404, "此環境未啟用分段上傳");
  const db = d1();
  if (!db) throw new Error("Chunked upload requires D1");
  return { db, owner: publicWorkshop() ? requireWorkshop() : "site", bucket: r2Bucket() };
}

export async function workshopUpload(id: string, project: string, role: string) {
  const { db, owner } = workshopUploads();
  let upload: WorkshopUpload | null = null;
  try {
    upload = await db.prepare(
      "SELECT id, name, bytes, sha, pages, ready, r2_key, r2_upload_id FROM workshop_uploads WHERE owner = ? AND id = ? AND project = ? AND role = ?"
    ).bind(owner, id, project, role).first<WorkshopUpload>();
  } catch {
    upload = await db.prepare(
      "SELECT id, name, bytes, sha, pages, ready FROM workshop_uploads WHERE owner = ? AND id = ? AND project = ? AND role = ?"
    ).bind(owner, id, project, role).first<WorkshopUpload>();
  }
  if (!upload) throw new HttpError(404, "找不到此標案的上傳檔案");
  return upload;
}

export async function workshopIndex(upload: WorkshopUpload) {
  const { db, owner } = workshopUploads();
  if (!upload.ready) throw new HttpError(409, "請完成 PDF 上傳及逐頁索引");
  const index: IndexedPage[] = [];
  for (let offset = 0; offset < upload.pages; offset += 100) {
    const { results } = await db.prepare(
      "SELECT page, lines FROM workshop_upload_pages WHERE owner = ? AND upload_id = ? AND page > ? ORDER BY page LIMIT 100"
    ).bind(owner, upload.id, offset).all<{ page: number; lines: string }>();
    for (const item of results) {
      const lines: string[] = JSON.parse(item.lines);
      index.push({
        page: item.page,
        anchor: "P" + String(item.page).padStart(3, "0"),
        lines,
        text: normalizeEvidenceText(lines.join(" ")),
      });
    }
  }
  if (index.length !== upload.pages) throw new Error("Workshop page index is incomplete");
  return index;
}

export function workshopFile(
  id: string,
  document: { upload: WorkshopUpload; bytes?: never } | { upload?: never; bytes: Buffer }
): NewFile {
  return document.upload ? { id, uploadId: document.upload.id } : { id, bytes: document.bytes };
}

export async function serveWorkshopUpload(req: Request, fileId: string) {
  if (!chunkedUploadEnabled()) return null;
  const { db, owner, bucket } = workshopUploads();
  let upload: Pick<WorkshopUpload, "id" | "bytes" | "r2_key"> | null = null;
  try {
    upload = await db.prepare(
      "SELECT u.id, u.bytes, u.r2_key FROM workshop_files f JOIN workshop_uploads u ON u.owner = f.owner AND f.digest = 'upload:' || u.id " +
      "WHERE f.owner = ? AND f.file_id = ? AND u.ready = 1"
    ).bind(owner, fileId).first<Pick<WorkshopUpload, "id" | "bytes" | "r2_key">>();
  } catch {
    try {
      upload = await db.prepare(
        "SELECT u.id, u.bytes FROM workshop_files f JOIN workshop_uploads u ON u.owner = f.owner AND f.digest = 'upload:' || u.id " +
        "WHERE f.owner = ? AND f.file_id = ? AND u.ready = 1"
      ).bind(owner, fileId).first<Pick<WorkshopUpload, "id" | "bytes">>();
    } catch {
      return null;
    }
  }
  if (!upload) return null;

  if (upload.r2_key && bucket) {
    return servePdfFromR2(req, bucket, upload.r2_key);
  }

  const headers = new Headers({
    "Content-Type": "application/pdf",
    "Content-Disposition": 'inline; filename="document.pdf"',
    "Cache-Control": "private, no-store",
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "frame-ancestors 'self'",
    "Cross-Origin-Resource-Policy": "same-origin",
  });
  const range = req.headers.get("range");
  let start = 0;
  let end = upload.bytes - 1;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match && (match[1] || match[2])) {
      start = match[1] ? +match[1] : Math.max(0, upload.bytes - +match[2]);
      if (match[1] && match[2]) end = Math.min(end, +match[2]);
    }
    if (!match || !(match[1] || match[2]) || !Number.isSafeInteger(start) || start > end) {
      headers.set("Content-Range", "bytes */" + upload.bytes);
      return new Response(null, { status: 416, headers });
    }
    headers.set("Content-Range", "bytes " + start + "-" + end + "/" + upload.bytes);
  }
  headers.set("Content-Length", String(end - start + 1));
  const lastPart = Math.floor(end / workshopPartBytes);
  let nextPart = Math.floor(start / workshopPartBytes);
  let fetched: { part: number; bytes: string }[] = [];
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (!fetched.length) {
        const result = await db.prepare(
          "SELECT part, bytes FROM workshop_upload_parts WHERE owner = ? AND upload_id = ? AND part BETWEEN ? AND ? ORDER BY part"
        ).bind(owner, upload.id, nextPart, Math.min(nextPart + 7, lastPart)).all<{ part: number; bytes: string }>();
        fetched = result.results;
      }
      const current = fetched.shift();
      if (!current || current.part !== nextPart) throw new Error("Workshop file chunk missing");
      const offset = nextPart * workshopPartBytes;
      const data = Buffer.from(current.bytes, "base64");
      controller.enqueue(data.subarray(Math.max(0, start - offset), Math.min(data.length, end - offset + 1)));
      if (nextPart++ === lastPart) controller.close();
    },
  }, { highWaterMark: 0 });
  return new Response(body, { status: range ? 206 : 200, headers });
}
