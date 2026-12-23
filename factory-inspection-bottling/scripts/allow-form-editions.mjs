/* Set which forms each role can start. OP (production) gets every OP edition
 * (2570 and 2568, daily/weekly/monthly); technicians get only the MA-02 daily
 * forms, so their 2568 monthly/TBM series are retired. The machine's current
 * form stays the default. Dry run unless --apply.
 *   node scripts/allow-form-editions.mjs [--apply] [--emulator]
 */
const apply = process.argv.includes("--apply");
const emulator = process.argv.includes("--emulator");
let request, root;
if (emulator) {
  root = "projects/demo-factorycheck-bottling/databases/(default)/documents";
  request = async (method, path, body) => {
    const r = await fetch(`http://127.0.0.1:8280/v1/${path}`, { method, headers: { Authorization: "Bearer owner", "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
    if (!r.ok) throw Error(`${r.status} ${await r.text()}`);
    return r.json();
  };
} else {
  if (process.env.FIREBASE_PROJECT_ID !== "factorycheck-bottling-2570") throw Error("Set FIREBASE_PROJECT_ID");
  const cloud = await import("./bottling-cloud.mjs");
  const c = await cloud.factoryClient("firestore");
  root = cloud.root;
  request = async (method, path, body) => (await (method === "GET" ? c.get(path, { skipLog: { resBody: true } }) : c.post(path, body))).body;
}
const list = async (col) => {
  const out = []; let t = "";
  do { const r = await request("GET", `${root}/${col}?pageSize=300${t ? "&pageToken=" + t : ""}`); out.push(...(r.documents || [])); t = r.nextPageToken || ""; } while (t);
  return out;
};
const str = (d, k) => d.fields?.[k]?.stringValue ?? "";
// Template ids keep a literal "%2F"; Firestore names carry ids unescaped.
const idOf = (d) => d.name.split("/").pop();
const machines = new Map((await list("machines")).map((m) => [idOf(m), str(m, "templateVersionId")]));
const series = new Map();
for (const t of await list("templateVersions")) {
  const id = idOf(t), machineId = str(t, "machineId");
  if (!machines.has(machineId)) continue;
  const key = `${machineId}__${str(t, "formFamily") || "routine"}__${str(t, "frequency")}`;
  series.set(key, [...(series.get(key) || []), { id, machineId, formFamily: str(t, "formFamily") || "routine", frequency: str(t, "frequency"), version: str(t, "version"), audience: str(t, "audience") || "production" }]);
}
const writes = [];
for (const [key, forms] of [...series].sort()) {
  // One form per edition: a revised import ("2568-r1") replaces its earlier one ("2568").
  forms.sort((a, b) => a.version.localeCompare(b.version, "en", { numeric: true }));
  const latest = new Map(forms.map((f) => [f.version.replace(/-r\d+$/, ""), f]));
  // Technicians fill MA-02 only.
  forms.splice(0, forms.length, ...[...latest.values()].filter((f) => f.audience !== "maintenance" || f.version === "MA-02"));
  if (!forms.length) {
    const [machineId, formFamily, frequency] = key.split("__");
    console.log(key.padEnd(42), "retired");
    writes.push({
      update: { name: `${root}/activeTemplateVersions/${key}`, fields: {
        machineId: { stringValue: machineId }, formFamily: { stringValue: formFamily }, frequency: { stringValue: frequency }, versionId: { stringValue: "retired" },
      } },
      updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
    });
    continue;
  }
  const primary = forms.find((f) => f.id === machines.get(f.machineId)) ?? forms[0];
  const ids = [primary.id, ...forms.filter((f) => f !== primary).map((f) => f.id)];
  console.log(key.padEnd(42), ids.map((i) => forms.find((f) => f.id === i).version).join(" + "));
  writes.push({
    update: { name: `${root}/activeTemplateVersions/${key}`, fields: {
      machineId: { stringValue: primary.machineId }, formFamily: { stringValue: primary.formFamily }, frequency: { stringValue: primary.frequency },
      versionId: { stringValue: primary.id }, versionIds: { arrayValue: { values: ids.map((i) => ({ stringValue: i })) } },
    } },
    updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
  });
}
console.log(writes.length, "series", apply ? "APPLY" : "DRY RUN", root.split("/")[1]);
if (apply) for (let i = 0; i < writes.length; i += 400) await request("POST", `${root}:commit`, { writes: writes.slice(i, i + 400) });
