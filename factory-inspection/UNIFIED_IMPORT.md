# นำเข้าเครื่องจักรและรูปแบบพิมพ์ครั้งเดียว

## วิธีใช้งาน

ผู้ดูแลเปิด **เพิ่มเครื่อง / นำเข้า Excel** (`/import`) ใช้ Wizard 5 ขั้น:

1. เลือก .xls/.xlsx ครั้งเดียว (สูงสุด 10 MB)
2. ตรวจชื่อ รหัสทรัพย์สิน บริษัท แผนก Worksheet รายการ CILT/วิธี/เกณฑ์/เวลามาตรฐาน และ Template Version ปรับ Mapping ได้หากโครงสร้างต่างกัน
3. ดู PDF จากข้อมูล Excel ที่อ่านครั้งแรก ตรวจรายละเอียด Merged Cells ความสูงแถว ความกว้างคอลัมน์ ฟอนต์/ขอบ/การจัดแนว Print Area/Page Setup และตำแหน่งลายเซ็นที่ตรวจพบ
4. ยืนยัน Import ข้อมูลทั้งหมดบันทึกใน Firestore Transaction เดียว
5. ดูสถานะและเปิดตรวจเครื่อง/หน้าเครื่องจักร/ตัวอย่าง PDF/หน้าปรับรูปแบบได้ทันที

ไฟล์ใหม่ที่ใช้เวอร์ชันเดิมจะเสนอหมายเลขใหม่ ไม่เปลี่ยนเอกสารเก่า หากเป็นไฟล์เดิมให้เปิดรูปแบบที่มีอยู่ ไม่มีเหตุให้ไปอัปโหลดซ้ำที่หน้าจัดการฟอร์ม

## สถานะ

| สถานะ | ตรวจและลงนาม | PDF ต้นฉบับ |
|---|---|---|
| Ready | ตามบทบาทที่ได้รับ | ใช้ Renderer ที่ผ่านการตรวจและ Mapping ครบ |
| Print Setup Required | บันทึกผล ส่งตรวจ รับรอง รับทราบ และปิดเอกสารได้ตามสิทธิ์ | แสดงเฉพาะ Preview รอตรวจ ห้ามใช้เป็นเอกสารจริง |
| Import Failed | ไม่มีการยืนยัน Import ใหม่สำเร็จ ให้ตรวจประวัติ/ข้อผิดพลาด | ไม่ประกาศว่าพร้อมพิมพ์ |

หากเครือข่ายขัดข้องให้ตรวจประวัติและรายการเครื่องก่อนลองอีกครั้ง ID ไฟล์/Worksheet และ Transaction ป้องกันข้อมูลซ้ำหรือบันทึกค้างบางส่วน

## รูปแบบ Robot และเครื่องใหม่

MA-07 Robot ป้อนกล่อง.xls ที่ Source Hash/ข้อมูลตรงกับฉบับตรวจแล้วจะใช้ PDF Angsana New เดิม 2 หน้า 1008×612 pt และ Signature Mapping เดิม ไม่สร้าง Layout ใหม่

เครื่องอื่น เช่น Erector จะมี Print Profile ฉบับรอตรวจโดยอัตโนมัติ เก็บเซลล์ สูตรที่อ่านได้ รูปแบบ แถว/คอลัมน์ Merge Page Setup และข้อเสนอตำแหน่งลายเซ็นไว้ สามารถเปิด PDF Preview ภายหลังจากข้อมูลที่จัดเก็บโดยไม่อ่านไฟล์ Excel ใหม่

Draft ไม่ใช่การรับรองว่าตรง Excel ทุกพิกเซล: การแบ่งหน้าอาจเสนอจากหัวบริษัทที่ซ้ำเมื่อไม่มี Page Break ชัดเจน Preview ใช้ Angsana New ที่ได้รับอนุญาตจาก PDF อ้างอิง ฟอนต์อื่น รูปภาพ รูปวาด Rich Text และบาง Printer Features ยังต้องตรวจเพิ่มเติม สิ่งที่โปรแกรมอ่านไม่ได้แสดงเป็นคำเตือน ไม่ตั้งเป็น Ready

