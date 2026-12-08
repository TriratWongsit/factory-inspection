import {
  audienceLabels,
  formSeriesKey,
  recognizeFormSheet,
} from "../src/lib/form-audience";
import fs from "node:fs";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { initializeApp } from "firebase-admin/app";
import {
  detectMetadata,
  hashBytes,
  readWorkbook,
  suggestMapping,
} from "../src/lib/excel";
import { prepareOriginalTemplate } from "../src/lib/unified-template";
import { suggestRegisteredAsset } from "./form-register";
import { profileLayout } from "../src/lib/print-profile";
import { sourceSignatureMapping } from "../src/lib/document-mapping";
import reference from "../src/data/reference.json";

const host = process.env.FIRESTORE_EMULATOR_HOST;
if (host !== "127.0.0.1:8280")
  throw Error(
    "This import is limited to the local bottling Firestore emulator.",
  );
const database = getFirestore(
  initializeApp({ projectId: "demo-factorycheck-bottling" }),
);
const directory = "source-forms/ma07-2568";

function withoutId<T extends { id: string }>(value: T) {
  const { id, ...data } = value;
  void id;
  return data;
}
for (const file of fs
  .readdirSync(directory)
  .filter((name) => /\.xlsx?$/i.test(name))) {
  const original = Uint8Array.from(
    fs.readFileSync(directory + "/" + file),
  ).buffer;
  const digest = await hashBytes(original);
  const workbook = readWorkbook(original);
  for (const [index, sheet] of workbook.SheetNames.entries()) {
    const kind = recognizeFormSheet(sheet);
    if (workbook.Workbook?.Sheets?.[index]?.Hidden || !kind?.frequency)
      continue;
    const primary =
      kind.audience === "production" && kind.frequency === "daily";
    const worksheet = workbook.Sheets[sheet];
    const metadata = detectMetadata(worksheet);
    const assetCode = suggestRegisteredAsset(file, metadata.name);
    if (!assetCode || !metadata.formCode) continue;
    let prepared;
    try {
      prepared = prepareOriginalTemplate(
        workbook,
        sheet,
        {
          ...metadata,
          assetCode,
          version: "2568",
          frequency: kind.frequency,
          audience: kind.audience,
          company: reference.template.company,
          department: audienceLabels[kind.audience],
        },
        suggestMapping(worksheet),
        original,
        digest,
        file,
      );
    } catch (error) {
      console.log("Review required", file, sheet, String(error));
      continue;
    }
    const { machine, template, profile, chunks } = prepared;
    await database.runTransaction(async (tx) => {
      const version = database.doc("templateVersions/" + template.id);
      const machineRef = database.doc("machines/" + machine.id);
      const source = database.doc("importSources/" + digest + "__" + sheet);
      const [existing, machineSnapshot, priorSource] = await tx.getAll(
        version,
        machineRef,
        source,
      );
      const pointer = database.doc(
        "activeTemplateVersions/" + formSeriesKey(template),
      );
      const active = await tx.get(pointer);
      const publish = {
        machineId: template.machineId,
        formFamily: template.formFamily || "routine",
        frequency: template.frequency,
        versionId: template.id,
        updatedAt: FieldValue.serverTimestamp(),
      };
      if (
        existing.exists &&
        existing.data()?.sourceHash === digest &&
        priorSource.data()?.templateVersionId === template.id
      ) {
        // Earlier local pilot imported these same immutable worksheet bytes
        // before audience metadata existed. Retain the template id and results.
        if (!active.exists) tx.set(pointer, publish);
        if (!existing.data()?.audience)
          tx.update(version, { audience: template.audience });
        return;
      }
      if (existing.exists || priorSource.exists)
        throw Error("Conflicting local template: " + template.id);
      const now = FieldValue.serverTimestamp();
      tx.set(pointer, publish);
      tx.create(version, { ...withoutId(template), createdAt: now });
      tx.create(database.doc("printProfiles/" + template.id), {
        ...withoutId(profile),
        createdAt: now,
        createdBy: "local-2568-pilot",
      });
      if (!machineSnapshot.exists || primary)
        tx.set(machineRef, {
          ...withoutId(machine),
          name: machineSnapshot.data()?.name ?? machine.name,
          active: machineSnapshot.data()?.active ?? true,
          printStatus: profile.status,
          updatedAt: now,
        });
      tx.create(source, {
        templateVersionId: template.id,
        sourceHash: digest,
        sheetName: sheet,
        machineId: machine.id,
        actorUid: "local-2568-pilot",
        at: now,
      });
      tx.create(database.doc("importJobs/" + template.id), {
        templateVersionId: template.id,
        sourceFile: file,
        sourceHash: digest,
        actorUid: "local-2568-pilot",
        status: "Imported",
        printStatus: profile.status,
        at: now,
      });
      for (const chunk of chunks)
        tx.create(
          database.doc("templateChunks/" + template.id + "__" + chunk.index),
          { ...chunk, createdAt: now, createdBy: "local-2568-pilot" },
        );
      if (profile.status === "Ready")
        tx.create(database.doc("signatureMappings/" + template.id), {
          ...withoutId(
            sourceSignatureMapping(template, profileLayout(profile)),
          ),
          createdAt: now,
        });
    });
    console.log(assetCode, sheet, template.items.length, profile.status);
  }
}
