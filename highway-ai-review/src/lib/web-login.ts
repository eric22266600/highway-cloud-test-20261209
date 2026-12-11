import { accessDenied, cookieValue, equal, gatewayHeader, gatewayProof, sessionHeader, signature, siteSessionCookie } from "./demo-auth";

interface Statement {
  bind(...args: (number | string)[]): Statement;
  first<T>(): Promise<T | null>;
  run(): Promise<unknown>;
}
interface AuthDb {
  prepare(sql: string): Statement;
  batch(statements: Statement[]): Promise<unknown>;
}
interface WebLoginEnv {
  DEMO_DB?: AuthDb;
  DEMO_ACCESS_USER?: string;
  DEMO_ACCESS_PASSWORD?: string;
  DEMO_SESSION_SECRET?: string;
}
type App = (request: Request) => Promise<Response>;
const lifetime = 4 * 3600;
const attemptWindow = 10 * 60;
const attemptLimit = 12;
const pageHeaders = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "same-origin",
};

function loginPage(status = 200, message = "") {
  const alert = message ? '<p role="alert">' + message + '</p>' : "";
  return new Response(`<!doctype html>
<html lang="zh-Hant-TW"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>登入測試站｜廠商送審文件 AI 預審系統</title>
<style>
body{margin:0;background:#f4f6f8;color:#1f2937;font:16px/1.55 system-ui,"Noto Sans TC",sans-serif}
main{max-width:420px;margin:clamp(28px,12vh,100px) auto;padding:24px;background:white;border:1px solid #d5dce5;border-radius:12px}
h1{margin:0 0 12px;font-size:25px}p{margin:0 0 18px}label{display:block;margin:14px 0 4px;font-weight:600}
input,button{box-sizing:border-box;width:100%;min-height:46px;padding:9px 12px;border:1px solid #6b7280;border-radius:6px;font:inherit}
button{margin-top:20px;background:#205183;color:white;border-color:#205183;cursor:pointer}
input:focus-visible,button:focus-visible{outline:3px solid #3174ad;outline-offset:2px}
[role=alert]{padding:8px 12px;background:#fff1ef;color:#852615;border-radius:6px}
@media(max-width:480px){main{margin:24px 12px}}
</style></head><body><main>
<h1>登入測試站</h1><p>交通部高速公路局廠商送審文件 AI 預審系統</p>
${alert}
<form method="post" action="/login">
<label for="username">帳號</label><input id="username" name="username" autocomplete="username" maxlength="160" required>
<label for="password">密碼</label><input id="password" name="password" type="password" autocomplete="current-password" maxlength="256" required>
<button type="submit">登入</button>
</form></main></body></html>`, {
    status,
    headers: { ...pageHeaders, "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      ...(status === 429 && { "Retry-After": String(attemptWindow) }),
    },
  });
}

function redirect(target: "/" | "/login", status: 302 | 303, cookies: string[] = []) {
  const headers = new Headers({ ...pageHeaders, Location: target });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status, headers });
}

function sessionCookie(value = "") {
  return siteSessionCookie + "=" + value + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" + (value ? lifetime : 0);
}

function sameOrigin(request: Request, url: URL) {
  return request.headers.get("origin") === url.origin &&
    !["cross-site", "same-site"].includes(request.headers.get("sec-fetch-site") ?? "");
}

async function loginFields(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/x-www-form-urlencoded") return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const bytes = new Uint8Array(2048);
  let length = 0;
  while (true) {
    const result = await reader.read();
    if (result.done) break;
    if (length + result.value.length > bytes.length) {
      await reader.cancel();
      return null;
    }
    bytes.set(result.value, length);
    length += result.value.length;
  }
  const fields = new URLSearchParams(new TextDecoder().decode(bytes.subarray(0, length)));
  const username = fields.get("username");
  const password = fields.get("password");
  if (!username || username.length > 160 || !password || password.length > 256) return null;
  return { username, password };
}