Print Profile ที่ Ready ในรุ่นนี้มีเฉพาะ Robot ที่ตรวจแล้ว การปรับ Draft ให้สวยขึ้นหรือกรอก Mapping ไม่ทำให้ Ready อัตโนมัติ ต้องมี Renderer ที่รองรับและตรวจ Layout/กริดวันที่/ฟอนต์/ลายเซ็นกับต้นฉบับก่อนเพิ่มเป็นรูปแบบพร้อมใช้งานจริง

## จัดการรูปแบบโดยไม่อัปโหลดซ้ำ

หน้า **จัดการรูปแบบ PDF** (`/forms`) เลือกเครื่องที่นำเข้าแล้ว หรือเปิด **ดูตัวอย่าง / รูปแบบ PDF** จากหน้าเครื่องจักร:

- ผู้ใช้ที่อนุมัติแล้วดู Preview ได้ ผู้ดูแลเท่านั้นแก้รูปแบบ
- Draft ปรับขอบกระดาษ ขนาด/แนวกระดาษ เลือกเซลล์ ปรับขนาดอักษร ตัวหนา การจัดแนว ความสูงแถว และความกว้างคอลัมน์ได้ มีการตั้งค่าขั้นสูงแยกไว้
- กดบันทึกแล้ว Preview ใช้ข้อมูลที่บันทึกใหม่ ไม่เปลี่ยน Checklist Items หรือเงื่อนไขตรวจ
- Ready ถูกล็อก หากต้องการปรับ ให้ระบุ Template Version ใหม่และสร้างจากข้อมูลเดิมในหน้านี้ เวอร์ชันใหม่จะใช้กับการตรวจครั้งถัดไป ไม่มี File Upload
- เอกสารเก่ายังคง Template ID, Signature Snapshot และ Audit เดิม

Wizard ที่ยังไม่ยืนยัน Import เป็นข้อมูลในหน้าเว็บ การ Refresh ก่อนนำเข้าสำเร็จยังต้องเลือกไฟล์ใหม่ ส่วนที่ Import สำเร็จแล้วเปิดรูปแบบจาก Firestore ได้

## ข้อมูลและความปลอดภัย

- `machines/{assetCode}` → `templateVersionId`, `printProfileId`, `printStatus`
- `templateVersions/{id}` รวม Checklist Items แบบถาวร, Source Hash, Worksheet, Mapping และ `printProfileId`
- `printProfiles/{id}` ใช้ ID เดียวกับ Template Version: renderer/status และ `layoutJson` ไม่เกิน 700 KB ตัด Single-field Index ของ JSON ออก
- `importSources/{sourceHash}__{sheetName}` ป้องกันนำเข้าไฟล์/ชีตเดิมซ้ำแม้เปลี่ยนเวอร์ชันหรือกดพร้อมกัน
- `importJobs` เก็บการนำเข้าสำเร็จ การเชื่อมข้อมูลเดิม และการสร้างเวอร์ชันปรับรูปแบบ ส่วน `importErrors` เก็บข้อผิดพลาดและผู้ดำเนินการ
- Machine/Template/Profile/Import Job/Source Index และ Mapping ที่รองรับเขียนพร้อมกัน ขาด Profile/Job จะถูก Rules ปฏิเสธ ไม่ใช้ Firebase Storage, Cloud Functions หรือ Billing
- Admin เปลี่ยนรูปแบบต้องใช้ Google Authentication ภายใน 2 ชั่วโมง (เผื่อส่งข้อมูล 10 วินาที) ไม่มี Secret ในหน้าเว็บ

เมื่อ Print Setup ยังไม่พร้อม ระบบยังตรวจสิทธิ์บัญชี/บทบาท ลายเซ็นเวอร์ชันปัจจุบัน เวลา Server และ Audit แบบ Atomic ตามเดิม โดยเก็บ Snapshot ที่ `mappingId: ""` อย่างชัดเจนว่าไม่ผูกตำแหน่งพิมพ์ ไม่สร้างพิกัดปลอม ส่วน PDF ต้นฉบับถูกปิดไว้ Excel ส่งออกข้อมูลและชีตหลักฐานลายเซ็นได้โดยไม่วางภาพลงช่องที่ยังไม่ผ่านการตรวจ

