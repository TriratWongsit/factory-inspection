# FactoryCheck — แก้ระบบแจ้งเตือน Gmail / Apps Script Worker 4

## ผลตรวจหลังอนุญาต OAuth — 7 พฤศจิกายน 2569

- ผู้ใช้ยืนยันการอนุญาต Google แล้ว Worker รุ่น 4 รันจริงและเขียน heartbeat ล่าสุดได้ ครั้งแรกพบ `SERVICE_DISABLED` จาก Identity Toolkit เพราะ Apps Script ใช้ Cloud project แบบ Default แก้ request ให้ระบุ Firebase project เป็น quota project ผ่าน `X-Goog-User-Project`; ไม่เปลี่ยน IAM หรือโครงการ Apps Script จากนั้นตรวจจริงได้ `authLookupReady=true`, `recipientHealth.reviewer=ready`, `recipientHealth.acknowledger=ready` และ `lastError` ว่าง
- พบ `sendQueuedTest` ใช้ Event ID เดิมจนอ่านสถานะ Sent เก่าซ้ำโดยไม่ส่งใหม่ แก้ให้สร้าง Event ID ใหม่สำหรับการทดสอบแต่ละครั้งและเพิ่ม regression test โดยยังคงการกันส่งซ้ำของแต่ละ Event ตามเดิม ติดตั้ง Code.gs ที่แก้ใน Apps Script แล้ว
- ทดสอบ Test ฉบับใหม่ 13:31 น. ผ่าน MailApp และ Outbox ได้ Sent ผู้ใช้ยืนยันแล้วว่าได้รับที่ `pawaris2020@gmail.com`; ก่อนแก้ ID ผล Sent ครั้งแรกมาจากคิวเก่า ไม่ใช่การส่งใหม่ ตรวจ Outbox และ Logs ทั้งหมดพบ Sent อย่างละ 5 รายการ ณ รอบตรวจ ไม่มีการลบประวัติ
- Unit 111/111, Firestore Rules/integration 56/56, lint/build ผ่าน; Browser Settings ใน Auth/Firestore emulator ผ่าน 4 กรณี ได้แก่ รุ่นเก่า, พร้อม, ขาดผู้รับ, และหยุดฉุกเฉิน; ชุดจำลอง X/Reviewed/Returned ไม่ส่ง Gmail จริง
- **ยังไม่รับรองการส่ง Workflow จริงครบสามเหตุการณ์** เนื่องจากยังไม่มี test environment บน Cloud ที่ Apps Script ใช้ร่วมกันโดยไม่สร้างเอกสารปลอมในฐาน Production; ขณะนี้ `emergencyStop=true` และ `effectiveWorkflowEnabled=false` จึงยังไม่ส่ง Workflow อัตโนมัติ หน้า Settings รุ่นใหม่ยังไม่ได้ Deploy; หน้าเว็บจริงยังเป็นรุ่นเดิม
- การทดสอบในเครื่องใช้ Java Runtime ชั่วคราวจาก Adoptium ที่ตรวจ SHA-256 แล้ว ไม่เปลี่ยน Java ของระบบหรือ Firebase Spark

## ความคืบหน้าตรวจ Apps Script จริง 7 พฤศจิกายน 2569

