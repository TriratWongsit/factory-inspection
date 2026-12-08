# FactoryCheck — ระบบตรวจสอบเครื่องจักร

React + Vite + TypeScript + Tailwind + Firebase Auth / Cloud Firestore / Hosting Spark ใช้ภาษาไทย รองรับการนำเข้า Excel จริง การตรวจเครื่องจักร และ Workflow 3 บทบาท

**สถานะ: พร้อมเชื่อมต่อและทดสอบรับมอบ ยังไม่ประกาศ Production-Ready** ดูผลทดสอบและสิ่งที่ยังต้องตรวจรับใน [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md)

## เริ่มใช้งาน

```sh
npm ci
cp .env.example .env.local
# กรอกค่า Firebase 4 รายการใน .env.local (ดู SETUP.md)
npm run dev -- --port 5187
```

หน้าใช้งานเครื่องจักรต้องลงชื่อและได้รับอนุมัติแล้ว หากยังไม่ตั้งค่า Firebase ให้ใช้สคริปต์วิเคราะห์และ Unit Tests กับข้อมูลอ้างอิงในเครื่อง ไม่มีผลตรวจจำลองปะปนกับข้อมูลจริง

```sh
npm test
npm run lint
npm run build
npm run test:rules # ต้องมี Java 21+; ใช้ demo project เท่านั้น
```

## ฟังก์ชัน

- Google Auth จดจำสถานะตามอุปกรณ์ ใช้ recent authentication เดิมก่อนขอ Popup ใหม่; บัญชีใหม่รออนุมัติ ผู้ดูแลกำหนดหลายบทบาท/ระงับบัญชีได้จากเว็บ พร้อม Audit และป้องกันปิดผู้ดูแลคนสุดท้าย
- Wizard นำเข้า Excel ครั้งเดียว: Machine + Checklist + Template Version + Print Profile + Signature Mapping ที่รองรับ แบบ Atomic; จัดการรูปแบบต่อจากข้อมูลเดิมได้ ไม่อัปโหลดซ้ำ; Robot พร้อมพิมพ์ ส่วนเครื่องใหม่เป็น Draft รอตรวจ
- Draft / Returned แก้ไขได้, บังคับรายละเอียด X และเวลาจริง, ส่งตรวจด้วย reauthentication
- Submitted → Reviewed / Returned → Acknowledged → Completed, Audit Log แบบ append-only และ Transaction revision
- Dashboard/ประวัติตามวันที่, แบ่งหน้า 50 เอกสาร, กราฟคำนวณจากเอกสารที่โหลดเท่านั้น พร้อมแจ้งเมื่อยังโหลดไม่ครบ
- PDF F14/Legal แนวนอน 2 ส่วนจากต้นฉบับ Robot: Angsana New ที่ฝังจริง ขนาดหลังExport≈9.594/8.275ptตามPDFอ้างอิง พร้อมตัวเลือกแนบรายละเอียดเพิ่มเติม; Excel เติมลงสำเนา Template + ชีตข้อมูล
- ลายเซ็นของฉัน: Canvas Pointer/Touch + PNG/JPG/WebP, immutable versions/snapshots, Google reauthentication, Mapping และภาพใน PDF/Excel ตามวันและขั้นตอนจริง
- ป้องกันตรวจซ้ำระดับ Firestore: ช่องตรวจตามเครื่อง/กลุ่ม/ประเภท/วัน ไม่ขึ้นกับ UID หรือเวอร์ชัน และมีคำขอตรวจซ้ำที่ต้องอนุมัติ ดู [คู่มือ](DUPLICATE_INSPECTION_PREVENTION.md)
- Gmail + Apps Script แยก Provider, Outbox/Logs, Event ID และ Retry; Worker 4 ส่งตามบทบาทอัตโนมัติ ไม่ต้องตั้งผู้รับ/ผูกเครื่องจักร; Cloud ยังรออัปเดต Apps Script จากรุ่น 1 และทดสอบ Inbox ใหม่
- Backup JSON v3 ครบ 29 Collections รวมลายเซ็น สิทธิ์/Audit และอีเมล (อ่าน v1/v2/v3 เดิมได้); CLI Restore ลงโปรเจกต์กู้คืนที่ว่างเท่านั้น

## โครงสร้าง

`src/components` Layout/UI/Context; `src/pages` หน้าจอ; `src/lib` Firebase, parsing, workflow, reports; `src/services` Firestore transactions/queries; `src/types` แบบข้อมูล; `src/data` reference และพิกัด PDF จากไฟล์จริง; `scripts` วิเคราะห์/Seed/Backup/Restore; `tests` Unit + Firestore Rules integration.

ไฟล์ต้นฉบับไม่ถูกแก้ไข ไฟล์ `.xlsx` และ PDF ที่เตรียมพิมพ์เป็นสำเนาที่สร้างจาก `../MA-02/MA-07 Robot ป้อนกล่อง.xls` เอกสารตรวจรับอธิบายความต่างที่ [docs/EXCEL_ANALYSIS.md](docs/EXCEL_ANALYSIS.md)

## เอกสารส่งมอบ

- [ติดตั้ง](SETUP.md) · [Deploy](DEPLOYMENT.md) · [โครงสร้างฐานข้อมูล](DATABASE_SCHEMA.md)
- [ผู้รับอีเมลอัตโนมัติจาก Google ตาม UID/บทบาท](EMAIL_RECIPIENTS.md)
- [บัญชี บทบาท และจัดการผู้ใช้](AUTH_RBAC.md) · [แจ้งเตือนอีเมล](EMAIL_NOTIFICATIONS.md)
- [นำเข้าเครื่องและรูปแบบพิมพ์ครั้งเดียว](UNIFIED_IMPORT.md)
- [ระบบลายเซ็นและแผนตรวจรับ](SIGNATURE_MANAGEMENT.md)
- [ฟอนต์ PDF และการพิมพ์ F14 ขนาดจริง](PDF_TYPOGRAPHY.md)
- [คู่มือใช้งาน](USER_MANUAL.md) · [ดูแลระยะยาว](MAINTENANCE.md) · [Backup/Restore](BACKUP_RESTORE.md)

ห้ามเปิด Billing, Cloud Functions หรือ Cloud Storage เพื่อใช้ระบบนี้ ข้อมูลสำคัญเขียนตรง Firestore ไม่มีการเก็บผลตรวจเฉพาะ localStorage และไม่แสดงว่าสำเร็จหาก Firestore ยังไม่ยืนยัน ไม่มี Offline Draft ในรุ่นนี้

- [อีเมลแจ้งเตือน Gmail + Apps Script](EMAIL_NOTIFICATIONS.md): ส่งผ่าน Firestore Outbox จริงและผู้รับยืนยันแล้ว ติดตั้ง Trigger ทุก5นาทีและ Deploy ไป machine-inspection-e3ab5 แล้ว เปิด Google Sign-in และกำหนดผู้ดูแลแล้ว; บัญชี Google ใหม่ลงทะเบียนเป็นเจ้าหน้าที่ ส่วนสิทธิ์อื่นกำหนดแยก และยังปิดแจ้งเตือน Workflow จริง
