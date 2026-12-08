import upng from "@pdf-lib/upng";
import type { SignatureImage } from "../types";

// A print-only copy. The stored snapshot retains its original pixels and colour.
export function signatureInkForPdf(signature: SignatureImage) {
  const bytes = Uint8Array.from(atob(signature.signatureImage.slice(22)), (c) =>
    c.charCodeAt(0),
  );
  const { width, height } = signature;
  const image = upng.decode(bytes.buffer);
  if (image.width !== width || image.height !== height)
    throw Error("ขนาดภาพลายเซ็นไม่ตรงกับข้อมูลที่บันทึก");
  const rgba = new Uint8Array(upng.toRGBA8(image)[0]);
  const ink = new Uint8Array(width * height);
  let left = width,
    top = height,
    right = -1,
    bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x,
        i = 4 * index;
      const luminance =
        0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2];
      const opacity = rgba[i + 3] * (1 - luminance / 255);
      if (opacity < 12) continue;
      ink[index] = Math.min(
        255,
        Math.round(Math.sqrt(opacity / 255) * 255 * 1.12),
      );
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < left) return { bytes, width, height };

  const radius = Math.max(
    1,
    Math.min(4, Math.round(Math.max(right - left, bottom - top) / 90)),
  );
  const outWidth = right - left + 1 + 2 * radius;
  const outHeight = bottom - top + 1 + 2 * radius;
  const output = new Uint8Array(outWidth * outHeight * 4);
  for (let y = 0; y < outHeight; y++) {
    for (let x = 0; x < outWidth; x++) {
      const sx = left + x - radius,
        sy = top + y - radius;
      let alpha =
        sx >= 0 && sx < width && sy >= 0 && sy < height
          ? ink[sy * width + sx]
          : 0;
      for (let dy = -radius; dy <= radius; dy++) {
        const row = sy + dy;
        if (row < 0 || row >= height) continue;
        const dx = Math.floor(Math.sqrt(radius * radius - dy * dy));
        for (
          let col = Math.max(0, sx - dx);
          col <= Math.min(width - 1, sx + dx);
          col++
        )
          alpha = Math.max(alpha, ink[row * width + col] * 0.72);
      }
      output[4 * (y * outWidth + x) + 3] = Math.round(alpha);
    }
  }
  return {
    bytes: new Uint8Array(
      upng.encode([output.buffer], outWidth, outHeight, 0),
    ),
    width: outWidth,
    height: outHeight,
  };
}

export type FittedSignature = {
  bytes: Uint8Array;
  /** Printed size in PDF points, already fitted inside the requested box. */
  width: number;
  height: number;
};

// Renders a print copy sized for one box: crops to the ink, scales down with
// max-pooling so thin strokes survive, then thickens strokes to a minimum
// printed width. Small daily cells stay legible instead of fading to hairlines.
export function signatureForBox(
  signature: SignatureImage,
  boxWidth: number,
  boxHeight: number,
  options: { pxPerPt?: number; minStrokePt?: number; penPx?: number } = {},
): FittedSignature {
  const pxPerPt = options.pxPerPt ?? 6,
    minStrokePt = options.minStrokePt ?? 0.6,
    penPx = options.penPx ?? 4;
  if (!(boxWidth > 0 && boxHeight > 0)) throw Error("กรอบลายเซ็นไม่ถูกต้อง");
  const bytes = Uint8Array.from(atob(signature.signatureImage.slice(22)), (c) =>
    c.charCodeAt(0),
  );
  const { width, height } = signature;
  const image = upng.decode(bytes.buffer);
  if (image.width !== width || image.height !== height)
    throw Error("ขนาดภาพลายเซ็นไม่ตรงกับข้อมูลที่บันทึก");
  const rgba = new Uint8Array(upng.toRGBA8(image)[0]);
  const ink = new Uint8Array(width * height);
  let left = width,
    top = height,
    right = -1,
    bottom = -1;
  for (let i = 0; i < width * height; i++) {
    const p = 4 * i;
    const luminance =
      0.2126 * rgba[p] + 0.7152 * rgba[p + 1] + 0.0722 * rgba[p + 2];
    const opacity = rgba[p + 3] * (1 - luminance / 255);
    if (opacity < 12) continue;
    ink[i] = Math.min(255, Math.round(Math.sqrt(opacity / 255) * 255 * 1.15));
    const x = i % width,
      y = (i - x) / width;
    if (x < left) left = x;
    if (x > right) right = x;
    if (y < top) top = y;
    if (y > bottom) bottom = y;
  }
  if (right < left) throw Error("ภาพลายเซ็นไม่มีเส้น");
  const cropW = right - left + 1,
    cropH = bottom - top + 1;
  const fit = (w: number, h: number) =>
    Math.max(0.001, Math.min(w / cropW, h / cropH)) * pxPerPt;
  const radiusFor = (k: number) =>
    Math.max(0, Math.round((minStrokePt * pxPerPt - Math.max(1, penPx * k)) / 2));
  // Reserve room for thickening so the outer stroke edge stays inside the box.
  const radius = radiusFor(fit(boxWidth, boxHeight));
  const pad = (2 * radius) / pxPerPt;
  const k = fit(boxWidth - pad, boxHeight - pad); // output px per source px
  const innerW = Math.max(1, Math.round(cropW * k)),
    innerH = Math.max(1, Math.round(cropH * k));
  const outW = innerW + 2 * radius,
    outH = innerH + 2 * radius;
  const pooled = new Uint8Array(innerW * innerH);
  for (let oy = 0; oy < innerH; oy++) {
    const y0 = top + Math.floor((oy * cropH) / innerH),
      y1 = top + Math.max(Math.floor(((oy + 1) * cropH) / innerH), y0 - top + 1);
    for (let ox = 0; ox < innerW; ox++) {
      const x0 = left + Math.floor((ox * cropW) / innerW),
        x1 =
          left + Math.max(Math.floor(((ox + 1) * cropW) / innerW), x0 - left + 1);
      let m = 0;
      for (let y = y0; y < Math.min(y1, bottom + 1); y++)
        for (let x = x0; x < Math.min(x1, right + 1); x++)
          if (ink[y * width + x] > m) m = ink[y * width + x];
      pooled[oy * innerW + ox] = m;
    }
  }
  const output = new Uint8Array(outW * outH * 4);
  for (let y = 0; y < outH; y++)
    for (let x = 0; x < outW; x++) {
      let alpha = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        const sy = y - radius + dy;
        if (sy < 0 || sy >= innerH) continue;
        const dx = Math.floor(Math.sqrt(radius * radius - dy * dy));
        for (let sx = Math.max(0, x - radius - dx); sx <= Math.min(innerW - 1, x - radius + dx); sx++) {
          const v = pooled[sy * innerW + sx];
          if (v > alpha) alpha = v;
        }
      }
      const o = 4 * (y * outW + x);
      output[o] = 18;
      output[o + 1] = 28;
      output[o + 2] = 46;
      output[o + 3] = alpha;
    }
  return {
    bytes: new Uint8Array(upng.encode([output.buffer], outW, outH, 0)),
    width: outW / pxPerPt,
    height: outH / pxPerPt,
  };
}