Snapshot ที่ลงนามแล้วแก้ไม่ได้ แม้แก้ Draft Print Profile ภายหลัง การเพิ่มแบบพิมพ์ที่ผ่านการตรวจต้องใช้เวอร์ชันใหม่ ไม่เอาลายเซ็นเก่าไปใส่ตำแหน่งที่เพิ่งกำหนดย้อนหลัง

## Migration เครื่องเดิม

มีสคริปต์ `scripts/migrate-unified-import.ts` ใช้บัญชี Firebase CLI ของโรงงานที่อนุญาตแล้ว ไม่สร้าง Service Account Private Key ค่าเริ่มต้นเป็น Dry Run:

```sh
FIREBASE_PROJECT_ID=PROJECT_ID FIREBASE_ACCOUNT=ADMIN_EMAIL FIREBASE_ACTOR_UID=APP_ADMIN_UID npx vite-node scripts/migrate-unified-import.ts
# ตรวจรายงาน docs/unified-import-migration-dry-run.json ก่อนใช้ --apply
FIREBASE_PROJECT_ID=PROJECT_ID FIREBASE_ACCOUNT=ADMIN_EMAIL FIREBASE_ACTOR_UID=APP_ADMIN_UID npx vite-node scripts/migrate-unified-import.ts --apply
```

อ่านเครื่อง/Template/Mapping เดิม จับคู่ Source Hash กับไฟล์โรงงานใน `../MA-02` อ่าน Workbook ครั้งเดียวต่อ Hash สร้าง Profile/Source Index/Import Job แบบ create-only และเพิ่มลิงก์/สถานะเฉพาะ Machine ที่ใช้เวอร์ชันนั้น มี precondition ป้องกันเขียนทับ Master ที่ถูกแก้ระหว่างรัน

ไม่เขียน `templateVersions`, `inspections`, `inspectionSignatures`, `signatureVersions`, `auditLogs` ไม่ลบเครื่องหรือข้อมูลใด รันซ้ำได้ หากไม่มี Excel เดิมที่ตรง Hash จะเก็บ Draft จาก Checklist พร้อมคำเตือนแทนการอ้างว่ามีรูปแบบต้นฉบับครบ

Backup v3 ขยายเป็น **25 Collections** อ่าน v1/v2/v3 เก่าได้ โดย Print Profiles/Source Index/Import Errors ที่ไม่มีใน Backup เดิมเป็นว่าง Validator ตรวจลิงก์ Profile และ Snapshot ที่ยังไม่ผูกตำแหน่งพิมพ์ด้วย

## การตรวจรับ

- ทดสอบ .xls Robot, .xls Erector และ .xlsx ที่มีอยู่จริง
- ทดสอบ Import แบบ Atomic, แยกเวอร์ชัน, ปฏิเสธไฟล์ซ้ำ/กดพร้อมกัน, Draft Workflow ลงนามครบสามบทบาท และ Excel หลักฐานลายเซ็น
- ตรวจ Backup ที่มี Snapshot ยังไม่ผูกตำแหน่ง, ห้ามยกระดับ Draft เป็น Ready ผ่าน Client, Ready/Layout/Template/Snapshot ที่ล็อกแก้ไม่ได้
- PDF Robot ก่อน/หลังทั้ง 2 หน้า Render ด้วย DPI เดียวกันต่างกัน 0 ช่องสี ดู `docs/unified-import-pdf-qa.json` ภาพใน `docs/qa/unified-import/`
- PDF ตัวอย่างใหม่: `output/pdf/unified-robot-preview.pdf` และ `output/pdf/unified-erector-draft.pdf` ไม่เขียนทับ PDF อ้างอิง
- Browser tools ยังรายงาน disabled จึงไม่อ้างว่าตรวจ Wizard ด้วย Browser จริงแล้ว ต้องตรวจ UX/มือถือและการพิมพ์จริงที่โรงงานเพิ่มเติม
