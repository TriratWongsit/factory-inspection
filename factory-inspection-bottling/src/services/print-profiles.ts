import { formSeriesKey } from "../lib/form-audience";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import { database, verifySignature } from "../lib/firebase";
import {
  buildPrintProfile,
  isXlsDrawingIssue,
  profileLayout,
  recheckFooterOnlyProfile,
  recheckPictureOnlyProfile,
  recheckArchivedPrintProfile,
} from "../lib/print-profile";
import { referenceSignatureMapping } from "../lib/signature-mapping";
import {
  isSignaturePlacementIssue,
  sourceSignatureMapping,
} from "../lib/document-mapping";
import { templateIdentity } from "../lib/identity";
import type { Machine, TemplateVersion, UserProfile } from "../types";
import type { PrintProfile, SourceLayout } from "../types/print-profile";
const plain = <T extends { id: string }>(v: T) => {
  const { id, ...data } = v;
  void id;
  return data;
};
function admin(p: UserProfile) {
  if (!p.active || !p.admin) throw Error("เฉพาะผู้ดูแลโรงงาน");
}
export async function loadPrintProfile(t: TemplateVersion) {
  const s = await getDoc(
    doc(database(), "printProfiles", t.printProfileId || t.id),
  );
  if (!s.exists()) return null;
  const saved = { ...s.data(), id: s.id } as PrintProfile;
  let candidate = recheckFooterOnlyProfile(t, saved);
  const layout =
    candidate === saved && saved.status === "Print Setup Required"
      ? profileLayout(saved)
      : undefined;
  const recheckPictures =
    layout?.archive?.format === "xls" &&
    layout.features?.some(isXlsDrawingIssue);
  const recheckSource =
    layout?.archive &&
    (layout.archive.format === "xlsx" ||
      layout.mapping?.issues.some(isSignaturePlacementIssue));
  if (candidate !== saved || recheckPictures || recheckSource) {
    // Require the archived original and a complete render before enabling export.
    try {
      const { originalTemplateBytes } = await import("./template-archives");
      const original = await originalTemplateBytes(saved);
      if (!original) return saved;
      if (recheckPictures || recheckSource) {
        const [{ captureLayout }, { readWorkbook }] = await Promise.all([
          import("../lib/source-layout"),
          import("../lib/excel"),
        ]);
        const source = captureLayout(
          readWorkbook(Uint8Array.from(original).buffer),
          t.sheetName,
        );
        if (recheckPictures)
          candidate = recheckPictureOnlyProfile(t, saved, source);
        if (candidate === saved && recheckSource)
          candidate = recheckArchivedPrintProfile(t, saved, source);
        if (candidate === saved) return saved;
      }
      const { printProfilePreview } = await import("../lib/print-preview");
      await printProfilePreview(candidate, t);
    } catch {
      return saved;
    }
  }
  return candidate;
}
export async function importHistory() {
  return (
    await getDocs(
      query(
        collection(database(), "importJobs"),
        orderBy("at", "desc"),
        limit(30),
      ),
    )
  ).docs.map((d) => ({ id: d.id, ...d.data() }));
}
export async function importErrors() {
  return (
    await getDocs(
      query(
        collection(database(), "importErrors"),
        orderBy("at", "desc"),
        limit(30),
      ),
    )
  ).docs.map((d) => ({ id: d.id, ...d.data() }));
}
export async function recordImportError(
  p: UserProfile,
  sourceFile: string,
  sourceHash: string,
  message: string,
) {
  admin(p);
  await setDoc(doc(database(), "importErrors", crypto.randomUUID()), {
    actorUid: p.uid,
    sourceFile: sourceFile.slice(0, 250),
    sourceHash: sourceHash || "",
    message: message.slice(0, 2000),
    status: "Import Failed",
    at: serverTimestamp(),
  });
}
export async function saveDraftPrintProfile(
  profile: PrintProfile,
  p: UserProfile,
) {
  admin(p);
  profileLayout(profile);
  if (new TextEncoder().encode(profile.layoutJson).byteLength > 700000)
    throw Error("รูปแบบเกิน 700 KB");
  await verifySignature();
  return runTransaction(database(), async (tx) => {
    const ref = doc(database(), "printProfiles", profile.id),
      s = await tx.get(ref);
    if (!s.exists() || s.data().status !== "Print Setup Required")
      throw Error("รูปแบบที่พร้อมพิมพ์ถูกล็อก ต้องสร้างเวอร์ชันใหม่");
    tx.update(ref, {
      layoutJson: profile.layoutJson,
      updatedBy: p.uid,
      updatedAt: serverTimestamp(),
    });
  });
}
// Legacy templates stay immutable. Only attach a create-only profile and point
// the current machine at it; signed documents keep their original version ID.
export async function migratePrintProfile(
  t: TemplateVersion,
  p: UserProfile,
  layout?: SourceLayout,
) {
  admin(p);
  await verifySignature();
  const db = database();
  return runTransaction(db, async (tx) => {
    const ref = doc(db, "printProfiles", t.id),
      s = await tx.get(ref),
      form = await tx.get(doc(db, "templateVersions", t.id)),
      m = await tx.get(doc(db, "machines", t.machineId)),
      mapping = await tx.get(doc(db, "signatureMappings", t.id));
    if (s.exists()) return { ...s.data(), id: s.id } as PrintProfile;
    if (
      !form.exists() ||
      form.data().sourceHash !== t.sourceHash ||
      !m.exists()
    )
      throw Error("ข้อมูลเดิมเปลี่ยน กรุณาโหลดใหม่");
    const profile = buildPrintProfile(
      t,
      { ...m.data(), id: m.id } as Machine,
      layout,
    );
    tx.set(ref, {
      ...plain(profile),
      createdBy: p.uid,
      createdAt: serverTimestamp(),
    });
    if (m.data().templateVersionId === t.id)
      tx.update(m.ref, {
        printProfileId: t.id,
        printStatus: profile.status,
        updatedAt: serverTimestamp(),
      });
    if (profile.status === "Ready" && !mapping.exists())
      tx.set(doc(db, "signatureMappings", t.id), {
        ...plain(
          profile.renderer === "source-sheet"
            ? sourceSignatureMapping(t, profileLayout(profile))
            : referenceSignatureMapping(t),
        ),
        createdAt: serverTimestamp(),
      });
    tx.set(doc(db, "importJobs", "profile__" + t.id), {
      templateVersionId: t.id,
      sourceFile: t.sourceFile,
      sourceHash: t.sourceHash,
      actorUid: p.uid,
      status: "Imported",
      printStatus: profile.status,
      origin: "migration",
      at: serverTimestamp(),
    });
    return profile;
  });
}
export async function forkPrintVersion(
  t: TemplateVersion,
  version: string,
  p: UserProfile,
) {
  admin(p);
  if (!version.trim() || version.length > 50)
    throw Error("กรุณาระบุเวอร์ชันใหม่");
  await verifySignature();
  const db = database(),
    next = {
      ...t,
      version: version.trim(),
      printProfile: "unverified" as const,
    },
    id = templateIdentity(next);
  await runTransaction(db, async (tx) => {
    const old = await tx.get(doc(db, "printProfiles", t.id)),
      target = await tx.get(doc(db, "templateVersions", id)),
      machine = await tx.get(doc(db, "machines", t.machineId)),
      pointer = await tx.get(
        doc(db, "activeTemplateVersions", formSeriesKey(t)),
      );
    if (!old.exists() || !machine.exists())
      throw Error("กรุณาเชื่อม Print Profile ก่อน");
    if (target.exists()) throw Error("เวอร์ชันซ้ำ กรุณาเลือกเลขใหม่");
    const { createdAt, ...oldTemplate } = plain(next);
    void createdAt;
    tx.set(doc(db, "templateVersions", id), {
      ...oldTemplate,
      printProfileId: id,
      createdAt: serverTimestamp(),
    });
    const oldProfile = old.data();
    tx.set(doc(db, "printProfiles", id), {
      templateVersionId: id,
      sourceHash: t.sourceHash,
      sourceFile: t.sourceFile,
      sheetName: t.sheetName,
      renderer: "excel-draft",
      status: "Print Setup Required",
      layoutJson: oldProfile.layoutJson,
      createdBy: p.uid,
      createdAt: serverTimestamp(),
    });
    const isActive = pointer.exists()
      ? pointer.data().versionId === t.id
      : machine.data().templateVersionId === t.id;
    if (isActive)
      tx.set(pointer.ref, {
        machineId: t.machineId,
        formFamily: t.formFamily || "routine",
        frequency: t.frequency,
        versionId: id,
        updatedAt: serverTimestamp(),
      });
    if (machine.data().templateVersionId === t.id && isActive)
      tx.update(machine.ref, {
        templateVersionId: id,
        printProfileId: id,
        printStatus: "Print Setup Required",
        updatedAt: serverTimestamp(),
      });
    tx.set(doc(db, "importJobs", id), {
      templateVersionId: id,
      sourceHash: t.sourceHash,
      sourceFile: t.sourceFile,
      actorUid: p.uid,
      origin: "print-adjustment",
      status: "Imported",
      printStatus: "Print Setup Required",
      at: serverTimestamp(),
    });
  });
  return id;
}
