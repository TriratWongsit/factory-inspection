# ระบบลายเซ็นและแผนตรวจรับ

**อัปเดต PDF:** ใช้ F14/Legal แนวนอนตามข้อกำหนดล่าสุด แบบฟอร์มหลักสองหน้า Angsana New ขนาดหลัง Export ตาม PDFอ้างอิง≈9.594/8.275pt ไม่scaleซ้ำ Mapping1008×612pt เป็น reference space เดิม Export/Mapping Preview วางภาพตามแถวบทบาทและคอลัมน์วันที่ในกริดที่วัดจาก PDFอ้างอิง ช่องสรุปวัดจากขีดชื่อจริง ภาพ Snapshot/พิกัด Excel ไม่เปลี่ยน รายละเอียดประวัติยังแนบเพิ่มได้ ดู [PDF_TYPOGRAPHY.md](PDF_TYPOGRAPHY.md) ข้อมูลการแปลง Legal ด้านล่างเป็นการวิเคราะห์รุ่นก่อน

ส่วนเพิ่มของ FactoryCheck เดิม วันที่ 3 พฤศจิกายน 2026 ใช้ Firebase Auth และ Firestore เดิม ไม่ใช้ Firebase Storage, Cloud Functions หรือเปิด Billing

## การใช้งาน

1. เปิด **ลายเซ็นของฉัน** จากเมนูหรือการ์ดในหน้าตั้งค่า เลือกบทบาทที่บัญชีมีสิทธิ์ ผู้มีหลายบทบาทเก็บลายเซ็นหลักแยกบทบาทได้
2. วาดด้วยเมาส์/ปากกา/นิ้วบน Canvas ที่ใช้ Pointer Events และ `touch-action: none` ล้างหรือย้อนเส้นได้ จากนั้นกดดูตัวอย่าง หรืออัปโหลด PNG/JPG/WebP ไม่เกิน 5 MB และเลือกตัดพื้นหลังขาว
3. ระบบตัดพื้นที่ว่าง รักษาสัดส่วน และลดขนาดเป็น PNG โปร่งใส สูงสุด 900×300 พิกเซล / 24 KiB ก่อนแสดงตัวอย่างและบันทึก ห้ามใช้ภาพว่าง หากภาพยังเกินขนาดจะไม่บันทึก
4. กด **ยืนยันตัวตนและบันทึกลายเซ็นหลัก** ตรวจ recent Google authentication และขอ Popup เฉพาะเมื่อผลเดิมเก่า รอ Firestore ยืนยัน จึงถือว่าบันทึกสำเร็จ การออกจากหน้าหรือ Refresh ก่อนบันทึกทำให้ลายเส้นที่ยังไม่บันทึกหาย
5. เมื่อส่งตรวจ / รับรอง / รับทราบ ระบบตรวจอายุการยืนยัน Google ก่อนขอ Popup ใหม่ อ่านลายเซ็นหลักของ UID และบทบาทนั้น แล้วเขียนภาพ Snapshot, สถานะ และ Audit ใน Transaction เดียว หากไม่มีลายเซ็นหลักจะหยุดขั้นตอน หากแบบฟอร์มมี Print Setup Required จะเก็บ Snapshot จริงโดย mappingId ว่างและไม่ใส่ภาพลงแบบพิมพ์จนกว่าจะใช้เวอร์ชันที่มีรูปแบบตรวจแล้ว ดู UNIFIED_IMPORT.md

การเลือกบทบาทเป็นเพียงการเลือกพื้นที่ทำงาน ไม่ให้อำนาจลงนาม ต้องมี Firebase Auth UID ที่ active และอยู่ใน `users.roles` ผู้ตรวจสอบต้องต่างจากเจ้าของเอกสาร ผู้รับทราบต้องต่างจากทั้งเจ้าของและผู้ตรวจสอบ

## ข้อมูลและข้อจำกัด

| Collection | Document ID / เนื้อหา |
|---|---|
| signatureDefaults | `uid__role`: userId, role, displayName, signatureVersion, versionId, createdAt, updatedAt |
| signatureVersions | `uid__role__version`: metadata ด้านบน, PNG data URL, width, height; สร้างแล้วแก้/ลบไม่ได้จาก Client |
| signatureMappings | templateVersionId: sourceHash, sheetName, พิกัด PDF และแถว/คอลัมน์ Excel, createdAt; immutable |
| inspectionSignatures | `inspectionId_revision_role`: inspectionId, UID/role/name, signatureVersion/versionId, PNG/width/height, mappingId, revision, signedAt; immutable |

