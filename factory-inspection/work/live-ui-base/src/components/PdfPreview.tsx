import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "lucide-react";
import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
} from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { ErrorBox, Loading } from "./UI";
GlobalWorkerOptions.workerSrc = workerUrl;
export default function PdfPreview({ url }: { url: string }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null),
    [pageNumber, setPageNumber] = useState(1),
    [zoom, setZoom] = useState(1),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(""),
    canvas = useRef<HTMLCanvasElement>(null),
    container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let active = true;
    setPdf(null);
    setPageNumber(1);
    setError("");
    setBusy(true);
    const loading = getDocument({
      url,
      useWasm: false,
      useSystemFonts: false,
    });
    loading.promise
      .then((doc) => {
        if (active) setPdf(doc);
      })
      .catch((e) => {
        if (active) {
          setError(e instanceof Error ? e.message : String(e));
          setBusy(false);
        }
      });
    return () => {
      active = false;
      void loading.destroy();
    };
  }, [url]);
  useEffect(() => {
    if (!pdf || !canvas.current || !container.current) return;
    let cancelled = false;
    let cancelRender: (() => void) | undefined;
    setBusy(true);
    const draw = async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;
        const natural = page.getViewport({ scale: 1 }),
          width = Math.max(250, container.current!.clientWidth - 32),
          scale = (width / natural.width) * zoom,
          viewport = page.getViewport({ scale }),
          pixelRatio = Math.min(window.devicePixelRatio || 1, 2),
          target = canvas.current!;
        target.width = Math.floor(viewport.width * pixelRatio);
        target.height = Math.floor(viewport.height * pixelRatio);
        target.style.width = `${viewport.width}px`;
        target.style.height = `${viewport.height}px`;
        const context = target.getContext("2d");
        if (!context) throw new Error("เบราว์เซอร์ไม่รองรับการแสดงเอกสาร");
        const render = page.render({
          canvas: target,
          canvasContext: context,
          viewport,
          transform: [pixelRatio, 0, 0, pixelRatio, 0, 0],
        });
        cancelRender = () => render.cancel();
        await render.promise;
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setBusy(false);
      }
    };
    void draw();
    return () => {
      cancelled = true;
      cancelRender?.();
    };
  }, [pdf, pageNumber, zoom]);
  return (
    <div className="pdf-viewer">
      <div className="pdf-toolbar">
        <button
          className="icon-button"
          aria-label="หน้าก่อนหน้า"
          disabled={pageNumber <= 1 || busy}
          onClick={() => setPageNumber((n) => n - 1)}
        >
          <ChevronLeft size={18} />
        </button>
        <span>
          หน้า {pageNumber} / {pdf?.numPages ?? "…"}
        </span>
        <button
          className="icon-button"
          aria-label="หน้าถัดไป"
          disabled={!pdf || pageNumber >= pdf.numPages || busy}
          onClick={() => setPageNumber((n) => n + 1)}
        >
          <ChevronRight size={18} />
        </button>
        <span className="toolbar-divider" />
        <button
          className="icon-button"
          aria-label="ย่อเอกสาร"
          disabled={zoom <= 0.5 || busy}
          onClick={() => setZoom((z) => z - 0.25)}
        >
          <ZoomOut size={18} />
        </button>
        <span title="ซูมแสดงผลเทียบกับพอดีความกว้าง ไม่เปลี่ยนขนาดตัวอักษรใน PDF หรือสเกลพิมพ์">
          {Math.round(zoom * 100)}% · พอดีหน้า
        </span>
        <button
          className="icon-button"
          aria-label="ขยายเอกสาร"
          disabled={zoom >= 2 || busy}
          onClick={() => setZoom((z) => z + 0.25)}
        >
          <ZoomIn size={18} />
        </button>
      </div>
      <ErrorBox message={error} />
      {busy && <Loading />}
      <div className="pdf-canvas-container" ref={container}>
        <canvas aria-label={`เอกสาร PDF หน้า ${pageNumber}`} ref={canvas} />
      </div>
    </div>
  );
}
