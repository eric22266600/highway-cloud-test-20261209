import { authorize, endpoint, HttpError } from "@/lib/http";
import { r2Bucket, r2FileKey, servePdfFromR2 } from "@/lib/r2-storage";
import { readPdfBuffer } from "@/lib/storage";
import { serveWorkshopUpload } from "@/lib/workshop-uploads";

export const GET = endpoint(async (req, ctx: { params: Promise<{ fileId: string }> }) => {
  const { user, db } = await authorize(req);
  const { fileId } = await ctx.params;
  const version = db.submission_versions.find((v) => v.drive_file_id === fileId);
  const owner = version && db.submissions.find((s) => s.submission_id === version.submission_id);
  const agencyFile = user.role === "engineer" && db.agency_contract_clauses?.some((clause) =>
    clause.drive_file_id === fileId && user.projectIds.includes(clause.project_id));
  const authorized = agencyFile || db.contract_clauses.some((c) => c.drive_file_id === fileId && user.projectIds.includes(c.project_id) &&
    (user.role === "engineer" || c.reference_audience !== "agency")) ||
    (!!owner && user.projectIds.includes(owner.project_id) && (user.role === "vendor" || version?.is_locked)) ||
    (fileId === "demo-vendor-v2" && user.role === "vendor" && user.projectIds.includes("PRJ-115-001"));
  if (!authorized) throw new HttpError(404, "找不到可存取的 PDF");
  const streamed = await serveWorkshopUpload(req, fileId);
  if (streamed) return streamed;
  const bucket = r2Bucket();
  if (bucket && /^pdf-[\da-f-]{36}$/.test(fileId)) {
    const r2Response = await servePdfFromR2(req, bucket, r2FileKey(fileId));
    if (r2Response) return r2Response;
  }
  const bytes = await readPdfBuffer(fileId);
  if (!bytes) throw new HttpError(404, "找不到 PDF 原檔");
  return new Response(Uint8Array.from(bytes), {
    headers: {
      "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="document.pdf"',
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "frame-ancestors 'self'",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
});
