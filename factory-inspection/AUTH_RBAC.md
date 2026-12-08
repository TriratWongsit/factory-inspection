> อัปเดต 5 พ.ย. 2026: อีเมลใช้ Worker 4 ตามบทบาทที่อนุมัติแล้ว ไม่ต้องตั้ง Route/Recipient หรือ machineIds สำหรับรับอีเมล ดู EMAIL_RECIPIENTS.md ข้อความ Worker 2/Assignment ด้านล่างเป็นประวัติก่อนเปลี่ยนข้อกำหนด Cloud ยังรออัปเดต Apps Script เดิมเป็นรุ่น 4

# Authentication, RBAC และการจัดการผู้ใช้ — 4 พฤศจิกายน 2026

ข้อกำหนดรอบนี้แทนการลงทะเบียนเจ้าหน้าที่อัตโนมัติในรุ่นก่อนหน้า **เฉพาะบัญชีใหม่** บัญชีเดิม UID เอกสาร ลายเซ็น และบทบาทไม่ถูกล้างหรือย้าย

## สถานะที่ทำแล้ว

- รอ Firebase คืนสถานะบัญชีก่อนตรวจลายเซ็น ใช้ Promise กลางให้หลาย Component รอ Popup เดียวกัน ตรวจ `auth_time` อีกครั้งหลัง Reauthentication สำเร็จ ไม่ใช้เวลา Refresh/ออก Token แทนการยืนยันใหม่
- ตรวจ Token `authTime` ก่อนยืนยัน Google ซ้ำ ใช้ผลเดิมอายุต่ำกว่า 7,190 วินาที (2 ชั่วโมง เผื่อส่งข้อมูล 10 วินาที) เผื่อเวลาให้ request ไปถึง Rules ซึ่งยังบังคับไม่ถึง 7,200 วินาที
- การดูหน้า/บันทึก Draft/สลับบทบาทไม่เรียก Reauthentication ส่วนลงนามและแก้ข้อมูลสำคัญเรียก helper เดิมที่ปรับแล้ว
- ถ้ายกเลิก Popup จะหยุดก่อนเขียนข้อมูลและแสดงข้อความ ไม่ล้างค่าฟอร์ม
- หน้าโปรไฟล์เลือกอุปกรณ์ส่วนตัวให้จดจำข้ามการปิดเบราว์เซอร์ได้ ค่าเริ่มต้นเป็นอุปกรณ์ใช้ร่วมกัน เก็บสถานะเฉพาะแท็บแต่ Refresh ได้ ต้อง Logout เมื่อเปลี่ยนคน
- เมนูและ URL ตรวจสิทธิ์จริงจาก `users/{uid}` มี Dashboard/รายการงานตามบทบาท Admin ไม่ได้สิทธิ์ลงนามอัตโนมัติ
- บัญชีใหม่สร้างเฉพาะ profile ของตนเองแบบ `approvalStatus:pending`, `active:false`, `roles:[]`, `admin:false` ต้องใช้อีเมล Google ที่ยืนยันแล้ว
- ผู้ดูแลอนุมัติ/ถอนหลายบทบาท เปิด/ระงับบัญชี แก้ชื่อ อีเมลติดต่อ แผนก และเครื่องจักรที่รับผิดชอบได้
- แผนก/เครื่องจักรใน profile คือการมอบหมายงาน ไม่ใช่การปิดสิทธิ์อ่านรายเครื่อง สิทธิ์ข้อมูลยังใช้บทบาท/เจ้าของเอกสารตาม Rules เดิม
- เปลี่ยนสิทธิ์ต้องใช้ recent Google Auth และ Transaction ของ profile + `userAccessLogs` + `accessControl/admins` ขาดส่วนใด Firestore ปฏิเสธ
- ตัวนับ Active Admin ต้องเหลืออย่างน้อย 1 จัดการการแข่งขันด้วย Transaction ป้องกันการปิดผู้ดูแลคนสุดท้ายจากหน้าเว็บ
- มีหน้า `/settings/audit` อ่าน Audit เอกสารและสิทธิ์ ไม่มีปุ่มแก้ประวัติ
- Profile listener ตรวจการอนุมัติ/ระงับ/เปลี่ยนบทบาทระหว่างใช้งาน และ Rules ตรวจข้อมูลปัจจุบันทุกคำขอ