- เปิดโปรเจกต์ FactoryCheck Notification Worker ด้วยบัญชีโรงงาน ตรวจพบ Trigger `notificationTick` ที่บัญชีนี้มองเห็น 1 ตัว ตั้ง Time-driven ทุก 5 นาที ใช้ Head; รอบ 13:14 น. แสดง Completed และ Error rate รวม 0.35% รายการ Executions ล่าสุดที่แสดงส่วนใหญ่ Completed ไม่ใช่หลักฐานว่าส่ง Workflow สำเร็จ
- ตรวจ Firestore `notificationSettings/global`: `workflowEnabled=false` เดิม จึงเพิ่ม `emergencyStop=true` ก่อนอัปเดต เพื่อพักส่ง Workflow; คิวล่าสุดที่หน้าเว็บแสดงเป็น Test 4 รายการ Sent ไม่ลบคิวหรือประวัติ การทดสอบยังอาจส่งได้แม้ Workflow ถูกพัก
- สำรอง Code.gs และ manifest ก่อนแก้ไว้ใน `backups/apps-script-worker-before-v4-20261107.gs` และ `backups/apps-script-manifest-before-v4-20261107.json`; สร้าง bundle และบันทึก Code.gs กับ manifest รุ่น 4 ในโปรเจกต์เดิม ตรวจข้อความ Code.gs ที่บันทึกตรงกับ bundle ในเครื่องแล้ว ไม่สร้าง Trigger เพิ่ม
- เรียก `notificationTick` จาก Editor แต่ Google แสดง Authorization required หลังเลือก Review permissions ยังไม่พบหน้าการอนุญาตในเบราว์เซอร์; **ยังไม่ยืนยันว่า Worker 4 รันสำเร็จ** และ heartbeat ก่อนหน้าอัปเดตล่าสุดยังระบุรุ่น 1 รอเจ้าของบัญชีอนุญาต OAuth และตรวจผลอีกครั้ง
- หน้าตั้งค่ารุ่นใหม่ยังไม่ได้ Deploy; ทดสอบ notification unit ในเครื่อง 30/30 ผ่าน ไม่ส่งอีเมลจริงในรอบนี้ ยังไม่ได้ยืนยันการอ่านบัญชีจาก Apps Script หรือเหตุการณ์ Workflow ทั้งสาม และยังคง emergency stop ไว้

ตรวจวันที่ 7 พฤศจิกายน 2569 เวลาไทย · **ยังติดตั้ง Worker 4 และยืนยันสิทธิ์บนบัญชีจริงไม่สำเร็จ จึงยังไม่ถือว่าระบบส่ง Workflow ใช้งานได้** รายงานนี้ไม่เก็บ Token, Secret หรือ Private Key

## สิ่งที่ตรวจพบจริง

- Firestore โปรเจกต์ `machine-inspection-e3ab5`: heartbeat ล่าสุดที่อ่าน 7/11/2569 10:34:20 น. รายงาน Worker รุ่น 1 และระบุรอบ 5 นาที; ยังไม่ได้เปิดดูรายการ Trigger จริงหรือ execution log จึงยืนยันผู้สร้าง Trigger และตาราง Trigger จาก heartbeat เพียงอย่างเดียวไม่ได้
- การตั้งค่า `workflowEnabled` รุ่นเดิมเป็น false; runtime รุ่นเก่ายังไม่มีผลตรวจ `authLookupReady` ของ Worker 4 คิวที่อ่านได้ 4 รายการทั้งหมดเป็น Test/Sent และ logs 4 รายการเป็น Sent ไม่มีรายการ Pending/Retry/Failed ในข้อมูลที่อ่าน (จำกัด 250 รายการต่อ collection) ไม่ลบหรือแก้คิวใด ๆ
- Audit ที่อ่านได้ 33 รายการ มี 11 transition ที่เข้าเกณฑ์ X/Reviewed/Returned แต่ไม่พบ Workflow outbox ในชุดที่อ่าน นี่ไม่ใช่หลักฐานว่ามีการส่งอีเมลเหล่านั้น Worker 4 เริ่ม cursor ใกล้ heartbeat เดิม ไม่ย้อนส่งประวัติทั้งหมดโดยอัตโนมัติ ให้ผู้ดูแลพิจารณางานค้างกับผู้รับผิดชอบ ไม่ replay โดยเดา
- ผู้ตรวจสอบ 1, ผู้รับทราบ 1 และเจ้าหน้าที่ 2 บัญชีมี profile Active/Approved และผ่านการอ่าน Firebase Auth เป็น Google ที่ยืนยันแล้วด้วย **Firebase CLI ของผู้ดูแล** แบบอ่านอย่างเดียว ผลนี้ไม่ได้พิสูจน์ว่า OAuth ของ Apps Script มีสิทธิ์เดียวกัน
- Gmail เคยส่ง Test ได้เมื่อ 4/11/2569 15:34:19 น. และผู้ใช้เคยยืนยันว่าได้รับ แต่ไม่ได้ส่ง Test หรือ Workflow จริงใหม่ในรอบนี้ `Sent` หมายถึง MailApp ยอมรับคำสั่ง ไม่ใช่หลักฐานว่า Inbox ได้รับเสมอ
- Source `apps-script/Worker.gs`, `NotificationLogic.gs`, `RecipientResolver.gs`, `FirebaseAuth.gs`, `NotificationService.gs` และ manifest มี Worker 4 อยู่แล้ว รุ่น 1 ที่รายงานมาจากตัวที่กำลังรันบน Cloud; การ Deploy เว็บไม่ได้อัปเดต Apps Script
- ทดลองอ่านโครงการ Apps Script เดิมผ่าน Google Apps Script API แบบอ่านอย่างเดียวด้วย session Firebase CLI ได้ 403 `Request had insufficient authentication scopes`; การควบคุมเบราว์เซอร์ในรอบนี้ไม่พร้อม จึงยังตรวจไฟล์/Trigger/execution log ในโปรเจกต์จริงหรือให้ OAuth consent ไม่ได้ 403 นี้เป็นของ CLI session ที่ใช้ตรวจ **ไม่ใช่ผลทดสอบสิทธิ์ของ Worker**

