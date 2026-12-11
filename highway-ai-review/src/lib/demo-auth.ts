const encoder = new TextEncoder();
export const sessionCookie = "highway_demo_session";
export const gatewayHeader = "x-highway-gateway";
export const siteSessionCookie = "__Host-highway_test";
export const formLoginEnabled = () => process.env.HIGHWAY_FORM_LOGIN === "true";
export const publicWorkshop = () => process.env.HIGHWAY_PUBLIC_WORKSHOP === "true";
export const workshopCookie = "__Host-highway_workshop";
export const workshopEngineer = "engineer@workshop.example.test";
export const workshopVendor = "vendor@workshop.example.test";
const workshopLifetime = 8 * 3600;

function configured() {
  return process.env.HIGHWAY_MODE === "demo" &&
    (process.env.DEMO_ACCESS_PASSWORD?.length ?? 0) >= 20 &&
    (process.env.DEMO_SESSION_SECRET?.length ?? 0) >= 32 &&
    Boolean(process.env.DEMO_ACCESS_USER) &&
    !process.env.GOOGLE_SPREADSHEET_ID &&
    !process.env.GOOGLE_PRIVATE_KEY &&
    !process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL &&
    !process.env.DRIVE_CONTRACTS_FOLDER_ID &&
    !process.env.DRIVE_SUBMISSIONS_FOLDER_ID;
}

export async function signature(value: string, secret = process.env.DEMO_SESSION_SECRET!) {
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const bytes = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function equal(a: string, b: string) {
  let difference = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) difference |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i);
  return difference === 0;
}

export function cookieValue(req: Request, name: string) {
  return req.headers.get("cookie")?.split(/;\s*/).find((value) => value.startsWith(name + "="))?.slice(name.length + 1);
}

export async function readWorkshop(req: Request, secret = process.env.DEMO_SESSION_SECRET): Promise<string | null> {
  const token = cookieValue(req, workshopCookie);
  const match = token && /^([a-f0-9]{32})[.](\d{10})[.]([a-f0-9]{64})$/.exec(token);
  const now = Math.floor(Date.now() / 1000);
  if (!secret || secret.length < 32 || !match || Number(match[2]) <= now || Number(match[2]) > now + workshopLifetime) return null;
  return equal(match[3], await signature("workshop-v1:" + match[1] + "." + match[2], secret)) ? match[1] : null;
}

export async function openWorkshop(secret: string) {
  const id = crypto.randomUUID().replaceAll("-", "");
  const payload = id + "." + (Math.floor(Date.now() / 1000) + workshopLifetime);
  const token = payload + "." + await signature("workshop-v1:" + payload, secret);
  return { token, header: workshopCookie + "=" + token + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" + workshopLifetime };
}

function gatewayMessage(req: Request, time: number) {
  return JSON.stringify(["web-gateway-v1", time, req.method, cookieValue(req, siteSessionCookie)]);
}

export async function gatewayProof(req: Request, secret: string) {
  const time = Math.floor(Date.now() / 1000);
  return time + "." + await signature(gatewayMessage(req, time), secret);
}

export async function hasDemoAccess(req: Request) {
  if (publicWorkshop()) return Boolean(await readWorkshop(req));
  if (!configured()) return false;
  if (formLoginEnabled()) {
    const proof = req.headers.get(gatewayHeader);
    const parts = proof && /^(\d{10})\.([a-f0-9]{64})$/.exec(proof);
    if (!parts || !cookieValue(req, siteSessionCookie)) return false;
    const time = Number(parts[1]);
    if (Math.abs(Math.floor(Date.now() / 1000) - time) > 30) return false;
    return equal(parts[2], await signature(gatewayMessage(req, time)));
  }
  const credentials = req.headers.get("authorization");
  if (!credentials?.startsWith("Basic ") || credentials.length > 512) return false;
  try {
    const supplied = atob(credentials.slice(6));
    const expected = process.env.DEMO_ACCESS_USER + ":" + process.env.DEMO_ACCESS_PASSWORD;
    return equal(await signature(supplied), await signature(expected));
  } catch {
    return false;
  }
}

export function accessDenied(challenge = !formLoginEnabled() && !publicWorkshop()) {
  if (!challenge) return Response.json({ error: "請先登入測試站。" }, {
    status: 401, headers: { "Cache-Control": "no-store", "X-Highway-Login-Required": "/login" },
  });
  return new Response("Demo 需要授權存取。", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Highway AI Demo"', "Cache-Control": "no-store" },
  });
}

export async function createSession(email: string, role: string, req?: Request) {
  const scope = publicWorkshop() && req ? await readWorkshop(req) : null;
  const payload = encodeURIComponent(email) + ":" + role + ":" + (Math.floor(Date.now() / 1000) + 4 * 3600) +
    (scope ? ":" + scope : "");
  return payload + "." + await signature(payload);
}

export async function readSession(req: Request): Promise<{ email: string; role: "vendor" | "engineer" } | null> {
  const token = cookieValue(req, sessionCookie);
  const scope = publicWorkshop() ? await readWorkshop(req) : null;
  if (publicWorkshop() && !scope) return null;
  if (!token) return scope ? { email: workshopEngineer, role: "engineer" } : null;
  if (token.length > 512) return null;
  const separator = token.lastIndexOf(".");
  if (separator < 0) return null;
  const payload = token.slice(0, separator);
  if (!equal(token.slice(separator + 1), await signature(payload))) return null;
  const [email, role, expires, owner] = payload.split(":");
  if (scope && owner !== scope) return null;
  if (Number(expires) <= Math.floor(Date.now() / 1000) || (role !== "vendor" && role !== "engineer")) return null;
  return { email: decodeURIComponent(email), role };
}

export function sessionHeader(req: Request, token = "") {
  const url = new URL(req.url);
  const secure = url.protocol === "https:" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  return sessionCookie + "=" + token + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" +
    (token ? 4 * 3600 : 0) + (secure ? "; Secure" : "");
}

