# การดูแลระบบระยะยาว

## เจ้าของระบบ

กำหนดผู้ดูแลหลัก/สำรองอย่างน้อย 2 คน บัญชี Firebase/Google Cloud และ GitHub Organization ต้องเป็นของโรงงาน ส่งต่อ Source Code, projectId, Hosting domain, คู่มือ, ประวัติ Deploy, แผนกู้คืน และผู้รับผิดชอบ Template ห้ามเก็บ Admin key ใน repo หากใช้ ADC ให้จำกัด IAM ตามงานและถอนสิทธิ์นักศึกษาหลังส่งมอบ

## โควตาฟรีและการตรวจใช้งาน

ตรวจเอกสารทางการ ณ วันที่ 3 พฤศจิกายน 2026; ต้องตรวจใหม่ก่อนส่งมอบจริง บริการและเงื่อนไขอาจเปลี่ยนได้

| บริการ | Spark / โควตาที่เกี่ยวข้อง |
|---|---|
| Firestore Standard | พื้นที่ 1 GiB, read 50,000/วัน, write 20,000/วัน, delete 20,000/วัน, egress 10 GiB/เดือน; free quota หนึ่ง database ต่อ project |
| Firebase Hosting | พื้นที่เก็บ 10 GB, transfer 360 MB/วัน; อย่าสับสนกับ Firebase App Hosting ที่ใช้ Billing |
| Authentication | Google sign-in ไม่ใช้ SMS; มีข้อจำกัดการใช้งาน/ป้องกัน abuse ตามประเภทบัญชีและ Identity Platform |

แหล่งอ้างอิง: https://firebase.google.com/pricing , https://firebase.google.com/docs/firestore/quotas , https://firebase.google.com/docs/hosting/usage-quotas-pricing , https://firebase.google.com/docs/auth/limits

หน้า Pricing แสดง Hosting transfer 360 MB/วัน ส่วนคู่มือ Hosting อธิบายเพดาน 10 GB/เดือน และอาจระงับเว็บไซต์จนขึ้นเดือนใหม่เมื่อเกินโควตา ให้ตรวจทั้ง Usage รายวันและรายเดือนใน Console และยึดเงื่อนไขจริงของ Project ก่อนเปิดใช้งาน

Firestore quota รายวันรีเซ็ตประมาณเที่ยงคืน Pacific Time ไม่ใช่เวลาไทย อย่าเปิด Billing เพื่อแก้ปัญหาโดยไม่ผ่านโรงงาน ถ้า Spark ถึงขีดจำกัดการให้บริการอาจหยุด ไม่รับประกันว่าจะใช้ได้ไม่จำกัดภายใต้ 0 บาท

Firebase Console → Firestore → Usage ตรวจ reads/writes/storage ทุกสัปดาห์และก่อน/หลัง Backup; Hosting → Usage ตรวจ transfer/storage ทุกสัปดาห์ Google Cloud Console แสดง usage เพิ่มเติมตาม permission ข้อมูล Dashboard ในแอปไม่ใช่มาตรวัด quota ทางการ

ตัวอย่างประเมิน: Inspection draft/submit/review/ack/complete อย่างละ 1 ครั้ง = ประมาณ 12 writes สำหรับฟอร์ม16ข้อ (inspection + audit ทุกครั้ง และ sections2เอกสารเมื่อบันทึกDraft) ไม่รวมแก้ Draft/Returned และ Master ทุกครั้งอ่าน Rules เพิ่มได้ ต้องเผื่อ reads จาก users/template/queries/backup ห้ามใช้ตัวเลขนี้แทน Usage จริง

รูปแบบลดการอ่าน: มี realtime listener เฉพาะ profile ผู้ใช้ปัจจุบันเพื่อตรวจการเปลี่ยนสิทธิ์ ส่วนรายการเอกสารไม่ใช้ listener, จำกัดช่วงวันที่, query ทีละ 50 เอกสาร, ไม่โหลดประวัติทุก Collection ตอนเปิดเว็บ กราฟใช้ข้อมูลที่โหลดแล้ว การเพิ่มจำนวน Master >100 เครื่องต้องทำ pagination เพิ่ม Dashboard ไม่ใช่ aggregate ตลอดปีโดยอัตโนมัติ

## ตารางดูแล

- ทุกวันทำงาน: ผู้รับผิดชอบเช็กเอกสารค้างและแจ้งผู้ตรวจ; กำหนดรอบ Backup ตามความเสี่ยง เช่นหลังจบกะ
- ทุกสัปดาห์: ตรวจ quota, ทดลองเปิดไฟล์ backup, ทบทวนผิดปกติที่ยังไม่ได้แก้
- ทุกเดือน: ทดสอบกู้คืนใน project แยก, ตรวจสิทธิ์ users/active และ IAM, ตรวจ dependency/security advisories ด้วย `npm audit` (รวม transitive dependencies)
- ก่อนปรับ Template: สำรอง, เพิ่ม version ใหม่, ทดสอบ mapping/PDF/Excel, ให้เจ้าของแบบฟอร์มตรวจรับและเก็บ version เก่า
- ก่อน Deploy: test/lint/build/rules tests; ตั้ง Git tag และบันทึกวันเวลา/ผู้รับผิดชอบ

## ปัญหาที่พบบ่อย

permission-denied: ตรวจ UID และ roles/active, login บัญชีจริง, reauthenticate ใหม่, Rules/indexes ตรงเวอร์ชัน; failed-precondition: ตรวจสร้าง index ตาม firestore.indexes.json; unavailable: ตรวจเครือข่าย ห้ามถือว่าบันทึกแล้ว; resource-exhausted: ตรวจ Usage และใช้ขั้นตอนสำรองของโรงงาน ไม่สร้างข้อมูลซ้ำ

เมื่อพนักงานออก ให้ `users/{uid}.active=false` และถอนสิทธิ์ IAM หากมี ส่วน Application Default Credentials ของนักศึกษาต้องเพิกถอนหลังส่งมอบ โรงงานควรทดสอบ sign-in และ deploy ด้วยบัญชีผู้ดูแลจริงก่อนปิดโครงการฝึกงาน

ไม่มี Cloud Functions, Storage, Paid API, trial database หรือ Vercel อีเมลใช้ Apps Script + Gmail และ Scheduled Trigger ทุก 5 นาที ส่ง Test จริงแล้ว แต่ Workflow จริงยังปิด รอ Worker รุ่น 2/ผู้รับ/ตรวจหลายบัญชี ดู EMAIL_NOTIFICATIONS.md ยังไม่รองรับหลายกะ/แนบภาพ/Offline Draft

## Dependency audit ในการส่งมอบ

ตรวจ npm audit --omit=dev หลังอัปเดต @grpc/grpc-js ผ่าน override เป็น 1.14.x: ไม่พบ high/critical แต่ยังพบ moderate 9 รายการในต้นไม้ ExcelJS (uuid / glob / minimatch / archiver และผู้เรียก) ไม่ใช้ npm audit fix --force เพื่อลดเวอร์ชัน Firebase/ExcelJS แบบเสี่ยงเสีย API ส่วน Node archive/filesystem paths ไม่อยู่ใน static browser build แต่ dependency audit ยังไม่นับว่าปลอดช่องโหว่ ผู้ดูแลต้องติดตาม upstream และประเมินก่อนอนุมัติ Production; จำกัด Import เฉพาะผู้ดูแล/ไฟล์ที่เชื่อถือได้ 10MB ทดสอบ round-trip ก่อนเปลี่ยนไลบรารี
