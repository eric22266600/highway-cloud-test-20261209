import app from "./.open-next/worker.js";
import { accessDenied, hasDemoAccess, equal, openWorkshop, readWorkshop, workshopCookie } from "./src/lib/demo-auth.ts";
import { webLogin } from "./src/lib/web-login.ts";

function serveStaticPdfReader(request, env) {
  const url = new URL(request.url);
  if (url.pathname.startsWith("/workshop-pdf/") && ["GET", "HEAD"].includes(request.method)) {
    return env.ASSETS.fetch(request);
  }
  return null;
}

export default {
  async fetch(request, env, ctx) {
    if (env.HIGHWAY_ONLINE_TEST === "true" && new URL(request.url).origin !== "https://" + env.HIGHWAY_ONLINE_HOST) {
      return accessDenied(env.HIGHWAY_FORM_LOGIN !== "true" && env.HIGHWAY_PUBLIC_WORKSHOP !== "true");
    }
    if (env.HIGHWAY_PUBLIC_WORKSHOP === "true") {
      const url = new URL(request.url);
      const secret = env.DEMO_SESSION_SECRET;
      if (!secret || secret.length < 32 || !env.DEMO_DB) return accessDenied(false);
      if (await readWorkshop(request, secret)) {
        const pdfAsset = serveStaticPdfReader(request, env);
        if (pdfAsset) return pdfAsset;
        return app.fetch(request, env, ctx);
      }
      if (env.WORKSHOP_STAGING === "true" && (!env.WORKSHOP_STAGING_SECRET ||
          !equal(request.headers.get("x-workshop-acceptance") ?? "", env.WORKSHOP_STAGING_SECRET))) {
        return accessDenied(false);
      }
      if (url.pathname === "/workshop-demo-files.zip" && ["GET", "HEAD"].includes(request.method)) {
        return env.ASSETS.fetch(request);
      }
      if (url.pathname !== "/" || request.method !== "GET") return accessDenied(false);
      const session = await openWorkshop(secret);
      const headers = new Headers(request.headers);
      // A stale workshop cookie must never select the new visitor's state.
      const old = (headers.get("cookie") ?? "").split(";").map(item => item.trim())
        .filter(item => item && !item.startsWith(workshopCookie + "=") && !item.startsWith("highway_demo_session="));
      headers.set("cookie", [...old, workshopCookie + "=" + session.token].join("; "));
      const response = await app.fetch(new Request(request, { headers }), env, ctx);
      const resultHeaders = new Headers(response.headers);
      resultHeaders.set("cache-control", "private, no-store");
      resultHeaders.append("set-cookie", session.header);
      return new Response(response.body, { status: response.status, headers: resultHeaders });
    }
    if (env.HIGHWAY_FORM_LOGIN === "true") {
      return webLogin(request, env, (authorized) => serveStaticPdfReader(authorized, env) ?? app.fetch(authorized, env, ctx));
    }
    if (!await hasDemoAccess(request)) return accessDenied();
    return serveStaticPdfReader(request, env) ?? app.fetch(request, env, ctx);
  },
};
