import fs from "fs/promises";
import path from "path";
import { google } from "googleapis";
import { Readable } from "stream";
import { createInitialDemoDb } from "../src/lib/demo-seed";
import {
  AppDatabase,
  ContractClause,
  Project,
  ReviewFinding,
  Submission,
  SubmissionVersion,
  SystemConfigStatus,
  VersionDiffLog,
} from "../src/lib/types";

const DATA_DIR = path.join(process.cwd(), ".legacy-local");
const DB_FILE = path.join(DATA_DIR, "db.json");
const FILES_DIR = path.join(DATA_DIR, "files");

const DEMO_PDF_MAP: Record<string, string> = {
  "demo-contract-03310": "contract_03310.pdf",
  "demo-vendor-v1": "vendor_v1_plan.pdf",
  "demo-vendor-v2": "vendor_v2_plan.pdf",
  "demo-contract-02742": "contract_02742.pdf",
  "demo-vendor-prj2": "vendor_prj2_plan.pdf",
};

export function getConfigStatus(): SystemConfigStatus {
  const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY?.trim());
  const hasGoogleSheets = Boolean(
    process.env.GOOGLE_SPREADSHEET_ID?.trim() &&
      process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim() &&
      process.env.GOOGLE_PRIVATE_KEY?.trim()
  );
  const hasGoogleDrive = Boolean(
    process.env.DRIVE_CONTRACTS_FOLDER_ID?.trim() &&
      process.env.DRIVE_SUBMISSIONS_FOLDER_ID?.trim() &&
      process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim() &&
      process.env.GOOGLE_PRIVATE_KEY?.trim()
  );
  return {
    mode: hasGoogleSheets && hasGoogleDrive ? "cloud" : "demo",
    hasGeminiKey,
    hasGoogleSheets,
    hasGoogleDrive,
  };
}

function getGoogleAuth() {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim();
  const rawKey = process.env.GOOGLE_PRIVATE_KEY?.trim();
  if (!email || !rawKey) {
    throw new Error("Missing Google Service Account credentials");
  }
  const privateKey = rawKey.replace(/\\n/g, "\n");
  return new google.auth.JWT({
    email,
    key: privateKey,
    scopes: [
      "https://www.googleapis.com/auth/spreadsheets",
      "https://www.googleapis.com/auth/drive",
    ],
  });
}

async function ensureLocalDataDir() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.mkdir(FILES_DIR, { recursive: true });
}

async function readLocalDb(): Promise<AppDatabase> {
  await ensureLocalDataDir();
  try {
    const raw = await fs.readFile(DB_FILE, "utf-8");
    return JSON.parse(raw) as AppDatabase;
  } catch {
    const seed = createInitialDemoDb();
    await fs.writeFile(DB_FILE, JSON.stringify(seed, null, 2), "utf-8");
    return seed;
  }
}

async function writeLocalDb(db: AppDatabase): Promise<void> {
  await ensureLocalDataDir();
  await fs.writeFile(DB_FILE, JSON.stringify(db, null, 2), "utf-8");
}

function parseBool(v: string | undefined): boolean {
  return String(v ?? "").toUpperCase() === "TRUE";
}

