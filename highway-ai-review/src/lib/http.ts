import type { AppDatabase, SessionUser, UserRole } from "./types";
import { accessDenied, hasDemoAccess, publicWorkshop, readSession, readWorkshop, workshopEngineer, workshopVendor } from "./demo-auth";
import { inWorkshop, loadDatabase } from "./storage";

export class HttpError extends Error {
  constructor(public status: number, message: string, public details: Record<string, unknown> = {}) {
    super(message);
  }
}

export function json(data: unknown, status = 200, headers?: HeadersInit) {
  const result = new Headers(headers);
  result.set("Cache-Control", "private, no-store");
  return Response.json(data, { status, headers: result });
}

function sameOrigin(req: Request) {
  const url = new URL(req.url);
  const visibleHost = req.headers.get("host") ?? url.host;
  const origin = req.headers.get("origin");
  return origin === url.protocol + "//" + visibleHost &&
    !["cross-site", "same-site"].includes(req.headers.get("sec-fetch-site") ?? "");
}

export function endpoint<T extends unknown[]>(handler: (req: Request, ...args: T) => Promise<Response>) {
  return async (req: Request, ...args: T) => {
    try {
      if (!await hasDemoAccess(req)) return accessDenied();
      if (!["GET", "HEAD"].includes(req.method) && !sameOrigin(req)) {
        throw new HttpError(403, "禁止跨網站操作");
      }
      if (publicWorkshop()) {
        const scope = await readWorkshop(req);
        if (!scope) return accessDenied(false);
        return await inWorkshop(scope, () => handler(req, ...args));
      }
      return await handler(req, ...args);
    } catch (error) {
      if (error instanceof HttpError) {
        if (error.status === 403 || error.status === 404) {
          console.warn("demo-access-denied", new Date().toISOString(), req.method, new URL(req.url).pathname.split("/").slice(0, 3).join("/"));
        }
        return json({ error: error.message, ...error.details }, error.status);
      }
      console.error("demo-api-error", new Date().toISOString(), req.method, error instanceof Error ? error.name : "Unknown");
      return json({ error: "系統暫時無法完成操作，請重新整理後再試。" }, 500);
    }
  };
}

export function identify(db: AppDatabase, email: string, role: UserRole): SessionUser | null {
  const projects = db.projects.filter((p) => p[role === "vendor" ? "vendor_email" : "engineer_email"].toLowerCase() === email);
  if (publicWorkshop() && email === (role === "engineer" ? workshopEngineer : workshopVendor)) {
    return { email, role, name: role === "engineer" ? "展示工程司" : "展示廠商", projectIds: projects.map(project => project.project_id) };
  }
  if (!projects.length) return null;
  return {
    role, email,
    name: projects[0][role === "vendor" ? "vendor_name" : "engineer_name"],
    projectIds: projects.map((project) => project.project_id),
  };
}

export async function authorize(req: Request, role?: UserRole) {
  const session = await readSession(req);
  if (!session) throw new HttpError(401, "請先選擇 Demo 角色");
  if (role && session.role !== role) throw new HttpError(403, "此角色無權執行操作");
  const db = await loadDatabase();
  const user = identify(db, session.email, session.role);
  if (!user) throw new HttpError(403, "角色已失效");
  return { user, db };
}

export function projectFor(db: AppDatabase, user: SessionUser, id: string) {
  const project = db.projects.find((item) => item.project_id === id);
  if (!project || !user.projectIds.includes(id)) throw new HttpError(404, "找不到可存取的標案資源");
  return project;
}

export function submissionFor(db: AppDatabase, user: SessionUser, id: string) {
  const submission = db.submissions.find((item) => item.submission_id === id);
  if (!submission) throw new HttpError(404, "找不到案件");
  projectFor(db, user, submission.project_id);
  return submission;
}

export function versionFor(db: AppDatabase, user: SessionUser, id: string) {
  const version = db.submission_versions.find((item) => item.version_id === id);
  if (!version) throw new HttpError(404, "找不到版次");
  const submission = submissionFor(db, user, version.submission_id);
  if (user.role === "engineer" && !version.is_locked) throw new HttpError(404, "找不到正式版次");
  return { version, submission };
}

export async function bodyObject(req: Request): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await req.json();
    if (isObject(body)) return body;
  } catch { /* 格式錯誤統一處理 */ }
  throw new HttpError(400, "請提供有效的 JSON 物件");
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function requiredText(value: unknown, label: string, max = 200) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new HttpError(400, label + "格式不正確");
  }
  return value.trim();
}
