import { authorize, endpoint, HttpError, projectFor, submissionFor } from "@/lib/http";
import {
  AlignmentType,
  Document,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import { versionsFor } from "@/lib/workflow";

const DECISION_LABEL: Record<string, string> = {
  ADOPT: "已採納",
  MANUAL: "機關新增意見",
  REJECT: "不採納此意見",
  PENDING: "待人工確認",
};

export const GET = endpoint(async (req) => {
    const { user, db } = await authorize(req, "engineer");
    const query = new URL(req.url).searchParams;
    const submission = submissionFor(db, user, query.get("submission_id") ?? "");
    const project = projectFor(db, user, submission.project_id);
    const versionId = query.get("version_id");
    const format = (query.get("format") ?? "docx").toLowerCase();
    if (!["csv", "docx"].includes(format)) throw new HttpError(400, "不支援此匯出格式");
    const versions = versionsFor(db, submission).filter((v) => v.is_locked);
    const targetVersion = versionId ? versions.find((v) => v.version_id === versionId) : versions.at(-1);
    if (!targetVersion) throw new HttpError(404, "找不到正式版次");
    const findings = db.review_findings.filter((f) => f.version_id === targetVersion.version_id &&
      ["ADOPT", "MANUAL"].includes(f.engineer_decision) && f.engineer_comment.trim());
    const exception = targetVersion.vendor_exception;
    const clauseMap = new Map((targetVersion.review_basis ?? db.contract_clauses.filter((c) => c.project_id === submission.project_id))
      .map((c) => [c.clause_id, c]));
    if (format === "csv") {
      const escapeCsv = (val: string | number) => {
        const value = String(val ?? "");
        const safe = /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(value) ? "'" + value : value;
        return '"' + safe.replace(/"/g, '""') + '"';
      };
      const lines = [
        ["【Demo】交通部高速公路局文件審查意見表"],
        ["標案名稱", project?.project_name ?? ""],
        ["送審文件", `${submission.doc_title}（${targetVersion.version_label}）`],
        ["承攬廠商", project?.vendor_name ?? ""],
        ["審查工程司", project?.engineer_name ?? ""],
        ...(exception ? [["例外提送理由", exception.reason], ["例外提送佐證", exception.evidence]] : []),
        [],
        [
          "項次",
          "AI 判定",
          "文件頁碼",
          "契約規範依據",
          "機關審查意見",
          "廠商異議或補充說明",
          "人工審查狀態",
        ],
        ...findings.map((f, idx) => {
          const c = clauseMap.get(f.ref_clause_id);
          const basis = c ? `${c.doc_name} ${c.clause_number}` : "未指定條款";
          const opinion = f.engineer_comment.trim();
          return [
            idx + 1,
            f.engineer_decision === "MANUAL" ? "人工新增" : ({ RED: "不符", YELLOW: "疑義", GREEN: "合格" })[f.risk_level],
            f.vendor_page > 0 ? `第 ${f.vendor_page} 頁` : "未定位頁碼",
            basis,
            opinion,
            f.vendor_reply || "—",
            DECISION_LABEL[f.engineer_decision] ?? f.engineer_decision,
          ];
        }),
      ];

      const csvContent = "\uFEFF" + lines.map((r) => r.map(escapeCsv).join(",")).join("\r\n");
      return new Response(csvContent, {
        status: 200,
        headers: {
          "Cache-Control": "private, no-store",
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(
            `高公局審查意見表_${submission.submission_id}_${targetVersion.version_label}.csv`
          )}`,
        },
      });
    }

    // Word (.docx) export
    const makeCell = (text: string, bold = false, widthPct?: number) =>
      new TableCell({
        width: widthPct ? { size: widthPct, type: WidthType.PERCENTAGE } : undefined,
        children: [
          new Paragraph({
            children: [
              new TextRun({
                text,
                bold,
                size: 20,
                font: "Microsoft JhengHei",
              }),
            ],
          }),
        ],
      });

    const headerRow = new TableRow({
      children: [
        makeCell("項次", true, 7),
        makeCell("頁碼", true, 10),
        makeCell("契約規範依據", true, 22),
        makeCell("機關審查意見", true, 36),
        makeCell("廠商異議或補充說明／人工審查狀態", true, 25),
      ],
    });

    const dataRows = findings.map((f, idx) => {
      const c = clauseMap.get(f.ref_clause_id);
      const basis = c ? `${c.doc_name}\n${c.clause_number}` : "未指定條款";
      const opinion = f.engineer_comment.trim();
      const replyAndDecision = `${f.vendor_reply ? `廠商：${f.vendor_reply}\n` : ""}【${
        DECISION_LABEL[f.engineer_decision] ?? f.engineer_decision
      }】`;

      return new TableRow({
        children: [
          makeCell(String(idx + 1)),
          makeCell(f.vendor_page > 0 ? `P.${f.vendor_page}` : "未定位頁碼"),
          makeCell(basis),
          makeCell(opinion),
          makeCell(replyAndDecision),
        ],
      });
    });

    const doc = new Document({
      sections: [
        {
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: 200 },
              children: [
                new TextRun({
                  text: "【Demo】交通部高速公路局 廠商送審文件審查意見表",
                  bold: true,
                  size: 32,
                  font: "Microsoft JhengHei",
                }),
              ],
            }),
            new Paragraph({
              spacing: { after: 80 },
              children: [
                new TextRun({
                  text: `標案名稱：${project?.project_name ?? ""}${project?.procurement_number ? "（" + project.procurement_number + "）" : ""}`,
                  size: 22,
                  font: "Microsoft JhengHei",
                }),
              ],
            }),
            new Paragraph({
              spacing: { after: 80 },
              children: [
                new TextRun({
                  text: `送審文件：${submission.doc_title}　版次：${targetVersion.version_label}　提送時間：${
                    targetVersion.submitted_at ?? targetVersion.uploaded_at
                  }`,
                  size: 22,
                  font: "Microsoft JhengHei",
                }),
              ],
            }),
            new Paragraph({
              spacing: { after: 200 },
              children: [
                new TextRun({
                  text: `承攬廠商：${project?.vendor_name ?? ""}　審查工程司：${
                    project?.engineer_name ?? ""
                  }`,
                  size: 22,
                  font: "Microsoft JhengHei",
                }),
              ],
            }),
            ...(exception ? [
              new Paragraph({ text: "廠商例外提送理由：" + exception.reason }),
              new Paragraph({ text: "廠商例外提送佐證：" + exception.evidence }),
            ] : []),
            new Table({
              width: { size: 100, type: WidthType.PERCENTAGE },
              rows: [headerRow, ...dataRows],
            }),
          ],
        },
      ],
    });

    const buffer = await Packer.toBuffer(doc);
    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Cache-Control": "private, no-store",
          "Content-Type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(
          `高公局審查意見表_${submission.submission_id}_${targetVersion.version_label}.docx`
        )}`,
      },
    });
});
