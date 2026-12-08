# Deploy บน Firebase Hosting Spark

## เตรียม

โรงงานต้องเป็นเจ้าของ Firebase project และ GitHub Organization มีผู้ดูแลอย่างน้อย 2 คน ใช้ Google Accounts ของโรงงานและเปิด 2-Step Verification จัดเก็บวิธีกู้คืนในระบบของโรงงาน ห้ามผูกสิทธิ์ไว้กับบัญชีนักศึกษาคนเดียว

1. อ่าน SETUP.md ตรวจ `.env.local` และ `npx firebase projects:list` / `npx firebase use` ให้เป็น project ของโรงงาน
2. ตรวจ Spark และ Billing ไม่เชื่อมต่อ ตรวจ quota บน Firebase Console → Usage
3. ทดสอบ `npm test`, `npm run test:rules`, `npm run lint`, `npm run build`
4. ห้าม Build โดย `VITE_USE_EMULATORS=true` ใน Production (โค้ดต่อ emulator เฉพาะ DEV แต่ควรล้างค่าด้วย)
5. Deploy `npx firebase deploy --only firestore:rules,firestore:indexes,hosting --project รหัสโครงการโรงงาน` ไม่ Deploy functions/storage
6. เพิ่ม Hosting domain ลง Auth → Authorized domains และทดสอบ Google sign-in / reauthentication บนโดเมนจริง ตรวจ CSP หาก OAuth ถูกบล็อก อย่าปิด CSP ทั้งหมด

Hosting ใช้ `dist/` และ SPA rewrite; รวม security headers ใน firebase.json ไม่มี Backend Server ที่ต้องจ่ายรายเดือน ทุกคำขอบันทึกส่งตรง Firestore

## ตรวจรับก่อนเปิดใช้

- ใช้ 3 บัญชีจริง: import → draft → refresh → submit → reviewer return → edit → resubmit → review → acknowledge → complete
- ทดสอบเปลี่ยนบทบาท UI โดยบัญชีไม่มีสิทธิ์ ต้องบันทึก/รับรองไม่ได้
- ตัดเครือข่ายขณะบันทึก ต้องแจ้งไม่สำเร็จและข้อมูลในช่องยังอยู่
- ทดสอบเปิดเอกสารเดียวกันสองเครื่อง การบันทึกครั้งที่สองต้องไม่เขียนทับ revision ใหม่
- Export เอกสารจริงวันที่ 1, 20, 21, 31 ตรวจ PDF/Excel ภาษาไทยและขอบกระดาษด้วยเครื่องพิมพ์โรงงาน
- Backup / Restore ไป project กู้คืน และตรวจจำนวนกับข้อมูลตัวอย่าง
- ลงชื่อผู้ตรวจรับใน IMPLEMENTATION_STATUS.md ก่อนถือว่า Production-Ready

## Rollback

ใช้ Hosting Console → Release history → Roll back เวอร์ชันก่อนหน้า, ใช้ Git tag ของ Source Code คู่กัน ห้าม Roll back Rules จนเปิดสิทธิ์กว้าง ข้อมูล Firestore แยกจาก Hosting หากข้อมูลเสียหายให้หยุดเขียนและทำขั้นตอน BACKUP_RESTORE.md

วันที่ 4 พฤศจิกายน 2026 Deploy Rules, Indexes และ Hosting ไป `factorycheck-bottling-2570` ด้วยบัญชีโรงงานแล้ว คง Spark Plan เปิด Google Sign-in และทดสอบส่งอีเมลผ่านคิวจริง ดูสถานะล่าสุดและข้อจำกัดใน IMPLEMENTATION_STATUS.md การแจ้งเตือน Workflow จริงยังปิดจนกว่าจะกำหนดผู้รับ
