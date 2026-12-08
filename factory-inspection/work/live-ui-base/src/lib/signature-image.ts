import type { SignatureImage, SignatureRect } from "../types";
export const MAX_SIGNATURE_BYTES = 24 * 1024;
export const MAX_SIGNATURE_DATA_LENGTH =
  4 * Math.ceil(MAX_SIGNATURE_BYTES / 3) + 22;
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export function validateSignatureImage(image: SignatureImage) {
  if (
    !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(
      image.signatureImage,
    ) ||
    image.signatureImage.length > MAX_SIGNATURE_DATA_LENGTH ||
    image.signatureImage.length < 40
  )
    throw new Error("ลายเซ็นต้องเป็น PNG ไม่เกิน 24 KB");
  if (
    !Number.isInteger(image.width) ||
    !Number.isInteger(image.height) ||
    image.width < 4 ||
    image.height < 4 ||
    image.width > 900 ||
    image.height > 300
  )
    throw new Error("ขนาดลายเซ็นไม่ถูกต้อง (สูงสุด 900 × 300 พิกเซล)");
  const bytes = atob(image.signatureImage.slice(22));
  const uint32 = (offset: number) =>
    [0, 1, 2, 3].reduce((n, i) => n * 256 + bytes.charCodeAt(offset + i), 0);
  if (
    bytes.length < 24 ||
    bytes.slice(12, 16) !== "IHDR" ||
    uint32(16) !== image.width ||
    uint32(20) !== image.height ||
    bytes.length > MAX_SIGNATURE_BYTES ||
    !bytes.startsWith("\x89PNG\r\n\x1a\n")
  )
    throw new Error("ข้อมูลรูปภาพ PNG ไม่ถูกต้อง");
}
export function containImage(
  width: number,
  height: number,
  box: SignatureRect,
  padding = 1,
): SignatureRect {
  if (
    width <= 0 ||
    height <= 0 ||
    box.width <= padding * 2 ||
    box.height <= padding * 2
  )
    throw new Error("กรอบลายเซ็นไม่ถูกต้อง");
  const scale = Math.min(
      (box.width - padding * 2) / width,
      (box.height - padding * 2) / height,
    ),
    w = width * scale,
    h = height * scale;
  return {
    x: box.x + (box.width - w) / 2,
    y: box.y + (box.height - h) / 2,
    width: w,
    height: h,
  };
}
export async function normalizeSignature(
  source: HTMLCanvasElement | ImageBitmap | HTMLImageElement,
  removeWhite = false,
): Promise<SignatureImage> {
  const w =
      source instanceof HTMLCanvasElement
        ? source.width
        : source instanceof HTMLImageElement
          ? source.naturalWidth
          : source.width,
    h =
      source instanceof HTMLCanvasElement
        ? source.height
        : source instanceof HTMLImageElement
          ? source.naturalHeight
          : source.height;
  if (!w || !h || w * h > 16_000_000)
    throw new Error("รูปภาพใหญ่เกินไป (สูงสุด 16 ล้านพิกเซล)");
  const work = document.createElement("canvas"),
    scale = Math.min(1, 1800 / w, 600 / h);
  work.width = Math.max(1, Math.round(w * scale));
  work.height = Math.max(1, Math.round(h * scale));
  const ctx = work.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("เบราว์เซอร์ไม่รองรับ Canvas");
  ctx.drawImage(source, 0, 0, work.width, work.height);
  const pixels = ctx.getImageData(0, 0, work.width, work.height);
  let left = work.width,
    right = -1,
    top = work.height,
    bottom = -1,
    ink = 0;
  for (let y = 0; y < work.height; y++)
    for (let x = 0; x < work.width; x++) {
      const i = (y * work.width + x) * 4,
        d = pixels.data;
      if (removeWhite && d[i] > 235 && d[i + 1] > 235 && d[i + 2] > 235)
        d[i + 3] = 0;
      if (d[i + 3] > 32 && Math.min(d[i], d[i + 1], d[i + 2]) < 225) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
        ink++;
      }
    }
  if (ink < 12 || right < left || bottom < top)
    throw new Error("ยังไม่พบเส้นลายเซ็น กรุณาเซ็นหรือเลือกรูปภาพใหม่");
  ctx.putImageData(pixels, 0, 0);
  const cropW = right - left + 1,
    cropH = bottom - top + 1;
  let factor = Math.min(1, 880 / cropW, 280 / cropH);
  for (let attempt = 0; attempt < 12; attempt++) {
    const out = document.createElement("canvas");
    out.width = Math.max(4, Math.ceil(cropW * factor) + 16);
    out.height = Math.max(4, Math.ceil(cropH * factor) + 16);
    const c = out.getContext("2d")!;
    c.drawImage(
      work,
      left,
      top,
      cropW,
      cropH,
      8,
      8,
      out.width - 16,
      out.height - 16,
    );
    const signatureImage = out.toDataURL("image/png");
    if (signatureImage.length <= MAX_SIGNATURE_DATA_LENGTH) {
      const image = { signatureImage, width: out.width, height: out.height };
      validateSignatureImage(image);
      return image;
    }
    factor *= 0.78;
  }
  throw new Error(
    "ลดภาพให้เหลือ 24 KB ไม่สำเร็จ กรุณาใช้ภาพลายเซ็นที่มีพื้นหลังเรียบ",
  );
}
export async function signatureFromFile(file: File, removeWhite = true) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type))
    throw new Error("รองรับ PNG, JPG และ WebP เท่านั้น");
  if (file.size > MAX_UPLOAD_BYTES)
    throw new Error("ไฟล์ต้นฉบับต้องไม่เกิน 5 MB");
  const bitmap = await createImageBitmap(file);
  try {
    return await normalizeSignature(bitmap, removeWhite);
  } finally {
    bitmap.close();
  }
}