## ผู้ดูแลโรงงาน

บัญชี `machine.inspection.notify@gmail.com` คงเป็น Admin ไม่เพิ่ม operator/reviewer/acknowledger อัตโนมัติ

1. เปิด [จัดการผู้ใช้](https://machine-inspection-e3ab5.web.app/settings/users) ลงชื่อด้วยบัญชีผู้ดูแล
2. ให้พนักงานลงชื่อ Google ครั้งแรก บัญชีใหม่เห็นหน้ารออนุมัติ
3. กดโหลดผู้ใช้ล่าสุด ค้นหาชื่อ/อีเมล/UID (ค้นจากหน้าที่โหลดแล้ว; กดโหลดถัดไปถ้ามี)
4. กดแก้สิทธิ์ ตั้งสถานะเป็นอนุมัติ เลือกบทบาท และติ๊กเปิดใช้
5. กำหนดแผนก/เครื่องตามความรับผิดชอบ กดบันทึกสิทธิ์และ Audit
6. ตรวจประวัติและให้ผู้ใช้ Refresh/รอ listener อัปเดต ห้ามให้บุคคลเดียวรับรองเอกสารของตนเอง

บัญชีทดสอบที่ผู้ใช้ระบุ: pawaris130@gmail.com = operator, pawaris2020@gmail.com = reviewer, nicky2011abcd@gmail.com = acknowledger ให้ผู้ดูแลกำหนดหลังลงชื่อด้วย UID จริง ผู้ใช้แจ้งว่าจะลงชื่อครั้งแรกและจัดสิทธิ์เอง ยังไม่ถือว่าทดสอบหลายบัญชี Cloud ครบแล้ว

การระงับให้ปิด active โดยเก็บ profile ไว้ ไม่ลบ UID/เอกสาร หากทำผ่าน trusted Admin SDK/Console ต้องปรับตัวนับผู้ดูแลให้ถูกต้องด้วย ช่องทาง Admin SDK ข้าม Rules จึงต้องควบคุมสิทธิ์ IAM

## ตัวนับผู้ดูแลและ Recovery

โปรเจกต์ปัจจุบันเริ่มตัวนับจากผู้ดูแลเดิมแล้ว โดยไม่เปลี่ยน profile เดิม

โปรเจกต์ Recovery/เก่าที่ไม่มีตัวนับให้ใช้บัญชี CLI ของโรงงาน:

```sh
FIREBASE_PROJECT_ID=PROJECT_ID FIREBASE_ACCOUNT=ADMIN_EMAIL node scripts/bootstrap-access-control.mjs
```

สคริปต์สร้างเฉพาะ `accessControl/admins` เมื่อยังไม่มี ตรวจจาก Active Approved Admin จริง ไม่แก้ตัวนับเดิมที่ไม่ตรงโดยเดา ต้องตรวจสาเหตุก่อน มี Admin ที่ใช้งานได้อย่างน้อยหนึ่งคนก่อนรัน

Backup v3 ปัจจุบันรองรับ 25 Collections เพิ่ม users metadata, accessControl, userAccessLogs, notificationDepartments และอ่าน v1/v2/v3 เดิมได้ หาก Backup มีตัวนับ Validator ตรวจให้ตรง Active Approved Admin; ถ้าเป็น Backup รุ่นเก่าไม่มีตัวนับ ให้ Bootstrap หลัง Restore ก่อนเปิดหน้าแก้สิทธิ์

## อีเมล Workflow รุ่นใหม่

ใช้ Provider MailApp/Outbox/Trigger เดิม เพิ่มต่อใน Worker รุ่น 2:

- ผู้รับของเครื่องมีลำดับก่อนผู้รับสำรองของแผนก (`notificationDepartments`)
- Submitted รวม Reviewer และหัวหน้าเมื่อมี X เป็น Event เดียว ไม่ส่ง duplicate submission แยกอีกฉบับ
- Returned ส่งเจ้าของเอกสาร พร้อมเหตุผลจาก Audit
- Reviewed หัวข้อมี “มีเอกสารตรวจเช็คเครื่องจักรรอรับทราบ” และส่งผู้รับทราบหลัง Reviewed เท่านั้น
- Acknowledged / Completed เป็นอีเมลสรุปเลือกเปิดได้ ค่าเริ่มต้นไม่เปิด
- เลือกประเภทเหตุการณ์ได้ ตั้งเวลาค้าง และกรองรายการ Failed/Retry ในประวัติได้
- ตรวจผู้รับก่อนเปิด: เครื่องที่เปิดใช้ต้องมี Reviewer/Acknowledger/Supervisor และมี directory เจ้าหน้าที่อย่างน้อยหนึ่งรายการ ต้องตั้งเจ้าของเอกสารให้ครบก่อนใช้งานจริง
- UI ตรวจความครอบคลุมเครื่องทั้งหมดที่โหลดได้ (สูงสุด 100) Rules ตรวจ proof route/contact และผล Test ฝั่ง Server อีกชั้น Worker ตรวจต้นฉบับและผู้รับก่อนส่งแต่ละ Event
- ต้องมี `runtime.workerVersion >= 2` จึงเปิด Workflow ได้ ป้องกันใช้หน้าใหม่กับ Worker เก่า
- ไม่ใส่ Secret/Private Key หรือ URL public relay ใน Frontend

### ขั้นที่ยังต้องทำใน Apps Script

โค้ดรุ่น 2 พร้อมที่ `apps-script/dist/Code.gs` และ Manifest เดิมที่ `apps-script/dist/appsscript.json` แต่ยังไม่ได้อัปโหลดแทน Worker รุ่น 1 บน Google เนื่องจากเครื่องมือ Browser รายงาน disabled ทั้งที่ผู้ใช้เปิด Browser อยู่ ไม่ได้ขอให้ผู้ใช้เปลี่ยนสิทธิ์ซ้ำ

1. เปิด Apps Script Worker เดิมในบัญชีผู้ส่ง
2. วาง bundle ลง Code.gs และบันทึก Manifest ไม่เปลี่ยน scopes จากรุ่นเดิม
3. รัน notificationTick หนึ่งครั้ง ตรวจ `notificationRuntime/state.workerVersion` เป็น 2 และ lastError ว่าง ไม่ต้องสร้าง Trigger ซ้ำ
4. ตั้ง Reviewer/Acknowledger/Supervisor และ directory เจ้าของเอกสารในหน้า Settings ใช้ปุ่ม “ตรวจความพร้อมผู้รับ”
5. ส่ง Test ตรวจ Inbox และทดสอบ Workflow ด้วยเอกสารทดสอบและสามบัญชีจริงก่อนเปิดส่งจริง

**Workflow Notifications ยังคงปิด** ไม่มีการใส่อีเมลหัวหน้าแทนเอง ไม่มีการส่ง Workflow test ไปยังผู้รับที่ยังไม่ได้กำหนด

## ผลทดสอบ / ข้อจำกัด

- Unit 61 ผ่าน รวมช่วงเวลา Token การยกเลิก Popup บัญชีเปลี่ยน RBAC/URL และ Notification Routing/Idempotency
- Firestore Emulator Integration 32 ผ่าน รวม Pending signup, Atomic admin change/Audit, ปฏิเสธยกระดับสิทธิ์, ระงับบัญชี, ป้องกัน Last Admin, Draft เมื่อ Auth เก่า, ลงนามก่อน/หลังช่วง 2 ชั่วโมง, Workflow/Signature/Backup เดิม และ Admin อ่านครบ 25 Collections ผ่าน Client ได้ ผู้ใช้ทั่วไปอ่าน Admin Counter ไม่ได้
- Lint และ Production Build ผ่าน Deploy Rules/Hosting แล้ว
- การทดสอบ Google Login/Popup จริงบนเว็บรุ่น 2 ชั่วโมงยังรอผู้ใช้ทดสอบเองตามที่แจ้ง Unit จำลอง concurrency/token/cancellation และ Emulator ไม่แทนการตรวจ Browser จริง
- ยังต้องอัปเดต Worker 2 บน Google และตั้งผู้รับจริง ไม่เปลี่ยน Workflow หรือภาพ PDF/Excel เพื่อผ่านการทดสอบ

แหล่งอ้างอิงการใช้ Firebase Auth: [Persistence](https://firebase.google.com/docs/auth/web/auth-state-persistence), [Token authTime](https://firebase.google.com/docs/reference/js/auth.idtokenresult)
