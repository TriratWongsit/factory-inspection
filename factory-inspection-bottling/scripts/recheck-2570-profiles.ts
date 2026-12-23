/* Re-run the saved-profile rechecks for 2570 forms that are still
 * "Print Setup Required", using the archived original workbook.
 *   FIREBASE_PROJECT_ID=factorycheck-bottling-2570 npx vite-node --mode production \
 *     scripts/recheck-2570-profiles.ts -- [--out DIR] [--apply] <templateVersionId...>
 */
import fs from "node:fs";
import path from "node:path";
import { factoryClient, fields, root } from "./bottling-cloud.mjs";
import { readWorkbook } from "../src/lib/excel";
import { captureLayout } from "../src/lib/source-layout";
import { restoreTemplateArchive } from "../src/lib/template-archive";
import { printProfilePreview } from "../src/lib/print-preview";
import { sourceSignatureMapping } from "../src/lib/document-mapping";
import {
  profileLayout,
  recheckArchivedPrintProfile,
  recheckFooterOnlyProfile,
  recheckPictureOnlyProfile,
} from "../src/lib/print-profile";
import type { PrintProfile, TemplateVersion } from "../src/types";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const out = args.includes("--out") ? args[args.indexOf("--out") + 1] : "";
const ids = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--out");
if (process.env.FIREBASE_PROJECT_ID !== "factorycheck-bottling-2570") throw Error("Set FIREBASE_PROJECT_ID");
const nativeFetch = globalThis.fetch;
globalThis.fetch = async (input, init) =>
  typeof input === "string" && input.startsWith("/")
    ? new Response(Uint8Array.from(fs.readFileSync("public" + input.split("?")[0])))
    : nativeFetch(input, init);
const c = await factoryClient("firestore");
const decode = (v: Record<string, unknown>): unknown => {
  const x = v as Record<string, never>;
  if ("stringValue" in x) return x.stringValue;
  if ("integerValue" in x) return Number(x.integerValue);
  if ("doubleValue" in x) return x.doubleValue;
  if ("booleanValue" in x) return x.booleanValue;
  if ("nullValue" in x) return null;
  if ("timestampValue" in x) return x.timestampValue;
  if ("arrayValue" in x) return ((x.arrayValue as { values?: never[] }).values || []).map(decode);
  if ("mapValue" in x) return Object.fromEntries(Object.entries((x.mapValue as { fields?: object }).fields || {}).map(([k, y]) => [k, decode(y as never)]));
  return null;
};
const get = async (p: string) => {
  const d = (await c.get(`${root}/${p}`, { skipLog: { resBody: true } })).body as { fields: Record<string, never>; updateTime: string };
  return { data: Object.fromEntries(Object.entries(d.fields).map(([k, v]) => [k, decode(v)])) as never, updateTime: d.updateTime };
};
for (const id of ids) {
  const t = { ...(await get(`templateVersions/${encodeURIComponent(id)}`)).data as TemplateVersion, id };
  const stored = await get(`printProfiles/${encodeURIComponent(id)}`);
  const saved = { ...(stored.data as PrintProfile), id };
  const a = profileLayout(saved).archive!;
  const owner = a.templateVersionId || id;
  const chunks = await Promise.all(Array.from({ length: a.chunkCount }, async (_, i) =>
    (await get(`templateChunks/${encodeURIComponent(owner + "__" + i)}`)).data));
  const original = await restoreTemplateArchive(a, chunks, owner);
  const source = captureLayout(readWorkbook(Uint8Array.from(original).buffer), t.sheetName);
  let candidate = recheckFooterOnlyProfile(t, saved);
  if (candidate === saved) candidate = recheckPictureOnlyProfile(t, saved, source);
  if (candidate === saved) candidate = recheckArchivedPrintProfile(t, saved, source);
  const layout = profileLayout(candidate);
  console.log(id, "->", candidate.status, candidate.renderer, JSON.stringify(layout.mapping?.issues || []), JSON.stringify(layout.formatNotes?.slice(-1)));
  if (candidate === saved || candidate.status !== "Ready") continue;
  const pdf = await printProfilePreview(candidate, t);
  if (out) fs.writeFileSync(path.join(out, id.split("__")[0] + "-2570.pdf"), pdf);
  if (!apply) continue;
  const mapping = sourceSignatureMapping(t, layout);
  const { id: _m, ...mappingData } = mapping; void _m;
  // Commit bodies take raw document ids; only URL paths are percent-encoded.
  await c.post(`${root}:commit`, { writes: [
    { update: { name: `${root}/printProfiles/${id}`, fields: fields({ status: candidate.status, renderer: candidate.renderer, layoutJson: candidate.layoutJson }) },
      updateMask: { fieldPaths: ["status", "renderer", "layoutJson"] }, currentDocument: { updateTime: stored.updateTime } },
    { update: { name: `${root}/signatureMappings/${id}`, fields: fields(mappingData) },
      updateTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }], currentDocument: { exists: false } },
    { update: { name: `${root}/templateVersions/${id}`, fields: fields({ printProfile: candidate.renderer }) }, updateMask: { fieldPaths: ["printProfile"] } },
    { update: { name: `${root}/machines/${t.machineId}`, fields: fields({ printStatus: "Ready" }) }, updateMask: { fieldPaths: ["printStatus"] } },
  ] });
  console.log("  applied", id);
}
