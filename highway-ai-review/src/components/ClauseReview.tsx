import type { ContractClause, SubmissionVersion } from "@/lib/types";

const labels = { COMPLIANT: "有符合證據", CONCERN: "有差異或缺漏疑義", UNRESOLVED: "待人工確認" };

export default function ClauseReview({ version, clauses }: {
  version: SubmissionVersion;
  clauses: ReadonlyMap<string, ContractClause>;
}) {
  const checked = version.clause_review;
  if (!checked?.length) return null;
  return (
    <details className="rounded border border-outline-variant/60 p-3 text-sm">
      <summary className="cursor-pointer font-semibold">契約逐條檢核</summary>
      <ul className="mt-2 space-y-2">
        {checked.map(({ clause_id, status, finding_ids }) => {
          const clause = clauses.get(clause_id);
          return (
            <li key={clause_id}>
              {clause ? <a className="underline" target="_blank" rel="noopener noreferrer"
                href={`/api/files/${clause.drive_file_id}#page=${clause.page_number}`}>{clause.clause_number} · 契約實體第 {clause.page_number} 頁</a>
                : <span>條款待確認</span>}
              <span> · {labels[status]}</span>
              {finding_ids.length > 0 && <details className="text-xs text-secondary">
                <summary className="cursor-pointer">意見識別碼</summary>
                <p className="break-all">{finding_ids.join("、")}</p>
              </details>}
            </li>
          );
        })}
      </ul>
    </details>
  );
}
