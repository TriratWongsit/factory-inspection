# Email Notification — Google Apps Script + Gmail

## รุ่นปัจจุบัน

Source Worker 4 ใช้ผู้รับอัตโนมัติจาก Firestore Role และอีเมล Google ที่ตรวจผ่าน Firebase Auth ตาม UID ดู [EMAIL_RECIPIENTS.md](EMAIL_RECIPIENTS.md) แทนการตั้ง Route/Directory/Machine Assignment เดิม

React ไม่ส่งอีเมลเอง ไม่มี public sending Web App และไม่เก็บ Service Account private key/secret ใน Frontend Workflow ลงนาม/แก้สถานะพร้อม Audit แบบธุรกรรมเดิม Worker อ่าน Audit ที่บันทึกแล้วเท่านั้น ไม่เพิ่มการเรียก Gmail จากปุ่ม Submit/Reviewed/Returned

Pipeline: committed Audit → Event ID จาก auditId/revision/eventType → notificationOutbox → ตรวจผู้รับ/Quota → MailApp → notificationLogs และ Sent/Failed/Retry Provider แยกใน GmailProvider.gs เพื่อเปลี่ยนเป็นอีเมลบริษัทโดยไม่แก้ Workflow หลัก

## อัปเดต Apps Script เดิมเป็น Worker 4

1. ในโปรเจกต์เดิมรัน `npm run apps-script:build` ได้ `apps-script/dist/Code.gs` และ `apps-script/dist/appsscript.json` ไม่สร้าง Apps Script หรือ Trigger ใหม่
2. เปิด Apps Script เดิมด้วยบัญชี Gmail ผู้ส่ง แทนโค้ดเดิมด้วย Code.gs รวมไฟล์เพียงชุดเดียว ไม่เก็บชื่อฟังก์ชันซ้ำจากรุ่นเก่า เปลี่ยน manifest ด้วยไฟล์ appsscript.json ที่ให้ไว้
3. Script Properties: PROJECT_ID เป็น Firebase project ของโรงงาน และ EXPECTED_SENDER เป็น Gmail ผู้ส่ง (สำหรับ Bootstrap ใหม่ให้ตั้ง TEST_RECIPIENT เป็นผู้รับทดสอบด้วย) ห้ามใส่ private key ใน React/Firestore
4. Manifest มี script.send_mail, userinfo.email, script.external_request, datastore, script.scriptapp และ identitytoolkit รัน notificationTick ด้วยตนเองหนึ่งครั้งเพื่ออนุญาต scope ใหม่ด้วยบัญชีผู้ส่ง
5. Worker ใช้ ScriptApp.getOAuthToken สำหรับ Firestore REST และ Auth accounts:lookup เท่านั้น บัญชีต้องมี IAM อ่าน/เขียน Firestore และสิทธิ์ firebaseauth.users.get ของโปรเจกต์เดิม หาก 403 ให้เจ้าของตรวจ IAM/OAuth/API ไม่เปิด public relay หรือ Rules เป็นสาธารณะ
6. ตรวจ Executions สำเร็จ และ notificationRuntime/state: workerVersion=4, authLookupReady=true, verifiedSender/verifiedTestRecipient ตรงค่าตั้ง และ lastSuccessfulTestAt มีค่า หากเปลี่ยนผู้ส่งหรือผู้รับทดสอบ ให้ส่ง Test ใหม่จาก Settings
7. ใช้ Trigger notificationTick ทุก 5 นาทีที่มีอยู่ต่อ ไม่ติดตั้งซ้ำ การรับรอง scope ใหม่ต้องทำด้วยตนเอง เพราะ Scheduled Trigger แสดง consent dialog ไม่ได้
8. กำหนดบทบาทผู้ใช้ในเว็บครั้งเดียว ไม่ต้องกำหนดผู้รับอีเมลหรือ machineIds แล้วทดสอบ X/ปกติ/Reviewed/Returned พร้อมตรวจ Inbox จริงก่อนรับรองว่า live ใช้งานครบ

**ไม่ต้องรัน initializeNotifications ซ้ำในการอัปเดต** เพราะข้อมูลคิว/ผล Test/Logs เดิมต้องคงไว้ สำหรับติดตั้งใหม่เท่านั้น ให้ตั้ง Properties → sendInitialTest → ผู้รับยืนยันได้รับ → initializeNotifications → sendQueuedTest → installNotificationTrigger ฟังก์ชันติดตั้ง Trigger ตรวจชื่อป้องกันการสร้างซ้ำ

## การเริ่มอัตโนมัติและปิดฉุกเฉิน

Worker 4 ไม่ใช้ workflowEnabled เดิมเป็นสวิตช์ การตั้งค่านี้คง false เพื่อไม่ให้ Worker รุ่นเก่าส่งตาม Route ที่เลิกใช้ รุ่นใหม่คำนวณความพร้อมจากผล Test ของผู้ส่งและสิทธิ์ Auth โดยตรง ตรวจผู้รับของเหตุการณ์จริงก่อนส่ง หากไม่มีผู้รับจะ Failed และแจ้ง Admin ใน Settings ไม่ถือว่าส่งสำเร็จ

