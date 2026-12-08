import { useState } from "react";
import { cellCoordinates, columnLabel } from "../lib/cell-address";
import type { SourceLayout, SourceStyle } from "../types/print-profile";
export default function PrintLayoutEditor({
  json,
  onChange,
}: {
  json: string;
  onChange: (json: string) => void;
}) {
  const [address, setAddress] = useState("C8");
  let layout: SourceLayout | null = null;
  try {
    layout = JSON.parse(json) as SourceLayout;
  } catch {
    /* Advanced input may be temporarily incomplete. */
  }
  const l = layout?.format === 1 ? layout : null,
    cells = l?.cells.filter((c) => c.text) || [],
    cell = cells.find((c) => c.address === address) || cells[0],
    pos = cell ? cellCoordinates(cell.address) : null,
    style = cell && l ? l.styles[cell.style] || l.styles[0] : null;
  const update = (change: (value: SourceLayout) => void) => {
    if (!l) return;
    const value = JSON.parse(JSON.stringify(l)) as SourceLayout;
    change(value);
    onChange(JSON.stringify(value, null, 2));
  };
  const numeric = (
    value: string,
    min: number,
    max: number,
    change: (l: SourceLayout, value: number) => void,
  ) => {
    const n = Number(value);
    if (Number.isFinite(n) && n >= min && n <= max) update((l) => change(l, n));
  };
  const changeStyle = (patch: Partial<SourceStyle>) => {
    if (!cell || !style) return;
    update((l) => {
      const c = l.cells.find((c) => c.address === cell.address)!;
      l.styles.push({ ...style, ...patch });
      c.style = l.styles.length - 1;
    });
  };
  return (
    <>
      <p>
        ตัวอย่างรอตรวจใช้ Angsana New ที่ได้รับอนุญาต
        รูปภาพและฟอนต์อื่นต้องตรวจเพิ่มก่อนนำไปพิมพ์จริง
      </p>
      {l && (
        <div className="form-grid">
          <label>
            ระยะจากขอบซ้าย (pt)
            <input
              type="number"
              min={0}
              max={500}
              value={l.offsetX}
              onChange={(e) =>
                numeric(e.target.value, 0, 500, (l, n) => {
                  l.offsetX = n;
                })
              }
            />
          </label>
          <label>
            ระยะจากขอบบน (pt)
            <input
              type="number"
              min={22}
              max={500}
              value={l.offsetY}
              onChange={(e) =>
                numeric(e.target.value, 22, 500, (l, n) => {
                  l.offsetY = n;
                })
              }
            />
          </label>
          <label>
            ขนาดกระดาษฉบับรอตรวจ
            <select
              value={l.pageSetup.paperSize}
              onChange={(e) =>
                update((l) => {
                  l.pageSetup.paperSize = Number(e.target.value);
                })
              }
            >
              <option value={5}>F14 / Legal</option>
              <option value={9}>A4</option>
              {![5, 9].includes(l.pageSetup.paperSize) && (
                <option value={l.pageSetup.paperSize}>
                  ตามไฟล์ต้นฉบับ (ต้องตรวจขนาด)
                </option>
              )}
            </select>
          </label>
          <label>
            แนวกระดาษ
            <select
              value={l.pageSetup.landscape ? "landscape" : "portrait"}
              onChange={(e) =>
                update((l) => {
                  l.pageSetup.landscape = e.target.value === "landscape";
                })
              }
            >
              <option value="landscape">แนวนอน</option>
              <option value="portrait">แนวตั้ง</option>
            </select>
          </label>
          <label>
            เลือกช่องที่ต้องปรับ
            <select
              value={cell?.address || ""}
              onChange={(e) => setAddress(e.target.value)}
            >
              {cells.map((c) => (
                <option key={c.address} value={c.address}>
                  {c.address} — {c.text.slice(0, 65)}
                </option>
              ))}
            </select>
          </label>
          {cell && (
            <label>
              ข้อความต้นฉบับ
              <textarea rows={3} readOnly value={cell.text} />
            </label>
          )}
          {pos && (
            <>
              <label>
                ความสูงแถว {pos.r + 1} (pt)
                <input
                  type="number"
                  min={1}
                  max={409}
                  value={l.rows[pos.r]?.height || 15}
                  onChange={(e) =>
                    numeric(e.target.value, 1, 409, (l, n) => {
                      if (l.rows[pos.r]) l.rows[pos.r].height = n;
                    })
                  }
                />
              </label>
              <label>
                ความกว้างคอลัมน์ {columnLabel(pos.c)} (pt)
                <input
                  type="number"
                  min={1}
                  max={2000}
                  value={l.columns[pos.c]?.width || 64}
                  onChange={(e) =>
                    numeric(e.target.value, 1, 2000, (l, n) => {
                      if (l.columns[pos.c]) l.columns[pos.c].width = n;
                    })
                  }
                />
              </label>
            </>
          )}
          {style && (
            <>
              <label>
                ขนาดอักษรในช่องที่เลือก (pt)
                <input
                  type="number"
                  min={4}
                  max={72}
                  value={style.size}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (n >= 4 && n <= 72) changeStyle({ size: n });
                  }}
                />
              </label>
              <label>
                การจัดข้อความแนวนอน
                <select
                  value={style.horizontal}
                  onChange={(e) => changeStyle({ horizontal: e.target.value })}
                >
                  <option value="left">ชิดซ้าย</option>
                  <option value="center">กึ่งกลาง</option>
                  <option value="right">ชิดขวา</option>
                </select>
              </label>
              <label>
                การจัดข้อความแนวตั้ง
                <select
                  value={style.vertical}
                  onChange={(e) => changeStyle({ vertical: e.target.value })}
                >
                  <option value="top">บน</option>
                  <option value="center">กึ่งกลาง</option>
                  <option value="bottom">ล่าง</option>
                </select>
              </label>
              <label className="session-choice">
                <input
                  type="checkbox"
                  checked={style.bold}
                  onChange={(e) => changeStyle({ bold: e.target.checked })}
                />
                ตัวหนา
              </label>
            </>
          )}
        </div>
      )}
      <details>
        <summary>การตั้งค่ารูปแบบขั้นสูง</summary>
        <label>
          โครงสร้างรูปแบบที่จัดเก็บ
          <textarea
            className="profile-json"
            rows={18}
            value={json}
            onChange={(e) => onChange(e.target.value)}
          />
        </label>
      </details>
    </>
  );
}