function parseNum(v: string | undefined, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

const SHEET_NOTES = new Set([
  "標案代碼（主鍵）",
  "條文流水號",
  "送審案件編號",
  "版次流水號",
  "意見項目流水號",
  "差異比對流水號",
]);

async function readSheetRows(
  sheets: ReturnType<typeof google.sheets>,
  spreadsheetId: string,
  tabName: string
): Promise<string[][]> {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${tabName}!A1:Z`,
  });
  const rows = (res.data.values ?? []) as string[][];
  if (rows.length <= 1) return [];
  // Skip header row (index 0) and optional Chinese note row (index 1)
  return rows.slice(1).filter((r) => r.length > 0 && r[0] && !SHEET_NOTES.has(r[0]));
}

export async function loadDatabase(): Promise<AppDatabase> {
  const cfg = getConfigStatus();
  if (cfg.mode !== "cloud") {
    return readLocalDb();
  }

  const auth = getGoogleAuth();
  const sheets = google.sheets({ version: "v4", auth });
  const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID!.trim();

  const [projRows, clauseRows, subRows, verRows, fndRows, diffRows] =
    await Promise.all([
      readSheetRows(sheets, spreadsheetId, "Projects"),
      readSheetRows(sheets, spreadsheetId, "Contract_Clauses"),
      readSheetRows(sheets, spreadsheetId, "Submissions"),
      readSheetRows(sheets, spreadsheetId, "Submission_Versions"),
      readSheetRows(sheets, spreadsheetId, "Review_Findings"),
      readSheetRows(sheets, spreadsheetId, "Version_Diff_Logs"),
    ]);

  return {
    projects: projRows.map((r) => ({
      project_id: r[0] ?? "",
      project_name: r[1] ?? "",
      vendor_email: r[2] ?? "",
      vendor_name: r[3] ?? "",
      engineer_email: r[4] ?? "",
      engineer_name: r[5] ?? "",
    })),
    contract_clauses: clauseRows.map((r) => ({
      clause_id: r[0] ?? "",
      project_id: r[1] ?? "",
      doc_name: r[2] ?? "",
      drive_file_id: r[3] ?? "",
      clause_number: r[4] ?? "",
      content_text: r[5] ?? "",
      page_number: parseNum(r[6], 1),
    })),
    submissions: subRows.map((r) => ({
      submission_id: r[0] ?? "",
      project_id: r[1] ?? "",
      doc_title: r[2] ?? "",
      current_version: r[3] ?? "Draft",
      status: (r[4] as Submission["status"]) ?? "Draft",
      submitted_at: r[5] ?? "",
    })),
    submission_versions: verRows.map((r) => ({
      version_id: r[0] ?? "",
      submission_id: r[1] ?? "",
      version_label: r[2] ?? "",
      drive_file_id: r[3] ?? "",
      is_locked: parseBool(r[4]),
      ocr_confidence: parseNum(r[5], 95),
      uploaded_by: r[6] ?? "",
      uploaded_at: r[7] ?? "",
    })),
    review_findings: fndRows.map((r) => ({
      finding_id: r[0] ?? "",
      version_id: r[1] ?? "",
      risk_level: (r[2] as ReviewFinding["risk_level"]) ?? "YELLOW",
      category: r[3] ?? "",
      ai_description: r[4] ?? "",
      vendor_page: parseNum(r[5], 0),
      ref_clause_id: r[6] ?? "",
      vendor_reply: r[7] ?? "",
      engineer_decision: (r[8] as ReviewFinding["engineer_decision"]) ?? "PENDING",
      engineer_comment: r[9] ?? "",
    })),
    version_diff_logs: diffRows.map((r) => ({
      diff_id: r[0] ?? "",
      from_version_id: r[1] ?? "",
      to_version_id: r[2] ?? "",
      ref_finding_id: r[3] ?? "NONE",
      fix_status: (r[4] as VersionDiffLog["fix_status"]) ?? "FIXED",
      diff_summary: r[5] ?? "",
    })),
  };
}

async function replaceSheetData(
  sheets: ReturnType<typeof google.sheets>,
  spreadsheetId: string,
  tabName: string,
  rows: (string | number | boolean)[][]
) {
  await sheets.spreadsheets.values.clear({
    spreadsheetId,
    range: `${tabName}!A3:Z`,
  });
  if (rows.length > 0) {
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `${tabName}!A3`,
      valueInputOption: "RAW",
      requestBody: {
        values: rows.map((r) => r.map((cell) => String(cell))),
      },
    });
  }
}

export async function saveDatabase(db: AppDatabase): Promise<void> {
  const cfg = getConfigStatus();
  if (cfg.mode !== "cloud") {
    await writeLocalDb(db);
    return;
  }

  const auth = getGoogleAuth();
  const sheets = google.sheets({ version: "v4", auth });
  const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID!.trim();

  await Promise.all([
    replaceSheetData(
      sheets,
      spreadsheetId,
      "Projects",
      db.projects.map((p: Project) => [
        p.project_id,
        p.project_name,
        p.vendor_email,
        p.vendor_name,
        p.engineer_email,
        p.engineer_name,
      ])
    ),
    replaceSheetData(
      sheets,
      spreadsheetId,
      "Contract_Clauses",
      db.contract_clauses.map((c: ContractClause) => [
        c.clause_id,
        c.project_id,
        c.doc_name,
        c.drive_file_id,
        c.clause_number,
        c.content_text,
        c.page_number,
      ])
    ),
    replaceSheetData(
      sheets,
      spreadsheetId,
      "Submissions",
      db.submissions.map((s: Submission) => [
        s.submission_id,
        s.project_id,
        s.doc_title,
        s.current_version,
        s.status,
        s.submitted_at,
      ])
    ),
    replaceSheetData(
      sheets,
      spreadsheetId,
      "Submission_Versions",
      db.submission_versions.map((v: SubmissionVersion) => [
        v.version_id,
        v.submission_id,
        v.version_label,
        v.drive_file_id,
        v.is_locked ? "TRUE" : "FALSE",
        v.ocr_confidence ?? "",
        v.uploaded_by,
        v.uploaded_at,
      ])
    ),
    replaceSheetData(
      sheets,
      spreadsheetId,
      "Review_Findings",
      db.review_findings.map((f: ReviewFinding) => [
        f.finding_id,
        f.version_id,
        f.risk_level,
        f.category,
        f.ai_description,
        f.vendor_page,
        f.ref_clause_id,
        f.vendor_reply,
        f.engineer_decision,
        f.engineer_comment,
      ])
    ),
    replaceSheetData(
      sheets,
      spreadsheetId,
      "Version_Diff_Logs",
      db.version_diff_logs.map((d: VersionDiffLog) => [
        d.diff_id,
        d.from_version_id,
        d.to_version_id,
        d.ref_finding_id,
        d.fix_status,
        d.diff_summary,
      ])
    ),
  ]);
}

export async function resetDemoDatabase(): Promise<AppDatabase> {
  const seed = createInitialDemoDb();
  await saveDatabase(seed);
  return seed;
}

export async function savePdfFile(
  buffer: Buffer,
  fileName: string,
  folderType: "contracts" | "submissions"
): Promise<string> {
  const cfg = getConfigStatus();
  if (cfg.mode !== "cloud") {
    await ensureLocalDataDir();
    const id = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    await fs.writeFile(path.join(FILES_DIR, `${id}.pdf`), buffer);
    return id;
  }

  const auth = getGoogleAuth();
  const drive = google.drive({ version: "v3", auth });
  const parentId =
    folderType === "contracts"
      ? process.env.DRIVE_CONTRACTS_FOLDER_ID!.trim()
      : process.env.DRIVE_SUBMISSIONS_FOLDER_ID!.trim();

  const created = await drive.files.create({
    requestBody: {
      name: fileName,
      parents: [parentId],
      mimeType: "application/pdf",
    },
    media: {
      mimeType: "application/pdf",
      body: Readable.from(buffer),
    },
    fields: "id",
  });

  const fileId = created.data.id;
  if (!fileId) {
    throw new Error("Google Drive upload returned no file ID");
  }



  return fileId;
}

export async function readPdfBuffer(fileId: string): Promise<Buffer | null> {
  if (DEMO_PDF_MAP[fileId]) {
    const p = path.join(process.cwd(), "public", "demo-pdfs", DEMO_PDF_MAP[fileId]);
    try {
      return await fs.readFile(p);
    } catch {
      return null;
    }
  }

  if (fileId.startsWith("local-")) {
    try {
      return await fs.readFile(path.join(FILES_DIR, `${fileId}.pdf`));
    } catch {
      return null;
    }
  }

  const cfg = getConfigStatus();
  if (cfg.mode === "cloud") {
    try {
      const auth = getGoogleAuth();
      const drive = google.drive({ version: "v3", auth });
      const res = await drive.files.get(
        { fileId, alt: "media" },
        { responseType: "arraybuffer" }
      );
      return Buffer.from(res.data as ArrayBuffer);
    } catch {
      return null;
    }
  }

  return null;
}



