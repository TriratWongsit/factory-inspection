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
