import { doc, getDoc } from "firebase/firestore";
import { database } from "../lib/firebase";
import {
  restoreTemplateArchive,
  validateTemplateArchive,
} from "../lib/template-archive";
import { profileLayout } from "../lib/print-profile";
import type { PrintProfile, TemplateChunk } from "../types/print-profile";
export async function originalTemplateBytes(profile: PrintProfile) {
  const a = profileLayout(profile).archive;
  if (!a) return undefined;
  // Validate before creating any reads; legacy metadata must not fan out freely.
  validateTemplateArchive(a);
  if (a.sourceHash !== profile.sourceHash)
    throw Error(
      "ต้นฉบับที่เก็บไว้ไม่ตรงรหัสแบบฟอร์ม ไม่ดาวน์โหลดไฟล์ของเครื่องอื่นแทน",
    );
  const parts = await Promise.all(
    Array.from({ length: a.chunkCount }, async (_, i) => {
      const s = await getDoc(
        doc(
          database(),
          "templateChunks",
          `${a.templateVersionId || profile.templateVersionId}__${i}`,
        ),
      );
      if (!s.exists())
        throw Error(
          "ไฟล์ต้นฉบับที่บันทึกไว้ไม่ครบ ไม่ต้องอัปโหลดซ้ำ กรุณาให้ผู้ดูแลตรวจส่วนที่ขาด",
        );
      return s.data() as TemplateChunk;
    }),
  );
  return restoreTemplateArchive(
    a,
    parts,
    a.templateVersionId || profile.templateVersionId,
  );
}
