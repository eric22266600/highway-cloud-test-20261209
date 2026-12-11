"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowLeftRight,
  BookOpen,
  FileCheck2,
  History,
  FolderOpen,
  Upload,
  Lock,
  SplitSquareHorizontal,
  PanelLeftOpen,
  PanelLeftClose,
} from "lucide-react";
import ContractManager from "@/components/ContractManager";
import ContractBatchManager from "@/components/ContractBatchManager";
import ProjectManager from "@/components/ProjectManager";
import EngineerDashboard from "@/components/EngineerDashboard";
import LoginView from "@/components/LoginView";
import VendorWorkspace from "@/components/VendorWorkspace";
import {
  AppDatabase,
  Project,
  SessionUser,
  SystemConfigStatus,
} from "@/lib/types";

interface ApiStateResponse {
  config: SystemConfigStatus;
  allAccounts: Project[];
  user: SessionUser | null;
  data: AppDatabase | null;
}

type EngineerTab = "projects" | "review" | "contracts" | "ledger";

export default function HomePage() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [stateData, setStateData] = useState<ApiStateResponse | null>(null);
  const [engineerTab, setEngineerTab] = useState<EngineerTab>("projects");
  const [loading, setLoading] = useState(true);
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [projectId, setProjectId] = useState<string>();
  const [resetting, setResetting] = useState(false);

  const [statusMessage, setStatusMessage] = useState("");
  const fetchState = useCallback(async () => {
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
      if (res.status === 401 && res.headers.get("X-Highway-Login-Required") === "/login") {
        window.location.assign("/login");
        return;
      }
      if (!res.ok) throw new Error("無法讀取 Demo 資料");
      const next = (await res.json()) as ApiStateResponse;
      setStateData(next);
      setUser(next.user);
    } catch {
      setStatusMessage("無法讀取 Demo 資料，請重新整理後再試。");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setProjectId(sessionStorage.getItem("highway_project") ?? undefined);
    void fetchState();
  }, [fetchState]);

  const selectProject = (id: string) => {
    sessionStorage.setItem("highway_project", id);
    setProjectId(id);
  };

  const changeSession = async (currentUser?: SessionUser) => {
    setStatusMessage("");
    try {
      const res = await fetch("/api/session", currentUser ? {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: currentUser.email, role: currentUser.role }),
      } : { method: "DELETE" });
      if (!res.ok) throw new Error();
      setEngineerTab("projects");
      if (currentUser?.role === "engineer" && !stateData?.config.publicWorkshop) {
        sessionStorage.removeItem("highway_project");
        setProjectId(undefined);
      }
      await fetchState();
    } catch {
      setStatusMessage("無法切換 Demo 角色，請重新整理後再試。");
    }
  };

  const handleResetDemo = async () => {
    if (!window.confirm("確定要重置共用 Demo 資料？")) return;
    setResetting(true);
    setStatusMessage("");
    try {
      const res = await fetch("/api/state", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset-demo" }),
      });
      if (!res.ok) throw new Error();
      setStatusMessage("已還原 Demo 種子資料。");
      await fetchState();
    } catch {
      setStatusMessage("無法重置 Demo 資料。");
    } finally {
      setResetting(false);
    }
  };

  if (loading || !stateData) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface text-on-surface text-sm font-serif">
        {statusMessage || "正在載入送審資料…"}
      </div>
    );
  }

  if (!user || !stateData.data) {
    return (
      <>
        {statusMessage && <p role="alert" className="text-center text-error">{statusMessage}</p>}
        {stateData.config.websiteLogin && <form method="post" action="/logout" className="flex justify-end bg-white px-3 py-2">
          <button type="submit" className="review-control">登出測試站</button>
        </form>}
        <LoginView projects={stateData.allAccounts} config={stateData.config} onLogin={(u) => void changeSession(u)} />
      </>
    );
  }

  const online = stateData.config.onlineTest;
  const data = stateData.data;
  const activeProject = data.projects.find(project => project.project_id === projectId) ??
    (online && user.role === "engineer" ? undefined : data.projects[0]);
  const tab = !online && engineerTab === "projects" ? "review" : engineerTab;
  const projects = online ? (activeProject ? [activeProject] : []) : data.projects;
  const submissions = online ? data.submissions.filter(item => item.project_id === activeProject?.project_id) : data.submissions;
  const submissionIds = new Set(submissions.map(item => item.submission_id));
  const versions = data.submission_versions.filter(item => submissionIds.has(item.submission_id));
  const versionIds = new Set(versions.map(item => item.version_id));
  const clauses = online ? data.contract_clauses.filter(item => item.project_id === activeProject?.project_id) : data.contract_clauses;
  const findings = data.review_findings.filter(item => versionIds.has(item.version_id));
  const diffs = data.version_diff_logs.filter(item => versionIds.has(item.from_version_id) && versionIds.has(item.to_version_id));
  const scopedDb = { ...data, projects, submissions, submission_versions: versions, contract_clauses: clauses, review_findings: findings, version_diff_logs: diffs };

  const vendorNav = [
    { id: "vendor-projects", label: "我的標案", Icon: FolderOpen },
    { id: "vendor-draft", label: "草稿預審", Icon: Upload },
    { id: "vendor-submit", label: "正式送審", Icon: FileCheck2 },
    { id: "audit-list", label: "審查結果及修正紀錄", Icon: History },
  ] as const;
  const nav = [
    ...(online ? [{ id: "projects", label: "標案管理", Icon: FolderOpen } as const] : []),
    { id: "review", label: "送審文件審查", Icon: SplitSquareHorizontal },
    { id: "contracts", label: "審查基準管理", Icon: BookOpen },
    { id: "ledger", label: "歷次審查紀錄", Icon: History },
  ] as const;
  const NavToggle = navCollapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <div className="min-h-screen bg-surface text-on-surface">
      <header className="sticky top-0 z-50 flex min-h-14 items-center justify-between gap-3 border-b border-border-subtle bg-white px-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2">
          <button type="button" onClick={() => setNavCollapsed(value => !value)} aria-controls="workspace-nav"
            aria-expanded={!navCollapsed} aria-label={navCollapsed ? "展開側邊導覽" : "收合側邊導覽"}
            className="review-icon hidden lg:inline-flex">
            <NavToggle size={19} aria-hidden />
          </button>
          <div className="min-w-0">
            <div className="truncate text-xs text-secondary">交通部高速公路局</div>
            <div className="truncate text-sm font-semibold sm:text-base">廠商送審文件 AI 預審系統</div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {stateData.config.resetEnabled && user.email === "eng.wang@freeway.gov.tw" && (
            <button type="button" className="review-control" disabled={resetting} onClick={() => void handleResetDemo()}>
              重置 Demo 資料
            </button>
          )}
          <span className="hidden text-sm text-secondary sm:inline">{user.role === "engineer" ? "機關工程司" : "承攬廠商"} · {user.name}</span>
          {stateData.config.websiteLogin && <form method="post" action="/logout">
            <button type="submit" className="review-control">登出測試站</button>
          </form>}
          <button type="button" className="review-control" title="切換角色" onClick={() => void changeSession(stateData.config.publicWorkshop ? { ...user, role: user.role === "engineer" ? "vendor" : "engineer" } : undefined)}>
            <ArrowLeftRight size={16} aria-hidden /> 切換角色
          </button>
        </div>
      </header>
      {statusMessage && <p role="alert" className="fixed right-4 top-16 z-50 rounded-md border border-border-subtle bg-white p-3 text-sm">{statusMessage}</p>}

      <aside id="workspace-nav" aria-label="側邊導覽"
        className={"fixed bottom-0 left-0 top-14 z-40 hidden flex-col border-r border-border-subtle bg-white lg:flex " + (navCollapsed ? "w-16" : "w-56")}>
        {!navCollapsed && <section className="border-b border-border-subtle px-3 py-4">
          <h2 className="text-xs font-semibold text-secondary">標案資訊</h2>
          <p className="mt-1 break-words text-sm font-semibold">{activeProject?.project_name ?? "尚未選擇標案"}</p>
          {activeProject?.procurement_number && <p className="mt-1 break-words text-xs text-secondary">{activeProject.procurement_number}</p>}
        </section>}
        {user.role === "engineer" ? (
          <nav aria-label="工程司工作區" className="flex flex-col gap-1 p-2">
            {nav.map(({ id, label, Icon }) => (
              <button key={id} type="button" title={label} onClick={() => setEngineerTab(id)}
                aria-current={tab === id ? "page" : undefined}
                className={"review-nav " + (navCollapsed ? "justify-center" : "")}>
                <Icon size={18} aria-hidden />
                <span className={navCollapsed ? "sr-only" : ""}>{label}</span>
              </button>
            ))}
          </nav>
        ) : (
          <nav aria-label="廠商工作區" className="flex flex-col gap-1 p-2">
            {vendorNav.map(({ id, label, Icon }) => (
              <a key={id} href={"#" + id} title={label} className={"review-nav " + (navCollapsed ? "justify-center" : "")}>
                <Icon size={18} aria-hidden />
                <span className={navCollapsed ? "sr-only" : ""}>{label}</span>
              </a>
            ))}
          </nav>
        )}
        {!navCollapsed && <div className="mt-auto border-t border-border-subtle p-3 text-xs text-secondary">
          {online ? "Workers AI · 測試環境" : stateData.config.localMvp ? "本機預審環境" : "測試環境"}
        </div>}
      </aside>

      <div className={navCollapsed ? "lg:pl-16" : "lg:pl-56"}>
        {user.role === "engineer" && (
          <nav aria-label="工程司工作區" className="flex gap-1 overflow-x-auto border-b border-border-subtle bg-white px-2 py-1 lg:hidden">
            {nav.map(({ id, label }) => (
              <button key={id} type="button" onClick={() => setEngineerTab(id)}
                aria-current={tab === id ? "page" : undefined} className="review-nav shrink-0">{label}</button>
            ))}
          </nav>
        )}

        <main className="mx-auto w-full max-w-[1720px] space-y-3 px-3 py-3 lg:px-5">
          {online && (user.role === "vendor" || tab !== "projects") && activeProject && <section aria-label="標案資訊" className="rounded-lg border border-border-subtle bg-white px-3 py-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <label className="flex min-w-0 items-center gap-2 text-sm font-semibold">
                <span className="shrink-0">目前標案</span>
                <select value={activeProject?.project_id ?? ""} onChange={event => selectProject(event.target.value)}
                  aria-label="目前標案" className="review-control max-w-full min-w-0">
                  {(user.role === "engineer" ? projects : data.projects).map(project => <option key={project.project_id} value={project.project_id}>
                    {project.project_name}{project.procurement_number ? " · " + project.procurement_number : ""}
                  </option>)}
                </select>
              </label>
              {user.role === "engineer" && <button type="button" className="review-control"
                onClick={() => void changeSession({ ...user, role: "vendor", email: activeProject.vendor_email })}>
                切換為本案廠商
              </button>}
              {activeProject?.contract_number && <span className="text-sm text-secondary">契約編號 {activeProject.contract_number}</span>}
              {stateData.config.remainingWorkersAiCalls !== undefined && <span className="text-xs text-secondary">
                今日剩餘 {stateData.config.remainingWorkersAiCalls} 次 AI 呼叫（UTC）
              </span>}
            </div>
            {projectId && activeProject && projectId !== activeProject.project_id &&
              <p role="status" className="mt-2 text-sm text-secondary">目前角色無法使用上一個標案，已切換至「{activeProject.project_name}」。</p>}
          </section>}

          {user.role === "vendor" ? (
            <VendorWorkspace key={online ? activeProject?.project_id : undefined} localMvp={stateData.config.localMvp}
              onlineTest={online} publicWorkshop={stateData.config.publicWorkshop}
              chunkedUpload={Boolean(stateData.config.chunkedUpload || stateData.config.publicWorkshop)}
              user={user} projects={projects} clauses={clauses} submissions={submissions}
              versions={versions} findings={findings} diffLogs={diffs} onRefresh={fetchState} />
          ) : online && tab === "projects" ? (
            <ProjectManager publicWorkshop={stateData.config.publicWorkshop} projects={data.projects} workspaces={data.review_workspaces ?? []} onRefresh={fetchState}
              onOpen={id => { selectProject(id); setEngineerTab("contracts"); }} />
          ) : online && !activeProject ? (
            <section className="rounded-lg border border-border-subtle bg-white p-4">
              <p className="mb-2">請先在標案管理選擇一個標案。</p>
              <button type="button" className="review-control" onClick={() => setEngineerTab("projects")}>前往標案管理</button>
            </section>
          ) : tab === "contracts" ? (
            online ? <ContractBatchManager publicWorkshop={stateData.config.publicWorkshop}
              chunkedUpload={Boolean(stateData.config.chunkedUpload || stateData.config.publicWorkshop)}
              key={activeProject?.project_id} projects={projects} clauses={clauses} onRefresh={fetchState} />
              : <ContractManager localMvp={stateData.config.localMvp}
                chunkedUpload={Boolean(stateData.config.chunkedUpload)}
                projects={projects} clauses={clauses} onRefresh={fetchState} />
          ) : tab === "ledger" ? (
            <AuditLedgerView db={scopedDb} />
          ) : (
            <EngineerDashboard key={online ? activeProject?.project_id : undefined} onlineTest={online}
              projects={projects} clauses={clauses} submissions={submissions} versions={versions}
              findings={findings} diffLogs={diffs} onRefresh={fetchState} />
          )}
        </main>
      </div>
    </div>
  );
}

