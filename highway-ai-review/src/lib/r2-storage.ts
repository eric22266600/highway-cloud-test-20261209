import { getCloudflareContext } from "@opennextjs/cloudflare";

export interface R2HTTPMetadataLike {
  contentType?: string;
  contentDisposition?: string;
  cacheControl?: string;
}

export interface R2UploadedPartLike {
  partNumber: number;
  etag: string;
}

export interface R2ObjectLike {
  key: string;
  size: number;
  etag: string;
  httpEtag?: string;
}

export interface R2ObjectBodyLike extends R2ObjectLike {
  body: ReadableStream<Uint8Array>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface R2MultipartUploadLike {
  key: string;
  uploadId: string;
  uploadPart(
    partNumber: number,
    value: ArrayBuffer | Uint8Array | ReadableStream<Uint8Array> | string | Blob
  ): Promise<R2UploadedPartLike>;
  abort(): Promise<void>;
  complete(uploadedParts: R2UploadedPartLike[]): Promise<R2ObjectLike>;
}

export interface R2BucketLike {
  head(key: string): Promise<R2ObjectLike | null>;
  get(
    key: string,
    options?: { range?: { offset?: number; length?: number; suffix?: number } }
  ): Promise<R2ObjectBodyLike | null>;
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | ReadableStream<Uint8Array> | string | Blob,
    options?: { httpMetadata?: R2HTTPMetadataLike; customMetadata?: Record<string, string> }
  ): Promise<R2ObjectLike | null>;
  delete(keys: string | string[]): Promise<void>;
  list(options?: { limit?: number; prefix?: string; cursor?: string }): Promise<{
    objects: R2ObjectLike[];
    truncated: boolean;
    cursor?: string;
  }>;
  createMultipartUpload(
    key: string,
    options?: { httpMetadata?: R2HTTPMetadataLike; customMetadata?: Record<string, string> }
  ): Promise<R2MultipartUploadLike>;
  resumeMultipartUpload(key: string, uploadId: string): R2MultipartUploadLike;
}

const pdfSecurityHeaders = {
  "Content-Type": "application/pdf",
  "Content-Disposition": 'inline; filename="document.pdf"',
  "Cache-Control": "private, no-store",
  "Accept-Ranges": "bytes",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "frame-ancestors 'self'",
  "Cross-Origin-Resource-Policy": "same-origin",
};

export function r2Bucket(): R2BucketLike | null {
  if (process.env.DEMO_STORAGE === "local") return null;
  try {
    const env = getCloudflareContext().env as unknown as { DOCUMENTS_BUCKET?: R2BucketLike };
    return env.DOCUMENTS_BUCKET ?? null;
  } catch {
    return null;
  }
}

export function validateR2Key(key: string): string {
  if (!key || key.length > 512 || key.startsWith("/") || key.includes("..") || !/^[a-zA-Z0-9._/-]+$/.test(key)) {
    throw new Error("Invalid R2 object key");
  }
  return key;
}

export function r2UploadKey(owner: string, uploadId: string): string {
  return validateR2Key(`uploads/${owner}/${uploadId}.pdf`);
}

export function r2FileKey(fileId: string): string {
  if (!/^pdf-[\da-f-]{36}$/.test(fileId)) throw new Error("Invalid PDF file id");
  return validateR2Key(`files/${fileId}.pdf`);
}

export async function putPdfToR2(
  bucket: R2BucketLike,
  key: string,
  bytes: Uint8Array,
  customMetadata?: Record<string, string>
) {
  const safeKey = validateR2Key(key);
  await bucket.put(safeKey, bytes, {
    httpMetadata: {
      contentType: "application/pdf",
      contentDisposition: 'inline; filename="document.pdf"',
      cacheControl: "private, no-store",
    },
    ...(customMetadata && { customMetadata }),
  });
}

export async function readPdfBufferFromR2(bucket: R2BucketLike, key: string): Promise<Buffer | null> {
  const obj = await bucket.get(validateR2Key(key));
  if (!obj) return null;
  return Buffer.from(await obj.arrayBuffer());
}

export async function deleteR2Prefix(bucket: R2BucketLike, prefix: string): Promise<void> {
  let cursor: string | undefined;
  do {
    const listed = await bucket.list({ prefix, cursor, limit: 1000 });
    if (listed.objects.length) {
      await bucket.delete(listed.objects.map((obj) => obj.key));
    }
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);
}

export async function servePdfFromR2(req: Request, bucket: R2BucketLike, key: string): Promise<Response | null> {
  const safeKey = validateR2Key(key);
  const head = await bucket.head(safeKey);
  if (!head) return null;

  const totalBytes = head.size;
  const headers = new Headers(pdfSecurityHeaders);
  if (head.httpEtag) headers.set("ETag", head.httpEtag);

  const range = req.headers.get("range");
  if (!range) {
    const obj = await bucket.get(safeKey);
    if (!obj) return null;
    headers.set("Content-Length", String(totalBytes));
    return new Response(obj.body, { status: 200, headers });
  }

  let start = 0;
  let end = totalBytes - 1;
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (match && (match[1] || match[2])) {
    start = match[1] ? Number(match[1]) : Math.max(0, totalBytes - Number(match[2]));
    if (match[1] && match[2]) end = Math.min(end, Number(match[2]));
  }
  if (!match || !(match[1] || match[2]) || !Number.isSafeInteger(start) || start < 0 || start > end || totalBytes === 0) {
    headers.set("Content-Range", `bytes */${totalBytes}`);
    return new Response(null, { status: 416, headers });
  }

  const length = end - start + 1;
  const obj = await bucket.get(safeKey, { range: { offset: start, length } });
  if (!obj) return null;
  headers.set("Content-Range", `bytes ${start}-${end}/${totalBytes}`);
  headers.set("Content-Length", String(length));
  return new Response(obj.body, { status: 206, headers });
}
