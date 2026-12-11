import { HttpError } from "./http";
import { mutateDatabase, StorageConflict } from "./storage";
import type { AppDatabase, Submission, SubmissionVersion } from "./types";

export function versionsFor(db: AppDatabase, submission: Submission) {
  return db.submission_versions.filter((version) => version.submission_id === submission.submission_id);
}

export function requireReview(db: AppDatabase, submission: Submission, version: SubmissionVersion) {
  const current = versionsFor(db, submission).filter((item) => item.is_locked).at(-1);
  if (current?.version_id !== version.version_id || !["Submitted", "Reviewing"].includes(submission.status)) {
    throw new HttpError(409, "此版次目前無法編輯審查意見");
  }
}

export function requireCurrentDraft(db: AppDatabase, submission: Submission, version: SubmissionVersion) {
  if (version.is_locked || version.archived_draft_file_id || versionsFor(db, submission).at(-1)?.version_id !== version.version_id ||
      !["Draft", "Rejected"].includes(submission.status)) {
    throw new HttpError(409, "只能修改或提送目前未鎖定的草稿");
  }
}

export async function commit<T>(change: (db: AppDatabase) => T, file?: import("./storage").NewFile) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await mutateDatabase(change, file);
    } catch (error) {
      // Each retry reads the new D1 snapshot and rechecks the operation's guards.
      if (!(error instanceof StorageConflict)) throw error;
    }
  }
  throw new HttpError(409, "資料已更新，請重新整理後再試");
}
