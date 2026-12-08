# Backup และ Recovery โดยไม่ใช้บริการเสียเงิน

## สิ่งที่สำรอง

JSON version 3 ครบ 29 Collections: users, machines, templateVersions, inspections, auditLogs, importJobs, inspectionSections, signatureDefaults, signatureVersions, signatureMappings, inspectionSignatures, notificationSettings, notificationRoutes, notificationRecipients, notificationOutbox, notificationLogs, notificationRuntime, notificationTestLimits, notificationDepartments, userAccessLogs, accessControl, printProfiles, importSources, importErrors, userAuthEmails, inspectionSlots, inspectionControl, reinspectionRequests, reinspectionAuditLogs เก็บ Timestamp แบบ seconds/nanoseconds ตรวจ schema, references และ audit ไม่รวม Firebase Authentication accounts, IAM, Hosting, .env, ต้นฉบับ Excel/PDF ซึ่งต้องเก็บแยกในพื้นที่โรงงานที่ควบคุมสิทธิ์

## สำรองผ่านเว็บ

ผู้ใช้ admin → ตั้งค่าและสำรองข้อมูล → ดาวน์โหลด Backup JSON ระบบอ่านทุก Collection ทีละ 100 docs จึงใช้ Read Quota ตามจำนวนจริง ต้องหยุด/พักการบันทึกงานขณะสำรองเพื่อให้ข้อมูลข้าม Collection สอดคล้องกัน สำรองแบบนี้ไม่ใช่ Atomic Snapshot เก็บไฟล์เข้ารหัสในพื้นที่โรงงานที่อนุญาต ไม่ส่งไปบัญชีส่วนตัว

ตรวจสอบไฟล์ด้วย “ตรวจสอบไฟล์ Restore” ก่อนจัดเก็บ JSON ที่ผู้ใช้ดัดแปลงไม่ควรถูกเชื่อถือ แนะนำเก็บ checksum แยกเพื่อพิสูจน์ว่าไม่เสียหาย

## สำรองด้วย CLI

ใช้บัญชีโรงงานที่มี IAM Firestore และ Application Default Credentials (เช่น `gcloud auth application-default login` จากเครื่องมือ gcloud ที่ติดตั้งตามนโยบายโรงงาน) อย่าใช้ VITE_ สำหรับ private keys

```sh
FIREBASE_PROJECT_ID=source-project npm run backup -- --out backups/factorycheck.json
```

เขียนไฟล์ใหม่เท่านั้น ไม่เขียนทับ backup เก่า และสร้าง `.sha256` ข้างไฟล์ บันทึกเวลา ผู้ทำ จำนวนแต่ละ Collection ตำแหน่งจัดเก็บ และทดลองอ่านกลับ ตั้ง retention ตามโรงงาน (เช่นรายวัน/รายสัปดาห์/รายเดือน) การลบ backup ต้องได้รับอนุญาตตามนโยบายข้อมูล

## กู้คืนอย่างปลอดภัย

CLI ใช้ Admin SDK (ข้าม Security Rules ตาม IAM) เพื่อคืน Audit/ผลที่ล็อกไว้ จึงให้เฉพาะผู้ดูแลที่ผ่านการฝึก ห้ามเรียกจาก Frontend

1. หยุดการบันทึกระบบที่เสียหาย เก็บสำเนาปัจจุบันเพื่อวิเคราะห์ ห้ามลบทับทันที
2. เตรียม Firebase recovery project ของโรงงานบน Spark สร้าง Firestore region ที่เหมาะสม และตั้ง Auth Google / Rules / Indexes เหมือนเดิม ยังไม่สลับให้พนักงานใช้งาน
3. Project ปลายทางต้องว่างทั้ง 29 Collections ไม่เช่นนั้น CLI ปฏิเสธ (ป้องกันเขียนทับเอกสารลงนามและสิทธิ์)
4. ทดสอบ dry run:

```sh
FIREBASE_PROJECT_ID=recovery-project npm run restore -- --file backups/factorycheck.json
```

5. ตรวจจำนวน Source/Target/เวลาและ checksum หากมี จากนั้นยืนยัน Project แบบชัดเจน:

```sh
FIREBASE_PROJECT_ID=recovery-project npm run restore -- --file backups/factorycheck.json --apply --confirm-project recovery-project
```

6. โปรแกรมใช้ create-only และ retry สูงสุด 3 ครั้ง ไม่ overwrite หากมีความล้มเหลว Project กู้คืนอาจมีข้อมูลบางส่วน ห้ามเปิดใช้งานจนตรวจครบ ใช้ Project กู้คืนใหม่หรือให้ผู้ดูแลพิจารณาตามเหตุการณ์
7. Restore Firebase Auth แยกจาก JSON เช่น export/import users ตามคู่มือ Firebase Auth CLI ที่ผู้ดูแลตรวจสอบ หรือกู้คืน User UID เดิมอย่างถูกต้อง **ถ้าสร้างบัญชีใหม่ได้ UID ใหม่ ต้องวางแผน migration references และ audit อย่างมีการอนุมัติ ห้ามแก้ชื่อผู้ลงนามย้อนหลังแบบเงียบๆ**
8. เทียบจำนวน docs ทุก Collection, เปิดตัวอย่างประวัติและ PDF หลายวัน, ทดสอบ 3 บทบาทและ unauthorized write แล้วค่อยเปลี่ยน configuration/Hosting ของ Production