Advanced Settings มี emergencyStop สำหรับ Admin ที่ยืนยันตัวตน ไม่กระทบเอกสารหรือลายเซ็น ระหว่างหยุด Worker ยังเก็บ Audit ใหม่ลง Outbox และเดิน Cursor เมื่อปล่อยหยุดจะประมวลผลคิวต่อ รอบแรกอ้าง heartbeat ล่าสุดถ้ามี เพื่อไม่ตกหล่นช่วงอัปเดต และไม่ย้อนสร้างอีเมลจากประวัติเก่าทั้งฐาน

## สถานะและประวัติ

- Pending: รอถึง availableAt; Retry: ขัดข้องก่อนส่ง/Quota ไม่พอ Backoff 5/10/20/40 นาที สูงสุด 5 attempt
- Sent: MailApp ยอมรับและบันทึกผลสำเร็จ ไม่ใช่หลักฐานว่า Inbox รับแล้ว
- Failed: ผู้รับไม่ครบ/ไม่มีสิทธิ์/คำขอผิด/ลองครบแล้ว หรือคิวเดิมที่นโยบายใหม่ไม่ส่ง
- Sending lease 10 นาที; Unknown/uncertain: อาจส่งแล้วแต่ผลไม่ชัดเจน ไม่ Auto Retry

Event ID, Script Lock และ Firestore CAS ป้องกันซ้ำในรอบปกติ MailApp ไม่มี transaction ร่วม Firestore จึงไม่รับรอง exactly-once เมื่อขัดข้องหลังส่ง ผู้ดูแลต้องค้น Gmail Sent ด้วย Event ID แล้วรับทราบความเสี่ยงก่อน Retry ระบบเก็บผู้อนุมัติ/เวลาไว้ และตรวจบัญชีผู้รับใหม่ทุกครั้ง

ไม่มี valid recipient → Failed/NO_VALID_RECIPIENT + notificationLogs + runtime.adminAlert พร้อม Event ID แสดงเตือนผู้ดูแลใน Settings แก้บัญชีแล้วกด Retry ได้ ไม่ส่งหาบัญชีอื่นแทน ไม่ถือ Sent และไม่สร้างอีเมล Admin แบบวนซ้ำเมื่อผู้รับไม่พร้อม

หน้า Settings แสดง 50 คิวและ 50 Logs ล่าสุด ไม่ลบประวัติเก่า Source ไม่แก้ไฟล์ PDF/Excel, Signature Snapshot, Audit Log หรือเงื่อนไขสถานะเอกสาร

## Trigger, Spark และโควตา

- รอบปกติ 0–5 นาที อาจช้าจาก Google/คิว/โควตา แต่ละรอบอ่าน Audit ไม่เกิน 5 รายการ ประมวลผลคิวไม่เกิน 4 และกู้ Sending หมดอายุไม่เกิน 2
- Store มีงบ 100 document read / 45 write attempt ต่อรอบ รวมการแบ่งหน้าผู้ใช้ ไม่รวมการใช้ UI/Workflow อื่น ดู Firebase Usage ของทั้งระบบ
- [Google ระบุ 50 ผู้รับต่อข้อความและโควตารายวันตามบัญชี](https://developers.google.com/apps-script/guides/services/quotas) Worker ตรวจ remainingQuota ก่อนส่ง เกินเพดานผู้รับจะไม่ส่งเพียงบางส่วน
- ห้ามเปิด Billing/Blaze เพื่องานนี้ ไม่มี Firebase Storage/Cloud Functions เพิ่ม

## Backup และ Restore

Backup v3 เก็บคิว/Logs/Routes เก่า และ userAuthEmails พร้อมข้อมูลเดิมทั้งหมด Restore ปิด workflowEnabled, เปิด emergencyStop, ล้างผล Test และ Auth readiness, พักคิวที่ไม่ Sent ให้ตรวจมือ และล้าง cache อีเมลเพื่อยืนยันใหม่ หยุด Trigger ระหว่าง Restore แล้วทดสอบก่อนปล่อยฉุกเฉิน ไม่ Replay คิวเก่าโดยอัตโนมัติ

## เปลี่ยนบัญชีผู้ส่ง

ตั้ง EXPECTED_SENDER และ Settings ให้ตรงบัญชีใหม่ ให้บัญชีนั้นอนุญาต scope/IAM และทดสอบสำเร็จ จากนั้นย้าย Trigger ให้เป็นของผู้ส่งใหม่ หยุด Trigger ของผู้ส่งเดิมเพื่อไม่รันซ้ำ ห้ามถือว่าการเปลี่ยน .env Frontend เปลี่ยนผู้ส่ง MailApp อัตโนมัติ
