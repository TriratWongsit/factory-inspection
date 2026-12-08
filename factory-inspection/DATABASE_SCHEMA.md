# โครงสร้างข้อมูลและความปลอดภัย

ใช้ฐานข้อมูล Cloud Firestore `(default)` แยก Master ออกจาก Transaction เอกสาร UI ไม่ต้องมีฟิลด์ id ภายในฐานข้อมูล เพราะใช้ Document ID จริง; JSON API ฝั่งแอปเติม id ตอนอ่าน

| Collection | ID | ข้อมูล |
|---|---|---|
| users | Firebase Auth UID | name, email, roles[], admin, active, approvalStatus, department, machineIds, createdAt, updatedBy/At; บัญชีใหม่สร้างตนเองได้เฉพาะ pending/inactive/ไม่มีบทบาท; Admin แก้ผ่าน Atomic Transaction เท่านั้น บัญชีเดิม 4 ฟิลด์ยังรองรับ |
| userAuthEmails | Auth UID | email/emailVerified/provider/disabled/updatedAt จาก Token เจ้าของหรือ Server Auth; Cache แสดงผล ไม่ใช้แทน live Auth ตอนส่ง |
| userAccessLogs | UUID | actorUid, targetUid, before, after, at; สร้างพร้อมเปลี่ยนสิทธิ์ ห้ามแก้/ลบจาก Client |
| accessControl | admins | count, targetUid, auditId, updatedBy/At; จำนวน Active Approved Admin ต้องตรงการเปลี่ยนจริงและเหลืออย่างน้อย 1 |
| machines | assetCode เช่น TD-1900000920 | name, assetCode, department, active, templateVersionId, printProfileId, printStatus, updatedAt |
| templateVersions | encodeURIComponent(assetCode__formCode__version) | items[], mapping, sourceHash SHA256, sourceFile, company, frequency, formCode, version, printProfile, printProfileId, createdAt |
| inspections | uid__machineId__templateVersionId__YYYY-MM-DD | machineName/assetCode snapshot, ownerUid/name, templateVersionId, date, results[], revision, status, reason, signatures และ timestamps |
| auditLogs | inspectionId_revision | from/to, revision, actorUid/name, reason, results snapshot, at |
| inspectionSections | inspectionId_index | ผลตรวจชุดละไม่เกิน 8 ข้อ, complete, revision, updatedAt สำหรับตรวจ Rules แบบ bounded |
| importJobs | templateVersionId หรือ profile__id | actorUid, sourceHash, sourceFile, templateVersionId, status, printStatus, origin, at |
| printProfiles | templateVersionId | renderer, status, sourceHash/sheetName, layoutJson ≤700 KB, createdBy/At, updatedBy/At; Ready immutable |
| importSources | sourceHash__sheetName | sourceHash/sheetName, machineId, templateVersionId, actorUid/at; create-only ป้องกันซ้ำ |
| importErrors | UUID | actorUid, sourceFile/sourceHash, message, Import Failed, at; append-only |

Template version และ Audit ห้ามแก้ไข/ลบจาก Client ประวัติอ้างอิงเวอร์ชันถาวร ไม่เปลี่ยนตาม Master ที่แก้ภายหลัง แต่ละ version รองรับสูงสุด 32 รายการโดย Security Rules ตรวจผลจริงใน inspectionSections ชุดละ 8 ข้อ แล้วเทียบผลรวมกับ results ใน Inspection เพื่อไม่เกินขีดจำกัด 1,000 expressions ต่อคำขอ การเขียน Inspection, Sections, Audit ใช้ Transaction เดียวแบบ Atomic

Results: `{itemId, value: '' | '/' | 'X', minutes: number, note: string}` รายการเรียงตรงกับ template.items; note สูงสุด 2,000 ตัวอักษร, เวลาจริง 0–1,440 นาที; ตอนส่งต้อง >0 และมีผลทุกข้อ X ต้องมีรายละเอียดแม้เป็นแบบร่าง

Timestamp ทุกขั้นตอนเขียนด้วย serverTimestamp และตรวจ `== request.time` ใน Rules ห้ามใช้เวลาจากเครื่องผู้ใช้เป็นเวลาลงนาม วันที่ตรวจเป็น YYYY-MM-DD ตาม Asia/Bangkok

## Workflow / Atomicity

Draft → Submitted → Reviewed → Acknowledged → Completed; Submitted → Returned → Submitted