การ Restore ข้าม project รองรับในตัว แต่ไม่ได้ย้ายสิทธิ์ Auth อัตโนมัติ ต้องทดสอบกู้คืนครบวงจรกับบัญชีโรงงานก่อนตรวจรับระบบ

## ข้อจำกัด

Backup ต้องพักงานเพื่อให้สอดคล้อง ไม่ใช่ point-in-time recovery; ไม่มี automatic scheduled backup ที่ใช้ paid services; ขั้นตอน recovery production จริงยังไม่ได้ทำเพราะไม่มี project ของโรงงาน ระบบตรวจโครงสร้างไม่ใช่การพิสูจน์ความแท้ของ backup จึงต้องควบคุมผู้เข้าถึงต้นฉบับและ checksum

## ลายเซ็นและความเข้ากันได้

Backup v2 รวมภาพส่วนตัวและ Snapshot ที่ลงนามแล้ว ต้องควบคุมสิทธิ์ไฟล์และเข้ารหัสตามนโยบายโรงงาน Validator ตรวจเวอร์ชันหลัก, Mapping/Source hash, Snapshot/UID/บทบาท/ภาพ, Audit และ timestamp ของ active refs ก่อน Restore ทดสอบวงจรลงนามครบสามบทบาท → Backup → ล้างเฉพาะ Emulator ทดสอบ → Restore create-only → อ่านภาพเดิมได้แล้ว

ยังอ่าน Backup v1 ได้ โดยสี่ Collections ลายเซ็นที่ไม่มีจะเป็นว่าง ไม่สร้างภาพย้อนหลังหรือเปลี่ยนเอกสารเก่า เอกสารเดิมยัง Export ได้โดยช่องภาพว่าง ต้องกำหนด Mapping และลายเซ็นหลักก่อนลงนามขั้นใหม่ ดู [SIGNATURE_MANAGEMENT.md](SIGNATURE_MANAGEMENT.md)

## Notification Backup v3

รุ่น 3 ปัจจุบันรวม 8 Collections แจ้งเตือนและข้อมูลตัวนับ/ประวัติสิทธิ์ โดยอ่าน v1/v2/v3 เดิมได้ Collections ใหม่ที่ไม่มีจะเป็นว่าง หากมี accessControl/admins Validator ตรวจ count ให้ตรง Active Approved Admin และอย่างน้อย 1 หาก Backup เก่าไม่มีตัวนับ ให้รัน Bootstrap ตาม AUTH_RBAC.md หลัง Restore ก่อนเปิดหน้าแก้สิทธิ์ RestoreคงประวัติSentแต่ปิดworkflowEnabled และเปิดemergencyStopสำหรับWorker4 ล้างTest-verification/Auth readiness/effectiveWorkflowEnabled ของ Runtime และพักคิวไม่Sentเป็นFailedเพื่อไม่Replayอีเมล หยุดApps Script Triggerระหว่างกู้คืนและตรวจSent/EventIDก่อนอนุมัติRetry ดูEMAIL_NOTIFICATIONS.md

## Unified Import

Backup v3 เพิ่ม Print Profile, Source Index และ Import Errors รวม 29 Collections ยังคงอ่านไฟล์รุ่นเก่าได้ ตรวจ Profile/Template ID และ Source Hash และรองรับ Snapshot ที่ mappingId ว่างเฉพาะเวอร์ชันที่มี Print Setup Required ไม่สร้างตำแหน่งลงนามย้อนหลัง ดู UNIFIED_IMPORT.md

Auth email Cache และ authLookupReady ถูกล้างการยืนยันเมื่อ Restore ต้อง Sync จาก Auth ของ Project ปลายทางใหม่ก่อนใช้งาน ดู EMAIL_RECIPIENTS.md

## Unique Inspection Slots / Reinspection

เพิ่ม 4 Collections ป้องกันตรวจซ้ำและคำอนุมัติ ตรวจ pointer ของ Slot กับวันที่/ประเภท/เอกสาร และตรวจคำอนุมัติกับเอกสารตรวจซ้ำ/Audit ทุกขั้น Backup เดิมที่ยังไม่มีข้อมูลนี้อ่านได้ Restore ให้ inspectionControl เป็น needs-migration ต้องรันแผน Migration ตรวจรายการเก่าก่อนเปิดเขียน ไม่เขียนทับ ID/Snapshot/Audit เดิม ดู DUPLICATE_INSPECTION_PREVENTION.md