`inspections.signatureRefs` ชี้ Snapshot ของสามบทบาท และ `signatureMappingId` ชี้ Mapping ของ Template Version นั้น Audit เก็บ signatureId, signatureRole, signatureVersion พร้อม actorUid/actorName, inspectionId และเวลาจาก Server

ภาพใช้ Base64 PNG ขนาดข้อความไม่เกิน 32,790 ตัวอักษร แยกจากเอกสาร Inspection เพื่อไม่สะสมภาพในเอกสารเดียว Firestore จำกัดเอกสารละ 1 MiB ตาม [Firebase quotas](https://firebase.google.com/docs/firestore/quotas) ปิด Single-field index ของ `signatureImage` ทั้งสอง Collection ผ่าน `firestore.indexes.json` ต้อง Deploy Indexes ด้วย

กรณีภาพเต็มขนาดทั้งสามบทบาท Snapshot จะใช้ข้อมูลภาพประมาณ 96 KiB ต่อใบ ยังไม่รวม metadata/ดัชนี/เวอร์ชันหลัก การลงนามใหม่หลังส่งกลับเพิ่ม Snapshot และ Audit อีก จึงต้องติดตาม Free quota และกำหนด retention กับโรงงาน ไม่รับประกันว่าฟรีโดยไม่จำกัดจำนวนเอกสาร

ลายเซ็นหลัก/เวอร์ชันอ่านได้เฉพาะเจ้าของและ Admin ที่มีหน้าที่สำรองข้อมูล ผู้อ่านเอกสารเห็นเฉพาะ Snapshot ตามสิทธิ์ของเอกสาร การเปลี่ยนลายเซ็นหลักสร้างเวอร์ชันใหม่ ไม่แก้ภาพ/ชื่อ/เวลาในเอกสารเก่า

## Workflow และเอกสารเดิม

| สถานะที่สำเร็จ | การลงนาม |
|---|---|
| Submitted | Snapshot เจ้าหน้าที่ ตาม `inspection.date` ของวันที่ตรวจจริง |
| Reviewed | เพิ่ม Snapshot ผู้ตรวจสอบ คงเจ้าหน้าที่เดิม |
| Acknowledged | เพิ่ม Snapshot ผู้รับทราบ คงสองขั้นก่อนหน้า |
| Completed | ปิดงาน ไม่สร้างหรือเปลี่ยนลายเซ็น |
| Returned | ล้างเฉพาะ active refs; Snapshot เก่ายังคงอยู่พร้อม Audit ส่งใหม่ใช้ revision และลายเซ็นหลักล่าสุด |

วันที่ตรวจอาจเป็นวันที่ย้อนหลังได้ตามรูปแบบเดิม เวลา `signedAt` เป็นเวลายืนยันจริงจาก Server ทั้งสองค่าแสดงแยกกัน ไม่มีการลงวันที่เซ็นย้อนหลังตามวันที่ตรวจ

เอกสาร/Backup รุ่นเก่าที่ไม่มีภาพยังอ่านและ Export ได้ โดยช่องภาพว่าง ไม่สร้างภาพย้อนหลังจากลายเซ็นหลักปัจจุบัน การอนุมัติขั้นถัดไปใช้ Snapshot ใหม่ของขั้นนั้น ข้อมูลเดิมไม่มีภาพพิสูจน์ลายมือ ต้องอาศัย Audit เดิมตามข้อจำกัดของรุ่นเดิม

## Mapping จาก Excel จริง

ใช้ `../MA-02/MA-07 Robot ป้อนกล่อง.xls` ผู้ใช้ยืนยันให้ใช้ฉบับไม่มี `(1)` ตรวจ SHA-256, ทั้ง 4 Sheets (ซ่อน 3), Merge, แถว/คอลัมน์, BIFF SETUP และ Print Area แล้ว ดู [หลักฐาน](docs/signature-mapping-analysis.json) และ [การวิเคราะห์การพิมพ์](docs/EXCEL_ANALYSIS.md)

| ตำแหน่ง | ความหมายที่ตรวจจากต้นฉบับ |
|---|---|
| D20/D21/D22 | เจ้าหน้าที่ / ผู้ตรวจสอบ / ผู้รับทราบ ส่วนแรก |
| D41/D42/D43 | สามบทบาทเดียวกัน ส่วนที่สอง |
| G:AK ในหกแถวข้างต้น | ช่องรายวัน 1–31 ไม่ Merge |
| แถว 22 | ผู้รับทราบส่วนแรก |
| แถว 23 | หัวส่วนรายการความผิดปกติ ไม่ใช่ช่องเซ็นรายวัน |
| แถว 33 | หัวเลขวันส่วนที่สอง ไม่ใช่ช่องเซ็น |

แผนพิกัดเก็บใน `src/data/signature-mapping-reference.json` สร้างซ้ำด้วย `node scripts/analyze-signature-mapping.mjs` มีการตรวจ Source hash/ข้อความบทบาท/62 หัววัน/ช่องรายวันไม่ Merge ก่อนสร้าง ใช้พิกัด PDF ที่วัดจาก `docs/print-bbox.html` และแถว Excel จาก Workbook จริง

Admin เปิด Template → **ตำแหน่งลายเซ็น / Mapping** แก้ JSON, ดูกรอบบน PDF ทั้งสองหน้า แล้วรับรองก่อนบันทึก Mapping ใหม่ เมื่อบันทึกแล้วแก้ไม่ได้ การเปลี่ยนตำแหน่งต้องสร้าง Template Version ใหม่ เพื่อไม่เปลี่ยนเอกสารเก่า Template Robot ที่นำเข้าใหม่/Seed จะมี Mapping อ้างอิงที่ตรวจแล้ว หากเป็นฐานเดิมที่ไม่มี Mapping ให้ใช้หน้านี้สร้าง หรือรัน Seed ด้วยผู้ดูแลตามคู่มือ (เพิ่มเฉพาะ Mapping ที่ขาด ไม่เขียนทับผลตรวจ)

Mapping แยกต่อ Template และปรับแถว/คอลัมน์วันกับกรอบ PDF ได้ แต่ Print profile ที่ตรวจภาพแล้วรุ่นนี้มีเฉพาะ Robot เดิม อีก 17 เครื่องต้องวิเคราะห์ Workbook/สร้างพื้นหลัง PDF และพัฒนา profile ของเครื่องนั้นก่อนใช้พิมพ์จริง การมี Mapping JSON อย่างเดียวไม่ทำให้แบบอื่นรองรับรูปแบบพิมพ์ครบโดยอัตโนมัติ

## Export / Print Preview

อ่าน Inspection จาก Firestore → อ่าน Mapping และ Snapshot ตาม refs → ตรวจบทบาท/UID/เวลา/version/source → วางภาพเมื่อขั้นตอนสำเร็จเท่านั้น หากมี ref แต่ Snapshot หายหรือไม่ตรงจะหยุด Export ไม่แทนด้วยลายเซ็นหลักปัจจุบัน

ภาพรายวันวางเฉพาะคอลัมน์วันที่มีเอกสารยืนยันแล้ว ทั้งสองส่วน รักษาสัดส่วนและ padding ไม่ขยายเซลล์ ไม่มีการวางภาพของวันขาดตรวจหรือขั้นตอนที่รออนุมัติ PDF และ Preview ใช้ไบต์ PDF ชุดเดียวกัน Excel ฝัง PNG เป็น Drawing จริง มีชีตลายเซ็นเอกสารเพิ่มเพื่ออ่านภาพใหญ่/ชื่อ/เวอร์ชัน/เวลา/รหัส Snapshot

ช่องสรุปข้างชื่อบทบาทใน D วางภาพเฉพาะเมื่อเอกสารทุกใบที่เลือกผ่านขั้นตอนนั้นและใช้ versionId เดียวกัน หากมีหลายคน/หลายเวอร์ชันหรือบางใบยังรอ จะปล่อยช่องสรุปว่างเพื่อไม่เหมารวมว่าคนหนึ่งรับรองทั้งเดือน ภาพรายวันและภาคผนวกยังแสดงตามแต่ละใบ

ต้นฉบับแปลงตรงด้วย LibreOffice เป็น 4 หน้า จึงใช้สำเนา Print Area `A1:AK52`, แบ่งหลังแถว 27 เป็น Legal แนวนอน 2 หน้า แบบฟอร์มไม่เปลี่ยนค่า/รายการ/merge นอกจากเติมผลและช่องเดือน ชีตข้อมูลและภาคผนวกเพิ่มหน้าต่างหาก ไม่อ้างว่าการจัดหน้าตรง Microsoft Excel 100% ต้องตรวจฟอนต์และพิมพ์จริงที่โรงงาน

## การยืนยันตัวตนและขอบเขตความเชื่อถือ

ตรวจ `authTime` ก่อนบันทึกหลักและก่อนเปลี่ยน Workflow ถ้าอายุต่ำกว่า 7,190 วินาที (2 ชั่วโมง เผื่อส่งข้อมูล 10 วินาที)ใช้ผลเดิม ถ้าเก่ากว่านั้นจึงใช้ [Google reauthenticateWithPopup](https://firebase.google.com/docs/reference/js/auth#reauthenticatewithpopup) Firestore Rules ตรวจ provider Google, UID, allowlist, role และ `auth_time` น้อยกว่า 2 ชั่วโมง บังคับภาพ Snapshot เท่ากับเวอร์ชันหลักของ UID/role นั้น, เวลา Server, Audit และ revision แบบ atomic ไม่มี PIN เก็บใน Frontend หรือ Plaintext ในฐานข้อมูล

นี่เป็นหลักฐานว่าบัญชี Firebase ที่มีสิทธิ์ยืนยันคำขอ ไม่ใช่การตรวจลายมือ/ชีวมิติหรือ PKI digital signature และไม่ได้ป้องกันกรณีเจ้าของแบ่งปันบัญชี/อุปกรณ์ที่ปลดล็อก หรือ Admin SDK/IAM ที่ข้าม Rules ได้ โรงงานต้องควบคุมบัญชี Google รายบุคคล นโยบายอุปกรณ์และ IAM/Backup ห้ามใช้บัญชีร่วม หากต้องการ PIN ให้เพิ่ม trusted backend ที่ตรวจ salted slow hash, rate limit และ session binding ก่อนใช้งาน ไม่เพิ่ม PIN ที่เปรียบเทียบใน Browser

เชื่อม Cloud ของโรงงานและทดสอบ Admin/ปุ่มอีเมลจริงแล้ว แต่ UX หลายบัญชีและ Reauthentication รุ่นล่าสุดยังต้องตรวจบน Browser จริง ห้ามถือว่าผ่าน Production authentication ครบจนตรวจรับด้วยบัญชีโรงงาน 3 บัญชี ดูสถานะ AUTH_RBAC.md

## แผนพัฒนาและผลตรวจ

- [x] ตรวจต้นฉบับ/ตำแหน่ง และสร้าง Mapping จาก Source hash
- [x] Canvas, upload, compression, preview, default/version persistence ผ่าน service
- [x] Workflow snapshots, server rules, audit และป้องกันภาพต่างเจ้าของ
- [x] Export PDF/Excel, วันว่าง, future-stage gating และเอกสารเก่า
- [x] Backup v2 จำนวน 11 Collections, Restore ภาพที่ลงนามแล้ว; อ่าน Backup v1 ได้โดยสี่ Collection ใหม่ว่าง
- [x] Unit 27 และ Emulator integration 20 ผ่าน รวมเปลี่ยนลายเซ็นไม่เปลี่ยนเอกสารเก่า, อ่านใหม่, signed backup roundtrip, 32 ข้อครบ Workflow, ปฏิเสธ Atomic approval ที่สลับภาพคนอื่น
- [x] Browser: วาด Pointer ด้วยเมาส์/Preview/ล้าง และเลือกอัปโหลด PNG/JPG/WebP จริง; ปุ่มบันทึกถูกล็อกเมื่อไม่มี Auth/Config
- [x] ตรวจภาพ PDF ทั้งสองหน้า, Excel ผ่าน LibreOffice และภาคผนวกลายเซ็น ข้อมูล QA เป็นลายเส้นสังเคราะห์ ไม่มีลายเซ็นบุคคลจริง
- [ ] ใช้นิ้ว/ปากกาทดสอบบนโทรศัพท์และแท็บเล็ตจริง, Safari/Chrome, หมุนหน้าจอ, แตะหลายนิ้ว และไฟล์รูปจากกล้องจริง
- [ ] Google auth/reauthentication, Refresh ข้ามอุปกรณ์, Cloud deny tests และ network failure บน Firebase dev project ของโรงงาน
- [ ] ให้เจ้าของเอกสารตรวจ Print Preview, PDF, Microsoft Excel และพิมพ์จริงหลายวัน/หลายเวอร์ชัน/หลายคนก่อนนำไปใช้ทางการ

ดูสถานะรวมและงานตรวจรับเดิมใน [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md)
