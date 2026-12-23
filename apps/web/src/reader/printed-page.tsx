import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useRef, useState } from "react";
import { paths } from "../api.ts";

let opened: { bookId: number; file: Promise<PDFDocumentProxy> } | null = null;

/** The book's PDF. pdf.js is large, so it loads with the first printed page; it reads only the parts it needs. */
function open(bookId: number): Promise<PDFDocumentProxy> {
  if (opened?.bookId === bookId) return opened.file;
  void opened?.file.then((f) => f.loadingTask.destroy(), () => {});
  const file = (async () => {
    const [pdf, worker] = await Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]);
    pdf.GlobalWorkerOptions.workerSrc = worker.default;
    return pdf.getDocument({ url: paths.file(bookId), disableAutoFetch: true, disableStream: true }).promise;
  })();
  opened = { bookId, file };
  file.catch(() => { if (opened?.file === file) opened = null; });
  return file;
}

export function PrintedPage({ bookId, page }: { bookId: number; page: number }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  const [state, setState] = useState<"waiting" | "drawn" | "failed">("waiting");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const seen = new IntersectionObserver(([e]) => { if (e!.isIntersecting) setNear(true); }, { rootMargin: "600px" });
    seen.observe(box.current!);
    return () => seen.disconnect();
  }, []);

  useEffect(() => {
    if (!near) return;
    let stop = () => {}, on = true;
    (async () => {
      const sheet = await (await open(bookId)).getPage(page);
      if (!on) return;
      const size = sheet.getViewport({ scale: 1 });
      const width = box.current!.clientWidth * Math.min(devicePixelRatio, 2);
      const viewport = sheet.getViewport({ scale: width / size.width });
      const c = canvas.current!;
      c.width = Math.round(viewport.width);
      c.height = Math.round(viewport.height);
      const task = sheet.render({ canvas: c, viewport });
      stop = () => task.cancel();
      await task.promise;
      if (on) setState("drawn");
    })().catch(() => { if (on) setState("failed"); });
    return () => { on = false; stop(); };
  }, [near, bookId, page, attempt]);

  return (
    <div className="printed" ref={box} style={state === "drawn" ? undefined : { aspectRatio: "1 / 1.414" }}>
      <canvas ref={canvas} role="img" aria-label={`Page ${page} as printed`} hidden={state === "failed"} />
      {state === "failed" && <p>The printed page did not load. <button className="under" onClick={() => { setState("waiting"); setAttempt(attempt + 1); }}>Try again</button></p>}
    </div>
  );
}
