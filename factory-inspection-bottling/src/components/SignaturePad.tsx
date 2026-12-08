import { useEffect, useRef, useState } from "react";
import { Eye, PenLine, RotateCcw, Undo2 } from "lucide-react";
import { normalizeSignature } from "../lib/signature-image";
import type { SignatureImage } from "../types";
type Point = { x: number; y: number };
export default function SignaturePad({
  onPreview,
  onError,
  onChange,
}: {
  onPreview: (image: SignatureImage) => void;
  onError: (e: unknown) => void;
  onChange: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    strokes = useRef<Point[][]>([]),
    drawing = useRef(false),
    activePointer = useRef<number | null>(null),
    [count, setCount] = useState(0);
  const redraw = () => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.strokeStyle = "#142e26";
    ctx.fillStyle = "#142e26";
    ctx.lineWidth = 2.5 * (c.width / Math.max(1, c.clientWidth));
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const stroke of strokes.current) {
      if (stroke.length === 1) {
        ctx.beginPath();
        ctx.arc(
          stroke[0].x * c.width,
          stroke[0].y * c.height,
          ctx.lineWidth / 2,
          0,
          Math.PI * 2,
        );
        ctx.fill();
        continue;
      }
      ctx.beginPath();
      stroke.forEach((p, i) => {
        if (i === 0) ctx.moveTo(p.x * c.width, p.y * c.height);
        else ctx.lineTo(p.x * c.width, p.y * c.height);
      });
      ctx.stroke();
    }
  };
  useEffect(() => {
    const c = canvas.current!;
    const resize = () => {
      const bounds = c.getBoundingClientRect(),
        ratio = Math.min(window.devicePixelRatio || 1, 2);
      c.width = Math.round(bounds.width * ratio);
      c.height = Math.round(bounds.height * ratio);
      redraw();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(c);
    return () => observer.disconnect();
  }, []);
  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
      y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)),
    };
  };
  return (
    <div className="signature-pad">
      <div className="signature-pad-caption">
        <PenLine size={16} />
        เซ็นในกรอบด้วยนิ้ว เมาส์ หรือปากกา
      </div>
      <canvas
        ref={canvas}
        aria-label="พื้นที่วาดลายเซ็น"
        role="img"
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary || drawing.current) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          drawing.current = true;
          activePointer.current = e.pointerId;
          strokes.current.push([point(e)]);
          onChange();
          setCount(strokes.current.length);
          redraw();
        }}
        onPointerMove={(e) => {
          if (!drawing.current || e.pointerId !== activePointer.current) return;
          e.preventDefault();
          const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
          for (const event of events.length ? events : [e.nativeEvent]) {
            const r = e.currentTarget.getBoundingClientRect();
            strokes.current.at(-1)!.push({
              x: Math.max(0, Math.min(1, (event.clientX - r.left) / r.width)),
              y: Math.max(0, Math.min(1, (event.clientY - r.top) / r.height)),
            });
          }
          redraw();
        }}
        onPointerUp={(e) => {
          if (e.pointerId !== activePointer.current) return;
          drawing.current = false;
          activePointer.current = null;
          redraw();
        }}
        onPointerCancel={(e) => {
          if (e.pointerId !== activePointer.current) return;
          drawing.current = false;
          activePointer.current = null;
        }}
        onLostPointerCapture={() => {
          drawing.current = false;
          activePointer.current = null;
        }}
      />
      <div className="signature-pad-actions">
        <button
          className="button"
          disabled={!count}
          onClick={() => {
            strokes.current = [];
            setCount(0);
            redraw();
            onChange();
          }}
        >
          <RotateCcw size={16} />
          ล้าง / เซ็นใหม่
        </button>
        <button
          className="button"
          disabled={!count}
          onClick={() => {
            strokes.current.pop();
            onChange();
            setCount(strokes.current.length);
            redraw();
          }}
        >
          <Undo2 size={16} />
          ย้อนเส้นล่าสุด
        </button>
        <button
          className="button primary"
          disabled={!count}
          onClick={async () => {
            try {
              onPreview(await normalizeSignature(canvas.current!));
            } catch (e) {
              onError(e);
            }
          }}
        >
          <Eye size={16} />
          ดูตัวอย่าง
        </button>
      </div>
    </div>
  );
}
