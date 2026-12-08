import type { Font } from "@pdf-lib/fontkit";
export interface TextMeasure {
  width: number;
  lo: number;
  hi: number;
}
const measureCache = new WeakMap<Font, Map<string, TextMeasure>>();
const blockCache = new WeakMap<
  Font,
  Map<string, ReturnType<typeof makeBlock>>
>();
export function measureText(
  font: Font,
  text: string,
  size: number,
): TextMeasure {
  let cache = measureCache.get(font);
  if (!cache) {
    cache = new Map();
    measureCache.set(font, cache);
  }
  const key = size + "|" + text,
    cached = cache.get(key);
  if (cached) return cached;
  const run = font.layout(text),
    scale = size / font.unitsPerEm;
  let x = 0,
    y = 0,
    lo = Infinity,
    hi = -Infinity;
  run.glyphs.forEach((g, i) => {
    const p = run.positions[i];
    if (g.bbox.maxY > g.bbox.minY) {
      lo = Math.min(lo, y + p.yOffset + g.bbox.minY);
      hi = Math.max(hi, y + p.yOffset + g.bbox.maxY);
    }
    x += p.xAdvance;
    y += p.yAdvance;
  });
  const result = {
    width: x * scale,
    lo: Number.isFinite(lo) ? lo * scale : 0,
    hi: Number.isFinite(hi) ? hi * scale : 0,
  };
  cache.set(key, result);
  return result;
}
export function wrapCellText(
  font: Font,
  text: string,
  size: number,
  maxWidth: number,
  wrap = true,
): string[] {
  const output: string[] = [];
  for (const part of text.split("\n")) {
    if (!wrap) {
      output.push(part.trim());
      continue;
    }
    let line = "";
    const words = [
      ...part.trim().matchAll(/\([^()\n]*\)|[^()]+|[()]/g),
    ].flatMap(([s]) =>
      s.startsWith("(") && s.endsWith(")")
        ? [s]
        : [...new Intl.Segmenter("th", { granularity: "word" }).segment(s)].map(
            (v) => v.segment,
          ),
    );
    for (const segment of words) {
      if (measureText(font, line + segment, size).width <= maxWidth) {
        line += segment;
        continue;
      }
      if (line.trim()) output.push(line.trimEnd());
      line = "";
      if (measureText(font, segment, size).width <= maxWidth) {
        line = segment.trimStart();
        continue;
      }
      for (const { segment: g } of new Intl.Segmenter("th", {
        granularity: "grapheme",
      }).segment(segment)) {
        if (line && measureText(font, line + g, size).width > maxWidth) {
          output.push(line);
          line = "";
        }
        line += g;
      }
    }
    output.push(line.trimEnd());
  }
  return output;
}
function makeBlock(
  font: Font,
  text: string,
  size: number,
  maxWidth: number,
  wrap = true,
) {
  const lines = wrapCellText(font, text, size, maxWidth, wrap),
    metrics = lines.map((s) => measureText(font, s, size));
  const pitch = Math.max(
    size,
    ...metrics.slice(1).map((m, i) => m.hi - metrics[i].lo + 1),
  );
  const height =
    (lines.length - 1) * pitch + metrics[0].hi - metrics.at(-1)!.lo;
  return {
    lines,
    metrics,
    pitch,
    height,
    width: Math.max(...metrics.map((m) => m.width)),
  };
}
export function textBlock(
  font: Font,
  text: string,
  size: number,
  maxWidth: number,
  wrap = true,
) {
  let cache = blockCache.get(font);
  if (!cache) {
    cache = new Map();
    blockCache.set(font, cache);
  }
  const key = `${size}|${maxWidth.toFixed(3)}|${wrap}|${text}`,
    cached = cache.get(key);
  if (cached) return cached;
  const result = makeBlock(font, text, size, maxWidth, wrap);
  cache.set(key, result);
  return result;
}
export class PdfTextOverflowError extends Error {}

export function positionTextBlock(
  font: Font,
  text: string,
  size: number,
  box: { left: number; top: number; right: number; bottom: number },
  horizontal: "left" | "center" | "right" = "left",
  wrap = true,
  paddingX = 1,
  paddingY = 1,
  vertical: "top" | "center" | "bottom" = "center",
) {
  const b = textBlock(
    font,
    text,
    size,
    box.right - box.left - 2 * paddingX,
    wrap,
  );
  if (
    b.width > box.right - box.left - 2 * paddingX + 0.01 ||
    b.height > box.bottom - box.top - 2 * paddingY + 0.01
  )
    throw new PdfTextOverflowError(
      `ข้อความ ${size} pt ล้นกรอบ: ${text.slice(0, 35)}`,
    );
  const inkTop =
    vertical === "top"
      ? box.top + paddingY
      : vertical === "bottom"
        ? box.bottom - paddingY - b.height
        : box.top + (box.bottom - box.top - b.height) / 2;
  return {
    ...b,
    inkTop,
    inkBottom: inkTop + b.height,
    placements: b.lines.map((line, i) => ({
      text: line,
      x:
        horizontal === "center"
          ? (box.left + box.right - b.metrics[i].width) / 2
          : horizontal === "right"
            ? box.right - paddingX - b.metrics[i].width
            : box.left + paddingX,
      baselineTop: inkTop + b.metrics[0].hi + i * b.pitch,
    })),
  };
}
