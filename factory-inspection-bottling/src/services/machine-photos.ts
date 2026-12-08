import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { database, verifySignature } from "../lib/firebase";
import type { UserProfile } from "../types";

export async function machinePhoto(machineId: string): Promise<string | null> {
  const snapshot = await getDoc(doc(database(), "machinePhotos", machineId));
  return snapshot.exists() ? (snapshot.data().image as string) : null;
}

export async function saveMachinePhoto(
  machineId: string,
  image: string,
  actor: UserProfile,
) {
  if (!actor.admin || !actor.active) throw Error("เฉพาะผู้ดูแลระบบ");
  if (!image.startsWith("data:image/jpeg;base64,") || image.length > 260_000)
    throw Error("รูปเครื่องจักรมีขนาดหรือรูปแบบไม่ถูกต้อง");
  await verifySignature({ expectedUid: actor.uid });
  await setDoc(doc(database(), "machinePhotos", machineId), {
    image,
    updatedBy: actor.uid,
    updatedAt: serverTimestamp(),
  });
}

export async function prepareMachinePhoto(file: File) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
    throw Error("กรุณาเลือกไฟล์ JPG, PNG หรือ WebP");
  if (file.size > 20 * 1024 * 1024) throw Error("กรุณาเลือกไฟล์ไม่เกิน 20 MB");
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    try {
      await image.decode();
    } catch {
      throw Error("เปิดรูปนี้ไม่ได้ กรุณาลองไฟล์อื่น");
    }
    const canvas = document.createElement("canvas");
    const ratio = Math.min(
      1,
      1200 / Math.max(image.naturalWidth, image.naturalHeight),
    );
    canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("เบราว์เซอร์ไม่สามารถเตรียมรูปนี้ได้");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.86, 0.76, 0.64, 0.5, 0.36]) {
      const jpeg = canvas.toDataURL("image/jpeg", quality);
      if (jpeg.startsWith("data:image/jpeg;base64,") && jpeg.length <= 260_000)
        return jpeg;
    }
    throw Error("รูปยังมีขนาดใหญ่เกินกำหนด กรุณาลองไฟล์อื่น");
  } finally {
    URL.revokeObjectURL(source);
  }
}
