"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight, Maximize2, Minimize2 } from "lucide-react";

interface PdfSource {
  name: string;
  id: string;
  page: number;
  pageCount?: number;
  setPage: (page: number) => void;
}

const modes = [
  { id: "submission", label: "廠商文件" },
  { id: "contract", label: "契約及規範原文" },
  { id: "compare", label: "並排比較" },
] as const;

export default function ReviewPdfReader({ submission, contract }: { submission: PdfSource; contract?: PdfSource }) {
  const [mode, setMode] = useState<(typeof modes)[number]["id"]>("submission");
  const [zoom, setZoom] = useState("fit");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState(false);
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    const update = () => setIsFullscreen(document.fullscreenElement === panel.current);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);

  async function toggleFullscreen() {
    setFullscreenError(false);
    try {
      if (document.fullscreenElement === panel.current) await document.exitFullscreen();
      else await panel.current?.requestFullscreen();
    } catch {
      setFullscreenError(true);
    }
  }

  const sources = mode === "submission" ? [submission] : mode === "compare" ? [submission, contract] : [contract];
  return (
    <section id="review-pdf" ref={panel} aria-label="PDF 閱讀區" className="scroll-mt-16 review-pdf-reader flex min-w-0 flex-col rounded-lg border border-border-subtle bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-3 py-2">
        <div role="group" aria-label="PDF 閱讀模式" className="flex flex-wrap gap-1">
          {modes.map(({ id, label }) => (
            <button type="button" key={id} aria-pressed={mode === id} onClick={() => setMode(id)}
              className={"review-control " + (mode === id ? "review-selected" : "")}>
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-sm">
            縮放
            <select className="review-control" aria-label="縮放" value={zoom} onChange={(event) => setZoom(event.target.value)}>
              <option value="fit">符合寬度</option>
              {[75, 100, 125, 150, 200].map(value => <option key={value} value={value}>{value}%</option>)}
            </select>
          </label>
          <button type="button" onClick={() => void toggleFullscreen()} className="review-control">
            {isFullscreen ? <Minimize2 size={16} aria-hidden /> : <Maximize2 size={16} aria-hidden />}
            {isFullscreen ? "結束全螢幕" : "全螢幕"}
          </button>
        </div>
        {fullscreenError && <p role="status" className="w-full text-sm text-secondary">瀏覽器無法全螢幕顯示。請使用各文件的「另開 PDF」。</p>}
      </div>
      <div className={"review-pdf-stage grid min-w-0 flex-1 gap-px bg-border-subtle " + (sources.length === 2 ? "md:grid-cols-2" : "")}>
        {sources.map((source, index) => source ? (
          <PdfDocument key={source.name} source={source} zoom={zoom} />
        ) : (
          <div key={index} className="grid min-h-32 place-items-center bg-surface-container-low px-4 text-center text-sm text-secondary">
            此項意見尚未連結契約或規範原文
          </div>
        ))}
      </div>
    </section>
  );
}

function PdfDocument({ source, zoom }: { source: PdfSource; zoom: string }) {
  const { id, name, page, pageCount, setPage } = source;
  const fileUrl = "/api/files/" + encodeURIComponent(id);
  const params = "#page=" + page + (zoom === "fit" ? "&view=FitH" : "&zoom=" + zoom);
  return (
    <section aria-label={name + " PDF"} className="flex min-w-0 flex-col bg-surface-container-low">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
        <span className="font-semibold">{name}</span>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="review-icon" aria-label={name + "上一頁"} disabled={page <= 1} onClick={() => setPage(page - 1)}>
            <ChevronLeft size={16} aria-hidden />
          </button>
          <span className="text-secondary">實體第 {page} 頁{pageCount ? "／" + pageCount : ""}</span>
          <button type="button" className="review-icon" aria-label={name + "下一頁"}
            disabled={pageCount !== undefined && page >= pageCount} onClick={() => setPage(page + 1)}>
            <ChevronRight size={16} aria-hidden />
          </button>
          <a className="review-control" href={fileUrl + params} target="_blank" rel="noopener noreferrer" aria-label={"另開" + name + " PDF"}>
            另開 PDF <ArrowUpRight size={15} aria-hidden />
          </a>
        </div>
      </div>
      <iframe key={id + params} title={name + " PDF 原文"} src={fileUrl + params} className="review-pdf-frame block w-full min-w-0 border-0 bg-white" />
    </section>
  );
}