- Draft/Returned: เจ้าของที่มี operator แก้ได้เฉพาะ results; วันที่/Machine/Template/ผู้ตรวจแก้ไม่ได้เมื่อบันทึกครั้งแรก
- Submit: ตรวจครบทุกข้อ พร้อม recent Google authentication (auth_time น้อยกว่า 2 ชั่วโมง)
- Reviewer: ห้ามเป็นเจ้าของเอกสาร รับรอง/ส่งกลับพร้อมเหตุผลเท่านั้น แก้ผลตรวจไม่ได้
- Acknowledger: ต้องต่างจากเจ้าของและ Reviewer, รับทราบแล้วกดปิดงานแยกเป็นสองสถานะพร้อม Audit แต่ละขั้น
- Revision เริ่ม 0 บันทึกเพิ่มทีละ 1; Transaction อ่าน revision ก่อนเขียนเพื่อป้องกัน lost update
- การแก้ Draft เขียน Sections พร้อม Inspection และ Audit; ขั้นอนุมัติไม่เขียน Sections ใหม่เพราะแก้ผลไม่ได้ ทุก Inspection write ต้องมี Audit ใน transaction เดียวกันด้วย getAfter; Audit ไม่มีสิทธิ์ update/delete
- ID ตายตัวหนึ่งใบต่อเจ้าหน้าที่/เครื่อง/เวอร์ชัน/วัน ลดการกดซ้ำเป็นเอกสารใหม่ รุ่นนี้ยังไม่มีหลายกะต่อวัน

Rules เป็นแหล่งบังคับสิทธิ์ที่แท้จริง Route/ปุ่มเป็นเพียง UX ไม่มี Frontend PIN/secret; Google OAuth reauthentication ก่อนลงนาม ไม่ใช่ลายเซ็นดิจิทัล PKI หรือบริการรับรองเอกสารตามกฎหมาย

## Query / Quota

โหลด Master สูงสุด 100 เครื่อง (ถ้าโรงงานเกินต้องเพิ่ม pagination); inspections ทีละ 50 (+1 เพื่อเช็กหน้าถัดไป), ช่วงวันที่บังคับ ผู้ตรวจ query ตาม ownerUid; ผู้รับทราบ query status in Reviewed/Acknowledged/Completed ผู้ตรวจสอบเห็นเอกสารเพื่อพิจารณา แต่ต้องมี reviewer จริง

Indexes อยู่ firestore.indexes.json รองรับ ownerUid/date, machineId/date, status/date, inspectionId/revision; Dashboard สรุปจากเอกสารที่โหลดในช่วงวันที่ พร้อมแจ้งหากมีหน้าถัดไป ไม่ใช่ค่ารวมทั้งฐานข้อมูล Query ไม่ใช้ realtime listener เพื่อลดการอ่านซ้ำ

Backup แบบแยกหน้าต้องพักการเขียน เพราะไม่ใช่ snapshot Atomic ไม่มีการลบข้อมูลถาวรจากแอป ผู้ดูแล CLI มีสิทธิ์เหนือ Rules ต้องใช้ตามคู่มือ

## Signature Management

เพิ่ม `signatureDefaults` (uid__role), `signatureVersions` (uid__role__version), `signatureMappings` (templateVersionId), `inspectionSignatures` (inspectionId_revision_role) รายละเอียด fields/permissions/migration อยู่ใน [SIGNATURE_MANAGEMENT.md](SIGNATURE_MANAGEMENT.md)

ภาพ PNG Base64 สูงสุด 24 KiB / ข้อความ 32,790 ตัวอักษร แยกจาก Inspection และยกเว้น Single-field index ภาพทั้งสอง Collections เวอร์ชัน/Mapping/Snapshot immutable; default pointer เจ้าของเปลี่ยนได้ด้วย recent Google authentication ที่ Rules ตรวจ ผู้อ่านเอกสารอ่าน Snapshot ได้ แต่ไม่มีสิทธิ์อ่านลายเซ็นหลักของคนอื่น (ยกเว้น Admin สำหรับ Backup)

`inspections.signatureRefs` และ `signatureMappingId` ชี้ภาพกับ Mapping ถาวร Submitted/Reviewed/Acknowledged เขียน Snapshot, refs, Audit signatureId/role/version และสถานะใน Transaction เดียว เวลา signedAt ต้อง request.time และภาพต้องเท่ากับเวอร์ชันหลักของ UID/role ปัจจุบัน การส่งกลับล้าง active refs และเก็บภาพเก่าเพื่อ Audit เอกสารรุ่นเก่าที่ไม่มีภาพยังอ่านได้และไม่สร้างลายเซ็นแทนย้อนหลัง

## Email Notification

notificationSettings/global: notificationMode=automatic-role, emergencyStop (Admin+recentAuth), expectedSenderEmail, testRecipient, appBaseUrl, overdueHours (legacy), enabledEvents (legacy), updatedBy/At. workflowEnabled เก็บ false เสมอเพื่อไม่ให้ Worker รุ่นเก่าทำงาน รุ่น 4 คำนวณ readiness ฝั่ง Server จาก Test ที่ตรงผู้ส่ง/ผู้รับและ Auth access ไม่ต้องมี proof ผู้รับหรือ machineIds

notificationRoutes, notificationDepartments และ notificationRecipients เก็บไว้เพื่อประวัติ/Backup รุ่นใหม่ไม่อ่านสำหรับการส่งหลัก ไม่มีฟอร์มให้ตั้งซ้ำใน Settings