export async function webLogin(request: Request, env: WebLoginEnv, app: App) {
  const db = env.DEMO_DB;
  const user = env.DEMO_ACCESS_USER;
  const password = env.DEMO_ACCESS_PASSWORD;
  const secret = env.DEMO_SESSION_SECRET;
  if (!db || !user || !password || password.length < 20 || !secret || secret.length < 32) {
    return loginPage(503, "登入服務暫時無法使用，請稍後再試。");
  }
  const url = new URL(request.url);
  const now = Math.floor(Date.now() / 1000);
  const suppliedSession = cookieValue(request, siteSessionCookie);
  const expected = JSON.stringify([user, password]);
  const sessionHash = (token: string) => signature(JSON.stringify(["web-session-v1", expected, token]), secret);
  const revoke = async () => {
    if (suppliedSession && /^[a-f0-9]{64}$/.test(suppliedSession)) {
      await db.prepare("DELETE FROM web_login_sessions WHERE token_hash = ?").bind(await sessionHash(suppliedSession)).run();
    }
  };
  try {
    if (url.pathname === "/login" || url.pathname === "/logout") {
      if (url.pathname === "/login" && request.method === "GET") return loginPage();
      if (request.method !== "POST") return new Response(null, { status: 405, headers: pageHeaders });
      if (!sameOrigin(request, url)) return new Response(null, { status: 403, headers: pageHeaders });
      if (url.pathname === "/logout") {
        await revoke();
        return redirect("/login", 303, [sessionCookie(), sessionHeader(request)]);
      }

      const fields = await loginFields(request);
      if (!fields) return loginPage(400, "請輸入帳號和密碼。");
      const source = await signature("web-attempt-v1:" + (request.headers.get("cf-connecting-ip") ?? "unknown"), secret);
      const attempt = await db.prepare(
        "INSERT INTO web_login_attempts(source_hash, expires_at, attempts) VALUES (?, ?, 1) " +
        "ON CONFLICT(source_hash) DO UPDATE SET attempts = CASE WHEN expires_at <= ? THEN 1 ELSE attempts + 1 END, " +
        "expires_at = CASE WHEN expires_at <= ? THEN excluded.expires_at ELSE expires_at END " +
        "WHERE expires_at <= ? OR attempts < ? RETURNING attempts"
      ).bind(source, now + attemptWindow, now, now, now, attemptLimit).first();
      if (!attempt) return loginPage(429, "登入嘗試過多，請稍後再試。");
      const supplied = JSON.stringify([fields.username, fields.password]);
      const [digest, target] = await Promise.all([signature(supplied, secret), signature(expected, secret)]);
      if (!equal(digest, target)) return loginPage(401, "帳號或密碼不正確，請再試一次。");
      await revoke();
      const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("");
      await db.batch([
        db.prepare("DELETE FROM web_login_attempts WHERE source_hash = ?").bind(source),
        db.prepare("DELETE FROM web_login_attempts WHERE source_hash IN (SELECT source_hash FROM web_login_attempts WHERE expires_at <= ? LIMIT 50)").bind(now),
        db.prepare("DELETE FROM web_login_sessions WHERE token_hash IN (SELECT token_hash FROM web_login_sessions WHERE expires_at <= ? LIMIT 50)").bind(now),
        db.prepare("INSERT INTO web_login_sessions(token_hash, expires_at) VALUES (?, ?)").bind(await sessionHash(token), now + lifetime),
      ]);
      return redirect("/", 303, [sessionCookie(token), sessionHeader(request)]);
    }

    const active = suppliedSession && /^[a-f0-9]{64}$/.test(suppliedSession) && await db.prepare(
      "SELECT expires_at FROM web_login_sessions WHERE token_hash = ? AND expires_at > ?"
    ).bind(await sessionHash(suppliedSession), now).first();
    if (!active) {
      const navigation = request.method === "GET" &&
        (url.pathname === "/" || (!url.pathname.startsWith("/api/") && !url.pathname.startsWith("/_next/") &&
          request.headers.get("accept")?.includes("text/html") && !url.pathname.split("/").at(-1)?.includes(".")));
      return navigation ? redirect("/login", 302) : accessDenied(false);
    }
    const headers = new Headers(request.headers);
    headers.delete("Authorization");
    headers.set(gatewayHeader, await gatewayProof(request, secret));
    return app(new Request(request, { headers }));
  } catch (error) {
    console.error("web-login-store", error instanceof Error ? error.name : "Unknown");
    if (url.pathname === "/login") return loginPage(503, "登入服務暫時無法使用，請稍後再試。");
    return new Response("暫時無法驗證登入狀態，請稍後再試。", { status: 503, headers: pageHeaders });
  }
}
