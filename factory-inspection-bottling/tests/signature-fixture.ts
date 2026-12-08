import { deflateSync } from "node:zlib";
import { Timestamp } from "firebase/firestore";
import type {
  DocumentSignatures,
  Inspection,
  Role,
  SignatureSnapshot,
} from "../src/types";
function crc32(data: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(name: string, data: Buffer) {
  const type = Buffer.from(name),
    len = Buffer.alloc(4),
    sum = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  sum.writeUInt32BE(crc32(Buffer.concat([type, data])));
  return Buffer.concat([len, type, data, sum]);
}
export function signatureFixture(variation = 0) {
  const width = 120,
    height = 40,
    raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = y * (1 + width * 4) + 1 + x * 4,
        on = Math.abs(y - (20 + Math.sin(x / (8 + variation)) * 10)) < 1.8;
      raw[i] = 10;
      raw[i + 1] = 30;
      raw[i + 2] = 20;
      raw[i + 3] = on ? 255 : 0;
    }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  return {
    signatureImage:
      "data:image/png;base64," +
      Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk("IHDR", header),
        chunk("IDAT", deflateSync(raw)),
        chunk("IEND", Buffer.alloc(0)),
      ]).toString("base64"),
    width,
    height,
  };
}
export function signedFixture(d: Inspection) {
  const at = Timestamp.fromDate(new Date(`${d.date}T01:00:00Z`)),
    refs: Partial<Record<Role, string>> = {},
    byRole: DocumentSignatures = {};
  for (const [i, role] of (
    ["operator", "reviewer", "acknowledger"] as Role[]
  ).entries()) {
    const uid =
        role === "operator"
          ? d.ownerUid
          : role === "reviewer"
            ? "reviewer-fixture"
            : "acknowledger-fixture",
      id = `${d.id}_${i + 1}_${role}`;
    refs[role] = id;
    byRole[role] = {
      ...signatureFixture(i),
      id,
      inspectionId: d.id,
      userId: uid,
      role,
      displayName: `QA ${role}`,
      signatureVersion: 1,
      versionId: `${uid}__${role}__1`,
      mappingId: d.templateVersionId,
      revision: i + 1,
      signedAt: at,
    } as SignatureSnapshot;
  }
  return {
    inspection: {
      ...d,
      signatureRefs: refs,
      signatureMappingId: d.templateVersionId,
      status: "Completed" as const,
      submittedAt: at,
      reviewedAt: at,
      acknowledgedAt: at,
      reviewedUid: "reviewer-fixture",
      reviewedBy: "QA Reviewer",
      acknowledgedUid: "acknowledger-fixture",
      acknowledgedBy: "QA Acknowledger",
    },
    byRole,
  };
}
