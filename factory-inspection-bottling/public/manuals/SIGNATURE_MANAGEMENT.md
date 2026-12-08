# ระบบลายเซ็นและแผนตรวจรับ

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

ระบบอ่านตำแหน่งจากชีตของแบบฟอร์มแต่ละเครื่องในไฟล์ปี 2570 ผู้ดูแลดูแถวและกรอบที่ตรวจพบจากหน้า **ตำแหน่งลายเซ็น** แล้วเทียบกับต้นฉบับได้ ตำแหน่งลายเซ็นที่บันทึกแล้วผูกกับเวอร์ชันแบบฟอร์มนั้น

## Export / Print Preview

ช่องรายวันใช้ภาพ Snapshot ของวันที่และบทบาทที่ลงนามแล้ว ผู้รับทราบลงในช่องสรุปผู้รับทราบตามตำแหน่งของต้นฉบับ Excel ฝังภาพบนชีตแบบฟอร์ม ส่วน PDF ที่แสดงใน Preview เป็นไฟล์เดียวกับที่ดาวน์โหลด

## การยืนยันตัวตนและขอบเขตความเชื่อถือ

ตรวจ `authTime` ก่อนบันทึกหลักและก่อนเปลี่ยน Workflow ถ้าอายุต่ำกว่า 7,190 วินาที (2 ชั่วโมง เผื่อส่งข้อมูล 10 วินาที)ใช้ผลเดิม ถ้าเก่ากว่านั้นจึงใช้ [Google reauthenticateWithPopup](https://firebase.google.com/docs/reference/js/auth#reauthenticatewithpopup) Firestore Rules ตรวจ provider Google, UID, allowlist, role และ `auth_time` น้อยกว่า 2 ชั่วโมง บังคับภาพ Snapshot เท่ากับเวอร์ชันหลักของ UID/role นั้น, เวลา Server, Audit และ revision แบบ atomic ไม่มี PIN เก็บใน Frontend หรือ Plaintext ในฐานข้อมูล

นี่เป็นหลักฐานว่าบัญชี Firebase ที่มีสิทธิ์ยืนยันคำขอ ไม่ใช่การตรวจลายมือ/ชีวมิติหรือ PKI digital signature และไม่ได้ป้องกันกรณีเจ้าของแบ่งปันบัญชี/อุปกรณ์ที่ปลดล็อก หรือ Admin SDK/IAM ที่ข้าม Rules ได้ โรงงานต้องควบคุมบัญชี Google รายบุคคล นโยบายอุปกรณ์และ IAM/Backup ห้ามใช้บัญชีร่วม หากต้องการ PIN ให้เพิ่ม trusted backend ที่ตรวจ salted slow hash, rate limit และ session binding ก่อนใช้งาน ไม่เพิ่ม PIN ที่เปรียบเทียบใน Browser

ดูการตั้งค่าบัญชีและสิทธิ์ใน [คู่มือบัญชีผู้ใช้](AUTH_RBAC.md)

