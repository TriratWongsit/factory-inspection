import type { PdfText } from "../src/lib/pdf-typography";
// Geometry diagnostic only: intentionally draws no replacement font or text.
// It cannot be used to certify typography. Production goes through monthlyPdf.
export const geometryTextFactory = async (): Promise<PdfText> => ({
  draw() {},
  drawBox() {},
  wrap(text) {
    return [text];
  },
  width(text, size) {
    return text.length * size * 0.4;
  },
});
