import { authorize, bodyObject, endpoint, HttpError, isObject, json, projectFor, requiredText } from "@/lib/http";
import { normalizeEvidenceText } from "@/lib/pdf-index";
import { r2UploadKey } from "@/lib/r2-storage";
import { legacyD1PartBytes, maxUploadBytes, maxUploadMiB, workshopIndexBatchBytes, workshopPartBytes } from "@/lib/workshop-upload-protocol";
import { workshopUpload, workshopUploads } from "@/lib/workshop-uploads";

function positiveInteger(value: unknown, name: string) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) throw new HttpError(400, name + "格式不正確");
  return value;
}

function partSize(upload: { r2_key?: string | null }) {
  return upload.r2_key ? workshopPartBytes : legacyD1PartBytes;
}

export const POST = endpoint(async (req) => {
  const { db, owner, bucket } = workshopUploads();
  const { user, db: state } = await authorize(req);
  const body = await bodyObject(req);
  const project = requiredText(body.project_id, "標案");
  projectFor(state, user, project);

  if (body.action === "begin") {
    const name = requiredText(body.name, "檔名", 255);
    const sha = requiredText(body.sha, "文件雜湊", 64);
    if (!/\.pdf$/i.test(name) || !/^[a-f0-9]{64}$/.test(sha)) throw new HttpError(400, "PDF 檔案資訊不正確");
    const bytes = positiveInteger(body.bytes, "檔案大小");
    if (bytes > maxUploadBytes) {
      throw new HttpError(413, "PDF 上限為 " + maxUploadMiB + " MiB。", { code: "PDF_BYTES" });
    }
    const pages = positiveInteger(body.pages, "頁數");

    const existing = await db.prepare(
      "SELECT id, bytes, pages, ready FROM workshop_uploads WHERE owner = ? AND project = ? AND role = ? AND sha = ?"
    ).bind(owner, project, user.role, sha).first<{ id: string; bytes: number; pages: number; ready: number }>();

    if (!existing) {
      const uploadId = crypto.randomUUID();
      if (bucket) {
        const r2Key = r2UploadKey(owner, uploadId);
        let r2UploadId: string | null = null;
        if (bytes > workshopPartBytes) {
          const multipart = await bucket.createMultipartUpload(r2Key, {
            httpMetadata: {
              contentType: "application/pdf",
              contentDisposition: 'inline; filename="document.pdf"',
              cacheControl: "private, no-store",
            },
            customMetadata: { owner, uploadId, project, sha },
          });
          r2UploadId = multipart.uploadId;
        }
        await db.prepare(
          "INSERT OR IGNORE INTO workshop_uploads (owner, id, project, role, name, bytes, sha, pages, r2_key, r2_upload_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        ).bind(owner, uploadId, project, user.role, name, bytes, sha, pages, r2Key, r2UploadId).run();

        const inserted = await db.prepare(
          "SELECT id FROM workshop_uploads WHERE owner = ? AND project = ? AND role = ? AND sha = ?"
        ).bind(owner, project, user.role, sha).first<{ id: string }>();
        if (inserted && inserted.id !== uploadId && r2UploadId) {
          await bucket.resumeMultipartUpload(r2Key, r2UploadId).abort().catch(() => {});
        }
      } else {
        await db.prepare(
          "INSERT OR IGNORE INTO workshop_uploads (owner, id, project, role, name, bytes, sha, pages) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
        ).bind(owner, uploadId, project, user.role, name, bytes, sha, pages).run();
      }
    }

    const found = await db.prepare(
      "SELECT id, bytes, pages, ready FROM workshop_uploads WHERE owner = ? AND project = ? AND role = ? AND sha = ?"
    ).bind(owner, project, user.role, sha).first<{ id: string; bytes: number; pages: number; ready: number }>();
    if (!found || found.bytes !== bytes || found.pages !== pages) throw new HttpError(409, "檔案或頁數與先前上傳不一致");
    if (found.ready) return json({ id: found.id, ready: true });
    const [parts, indexed] = await Promise.all([
      db.prepare("SELECT part FROM workshop_upload_parts WHERE owner = ? AND upload_id = ?")
        .bind(owner, found.id).all<{ part: number }>(),
      db.prepare("SELECT page FROM workshop_upload_pages WHERE owner = ? AND upload_id = ?")
        .bind(owner, found.id).all<{ page: number }>(),
    ]);
    const record = await workshopUpload(found.id, project, user.role);
    return json({ id: found.id, partBytes: partSize(record), parts: parts.results.map(item => item.part), indexed: indexed.results.map(item => item.page) });
  }

  const upload = await workshopUpload(requiredText(body.id, "上傳識別碼"), project, user.role);
  if (body.action === "finish") {
    if (upload.ready) return json({ ready: true });
    const expectedParts = Math.ceil(upload.bytes / partSize(upload));
    // cost-ok: 受主鍵(owner, upload_id, part/page)索引限定；每次最多 20 段與數百頁 × 僅於上傳完成呼叫 1 次，遠低於 500 萬列
    let savedParts: { part: number; etag?: string | null }[];
    try {
      const res = await db.prepare(
        "SELECT part, etag FROM workshop_upload_parts WHERE owner = ? AND upload_id = ? ORDER BY part"
      ).bind(owner, upload.id).all<{ part: number; etag: string | null }>();
      savedParts = res.results;
    } catch {
      const res = await db.prepare(
        "SELECT part FROM workshop_upload_parts WHERE owner = ? AND upload_id = ? ORDER BY part"
      ).bind(owner, upload.id).all<{ part: number }>();
      savedParts = res.results;
    }
    const pages = await db.prepare(
      "SELECT COUNT(*) AS n, MAX(lines <> '[]') AS has_text FROM workshop_upload_pages WHERE owner = ? AND upload_id = ?"
    ).bind(owner, upload.id).first<{ n: number; has_text: number }>();
    if (savedParts.length !== expectedParts || savedParts.some((row, idx) => row.part !== idx) || pages?.n !== upload.pages) {
      throw new HttpError(409, "檔案或頁面索引不完整，可重新選取原檔續傳");
    }
    if (!pages.has_text) throw new HttpError(422, "PDF 找不到可讀的文字層");

    if (upload.r2_key) {
      if (!bucket) throw new HttpError(503, "原檔儲存服務暫時無法使用");
      const key = upload.r2_key;
      let object = await bucket.head(key);
      if (!object && upload.r2_upload_id) {
        if (savedParts.some((row) => !row.etag)) {
          throw new HttpError(409, "R2 分段資訊不完整，可重新選取原檔續傳");
        }
        try {
          object = await bucket.resumeMultipartUpload(key, upload.r2_upload_id).complete(
            savedParts.map((row) => ({ partNumber: row.part + 1, etag: row.etag! }))
          );
        } catch (error) {
          // A concurrent or interrupted finish may already have completed this unique key.
          object = await bucket.head(key);
          if (!object) throw error;
        }
      }
      if (object?.size !== upload.bytes) throw new HttpError(409, "R2 原檔大小無法核對");
    }

    await db.prepare("UPDATE workshop_uploads SET ready = 1 WHERE owner = ? AND id = ?").bind(owner, upload.id).run();
    return json({ ready: true });
  }

  if (body.action !== "index" || !Array.isArray(body.items) || !body.items.length || body.items.length > 16 ||
      Buffer.byteLength(JSON.stringify(body.items)) > workshopIndexBatchBytes) {
    throw new HttpError(400, "頁面索引批次無效");
  }
  if (upload.ready) return json({ ready: true });
  const seen = new Set<number>();
  const statements = body.items.map(item => {
    if (!isObject(item) || !Array.isArray(item.lines)) throw new HttpError(400, "頁面索引格式不正確");
    const page = positiveInteger(item.page, "頁碼");
    if (page > upload.pages || seen.has(page) || item.lines.some(line => typeof line !== "string" || line.includes("\uFFFD"))) {
      throw new HttpError(422, "頁碼或文字層內容無法核對");
    }
    seen.add(page);
    const lines = item.lines.map(normalizeEvidenceText).filter(Boolean);
    return db.prepare("INSERT OR IGNORE INTO workshop_upload_pages (owner, upload_id, page, lines) VALUES (?, ?, ?, ?)")
      .bind(owner, upload.id, page, JSON.stringify(lines));
  });
  await db.batch(statements);
  return json({ saved: statements.length });
});

export const PUT = endpoint(async (req) => {
  const { db, owner, bucket } = workshopUploads();
  const { user, db: state } = await authorize(req);
  const params = new URL(req.url).searchParams;
  const project = requiredText(params.get("project"), "標案");
  projectFor(state, user, project);
  const upload = await workshopUpload(requiredText(params.get("id"), "上傳識別碼"), project, user.role);
  if (upload.ready) return json({ ready: true });
  const partBytes = partSize(upload);
  if (upload.r2_key && !bucket) throw new HttpError(503, "原檔儲存服務暫時無法使用");
  const part = Number(params.get("part") ?? NaN);
  if (!Number.isSafeInteger(part) || part < 0 || part >= Math.ceil(upload.bytes / partBytes)) {
    throw new HttpError(400, "檔案分段編號不正確");
  }
  const expected = Math.min(partBytes, upload.bytes - part * partBytes);
  if (!req.body || Number(req.headers.get("content-length") ?? expected) !== expected) throw new HttpError(400, "分段容量不正確");
  const reader = req.body.getReader();
  const bytes = Buffer.alloc(expected);
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.length > expected) throw new HttpError(413, "分段容量不正確");
      bytes.set(value, length);
      length += value.length;
    }
  } finally {
    if (length !== expected) await reader.cancel().catch(() => {});
  }
  if (length !== expected || (part === 0 && bytes.subarray(0, 5).toString() !== "%PDF-")) {
    throw new HttpError(422, "分段不完整或 PDF 標頭無效");
  }

  if (bucket && upload.r2_key) {
    let etag: string;
    if (upload.r2_upload_id) {
      const uploadedPart = await bucket.resumeMultipartUpload(upload.r2_key, upload.r2_upload_id).uploadPart(part + 1, bytes);
      etag = uploadedPart.etag;
    } else {
      const obj = await bucket.put(upload.r2_key, bytes, {
        httpMetadata: {
          contentType: "application/pdf",
          contentDisposition: 'inline; filename="document.pdf"',
          cacheControl: "private, no-store",
        },
        customMetadata: { owner, uploadId: upload.id, sha: upload.sha },
      });
      if (!obj) throw new HttpError(503, "R2 未確認檔案已保存");
      etag = obj.etag;
    }
    await db.prepare(
      "INSERT INTO workshop_upload_parts (owner, upload_id, part, bytes, etag) VALUES (?, ?, ?, '', ?) " +
      "ON CONFLICT(owner, upload_id, part) DO UPDATE SET etag = excluded.etag"
    ).bind(owner, upload.id, part, etag).run();
    return json({ saved: true, storage: "r2" });
  }

  const encoded = bytes.toString("base64");
  await db.prepare("INSERT OR IGNORE INTO workshop_upload_parts (owner, upload_id, part, bytes) VALUES (?, ?, ?, ?)")
    .bind(owner, upload.id, part, encoded).run();
  return json({ saved: true });
});
