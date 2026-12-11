import { NextResponse } from "next/server";
import { accessDenied, hasDemoAccess } from "@/lib/demo-auth";

export async function middleware(req: Request) {
  if (!await hasDemoAccess(req)) return accessDenied();
  const response = NextResponse.next();
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}