## สิ่งที่แก้ใน Source

- Worker 4 ตรวจบัญชี Reviewer/Acknowledger ผ่าน Firestore Role และ Firebase Auth จริงหลังแต่ละรอบ เก็บเพียงสถานะ `ready`/`missing`/`unknown` และเวลาตรวจลง runtime ไม่มีรายการอีเมลอยู่ใน health; การส่งแต่ละเหตุการณ์ยังตรวจ UID/สถานะ/อีเมลจริงอีกครั้ง และไม่มีผู้รับให้บันทึก Failed/แจ้ง Admin ตามเดิม
- หาก Firestore REST ส่ง HTTP 200 แต่มี error อยู่ใน stream จะ throw error แทนการตีความว่าไม่มีงาน ป้องกันข้ามคิวหรือแสดงผลผิด; จัดการ retry ตามประเภทข้อผิดพลาดเดิม
- หน้า Settings แสดงคำว่า **ระบบแจ้งเตือนยังไม่พร้อม** หรือ **พร้อมส่งอีเมลอัตโนมัติ** จาก heartbeat, ผล Test, สิทธิ์ Auth, การตรวจผู้รับล่าสุด, error และ emergency stop แสดงจำนวนรอ/ล้มเหลวจาก *50 รายการล่าสุด* เท่านั้น ไม่อ้างว่าเป็นยอดทั้งฐาน; แยกผลทดสอบ Gmail เดิมจากการยืนยัน Inbox และไม่อ้างว่าตรวจตาราง Trigger จริงแล้ว
- ลด log ของ `sendQueuedTest` ให้แสดง event ID/status/error code เท่านั้น; Restore ล้างผลตรวจผู้รับเพื่อไม่ใช้สถานะเก่าหลังย้ายข้อมูล
- ไม่เปลี่ยนระบบตรวจเครื่อง, Signature Snapshot, บทบาท, outbox/log เดิม, Spark plan หรือส่งอีเมลจริง และยังไม่ได้ Deploy หน้าเว็บ/Rules ที่ค้างจากงานอื่น

ไฟล์ที่แก้: `apps-script/Firestore.gs`, `apps-script/Worker.gs`, `apps-script/dist/Code.gs`, `apps-script/dist/appsscript.json`, `src/components/NotificationSettings.tsx`, `src/types/notifications.ts`, `scripts/backup-format.mjs`, `tests/notifications.test.ts`, `scripts/qa-notification-status.mjs` และเอกสารสถานะ

