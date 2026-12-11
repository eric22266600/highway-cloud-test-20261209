import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSession, gatewayHeader, hasDemoAccess, sessionCookie, siteSessionCookie } from "../demo-auth";
import { webLogin } from "../web-login";

const origin = "https://login.test.example";
const username = "test-reviewer";
const password = "an-isolated-test-password-only";
const secret = "an-isolated-test-hmac-key-long-enough";
const migration = readFileSync(new URL("../../../migrations/0003_web_login.sql", import.meta.url), "utf8");
let database: DatabaseSync;

type Db = NonNullable<Parameters<typeof webLogin>[1]["DEMO_DB"]>;
type Statement = ReturnType<Db["prepare"]>;
function prepare(query: string): Statement {
  const statement = database.prepare(query);
  const bound = (args: (number | string)[]): Statement => ({
    bind: (...values) => bound(values),
    first: async <T,>() => (statement.get(...args) as T | undefined) ?? null,
    run: async () => { statement.run(...args); },
  });
  return bound([]);
}
const db = {
  prepare,
  batch: async (statements: Array<{ run(): Promise<unknown> }>) => {
    database.exec("BEGIN");
    try {
      for (const statement of statements) await statement.run();
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  },
};
const env = { DEMO_DB: db, DEMO_ACCESS_USER: username, DEMO_ACCESS_PASSWORD: password, DEMO_SESSION_SECRET: secret };
const app = vi.fn(async (req: Request) => new Response(await hasDemoAccess(req) ? "allowed" : "denied", {
  status: await hasDemoAccess(req) ? 200 : 401,
}));

beforeEach(() => {
  database = new DatabaseSync(":memory:");
  database.exec(migration);
  vi.stubEnv("HIGHWAY_MODE", "demo");
  vi.stubEnv("HIGHWAY_FORM_LOGIN", "true");
  vi.stubEnv("DEMO_ACCESS_USER", username);
  vi.stubEnv("DEMO_ACCESS_PASSWORD", password);
  vi.stubEnv("DEMO_SESSION_SECRET", secret);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  database.close();
});

const visit = (path = "/", headers?: HeadersInit) => webLogin(new Request(origin + path, { headers }), env, app);
const signIn = (supplied = password, source = origin) => webLogin(new Request(origin + "/login", {
  method: "POST", headers: { origin: source }, body: new URLSearchParams({ username, password: supplied }),
}), env, app);

it("AUTH-WEB-01 | 提供登入表單，受保護資源仍拒絕 HTTP Basic 和單獨的角色工作階段", async () => {
  const response = await visit();
  expect(response.status).toBe(302);
  expect(response.headers.get("location")).toBe("/login");
  expect(response.headers.has("www-authenticate")).toBe(false);
  const form = await visit("/login");
  expect(form.headers.get("cache-control")).toContain("no-store");
  expect(form.headers.get("referrer-policy")).toBe("same-origin");
  expect(await form.text()).toContain('autocomplete="current-password"');
  const role = await createSession("tester@example.test", "engineer");
  for (const path of ["/api/state", "/api/files/fixture", "/workshop-demo-files.zip", "/_next/static/app.js"]) {
    const denied = await visit(path, {
      accept: "text/html", cookie: sessionCookie + "=" + role,
      authorization: "Basic " + btoa(username + ":" + password), [gatewayHeader]: "untrusted",
    });
    expect(denied.status).toBe(401);
    expect(denied.headers.has("www-authenticate")).toBe(false);
  }
  expect(app).not.toHaveBeenCalled();
});

it("AUTH-WEB-02 | 驗證密碼、保留安全 Cookie 屬性、不儲存明文、登出後立即拒絕舊 Cookie", async () => {
  expect((await signIn("incorrect")).status).toBe(401);
  expect((await signIn(password, "https://unrelated.example")).status).toBe(403);
  const signInResult = await signIn();
  expect(signInResult.status).toBe(303);
  expect(signInResult.headers.get("location")).toBe("/");
  const cookie = signInResult.headers.getSetCookie().find(value => value.startsWith(siteSessionCookie + "="))!;
  expect(cookie).toMatch(/HttpOnly; Secure; SameSite=Lax; Max-Age=14400/);
  const raw = cookie.split(";")[0];
  expect(JSON.stringify(database.prepare("SELECT * FROM web_login_sessions").all())).not.toContain(raw.split("=")[1]);
  expect((await visit("/api/state", { cookie: raw, [gatewayHeader]: "supplied-by-client" })).status).toBe(200);
  const logout = await webLogin(new Request(origin + "/logout", { method: "POST", headers: { origin, cookie: raw } }), env, app);
  expect(logout.status).toBe(303);
  expect(logout.headers.getSetCookie()).toHaveLength(2);
  expect((await visit("/api/state", { cookie: raw })).status).toBe(401);
});

it("AUTH-WEB-03 | 拒絕過期或憑證輪替前的工作階段，限制短時間登入嘗試", async () => {
  const cookie = (await signIn()).headers.getSetCookie()[0].split(";")[0];
  database.exec("UPDATE web_login_sessions SET expires_at = 1");
  expect((await visit("/api/state", { cookie })).status).toBe(401);
  const next = (await signIn()).headers.getSetCookie()[0].split(";")[0];
  const rotated = await webLogin(new Request(origin + "/api/state", { headers: { cookie: next } }),
    { ...env, DEMO_ACCESS_PASSWORD: "a-new-isolated-test-password" }, app);
  expect(rotated.status).toBe(401);
  for (let i = 0; i < 12; i++) expect((await signIn("incorrect")).status).toBe(401);
  expect((await signIn()).status).toBe(429);
});
