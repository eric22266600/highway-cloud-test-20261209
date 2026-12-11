"use client";

import { useState, type FormEvent } from "react";
import type { Project, ReviewWorkspace } from "@/lib/types";

type Scope = "general" | "examples" | string;

function existingExample(project: Project) {
  return /^PRJ-115-00[12]$/.test(project.project_id) || project.procurement_number === "DEMO-116-001" ||
    (project.vendor_email.endsWith(".test") &&
      /^(?:公開養路巡查｜線上實測|合成雲端驗收|合成上傳容量|工作坊展示｜養路巡查送審) [a-f0-9]{8}$/.test(project.project_name));
}

export default function ProjectManager({ projects, workspaces, onRefresh, onOpen, publicWorkshop }: {
  publicWorkshop?: boolean;
  projects: Project[];
  workspaces: ReviewWorkspace[];
  onRefresh: () => Promise<void>;
  onOpen: (id: string) => void;
}) {
  const [scope, setScope] = useState<Scope>("general");
  const [creating, setCreating] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [saving, setSaving] = useState(false);
  const currentWorkspace = workspaces.find((workspace) => workspace.id === scope);
  const filtered = projects.filter((project) => scope === "general" ? !project.workspace_id && !existingExample(project)
    : scope === "examples" ? !project.workspace_id && existingExample(project) : project.workspace_id === scope);

  async function request(payload: Record<string, FormDataEntryValue | string>) {
    const response = await fetch("/api/local-projects", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "未能完成建檔");
    return data;
  }

  async function createWorkspace() {
    setSaving(true);
    setFeedback("");
    try {
      const { workspace } = await request({ action: "create_workspace" });
      await onRefresh();
      setScope(workspace.id);
      setCreating(false);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "無法建立空白展示工作區");
    } finally {
      setSaving(false);
    }
  }

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setFeedback("");
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const { project } = await request({ ...values, ...(currentWorkspace && { workspace_id: currentWorkspace.id }) });
      await onRefresh();
      onOpen(project.project_id);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "無法建立標案");
    } finally {
      setSaving(false);
    }
  }

  function choose(value: Scope) {
    setScope(value);
    setCreating(false);
    setFeedback("");
  }

  return <section className="space-y-4 rounded-lg border border-border-subtle bg-white p-4" aria-label="標案管理首頁">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-xl font-semibold">標案管理</h1>
        {publicWorkshop && <p className="text-sm text-secondary">請使用展示文件包。操作資料僅在此瀏覽器工作階段可見。</p>}</div>
      <div className="flex flex-wrap gap-2">
        <a className="review-control" href="/workshop-demo-files.zip" download>下載展示文件包</a>
        <button type="button" className="review-control review-primary" disabled={saving}
          onClick={() => void createWorkspace()}>開始空白展示</button>
      </div>
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="review-control" aria-pressed={scope === "general"} onClick={() => choose("general")}>一般標案</button>
      <button type="button" className="review-control" aria-pressed={scope === "examples"} onClick={() => choose("examples")}>既有示範案例</button>
      <select className="review-control" aria-label="展示工作區" value={currentWorkspace?.id ?? ""}
        onChange={(event) => choose(event.target.value || "general")}>
        <option value="">已建立的展示工作區</option>
        {workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.label}</option>)}
      </select>
    </div>
    {currentWorkspace && <h2 className="font-semibold">{currentWorkspace.label}工作區</h2>}
    {feedback && <p role="alert" className="text-sm text-red-800">{feedback}</p>}
    {filtered.length > 0 ? <ul className="divide-y divide-border-subtle rounded border border-border-subtle">
      {filtered.map((project) => <li key={project.project_id} className="flex flex-wrap items-center justify-between gap-2 p-3">
        <div><p className="font-semibold">{project.project_name}</p>
          <p className="text-sm text-secondary">{[project.procurement_number, project.vendor_name].filter(Boolean).join(" · ")}</p></div>
        <button className="review-control" type="button" onClick={() => onOpen(project.project_id)}
          aria-label={"開啟標案 " + project.project_name}>開啟標案</button>
      </li>)}
    </ul> : <p className="rounded border border-dashed border-border-subtle p-4 text-secondary">
      {scope === "examples" ? "目前沒有可檢視的既有示範案例。" : "目前尚無標案。"}
    </p>}
    {scope !== "examples" && !creating && <button className="review-control" type="button" disabled={saving}
      onClick={() => setCreating(true)}>建立新標案</button>}
    {creating && <form className="grid gap-3 rounded border border-border-subtle p-3 sm:grid-cols-2" onSubmit={createProject}>
      <label>工程名稱 <input name="project_name" className="review-control block w-full" required /></label>
      <label>採購案號 <input name="procurement_number" className="review-control block w-full" /></label>
      <label>契約編號 <input name="contract_number" className="review-control block w-full" /></label>
      <label>廠商名稱 <input name="vendor_name" className="review-control block w-full" required /></label>
      {!publicWorkshop && <label>廠商識別帳號（電子郵件） <input name="vendor_email" type="email" placeholder="vendor@example.test"
        className="review-control block w-full" required /></label>}
      <button type="submit" disabled={saving} className="review-control review-primary self-end justify-self-start">建立標案</button>
    </form>}
  </section>;
}
