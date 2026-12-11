import { createHash } from "node:crypto";
import manifest from "./workshop-files.json";

const allowed = new Set(Object.values(manifest));
export const workshopFileDigest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
export const isWorkshopDigest = (digest: string) => allowed.has(digest);