## อัปเดต Apps Script เดิมอย่างปลอดภัย

**ข้อสำคัญ:** Worker 4 ตั้งใจเริ่มส่ง Workflow อัตโนมัติเมื่อ Auth และ Test ตรงกัน การอัปเดตขณะที่เงื่อนไขเดิมพร้อมอาจส่งคิวจริงไปพนักงานทันที **ก่อนติดตั้งให้ผู้ดูแลเปิด Emergency Stop ใน Settings และยืนยันว่าบันทึกแล้ว** ประสานให้หยุดสร้างรายการทดสอบจริงชั่วคราว ตรวจ Pending/Retry/Sending และเก็บหลักฐานก่อนเปลี่ยน ไม่ลบคิว/Logs; ตรวจ outbox Test ที่ค้างด้วย เพราะ Test อาจยังถูกประมวลผลขณะหยุด Workflow

1. สำรองสำเนาโค้ดและ manifest ปัจจุบัน เปิด [Apps Script โปรเจกต์เดิม](https://script.google.com/home/projects/1pC_2jhSsQnviVU9hF283V6u_B02EHuwhvApbgzPMcK10-i0mReu8py_r/edit) ด้วยบัญชี `machine.inspection.notify@gmail.com` ตรวจว่าเป็นโปรเจกต์/บัญชีที่ถูกต้อง
2. ในเครื่องโปรเจกต์รัน `npm run apps-script:build` แล้วใช้เนื้อหา `apps-script/dist/Code.gs` แทนชุดโค้ด Worker เดิมใน Editor และ `apps-script/dist/appsscript.json` เป็น manifest เปิดแสดง manifest ใน Project Settings หากถูกซ่อน ตรวจไฟล์อื่นก่อนแก้ ให้มี implementation ของฟังก์ชันและตัวแปร Worker ชุดเดียว ไม่ลบไฟล์ที่ไม่เกี่ยวข้อง บันทึกทั้งสองไฟล์
3. Project Settings → Script properties: ตรวจ `PROJECT_ID=machine-inspection-e3ab5`, `EXPECTED_SENDER=machine.inspection.notify@gmail.com`; `TEST_RECIPIENT` ใช้เฉพาะที่อยู่ทดสอบที่เจ้าของอนุญาตเมื่อใช้ bootstrap ใหม่ ไม่ใส่ key/token ใน Properties, โค้ด หรือแชต **ห้ามรัน `initializeNotifications` ซ้ำ** สำหรับฐานเดิม
4. Manifest ขอ `script.send_mail`, `userinfo.email`, `script.external_request`, `datastore`, `script.scriptapp`, `identitytoolkit` ตรวจ scope ก่อนให้บัญชีผู้ส่งรัน `notificationTick` ด้วยตนเองและอนุญาตบนหน้าของ Google; trigger พื้นหลังขอสิทธิ์แทนผู้ใช้ไม่ได้ สิทธิ์ `identitytoolkit` เปิดอ่านข้อมูล Firebase Auth ตามขอบเขตของ IAM จึงต้องให้เจ้าของบัญชีตรวจและยืนยันเอง
5. บัญชีผู้สร้าง Trigger ต้องมีสิทธิ์ Firestore อ่าน/เขียนข้อมูลคิว และสิทธิ์ `firebaseauth.users.get` สำหรับ Auth หากพบ 403 ให้ตรวจ OAuth/IAM/API กับเจ้าของโครงการ ไม่เพิ่ม IAM โดยไม่จำเป็น [Firebase Authentication Viewer](https://firebase.google.com/docs/projects/iam/roles-predefined-product) รวมสิทธิ์อ่านดังกล่าวแต่มีขอบเขตกว้างกว่าบัญชีรายเดียว ต้องพิจารณาก่อนมอบสิทธิ์
6. เปิด Triggers ตรวจว่ามี `notificationTick` แบบ Time-driven ทุก 5 นาทีอยู่แล้วเพียงตัวเดียวสำหรับบัญชีผู้ส่งที่เกี่ยวข้อง อย่าเพิ่มซ้ำ; Trigger ทำงานในนามผู้สร้าง และแต่ละบัญชีอาจมองไม่เห็น Trigger ของอีกบัญชี ดู [เอกสาร Google](https://developers.google.com/apps-script/guides/triggers/installable)
7. เปิด Executions ตรวจผลรอบล่าสุด; ตรวจ `notificationRuntime/state` ใน Firestore: workerVersion=4, heartbeat ใหม่, `authLookupReady=true`, `recipientHealth.reviewer=ready` และ `recipientHealth.acknowledger=ready`, Test จากผู้ส่งปัจจุบันสำเร็จ และไม่มี lastError ต้องแยกผลของ Worker จากผล CLI อ่าน Auth หน้า Settings ที่ปรับใหม่อยู่ใน Source ยังไม่ Deploy จึงอาจยังไม่แสดงรายละเอียดเหล่านี้บนเว็บจริง
8. ใช้ปุ่ม Test เฉพาะกับที่อยู่ทดสอบที่อนุญาต ตรวจ Outbox/Logs และยืนยัน Inbox/Spam; หากเปลี่ยนผู้ส่งหรือผู้รับทดสอบ ต้องทดสอบใหม่ ห้ามกด Retry รายการที่ผลไม่แน่ชัดก่อนตรวจ Sent และรับทราบความเสี่ยงซ้ำ
9. ทดสอบ X→Reviewer, ปกติ→ไม่มีเมล, Reviewed→Acknowledger, Returned→เจ้าของ, ไม่มีผู้รับ, trigger ซ้อน และ pre-send/provider error โดยใช้ **Firebase test environment และบัญชีทดสอบที่เจ้าของอนุญาต** เท่านั้น ตรวจ event ID, สถานะ, ลิงก์และ Inbox; ห้ามสร้างเอกสารทดสอบในฐาน Production หรือส่งถึงพนักงานโดยไม่ตั้งใจ
10. หลังตรวจคิวและผู้รับที่จะได้รับจริง พร้อมยืนยันว่า Workflow/ทดสอบถูกต้อง ผู้ดูแลปลด Emergency Stop แล้วตรวจ heartbeat ถัดไป โปรดทราบว่า Worker อาจประมวลผลคิวค้างเมื่อปลดหยุด ไม่ควรปล่อยจนตรวจรายการแล้ว

หาก `notificationTick` มี 403 หรือ health ไม่ผ่าน ให้คง Emergency Stop เปิดไว้ ตรวจ execution log/role/scope แล้วแก้เฉพาะส่วน ห้ามแก้เลขรุ่นหรือ runtime เพื่อทำให้ข้อความพร้อมปรากฏ

## ผลทดสอบที่ทำในรอบนี้

- ทดสอบ Unit ทั้งหมด 110 รายการ รวม Notification Logic/Worker ด้วย in-memory Firestore และ MailApp provider จำลอง: X, ปกติ, Reviewed, Returned, role/UID, บัญชีไม่ผ่าน, ไม่มีผู้รับ, dedupe/lock/CAS, quota/retry/Unknown และ emergency stop; ไม่ส่ง Gmail จริง
- ทดสอบหน้า Settings บน Chromium กับ Auth/Firestore emulator ข้อมูลสมมติ: รุ่น 1 ไม่พร้อม, รุ่น 4 พร้อมเมื่อมี health จริงจำลอง, ขาดผู้รับไม่แสดงพร้อม, Emergency Stop, จำนวนใน 50 รายการล่าสุด; ไม่มีการส่งอีเมลและไม่เชื่อม Production
- รายละเอียดจำนวนการทดสอบรวมอยู่ใน `IMPLEMENTATION_STATUS.md` ไม่มีผลการทดสอบ X/Reviewed/Returned กับ Apps Script/Gmail จริงในรอบนี้ และยังไม่ทราบผล execution log หรือ trigger ใน Apps Script จริง
