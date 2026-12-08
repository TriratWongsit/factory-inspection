# การป้องกันตรวจซ้ำและการตรวจหลังซ่อม

## ขอบเขตการตรวจปกติ

เครื่องจักร + Form Family + ประเภทรายวัน/รายสัปดาห์ + วันที่ตรวจ มีเอกสารปกติได้หนึ่งรายการ ไม่รวม UID หรือ Template Version ในเงื่อนไข

- Template เดิมใช้ family `routine`; ใช้ frequency เดิม `daily` / `weekly` คนละช่องกัน การเปลี่ยนเวอร์ชันของแบบฟอร์มในกลุ่มเดิมไม่เปิดช่องใหม่
- หากโรงงานเพิ่มแบบการตรวจคนละประเภทจริง ผู้ดูแลกำหนด `templateVersions.formFamily` เป็นรหัสกลุ่มถาวร (a-z, 0-9, ขีดกลาง ไม่เกิน 80 ตัว) ได้ตอนสร้าง Template ห้ามเปลี่ยนเพียงเพื่อหลบการตรวจซ้ำ เทมเพลตที่บันทึกแล้ว immutable
- วันที่เป็นวันที่เลือกอย่างชัดเจน ค่าเริ่มต้นคำนวณ Asia/Bangkok และข้ามวันอัตโนมัติในหน้าเริ่มตรวจหากยังไม่ได้เลือกวันที่เอง ไม่ใช้วันที่ UTC ของอุปกรณ์ เอกสารที่บันทึกแล้วห้ามย้ายวัน/เครื่อง/Template/เจ้าของ

Slot ID: `{machineId}__{formFamily}__{frequency}__{YYYY-MM-DD}`

ID ใหม่ปกติ: `normal__{slotId}`; ID ตรวจซ้ำ: `reinspect__{requestId}` เอกสารเก่าใช้ ID เดิมผ่าน Slot ที่ Migration ผูกไว้ ไม่เปลี่ยน Signature Snapshot/Audit/ลิงก์เอกสารเก่า

## การใช้งาน

1. เปิดเครื่องจักร → เลือกประเภท/เวอร์ชันแบบฟอร์มและวันที่
2. ระบบอ่าน Slot ก่อนแสดงปุ่มเริ่มตรวจ กดเริ่มแล้ว Transaction จึงจอง Slot พร้อม Draft, Sections และ Audit
3. Draft หรือ Returned ของตน → “ตรวจต่อ” ที่เอกสารเดิม Refresh หน้าเริ่มตรวจก็พบรายการเดิม
4. เอกสารของคนอื่น → แสดงว่ามีรายการแล้วพร้อมสถานะ ชื่อผู้ตรวจและลิงก์เอกสารแสดงเฉพาะบัญชีที่อ่านเอกสารได้ เจ้าหน้าที่คนอื่นเห็นข้อมูลจำกัดตามสิทธิ์
5. Submitted / Reviewed / Acknowledged / Completed จองช่องเดิมตลอด ไม่มีการลบหรือปลดช่องเพื่อสร้างรายการปกติใหม่
6. ถ้าเครือข่ายหรือธุรกรรมผิดพลาด หน้าเว็บไม่แสดงว่าสำเร็จ ให้ตรวจสถานะอีกครั้ง กรณีส่งถึง Server แล้วผลตอบกลับหาย Slot เดิมยังป้องกันการสร้างซ้ำได้

Slot ที่อ่านร่วมกันมีเฉพาะรหัสเครื่อง ประเภท วันที่ ID เอกสาร สถานะ revision และเวลา ไม่มีชื่อเจ้าของ ผลตรวจ หรือลายเซ็น การเปลี่ยนสถานะเอกสารปกติและสรุป Slot อยู่ในธุรกรรมเดียวกัน

## ตรวจซ้ำหลังซ่อม / Draft ค้าง

- เจ้าหน้าที่ส่งคำขอจากรายการที่มี Slot อยู่แล้ว พร้อมเหตุผลและวันที่ตรวจซ้ำจริง (ค่าเริ่มต้นวันนี้ตามเวลาไทย) แยกจากวันที่เอกสารต้นฉบับ ระบุผู้ขอตาม UID จริง
- Reviewer หรือ Admin คนอื่นอนุมัติ/ไม่อนุมัติพร้อมเหตุผล ใช้ recent Google Authentication เดิม ห้ามอนุมัติคำขอตนเอง แม้ถือหลายบทบาท
- เฉพาะผู้ขอใช้คำอนุมัติได้ สร้างเอกสารตรวจซ้ำใหม่พร้อมเปลี่ยน Approved → Consumed ใน Transaction เดียว คำอนุมัติหนึ่งใบใช้ได้ครั้งเดียว
- บันทึกเหตุการณ์ Pending / Approved หรือ Rejected / Consumed ใน reinspectionAuditLogs แยกจาก Audit ของผลตรวจ ลบหรือแก้ย้อนหลังไม่ได้
- หาก Draft ของผู้อื่นค้าง เจ้าหน้าที่ที่จะตรวจแทนส่งเหตุผล แล้วผู้มีสิทธิ์พิจารณาที่หน้า `/reinspections` ไม่โอนชื่อเจ้าของ ไม่เขียนทับผลหรือลายเซ็นของคนเดิม
- เอกสารตรวจซ้ำใช้ Workflow ลงนามและอีเมลเดิมตามสถานะจริง แสดงว่าเป็นตรวจซ้ำในหน้าเอกสาร
- รายงานรายเดือนรวมเฉพาะรายการปกติเป็นค่าเริ่มต้น เลือกเอกสารตรวจซ้ำเป็นรายฉบับได้ ตัว Export ปฏิเสธการวางสองเอกสารลงช่องวันที่เดียวกัน ไม่เลือกทับลายเซ็นโดยอัตโนมัติ

