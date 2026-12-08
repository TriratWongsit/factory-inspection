import fs from "node:fs";
import XLSX from "xlsx";
import crypto from "node:crypto";
const data = fs.readFileSync("../MA-02/MA-07 Robot ป้อนกล่อง.xls"),
  w = XLSX.read(data, { type: "buffer" }),
  s = w.Sheets["Robot ป้อนกล่อง"];
let group = "";
const items = [];
for (let row = 1; row <= 52; row++) {
  const v = (c) => String(s[c + row]?.v ?? "").trim(),
    n = Number(v("A"));
  if (/^\d+$/.test(v("A")) && v("B"))
    items.push({
      id: `item-${n}`,
      order: n,
      title: v("B"),
      method: v("C"),
      standard: v("D"),
      cilt: v("E"),
      minutes: Number(v("F")),
      group,
      sourceRow: row,
    });
  else if (
    /ก่อนเริ่มงาน|ระหว่างเครื่อง|หลังหยุดเครื่อง|ระบบความปลอดภัย/.test(v("A"))
  )
    group = v("A");
}
if (items.length !== 16) throw new Error("Expected exactly 16 source rows");
const id = "TD-1900000920__OSP-FM-MA-07%2F00__1";
const reference = {
  machine: {
    id: "TD-1900000920",
    name: "Robot ป้อนกล่อง",
    assetCode: "TD-1900000920",
    department: "กลุ่มงาน เครื่องจักรบรรจุสุรา ส่วนผลิต",
    active: true,
    templateVersionId: id,
  },
  template: {
    id,
    machineId: "TD-1900000920",
    formCode: "OSP-FM-MA-07/00",
    version: "1",
    sheetName: "Robot ป้อนกล่อง",
    frequency: "daily",
    sourceHash: crypto.createHash("sha256").update(data).digest("hex"),
    sourceFile: "MA-07 Robot ป้อนกล่อง.xls",
    company: String(s.A1.v).trim(),
    items,
    mapping: {
      order: "A",
      title: "B",
      method: "C",
      standard: "D",
      cilt: "E",
      minutes: "F",
      startRow: 8,
      endRow: 40,
    },
    printProfile: "robot-ma07",
  },
};
fs.writeFileSync("src/data/reference.json", JSON.stringify(reference, null, 2));
fs.copyFileSync(
  "../MA-02/MA-07 Robot ป้อนกล่อง.xls",
  "docs/legacy/templates/robot-original.xls",
);
console.log(
  `Extracted ${items.length} items / ${items.reduce((s, i) => s + i.minutes, 0)} minutes`,
);
