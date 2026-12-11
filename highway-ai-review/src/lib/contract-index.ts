import { normalizeEvidenceText, type IndexedPage } from "./pdf-index";

export interface ContractExcerpt {
  id: string;
  content_text: string;
  page_number: number;
  page_end: number;
}

const heading = /^(?:第[零〇一二三四五六七八九十百千0-9]+條(?:之[零〇一二三四五六七八九十百千0-9]+)?\s*|\d+(?:[.．-]\d+){1,5}\s+\p{Script=Han}|[一二三四五六七八九十]+、\s*\p{Script=Han}|\d+[.．、]\s+\p{Script=Han})/u;
const requirement = /應|必須|不得|禁止|至少|上限|下限|以內|以上|以下|超過|未達|小於|大於|期程|每月|每年/u;

export function contractExcerpts(pages: IndexedPage[]) {
  const excerpts: ContractExcerpt[] = [];
  let current: { page: number; line: string }[] = [];
  let omitted = 0;
  function finish(complete: boolean) {
    const content = current.map(({ line }) => line).join(" ");
    if (requirement.test(content)) {
      if (!complete || content.length < 12 || Buffer.byteLength(content) > 3_200) omitted++;
      else excerpts.push({ id: "R" + (excerpts.length + 1), content_text: content,
        page_number: current[0].page, page_end: current[current.length - 1].page });
    }
    current = [];
  }

  for (const page of pages) {
    for (const line of page.lines ?? [page.text]) {
      if (heading.test(line) && current.length) finish(true);
      current.push({ page: page.page, line });
    }
  }
  finish(/[。！？；）」】]$/u.test(current.at(-1)?.line ?? ""));
  return { excerpts, omitted };
}

export function verifyContractExcerpt(pages: IndexedPage[], start: number, end: number, quotation: string) {
  const sought = normalizeEvidenceText(quotation);
  if (!sought) return false;
  const selected = pages.slice(start - 1, end);
  if (selected.length !== end - start + 1 || !selected[0]?.text || !selected.at(-1)?.text) return false;
  const source = selected.map(page => page.text).join(" ");
  if (start === end) return source.includes(sought);
  const offset = source.indexOf(sought);
  const lastPageStart = source.length - selected.at(-1)!.text.length;
  return offset >= 0 && offset < selected[0].text.length && offset + sought.length > lastPageStart;
}
