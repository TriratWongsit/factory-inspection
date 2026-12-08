import type { TemplateVersion, TbmRun } from "../types";

export default function TbmFields({
  template,
  value,
  disabled,
  onChange,
}: {
  template: NonNullable<TemplateVersion["tbm"]>;
  value: TbmRun;
  disabled: boolean;
  onChange: (value: TbmRun) => void;
}) {
  const setNumber = (
    name: "targetHours" | "actualHours" | "bottleCount",
    text: string,
  ) => onChange({ ...value, [name]: text === "" ? null : Number(text) });
  return (
    <section className="panel user-panel tbm-fields">
      <h2>ข้อมูลอ้างอิง TBM</h2>
      <p>
        {template.mode === "hours"
          ? "เลือกรอบชั่วโมงตามต้นฉบับและกรอกค่ามิเตอร์จริง"
          : "เลือกเฉพาะข้อที่ทำในใบนี้และกรอกค่าที่ใช้อ้างอิงตามเกณฑ์"}
      </p>
      <div className="form-grid">
        {template.mode === "hours" && (
          <label>
            รอบชั่วโมงตามแบบฟอร์ม
            <select
              value={value.targetHours ?? ""}
              disabled={disabled}
              onChange={(e) => setNumber("targetHours", e.target.value)}
            >
              <option value="">เลือกรอบ</option>
              {template.milestones.map((n) => (
                <option key={n} value={n}>
                  {n.toLocaleString("th-TH")} ชั่วโมง
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          ชั่วโมงเดินเครื่องจริง
          <input
            type="number"
            inputMode="decimal"
            min={0}
            max={1000000000}
            step="any"
            value={value.actualHours ?? ""}
            disabled={disabled}
            onChange={(e) => setNumber("actualHours", e.target.value)}
          />
        </label>
        {template.mode === "items" && (
          <>
            <label>
              จำนวนขวดสะสม
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={1000000000}
                step={1}
                value={value.bottleCount ?? ""}
                disabled={disabled}
                onChange={(e) => setNumber("bottleCount", e.target.value)}
              />
            </label>
            <label>
              วันที่อ้างอิงรอบตามปฏิทิน
              <input
                type="date"
                value={value.referenceDate}
                disabled={disabled}
                onChange={(e) =>
                  onChange({ ...value, referenceDate: e.target.value })
                }
              />
            </label>
          </>
        )}
      </div>
    </section>
  );
}