## Collections และ Rules

เพิ่ม inspectionSlots, inspectionControl, reinspectionRequests, reinspectionAuditLogs รวม Backup ปัจจุบัน 29 Collections (ยังอ่าน v1/v2/v3 เก่าได้)

- create inspection ปกติต้องมี Slot ที่ตรง Template/Family/Frequency/Date, ID แบบ deterministic, revision 0 และ Audit/Sections ครบใน Transaction เดียว
- Slot immutable ด้าน identity/pointer เปลี่ยนได้เฉพาะ status/revision/time พร้อมเอกสารจริง ปลอม Slot หรือสร้างเอกสารโดยไม่จองไม่ได้
- ตรวจซ้ำต้องมี approval ของอีกบัญชีและต้อง consume พร้อมเอกสารใหม่ ไม่รับ UI role เป็นแหล่งสิทธิ์
- Client ทุกบัญชีรวม Admin เขียน migration control หรือลบ Slot/เอกสาร/ประวัติไม่ได้
- inspectionControl/uniqueness.state=ready จึงเขียนผลตรวจได้ ระหว่าง Migration ข้อมูลเดิมยังอ่านได้แต่พักการเขียนชั่วคราว
- ใช้ [Firestore Transactions](https://firebase.google.com/docs/firestore/manage-data/transactions) และ Rules บังคับความสัมพันธ์ getAfter ไม่อาศัย query ของ UI เป็นหลักประกัน

## Migration ก่อนเปิดใช้จริง

ใช้บัญชี CLI โรงงานที่ได้รับสิทธิ์เดิม ไม่ใช้ private key ในเว็บ ไม่เปลี่ยน IAM/Billing

1. `FIREBASE_PROJECT_ID=YOUR_PROJECT FIREBASE_ACCOUNT=YOUR_ACCOUNT node scripts/migrate-inspection-slots.mjs` อ่านอย่างเดียว รายงานใน docs/inspection-slots-migration-dry-run.json
2. ตรวจ missing templates / identity errors / conflicts ก่อนทำต่อ ไม่ลบหรือรวมเอกสารอัตโนมัติ
3. Deploy Rules ใหม่ก่อน เพื่อปิดการสร้างด้วย ID แบบ UID+Version เก่า การเขียนพักไว้จน Control พร้อม
4. รันคำสั่งเดิมเพิ่ม `--apply --rules-enforced` Script จอง migration guard ด้วย CAS, พักการเขียน, อ่านข้อมูลใหม่ แล้วสร้าง Slot แบบ create-only
5. กลุ่มที่มีหลายเอกสาร → Slot status Conflict, inspectionId ว่าง พร้อมรายงาน IDs/สถานะในไฟล์ ไม่เลือกฉบับใดแทนคนอื่น จองช่องไว้เพื่อห้ามรายการปกติใหม่ เอกสารเก่ายังอ่านได้ รอพิจารณาเป็นรายกรณี
6. ตรวจ updateTime ของเอกสารต้นฉบับทุกฉบับก่อนปล่อย guard ready ไม่มีการเขียน inspection/signature/audit เดิม
7. Deploy หน้าเว็บแล้วให้ผู้ใช้ Refresh Client รุ่นเก่าไม่สามารถสร้าง ID เก่าหรืออัปเดตโดยไม่อัปเดต Slot พร้อมกันได้

Script มี run ID และ lease ต่ออายุพร้อมการสร้าง Slot หากค้างหรือทำได้บางส่วนจะยังไม่ปล่อย ready รันกู้ต่อด้วย `--resume` หลัง lease 10 นาทีหมดอายุ และตรวจว่า process เดิมหยุดแล้ว Slot เดิมต้องตรงทุก field ก่อนข้าม ไม่ overwrite รายการที่ไม่ตรง ต้องแก้สาเหตุจากรายงานก่อนเริ่มใช้งาน ห้ามแก้ Control เป็น ready เองเพื่อข้ามปัญหา

Restore ตั้ง Control เป็น needs-migration ต้องตรวจ/ผูก Slot ใหม่ก่อนเปิดเขียน และคงมาตรการหยุดคิวอีเมลเดิม Backup เก่าไม่มี Collections ใหม่ก็อ่านได้ การ Validate ตรวจ Slot/คำอนุมัติ/เอกสารตรวจซ้ำ/Audit ว่าผูกกันครบ

## การตรวจรับ

ทดสอบอัตโนมัติสอง Firebase Client พร้อมกัน ทั้งเจ้าหน้าที่เดียวกันและต่างบัญชี, กลับมาแก้ Draft/Returned, Completed, เปลี่ยนเวอร์ชัน, daily/weekly, เที่ยงคืนไทย, การอนุมัติตรวจซ้ำ/ห้ามอนุมัติเอง/ใช้ซ้ำไม่ได้, ID เดิม, ปลอม Slot/Family/ข้าม approval และธุรกรรมถูก Server ปฏิเสธ

การทดสอบ Client จำลองไม่แทนมือถือ/คอมพิวเตอร์จริง ยังต้องตรวจ UI, ตัดเครือข่ายจริงระหว่างบันทึก และทดสอบ Google Login/อีเมลจริงเพิ่มเติม บันทึกผลล่าสุดใน IMPLEMENTATION_STATUS.md ระบบอีเมลบน Google ยังคงข้อจำกัด Worker ตามงานรอบก่อน ไม่ถือว่าการเพิ่ม Slot เป็นการอัปเดต Apps Script
