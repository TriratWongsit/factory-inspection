import type { TbmRun, TbmTemplate } from "../types";

export function newTbmRun(template: TbmTemplate): TbmRun {
  return {
    mode: template.mode,
    targetHours: null,
    actualHours: null,
    bottleCount: null,
    referenceDate: "",
    selected: [],
  };
}

export function validateTbmRun(
  template: TbmTemplate | undefined,
  run: TbmRun | undefined,
  complete: boolean,
) {
  if (!template && !run) return;
  if (!template || !run || template.mode !== run.mode)
    throw Error("ข้อมูล TBM ไม่ตรงกับแบบฟอร์ม");
  const validCount = (n: number | null, integer: boolean) =>
    n === null ||
    (Number.isFinite(n) &&
      n >= 0 &&
      n <= 1000000000 &&
      (!integer || Number.isInteger(n)));
  if (!validCount(run.actualHours, false) || !validCount(run.bottleCount, true))
    throw Error("ชั่วโมงเดินเครื่องหรือจำนวนขวดไม่ถูกต้อง");
  if (
    run.referenceDate &&
    (!/^20\d{2}-\d{2}-\d{2}$/.test(run.referenceDate) ||
      Number.isNaN(Date.parse(run.referenceDate)) ||
      new Date(run.referenceDate).toISOString().slice(0, 10) !==
        run.referenceDate)
  )
    throw Error("วันที่อ้างอิงไม่ถูกต้อง");
  if (template.mode === "hours") {
    if (
      run.selected.length ||
      run.bottleCount !== null ||
      run.referenceDate ||
      (run.targetHours !== null &&
        !template.milestones.includes(run.targetHours))
    )
      throw Error("เลือกรอบชั่วโมงให้ตรงกับต้นฉบับ");
    if (complete && (run.targetHours === null || run.actualHours === null))
      throw Error("กรุณาเลือกรอบและกรอกชั่วโมงเดินเครื่องจริง");
  } else {
    if (
      run.targetHours !== null ||
      new Set(run.selected).size !== run.selected.length ||
      run.selected.some((id) => !template.itemIds.includes(id))
    )
      throw Error("รายการ TBM ที่เลือกไม่ตรงฉบับ");
    if (
      complete &&
      (!run.selected.length ||
        (run.actualHours === null &&
          run.selected.some(
            (id) =>
              !(
                run.referenceDate && template.dateAlternativeIds?.includes(id)
              ) &&
              !(
                run.bottleCount !== null &&
                template.bottleAlternativeIds?.includes(id)
              ),
          )))
    )
      throw Error("กรุณาเลือกข้อที่ตรวจและกรอกค่าอ้างอิงตามเกณฑ์ของรายการ");
  }
}