notificationOutbox/{eventId}: eventType, inspectionId, sourceRevision, auditId, sourceStatus, sourceAt, status(Pending/Sent/Failed/Retry), deliveryState(Idle/Sending/Unknown), attempts, availableAt, leaseUntil, uncertain, retryAllowed, sender/recipientEmails, errors, createdAt/sentAt. Workflow eventsเขียนเฉพาะServer; Web adminสร้างได้เฉพาะTestรูปแบบตายตัวและอนุมัติRetryตามเงื่อนไข

notificationLogs/{eventId}__{attempt}: provider, status, timestamps, sender/recipientEmails, errorCode/message; notificationRuntime/state: verifiedSender/Recipient, test timestamp, workerVersion, cursor, heartbeat/errors, authLookupReady/authLookupError, effectiveWorkflowEnabled/workflowReadinessError, adminAlert/adminAlertCode/adminAlertEventId/adminAlertAt (Serverเขียนเท่านั้น)

notificationTestLimits/{uid}: lastRequestedAt,lastEventId,updatedBy บังคับCooldown60วินาทีแบบAtomicพร้อมTest request

OAuth Workerใช้IAM ไม่ใช้WebClientRules ดูขอบเขตและข้อจำกัดใน EMAIL_NOTIFICATIONS.md ไม่ใส่PrivateKeyหรือWorkerTokenในFrontend

## ลายเซ็นก่อน Print Setup พร้อม

เวอร์ชันที่มี printProfiles สถานะ Print Setup Required ลงนามตาม Workflow ได้ด้วย Snapshot จริงและ Audit เดิม แต่ signatureMappingId/mappingId เป็นค่าว่างเพื่อระบุว่าไม่วางภาพลงพิมพ์ ต้องใช้เวอร์ชันใหม่เมื่อตรวจ Renderer/Mapping พร้อมแล้ว ดู UNIFIED_IMPORT.md

## ผู้รับตามบัญชี Auth

ผู้รับเริ่มต้นของ Worker 4 ใช้ Auth accounts.lookup จริง + users.roles/active/approvalStatus ปัจจุบัน ไม่ใช้ machineIds หรือ UI role เป็นแหล่งสิทธิ์ Submitted เฉพาะมี X → reviewer ทุกบัญชีที่ผ่านการตรวจ; Reviewed → acknowledger ทุกครั้ง; Returned → เจ้าของตาม ownerUid อีเมลต้องยืนยัน Google และบัญชีไม่ disabled ดึงใหม่ก่อนส่ง ไม่ใช้ profile/cache/รายชื่อจาก Client Outbox/Logs เก็บ recipientBindings ระบุ UID/Role/Machine/อีเมล/source โดย assignment เป็น role หรือ document-owner ตัดอีเมลซ้ำ หากไม่มีผู้รับ Failed และสร้าง Admin Alert ดู EMAIL_RECIPIENTS.md

## Unique Inspection Slots — 5 พฤศจิกายน 2026

- inspectionControl/uniqueness: state (ready/migrating/needs-migration), runId/leaseAt/actor และผล Migration เฉพาะ trusted CLI เขียน Client อ่านได้เพื่อแสดงสถานะพักเขียน
- inspectionSlots/{machineId}__{formFamily}__{frequency}__{date}: machineId, formFamily, frequency, date, inspectionId, status (Workflow หรือ Conflict), revision, createdAt, updatedAt ไม่มี ownerName/results/signature เปิด get ให้สมาชิกเช็กการซ้ำ list เฉพาะ Admin
- inspections เพิ่ม slotId, formFamily, inspectionType, inspectionKind (normal/reinspection), reinspectionRequestId และ parentInspectionId สำหรับเอกสารใหม่ Metadata immutable; ID เก่า/fields เดิมยังอ่านได้และเชื่อมผ่าน Slot ที่สร้างด้วย Migration
- templateVersions.formFamily เป็น optional ค่าเดิม routine คง family เดิมข้ามเวอร์ชัน frequency daily/weekly แยกช่องกัน Admin สร้างกลุ่มใหม่ได้เฉพาะตอนสร้าง Template ที่ immutable
- reinspectionRequests/{UUID}: slotId, parentInspectionId, machineId, formFamily, frequency, date, requestedBy, reason, inspectionDate, requestedAt, status(Pending/Approved/Rejected/Consumed), revision, approvedBy, decisionReason, decidedAt, consumedAt, inspectionId
- reinspectionAuditLogs/{requestId}_{revision}: requestId, revision, from, to, actorUid, reason, at immutable; ใช้ Transaction ร่วมคำขอ/คำอนุมัติ/การใช้คำอนุมัติ ไม่ใช้ Audit Workflow หลักแทน
- Index เพิ่ม reinspectionRequests requestedBy ASC / requestedAt DESC สำหรับรายการของเจ้าหน้าที่

ดูคู่มือ DUPLICATE_INSPECTION_PREVENTION.md การเปลี่ยนสถานะเอกสารปกติอัปเดต Slot ใน Transaction เดียวกัน Draft ของผู้อื่นไม่เปิดเผยชื่อหรือผลตรวจให้เจ้าหน้าที่ทั่วไปผ่าน Slot รายงานเดิม/Signature Snapshot/Audit Log ไม่ถูกล้าง
