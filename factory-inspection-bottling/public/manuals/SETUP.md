# ติดตั้งและตั้งค่า

## สิ่งที่ต้องเตรียม

Node.js 22.13+ / npm, บัญชี Google ของโรงงานอย่างน้อย 3 บัญชีแยกหน้าที่, Firebase project ของโรงงาน, Git repository ของโรงงาน หากทดสอบ Emulator ต้อง Java 21+

## สร้างโครงการโดยไม่เปิด Billing

1. ผู้รับผิดชอบโรงงานสร้าง Project ที่ https://console.firebase.google.com เลือก Spark; ไม่เชื่อม Cloud Billing และไม่ต้องใช้บัตรเครดิต
2. เพิ่ม Web App แล้วคัดลอก `apiKey`, `authDomain`, `projectId`, `appId` ลง `.env.local` ตาม `.env.example` ค่านี้เป็น Web configuration ไม่ใช่ Admin credential; ความปลอดภัยอยู่ที่ Rules
3. สร้าง Cloud Firestore **Standard edition / Native mode**, หนึ่งฐานข้อมูล `(default)` เลือก region ใกล้โรงงานและตรวจว่าอยู่ใน free quota ก่อนสร้าง เพราะย้าย region ภายหลังไม่ได้ง่าย ใช้ Production mode ห้าม Test mode
4. Authentication → Sign-in method → Google → Enable และตั้ง Support email ของโรงงาน เพิ่ม localhost สำหรับพัฒนาและ Hosting domain ใน Authorized domains
5. `npm ci` แล้ว `npx firebase login` ด้วยบัญชีโรงงาน
6. ตรวจ Project ID แล้ว `npx firebase use --add` เลือก project ให้ alias เป็น default ตรวจว่า `.firebaserc` ไม่มี project ส่วนตัว
7. `npx firebase deploy --only firestore:rules,firestore:indexes` รอสร้าง indexes เสร็จก่อนทดสอบ Query

## กำหนดสิทธิ์ครั้งแรก

บัญชี Google ใหม่ที่ยืนยันอีเมลแล้วสร้าง `users/{uid}` ของตนเองเป็น `approvalStatus:pending`, `roles:[]`, `admin:false`, `active:false` เท่านั้น ต้องให้ผู้ดูแลอนุมัติก่อนเข้าถึงข้อมูลเครื่องจักร นโยบายนี้แทนการสมัครเป็นเจ้าหน้าที่อัตโนมัติในรุ่นก่อน แต่ไม่เขียนทับบัญชีเดิม

โปรเจกต์โรงงานปัจจุบันมีผู้ดูแลแล้ว ใช้หน้า `/settings/users` อนุมัติ/ระงับบัญชี กำหนด `operator`, `reviewer`, `acknowledger` หลายบทบาท และ Admin แยกกัน บันทึกชื่อ อีเมลติดต่อ แผนก และเครื่องจักรที่รับผิดชอบได้ ประวัติการแก้สิทธิ์อยู่ใน `/settings/audit`

สำหรับโปรเจกต์ใหม่ ผู้ดูแลที่มีสิทธิ์ IAM ต้องสร้าง Admin คนแรกผ่าน trusted Console/Admin SDK โดยใช้ UID จาก Authentication จริง ตัวอย่างขั้นต่ำที่รองรับบัญชีเดิม:

```json
{"name":"ผู้ดูแลโรงงาน","roles":[],"admin":true,"active":true}
```

จากนั้นเริ่มตัวนับผู้ดูแลด้วยบัญชี Firebase CLI ของโรงงาน:

```sh
FIREBASE_PROJECT_ID=PROJECT_ID FIREBASE_ACCOUNT=ADMIN_EMAIL node scripts/bootstrap-access-control.mjs
```

ระบบแก้สิทธิ์จากเว็บต้องเขียน profile, `userAccessLogs` และ `accessControl/admins` ใน Transaction เดียว Rules ปฏิเสธการปิดผู้ดูแลคนสุดท้าย ห้ามแก้ตัวนับโดยเดา หากแก้ Admin ผ่าน Console ต้องตรวจจำนวนจริงให้ตรงด้วย เพราะ IAM ข้าม Client Rules

ระงับด้วย `active:false` และเก็บเอกสาร users/UID เดิมไว้ บัญชีเดิมแบบ 4 ฟิลด์ยังอ่านและสำรองได้ ฟิลด์ใหม่ที่รองรับรวม `email`, `approvalStatus`, `department`, `machineIds`, `createdAt`, `updatedBy`, `updatedAt`

แยกบัญชีเจ้าหน้าที่ ผู้ตรวจสอบ ผู้รับทราบ: Rules ห้ามตรวจสอบของตนเองและห้ามผู้ตรวจสอบคนเดียวกันรับทราบเอกสารนั้น อุปกรณ์ใช้ร่วมกันใช้ Session Persistence และ Logout เมื่อเปลี่ยนคน อุปกรณ์ส่วนตัวเลือกจดจำในหน้าโปรไฟล์ได้ รายละเอียด [AUTH_RBAC.md](AUTH_RBAC.md)

## นำเข้าต้นฉบับ

ใช้ไฟล์ `MA-07 ฟอร์มตรวจสภาพเครื่องจักร รายวัน ปี 2570.xlsx` สำหรับหน่วยบรรจุสุรา ผู้ดูแลเลือกชีต ตรวจรายการและตัวอย่าง แล้วจึงยืนยัน อ่าน [การนำเข้าแบบฟอร์ม](UNIFIED_IMPORT.md) สำหรับขั้นตอนและการจัดการเวอร์ชัน

การติดตั้งใหม่ต้องสร้าง `.env.local` จาก `.env.example` และใส่ค่า Web configuration ของโรงงานเอง ห้ามนำค่า Secret ใส่ Frontend หากใช้ Firebase project คนละอันระหว่าง dev/prod ต้องแยก .env และตรวจ Hosting target ทุกครั้ง

## ทดสอบ Emulator

```sh
npm run test:rules
```

ใช้ `demo-factorycheck-bottling` เท่านั้น ไม่แตะข้อมูลโรงงาน หากต้องทดลอง UI กับ Emulator ให้ตั้ง config ของ demo project, `VITE_USE_EMULATORS=true` และเริ่ม Auth + Firestore Emulator ด้วย `npx firebase emulators:start --only auth,firestore --project demo-factorycheck-bottling` การทดสอบ reauthentication จริงกับ Google ต้องทดสอบบน Firebase dev project เพิ่มเติม

## เปิดใช้ Signature Management

ผู้ดูแลตรวจตำแหน่งลายเซ็นจากแบบฟอร์มที่นำเข้า ผู้ใช้งานแต่ละบทบาทสร้างลายเซ็นหลักของตนเองก่อนลงนาม เอกสารเก่าใช้ภาพ Snapshot ของแต่ละขั้นตอนตามที่บันทึกไว้ ดู [คู่มือลายเซ็น](SIGNATURE_MANAGEMENT.md)
