import { createSession, publicWorkshop, sessionHeader, workshopEngineer, workshopVendor } from "@/lib/demo-auth";
import { bodyObject, endpoint, HttpError, identify, json, requiredText } from "@/lib/http";
import { loadDatabase } from "@/lib/storage";

export const POST = endpoint(async (req) => {
  const body = await bodyObject(req);
  if (body.role !== "engineer" && body.role !== "vendor") throw new HttpError(400, "無效的 Demo 角色");
  const email = publicWorkshop() ? (body.role === "engineer" ? workshopEngineer : workshopVendor)
    : requiredText(body.email, "Demo 帳號").toLowerCase();
  const user = identify(await loadDatabase(), email, body.role);
  if (!user) throw new HttpError(403, "查無這組 Demo 帳號");
  return json({ user }, 200, { "Set-Cookie": sessionHeader(req, await createSession(user.email, user.role, req)) });
});

export const DELETE = endpoint(async (req) => json({ ok: true }, 200, { "Set-Cookie": sessionHeader(req) }));
