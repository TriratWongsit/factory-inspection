// Generates an XLSX input from a second machine's own blank form, locally only.
import fs from "node:fs";
import { originalFixture } from "../tests/original-form-fixture";
import { originalExcel } from "../src/lib/original-form";
const f = await originalFixture("MA-07 Palletizer.XLS");
fs.mkdirSync("work", { recursive: true });
fs.writeFileSync(
  "work/phase2-palletizer.xlsx",
  Buffer.from(
    (await originalExcel([], f.template, "2026-11", f.context)) as ArrayBuffer,
  ),
);
console.log(
  "Prepared synthetic blank XLSX input; original XLS source unchanged.",
);
