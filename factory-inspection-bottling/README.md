# FactoryCheck หน่วยบรรจุสุรา

สำเนา FactoryCheck สำหรับหน่วยบรรจุสุรา ใช้โทนสีม่วงและ Firebase Project `factorycheck-bottling-2570` มี Hosting, Firestore และ Google Sign-in ของโครงการนี้

- เว็บจริงอยู่ที่ https://factorycheck-bottling-2570.web.app
- ใช้ `.env.production.local` สำหรับค่าจาก Firebase Web SDK ของโครงการนี้
- โหมดทดสอบใช้ `demo-factorycheck-bottling` โดย Firestore อยู่ที่พอร์ต 8280 และ Auth อยู่ที่พอร์ต 9299
- รัน `npm run build` ก่อน Deploy แล้วระบุ `--project factorycheck-bottling-2570` ในคำสั่ง Firebase CLI ทุกครั้ง
- ผู้ดูแลคนแรกต้องลงชื่อด้วย Google ที่กำหนดไว้หนึ่งครั้ง จากนั้นรัน `node scripts/bootstrap-bottling-admin.mjs` เพื่อยืนยันบัญชีและเปิดสิทธิ์ผู้ดูแล
- ตรวจไฟล์ด้วย `npx vite-node scripts/import-bottling-workbook.ts "<path.xlsx>"` การเพิ่มข้อมูลต้องระบุโครงการและ UID ผู้ดูแลที่อนุมัติแล้ว พร้อมเพิ่ม `--apply`
- ระบบอีเมลต้องตั้ง Apps Script และผู้ส่งสำหรับโครงการนี้ก่อน ตั้ง `PROJECT_ID=factorycheck-bottling-2570` ใน Script Properties

- ต้นฉบับของหน่วยนี้คือ `MA-07 ฟอร์มตรวจสภาพเครื่องจักร รายวัน ปี 2570.xlsx` ชีตที่นำเข้าแล้วอ่านจาก Firestore ของหน่วยโดยตรง
- ไฟล์ `public/fonts/pdf-font-resources.pdf` เป็นทรัพยากรฟอนต์ฝังสำหรับสร้าง PDF จากชีตต้นฉบับ ภายในเป็นหน้าเปล่า ไม่มีแบบฟอร์ม
