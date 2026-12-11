import { authorize, bodyObject, endpoint, HttpError, json, requiredText } from "@/lib/http";
import { documentMvpRequest } from "@/lib/local-mvp";
import { publicWorkshop, workshopVendor } from "@/lib/demo-auth";
import { commit } from "@/lib/workflow";
import { onlineTestRequest } from "@/lib/online-test";
import type { Project, ReviewWorkspace } from "@/lib/types";

export const POST = endpoint(async (req) => {
  if (!documentMvpRequest(req)) throw new HttpError(404, "找不到建檔功能");
  const { user } = await authorize(req, "engineer");
  const body = await bodyObject(req);
  const online = onlineTestRequest(req);
  if (body.action === "create_workspace") {
    if (!online) throw new HttpError(404, "此環境未開放空白展示工作區");
    const id = "WS-" + crypto.randomUUID();
    const workspace: ReviewWorkspace = { id, owner: user.email, label: "空白展示 " + id.slice(3, 11) };
    await commit((db) => {
      (db.review_workspaces ??= []).push(workspace);
    });
    return json({ workspace }, 201);
  }
  const workspaceId = body.workspace_id ? requiredText(body.workspace_id, "工作區") : undefined;
  if (workspaceId && !online) throw new HttpError(404, "找不到工作區");
  const project_name = requiredText(body.project_name, "標案名稱");
  const vendor_email = publicWorkshop() ? workshopVendor : requiredText(body.vendor_email, "廠商識別帳號").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(vendor_email)) throw new HttpError(400, "請填寫格式正確的廠商識別帳號");
  const project: Project = {
    project_id: "LOCAL-" + crypto.randomUUID(),
    project_name, vendor_email, ...(workspaceId && { workspace_id: workspaceId }),
    ...(body.procurement_number != null && body.procurement_number !== "" && { procurement_number: requiredText(body.procurement_number, "採購案號", 100) }),
    ...(body.contract_number != null && body.contract_number !== "" && { contract_number: requiredText(body.contract_number, "契約編號", 100) }),
    vendor_name: requiredText(body.vendor_name, "廠商名稱"),
    engineer_email: user.email, engineer_name: user.name,
  };
  const result = await commit((db) => {
    if (workspaceId && !db.review_workspaces?.some((workspace) => workspace.id === workspaceId && workspace.owner === user.email)) {
      throw new HttpError(404, "找不到可存取的展示工作區");
    }
    const existing = db.projects.find((item) => item.engineer_email === user.email && item.workspace_id === workspaceId && (item.project_name === project_name ||
      (project.procurement_number && project.procurement_number === item.procurement_number)));
    if (existing) {
      if (!online) throw new HttpError(409, "已存在相同標案");
      return { project: existing, existing: true };
    }
    db.projects.push(project);
    return { project, existing: false };
  });
  return json(result, result.existing ? 200 : 201);
});
