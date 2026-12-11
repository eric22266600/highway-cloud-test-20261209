"use client";

import React, { useState } from "react";
import { Project, SessionUser, SystemConfigStatus } from "@/lib/types";

interface LoginViewProps {
  projects: Project[];
  config: SystemConfigStatus;
  onLogin: (user: SessionUser) => void;
}

export default function LoginView({
  projects,
  config,
  onLogin,
}: LoginViewProps) {
  const [emailInput, setEmailInput] = useState("eng.wang@freeway.gov.tw");
  const [error, setError] = useState("");

  const handleManualLogin = (e: React.FormEvent) => {
    e.preventDefault();
    const email = emailInput.trim().toLowerCase();
    if (!email) {
      setError("請輸入公務帳號或廠商 Email");
      return;
    }

    const engMatches = projects.filter(
      (p) => p.engineer_email.toLowerCase() === email
    );
    if (engMatches.length > 0 || email === "eng.wang@freeway.gov.tw") {
      onLogin({
        role: "engineer",
        email,
        name: engMatches[0]?.engineer_name || "王大明 主辦工程司",
        projectIds: projects.map((p) => p.project_id),
      });
      return;
    }

    const vendorMatches = projects.filter(
      (p) => p.vendor_email.toLowerCase() === email
    );
    if (vendorMatches.length > 0) {
      onLogin({
        role: "vendor",
        email,
        name: vendorMatches[0].vendor_name,
        projectIds: vendorMatches.map((p) => p.project_id),
      });
      return;
    }

    setError("查無此帳號。請核對標案登記的電子郵件。");
  };


  const demoRoles = [
    { title: "工程司", detail: "審查文件、管理基準及查看歷次紀錄", email: "eng.wang@freeway.gov.tw",
      role: "engineer", name: "王大明 主辦工程司", projectIds: projects.map(project => project.project_id), button: "以工程司身分切入" },
    { title: "廠商範例", detail: "五楊拓寬工程", email: "vendor@abc-const.com.tw",
      role: "vendor", name: "大安營造股份有限公司", projectIds: ["PRJ-115-001"], button: "以廠商身分進入" },
    { title: "標案隔離範例", detail: "國道 3 號中和改善工程", email: "vendor2@xyz-const.com.tw",
      role: "vendor", name: "信義工程股份有限公司", projectIds: ["PRJ-115-002"], button: "以隔離廠商身分進入" },
  ] as const;

  return (
    <main className="mx-auto w-full max-w-4xl space-y-5 px-4 py-8 sm:py-12">
      <header className="border-b border-border-subtle pb-4">
        <p className="text-sm font-semibold text-secondary">交通部高速公路局</p>
        <h1 className="mt-1 text-2xl font-bold">廠商送審文件 AI 預審系統</h1>
        {config.onlineTest && <p className="mt-2 text-sm text-secondary">線上測試站</p>}
      </header>
      <section aria-label="角色選擇">
        <h2 className="mb-2 font-semibold">選擇角色</h2>
        <div className="grid gap-2 sm:grid-cols-3">
          {demoRoles.map(({ title, detail, projectIds, button, role, name, email }) => (
            <article key={email} className="flex flex-col items-start rounded-lg border border-border-subtle bg-white p-3">
              <h3 className="font-semibold">{title}</h3>
              <p className="mb-3 mt-1 flex-1 text-sm text-secondary">{detail}</p>
              <button type="button" className="review-control"
                onClick={() => onLogin({ role, name, email, projectIds: [...projectIds] })}>{button}</button>
            </article>
          ))}
        </div>
      </section>
      <section aria-label="專用帳號簽入" className="rounded-lg border border-border-subtle bg-white p-4">
        <h2 className="font-semibold">專用帳號簽入</h2>
        <p className="mt-1 text-sm text-secondary">請輸入標案登記的公務或廠商電子郵件。</p>
        <form onSubmit={handleManualLogin} className="mt-3 flex flex-wrap items-end gap-2">
          <label className="grid min-w-0 flex-1 gap-1 text-sm">電子郵件
            <input type="email" value={emailInput} autoComplete="username" placeholder="e.g. eng.wang@freeway.gov.tw"
              onChange={event => { setEmailInput(event.target.value); setError(""); }}
              className="review-control w-full min-w-0" />
          </label>
          <button type="submit" className="review-control review-primary">帳號登入</button>
          {error && <p role="alert" className="w-full text-sm text-tertiary">{error}</p>}
        </form>
      </section>
    </main>
  );
}
