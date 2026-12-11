import { maxUploadBytes } from "./workshop-upload-protocol";

export const onlineModel = "@cf/qwen/qwen3.8-27b";
export const onlinePdfLimit = maxUploadBytes;
export const onlinePageLimit = 120;

export function onlineTestEnabled() {
  return process.env.HIGHWAY_ONLINE_TEST === "true" && process.env.HIGHWAY_MODE === "demo" &&
    process.env.DEMO_STORAGE === "d1" && process.env.DEMO_ALLOW_GEMINI === "false" &&
    process.env.DEMO_ALLOW_RESET === "false" && Boolean(process.env.HIGHWAY_ONLINE_HOST);
}

export function onlineTestRequest(req: Request) {
  const url = new URL(req.url);
  return onlineTestEnabled() && url.protocol === "https:" && url.host === process.env.HIGHWAY_ONLINE_HOST;
}
