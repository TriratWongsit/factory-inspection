import {
  arrayRemove,
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  orderBy,
  documentId,
  startAfter,
  type QueryDocumentSnapshot,
  where,
  type Transaction,
} from "firebase/firestore";
import { database, verifySignature } from "../lib/firebase";
import {
  monthlyId,
  receiptId,
  reviewedDayCount,
  type MonthlyAcknowledgment,
  type MonthlyInspectionIndex,
} from "../lib/monthly-acknowledgment";
import { validateSignatureImage } from "../lib/signature-image";
import type {
  Inspection,
  SignatureDefault,
  SignatureVersion,
  Status,
  UserProfile,
} from "../types";
import { signatureDefaultId } from "./signatures";

export function indexMonthlyTransition(
  tx: Transaction,
  db: ReturnType<typeof database>,
  record: Inspection,
  status: Status,
  revision: number,
  reviewerUid: string,
) {
  if (
    record.inspectionKind === "reinspection" ||
    (status !== "Submitted" && status !== "Returned" && status !== "Reviewed")
  )
    return;
  const { id, date, templateVersionId, machineId, ownerUid } = record;
  const month = date.slice(0, 7);
  const reviewed = status === "Reviewed";
  tx.set(
    doc(db, "monthlyInspectionIndex", monthlyId(templateVersionId, month)),
    {
      machineId,
      templateVersionId,
      month,
      transitionId: id,
      updatedAt: serverTimestamp(),
      pending: reviewed ? arrayRemove(date) : arrayUnion(date),
      ...(reviewed
        ? {
            reviewed: { [date]: { id, revision } },
            participants: arrayUnion(ownerUid, reviewerUid),
            hasOpenReview: true,
          }
        : {}),
    },
    { merge: true },
  );
}

export async function monthlyAcknowledgmentEnabled() {
  const snap = await getDoc(
    doc(database(), "inspectionControl", "monthlyAcknowledgment"),
  );
  return snap.data()?.state === "ready";
}

export async function monthlyIndexes(month?: string) {
  const indexes: MonthlyInspectionIndex[] = [];
  let cursor: QueryDocumentSnapshot | undefined;
  do {
    const snapshots = await getDocs(
      query(
        collection(database(), "monthlyInspectionIndex"),
        ...(month ? [where("month", "==", month)] : []),
        orderBy(documentId()),
        limit(100),
        ...(cursor ? [startAfter(cursor)] : []),
      ),
    );
    indexes.push(
      ...snapshots.docs.map(
        (s) => ({ ...s.data(), id: s.id }) as MonthlyInspectionIndex,
      ),
    );
    cursor = snapshots.docs.length === 100 ? snapshots.docs.at(-1) : undefined;
  } while (cursor);
  return indexes;
}

export async function getMonthlyIndex(
  templateVersionId: string,
  month: string,
) {
  const snap = await getDoc(
    doc(
      database(),
      "monthlyInspectionIndex",
      monthlyId(templateVersionId, month),
    ),
  );
  return snap.exists()
    ? ({ ...snap.data(), id: snap.id } as MonthlyInspectionIndex)
    : null;
}

export async function monthlyReceipts(indexIds: string[]) {
  const receipts = new Map<string, MonthlyAcknowledgment[]>();
  const db = database();
  for (let offset = 0; offset < indexIds.length; offset += 30) {
    let cursor: QueryDocumentSnapshot | undefined;
    do {
      const snapshots = await getDocs(
        query(
          collection(db, "monthlyAcknowledgments"),
          where("monthlyId", "in", indexIds.slice(offset, offset + 30)),
          orderBy(documentId()),
          limit(100),
          ...(cursor ? [startAfter(cursor)] : []),
        ),
      );
      for (const snapshot of snapshots.docs) {
        const receipt = {
          ...snapshot.data(),
          id: snapshot.id,
        } as MonthlyAcknowledgment;
        const list = receipts.get(receipt.monthlyId) ?? [];
        list.push(receipt);
        receipts.set(receipt.monthlyId, list);
      }
      cursor =
        snapshots.docs.length === 100 ? snapshots.docs.at(-1) : undefined;
    } while (cursor);
  }
  for (const list of receipts.values())
    list.sort((a, b) => b.signedAt.toMillis() - a.signedAt.toMillis());
  return receipts;
}

export function monthlySignBlock(
  index: MonthlyInspectionIndex,
  profile: UserProfile,
) {
  if (!profile.roles.includes("acknowledger") || !profile.active)
    return "ต้องใช้บัญชีผู้รับทราบ";
  if (!index.pending?.length && !reviewedDayCount(index))
    return "ยังไม่มีผลที่ส่งตรวจในแบบฟอร์มนี้";
  if (index.participants?.includes(profile.uid))
    return "ผู้ลงนามต้องเป็นคนละบัญชีกับผู้ตรวจและผู้รับรองในใบนี้";
  return "";
}

export async function signMonthlyInspection(
  index: MonthlyInspectionIndex,
  profile: UserProfile,
) {
  const blocked = monthlySignBlock(index, profile);
  if (blocked) throw Error(blocked);
  await verifySignature({ expectedUid: profile.uid });
  const db = database();
  return runTransaction(db, async (tx) => {
    const state = await tx.get(doc(db, "monthlyInspectionIndex", index.id));
    if (!state.exists()) throw Error("ไม่พบสรุปรายเดือน");
    const current = { ...state.data(), id: state.id } as MonthlyInspectionIndex;
    const currentBlock = monthlySignBlock(current, profile);
    if (currentBlock) throw Error(currentBlock);
    const id = receiptId(current);
    const ref = doc(db, "monthlyAcknowledgments", id);
    if ((await tx.get(ref)).exists()) return id;
    const pointer = await tx.get(
      doc(
        db,
        "signatureDefaults",
        signatureDefaultId(profile.uid, "acknowledger"),
      ),
    );
    if (!pointer.exists())
      throw Error("กรุณาสร้างลายเซ็นหลักของผู้รับทราบก่อน");
    const { versionId } = pointer.data() as SignatureDefault;
    const signature = await tx.get(doc(db, "signatureVersions", versionId));
    if (!signature.exists()) throw Error("ไม่พบลายเซ็นหลักของผู้รับทราบ");
    const value = signature.data() as SignatureVersion;
    validateSignatureImage(value);
    tx.set(ref, {
      monthlyId: current.id,
      machineId: current.machineId,
      templateVersionId: current.templateVersionId,
      month: current.month,
      reviewed: current.reviewed ?? {},
      signedBy: profile.uid,
      signedName: profile.name,
      signedAt: serverTimestamp(),
      versionId,
      signatureVersion: value.signatureVersion,
      signatureImage: value.signatureImage,
      width: value.width,
      height: value.height,
    });
    return id;
  });
}

export async function getMonthlyReceipt(id: string) {
  const snap = await getDoc(doc(database(), "monthlyAcknowledgments", id));
  return snap.exists()
    ? ({ ...snap.data(), id: snap.id } as MonthlyAcknowledgment)
    : null;
}

export async function currentMonthlyReceipt(
  templateVersionId: string,
  month: string,
) {
  const index = await getMonthlyIndex(templateVersionId, month);
  if (!index) return null;
  return getMonthlyReceipt(receiptId(index));
}
