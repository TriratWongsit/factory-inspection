import fs from "node:fs";
import {
  hashBytes,
  readWorkbook,
  detectMetadata,
  defaultMapping,
} from "../src/lib/excel";
import { prepareOriginalTemplate } from "../src/lib/unified-template";
import { signedFixture } from "./signature-fixture";
import type { Inspection } from "../src/types";
export const originalSources = [
  { file: "MA-07 Robot ป้อนกล่อง.xls", count: 16, name: "robot" },
  { file: "MA-07 Palletizer.XLS", count: 17, name: "palletizer" },
  { file: "MA-07 Erector.xls", count: 13, name: "erector" },
];
export async function originalFixture(file: string, bytes?: Uint8Array) {
  const raw = bytes || fs.readFileSync("../MA-02/" + file),
    data = Uint8Array.from(raw).buffer,
    book = readWorkbook(data),
    sheet = book.SheetNames.find(
      (n, i) =>
        !book.Workbook?.Sheets?.[i]?.Hidden &&
        detectMetadata(book.Sheets[n]).assetCode,
    )!,
    meta = detectMetadata(book.Sheets[sheet]),
    result = prepareOriginalTemplate(
      book,
      sheet,
      { ...meta, version: "1" },
      { ...defaultMapping, endRow: 200 },
      data,
      await hashBytes(data),
      file,
    );
  const d = {
    id: "synthetic-" + result.machine.id,
    machineId: result.machine.id,
    machineName: result.machine.name,
    assetCode: result.machine.assetCode,
    templateVersionId: result.template.id,
    date: "2026-11-03",
    ownerUid: "synthetic-operator",
    ownerName: "QA Operator",
    status: "Draft",
    revision: 0,
    results: result.template.items.map((i, index) => ({
      itemId: i.id,
      value: index === 0 ? "X" : "/",
      minutes: i.minutes,
      note: index === 0 ? "ตรวจพบความผิดปกติ" : "",
    })),
  } as Inspection;
  const signed = signedFixture(d);
  return {
    ...result,
    book,
    raw: data,
    signed,
    context: {
      profile: result.profile,
      originalBytes: new Uint8Array(data),
      byInspection: { [d.id]: signed.byRole },
    },
  };
}
export function publicFetch(input: RequestInfo | URL) {
  const path = String(input).split("?")[0];
  return Promise.resolve(
    new Response(
      fs.readFileSync(
        (path.startsWith("/templates/") ? "docs/legacy" : "public") + path,
      ),
    ),
  );
}