function AuditLedgerView({ db }: { db: AppDatabase }) {
  const subMap = new Map(db.submissions.map((s) => [s.submission_id, s]));
  return (
    <div className="space-y-6">
      <section className="bg-surface-container-low rounded-lg border border-border-subtle p-5">
        <h2 className="font-serif text-xl font-semibold text-on-surface">
          歷次審查紀錄
        </h2>
        <p className="text-xs text-secondary mt-1">
          檢視可存取的歷次版次、鎖定狀態及上傳時間。
        </p>
      </section>

      <div className="bg-surface-container-lowest rounded-lg border border-border-subtle overflow-x-auto shadow-xs">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-surface-container-high/70 border-b border-border-subtle text-[11px] uppercase tracking-wider text-on-surface-variant">
              <th className="py-3 px-4 font-semibold">送審文件</th>
              <th className="py-3 px-4 font-semibold">版次標籤</th>
              <th className="py-3 px-4 font-semibold">唯讀鎖定</th>
              <th className="py-3 px-4 font-semibold">上傳者</th>
              <th className="py-3 px-4 font-semibold">上傳時間</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle text-xs">
            {db.submission_versions.map((v) => {
              const sub = subMap.get(v.submission_id);
              return (
                <tr
                  key={v.version_id}
                  className="hover:bg-surface-container-low/70 transition-colors"
                >
                  <td className="py-3 px-4 font-medium text-on-surface">
                    {sub?.doc_title || "送審文件"}
                    <details className="mt-1 text-xs font-normal text-secondary">
                      <summary className="cursor-pointer">詳細資訊</summary>
                      <p className="break-all">版次識別碼：{v.version_id}</p>
                    </details>
                  </td>
                  <td className="py-3 px-4">
                    <span className="font-mono px-2 py-0.5 rounded bg-surface-container text-on-surface font-semibold">
                      {v.version_label}
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    {v.is_locked ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-primary/10 text-primary font-semibold">
                        <Lock className="w-3 h-3" /> 已鎖定唯讀
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded bg-surface-container text-secondary">
                        草稿可編修
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 font-mono text-secondary">
                    {v.uploaded_by}
                  </td>
                  <td className="py-3 px-4 font-mono text-secondary">
                    {v.uploaded_at}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

