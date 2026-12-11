import { createHash } from "node:crypto";
import baseline from "../../evaluation/corpus/v1/manifest.json";
import pageIndex from "../../evaluation/corpus/page-index-v1/manifest.json";
import versionPair from "../../evaluation/corpus/version-pair-v1/manifest.json";
import type { ContractClause } from "./types";

const corpora = [baseline, pageIndex, versionPair];
const submissions = new Set(corpora.flatMap((corpus) => corpus.documents.map((item) => item.sha256)));
const contracts = new Map(corpora.map((corpus) => [corpus.contract.sha256, corpus.clauses]));

export function pdfSha256(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

export function isApprovedSubmission(sha256: string) {
  return submissions.has(sha256);
}

export function approvedContract(sha256: string) {
  return contracts.get(sha256);
}

export function approvedReferences(clauses: ContractClause[]) {
  return clauses.flatMap((clause) => {
    if (!clause.allow_ai_reference || !clause.ai_source_sha256) return [];
    const entries = approvedContract(clause.ai_source_sha256);
    const ref = entries?.find((entry) => entry.clauseId === clause.clause_number &&
      entry.physicalPage === clause.page_number && entry.text === clause.content_text);
    return ref ? [{ ...clause, doc_name: "合成契約", content_text: ref.text }] : [];
  });
}
