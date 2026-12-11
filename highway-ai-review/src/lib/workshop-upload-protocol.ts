export const maxUploadBytes = 100 * 1024 * 1024;
export const maxUploadMiB = 100;
// Cloudflare R2 multipart uploads require each non-final part to be at least 5 MiB.
export const legacyD1PartBytes = 512 * 1024;
export const workshopPartBytes = 5 * 1024 * 1024;
export const workshopIndexBatchBytes = 512 * 1024;
