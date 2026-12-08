# FactoryCheck — Phase 1 UX Refactor

วันที่ 5 พฤศจิกายน 2026 · ทำใน repository เดิม · ไม่ deploy ในรอบนี้

## สภาพก่อนแก้

ตรวจ `App.tsx`, ทุก route, `access.ts`, `AppContext`, หน้า Dashboard/Machines/Inspection/InspectionStart/Reinspections/Profile, หน้าผู้ดูแล และ `firestore.rules` ก่อนทำงาน โฟลเดอร์ไม่มี `.git` จึงเก็บ snapshot ก่อนแก้เพื่อเทียบเนื้อหา ไม่สร้าง Git repository ใหม่

- ระบบมี operator/reviewer/acknowledger ใน `users.roles`; admin เป็น boolean แยก ไม่ใช่ workflow role
- Home ข้ามหน้าเลือกได้แล้วเฉพาะบางกรณี แต่หลายบทบาทต้องผ่านหน้าเลือกที่มีข้อความแนะนำยาว และ admin-only ไปหน้าผู้ใช้งาน
- ผู้มี admin เห็นเมนูจัดการยาวปนในทุกบทบาท เมนูประวัติหลายตัวชี้ pathname เดียวกัน ทำให้สถานะเมนูสับสน
- Dashboard เน้นสถิติและกราฟก่อนงานจริง ปุ่มหลัก reviewer/acknowledger คือส่งออกรายงาน งานค้างจำกัดช่วงเดือนปัจจุบัน
- AccessGate มีอยู่แล้ว แต่ direct URL เริ่มตรวจและคำขอตรวจซ้ำยังเปิดหน้าที่บัญชีทำงานต่อไม่ได้
- ฟอร์มไม่มีช่องเวลาที่ใช้จริงอยู่แล้วจากงานก่อนหน้า มีเฉพาะเวลามาตรฐานที่แสดงใน UI; ผลตรวจเดิมอาจมี `minutes` และต้องเก็บไว้
- มือถือมีตัวหนังสือและปุ่มย่อยเล็ก เมนู drawer ยังไม่มีการกัก focus/คืน focus และปุ่มเปิดเอกสารเป็นรูปไอคอน

## สิทธิ์และหน้าจอที่ตรวจ

| งาน/หน้า | operator | reviewer | acknowledger | admin-only |
| --- | --- | --- | --- | --- |
| หน้าหลัก | ตรวจต่อ / แก้ไขงานตนเอง | รอตรวจสอบ | รอรับทราบ / ปิดงานที่ตนรับทราบ | ผู้ใช้งาน เครื่องจักร คำขอ ตั้งค่า |
| เริ่มตรวจ `/inspect/new` | ได้ | ไม่ได้ | ไม่ได้ | ไม่ได้ |
| เครื่องจักร/แบบฟอร์ม | อ่าน | อ่าน | อ่าน | จัดการ |
| ประวัติ/เอกสาร | เฉพาะที่ Rules อ่านได้ โดย query งานของตน | อ่านตาม Rules | Reviewed/Acknowledged/Completed ตาม Rules | อ่านตาม Rules; ใช้รายงานจากเมนูผู้ดูแล |
| คำขอตรวจซ้ำ | คำขอของตน | พิจารณาได้ ยกเว้นของตน | ไม่มีเมนู/เข้าไม่ได้หากไม่มีสิทธิ์อื่น | พิจารณาได้ ยกเว้นของตน |
| รายงาน | ไม่มีสิทธิ์ | ได้ | ได้ | ได้ |
| ผู้ใช้งาน/นำเข้า/ตั้งค่า/ประวัติระบบ/แก้รูปแบบเอกสาร | ไม่ได้หากไม่มี admin | ไม่ได้หากไม่มี admin | ไม่ได้หากไม่มี admin | ได้ |
| ลายเซ็นส่วนตัว | ได้ | ได้ | ได้ | ไม่ได้หากไม่มี workflow role |

การเลือกพื้นที่ทำงานมีผลต่อ UX เท่านั้น Direct route ตรวจสิทธิ์จริงจาก profile ที่อนุมัติ/active; ทุก document read และ write ยังผ่าน Firebase Rules เดิม Admin ไม่ได้สิทธิ์ลงนามแทน role อื่น เจ้าของเอกสารตรวจรับรองตัวเองไม่ได้ ผู้ตรวจรับรองรับทราบเอกสารฉบับเดียวกันเองไม่ได้ และผู้รับทราบปิดงานได้เฉพาะงานที่ตนรับทราบตาม workflow เดิม

## ก่อน → หลัง

| จุดทำงาน | ก่อน | หลัง |
| --- | --- | --- |
| เข้าหน้าหลัก | หลายบทบาทผ่านหน้าเลือกขนาดใหญ่ | เข้า dashboard ของพื้นที่ล่าสุดที่ยังได้รับสิทธิ์; สลับบทบาทบนหัวหน้า |
| Admin | เมนูจัดการปนทุกพื้นที่ | พื้นที่ผู้ดูแลแยก; เครื่องมือเพิ่มเติมอยู่ในเมนูย่อย |
| เริ่มตรวจ | Home → เครื่องจักร → หน้าเริ่มตรวจ → ฟอร์ม | Home → หน้าเริ่มตรวจที่เลือกเครื่อง/แบบฟอร์มปัจจุบัน/วันนี้ไว้ → ฟอร์ม |
| ตรวจต่อ/แก้ไข | ค้นเอกสารผ่านข้อมูลหลายส่วน | เปิดเอกสารเดิมจากการ์ดงานบน Home โดยตรง |
| ตรวจสอบ/รับทราบ | ปุ่มรายงานเด่น งานจริงอยู่ล่าง | ปุ่มงานของบทบาทเด่น พร้อมการ์ดที่เปิดเอกสารได้โดยตรง |
| งานค้างเก่า | ช่วงเดือนปัจจุบันเป็นค่าเริ่มต้น | คิวงานค้นทุกวัน; reviewer/acknowledger กรองสถานะบน server ด้วย index เดิม |
| ฟอร์ม | รายละเอียดมาตรฐานและนาทีปนกับผลตรวจ | เลือก / หรือ X; X เปิดคำอธิบาย ไม่แสดง/ถามนาที; เก็บข้อมูลเดิมไว้ |
| แก้ข้อผิดพลาด | ข้อความรวมด้านบน | ข้อความไทย พร้อมลิงก์ไปข้อที่ขาดและ focus ช่องนั้น |
| ฟอร์มยาว | เลื่อนหาแถว/ปุ่มท้ายฟอร์ม | ไปข้อที่ยังไม่ตรวจ และข้ามไปบันทึก/ส่งตรวจได้ |
| ออกจากฟอร์ม | เตือนเฉพาะ reload/บางลิงก์ | กันการเปลี่ยนหน้าและ browser Back เมื่อยังไม่บันทึก; บันทึกก่อนสลับบทบาท |
| ออฟไลน์ | อาจเห็นข้อมูลในเครื่องโดยไม่ทราบว่าเก่า | แถบออฟไลน์ชัดเจน ข้อผิดพลาดการบันทึก และคงข้อความให้ลองใหม่ |
| มือถือ | เมนูด้านข้าง/ตาราง/ปุ่มย่อย | เมนูล่างไม่เกิน 4 งาน, drawer ใช้คีย์บอร์ดได้, การ์ดงานและปุ่มสัมผัส ≥44px |

ไม่ได้ลดหรือรวมขั้นตอน Submitted → Reviewed → Acknowledged → Completed, การอนุมัติตรวจซ้ำ, ลายเซ็น หรือข้อกำหนดยืนยันบัญชี

## ขอบเขตไฟล์

- `src/App.tsx`: ใช้ RouterProvider กับ routes เดิมเพื่อรองรับตัวกันออกจากฟอร์ม
- `src/lib/access.ts`, `src/lib/workspace-tasks.ts`: สิทธิ์ route, พื้นที่ทำงาน, เมนูและงานที่ดำเนินการได้
- `src/components/AppContext.tsx`: สถานะพื้นที่ทำงานที่ตรวจเทียบสิทธิ์จริง, สถานะฟอร์มยังไม่บันทึก, ข้อความผิดพลาด โดยคง Auth/re-auth เดิม
- `src/components/Layout.tsx`, `AccessGate.tsx`, `UI.tsx`, `InspectionTable.tsx`: เมนู/role switch, มือถือ/keyboard/focus, offline/feedback และข้อความไทย
- `src/pages/Roles.tsx`, `Dashboard.tsx`, `Profile.tsx`: เข้าพื้นที่โดยตรง หน้างานตามบทบาท และบัญชี
- `src/components/InspectionStart.tsx`, `src/pages/Inspection.tsx`: ลัดขั้นตอนเริ่ม/ตรวจต่อ, / และ X, คำอธิบาย, ข้อผิดพลาด, guard และปุ่มตามพื้นที่ที่ใช้งาน
- `src/pages/Machines.tsx`, `Template.tsx`, `PrintTemplate.tsx`: ข้อความและการแสดงเครื่องมือผู้ดูแลตามพื้นที่; ไม่แก้ pipeline พิมพ์
- `src/pages/Reinspections.tsx`: แสดงคำขอตามพื้นที่ พร้อม loading/empty state; คง approval backend
- `src/services/repository.ts`: เปลี่ยนเฉพาะ `inspectionPage` ซึ่งเป็น read query เพิ่มตัวกรองคิวและตรวจ role ก่อน query พร้อมคงขอบเขตอ่านรายงานของ admin เดิม; write functions เดิม
- `src/styles.css`: ตัวหนังสือ ปุ่ม การวางหน้าจอ/ฟอร์ม และเมนูมือถือ
- `tests/auth-access.test.ts`, `tests/workspace-ux.test.ts`, `tests/rules.integration.ts`: regression และกรณีสิทธิ์/งานค้าง/ปลอมบทบาท
- `scripts/qa-ux-phase1.mjs`, `scripts/qa-ux-phase1-seed.mjs`: Browser QA และข้อมูลสังเคราะห์ ใช้ได้เฉพาะ local demo emulators
- `IMPLEMENTATION_STATUS.md`, เอกสารนี้ และ `docs/qa/ux-phase1/`: สถานะและหลักฐาน

## การทดสอบ

- ก่อนแก้: 96 unit tests ผ่าน
- หลังแก้: 102 unit tests ผ่าน รวม regression Excel/PDF/import/signature/notification/slot/auth policy
- Firebase Rules Emulator: 49 tests ผ่าน โดยไม่แก้ Rules; เพิ่มการอ่านงานปีเก่า, queue reviewer/acknowledger admin-only อ่านรายงานได้ และกรณีปลอม profile role/admin ที่ server ปฏิเสธ
- มีรอบทดสอบ unit พร้อม build/browser ที่ Palletizer/Erector หมดเวลา 5 วินาที 2 กรณี; รันทวนชุด unit แยกจากงานหนักก่อนสรุปผล โดยไม่แก้ pipeline หรือเพิ่ม timeout ในโค้ดทดสอบ
- `npm run lint`: ผ่าน ไม่มี error/warning จากโค้ดโครงการ
- `npm run build`: ผ่าน; มีข้อความ annotation จาก dependency zod ซึ่งไม่ทำให้ build ล้มเหลว
- Chromium + local Auth/Firestore emulators: 13 กลุ่มกรณี ตาม `docs/qa/ux-phase1/phase1-browser-results.json`; ไม่มี page runtime errors
- หน้าจอ 1440×1000, 375×812, 320×640 และ 812×375: ตรวจไม่มี page overflow, form /X, note conditional, ปุ่มสัมผัส, เมนู/focus/Escape, direct URL, admin-only และโหลดรายงาน, role switch/ถอนสิทธิ์, empty/pending และ offline save → เชื่อมต่อกลับ → save สำเร็จ
- ทดสอบกันการออกจากฟอร์มโดยกดยกเลิกการเปลี่ยนหน้าและ browser Back แล้วข้อมูลยังอยู่
- ภาพหน้าจอเป็นข้อมูลสังเคราะห์ทั้งหมด ไม่ใช่ข้อมูลพนักงานจริง

## วิธีรันทวน Browser QA

1. เริ่ม Auth/Firestore Emulator ของ `demo-factory-inspection` บน 9099/8080 ด้วย Java 21 runtime; ห้ามใช้ project ใช้งานจริง
2. เริ่ม Vite port 5188 โดยตั้ง `VITE_FIREBASE_PROJECT_ID=demo-factory-inspection`, `VITE_FIREBASE_API_KEY=demo-key`, `VITE_FIREBASE_AUTH_DOMAIN=demo-factory-inspection.firebaseapp.com`, `VITE_FIREBASE_APP_ID=demo-app`, `VITE_USE_EMULATORS=true`
3. ใช้ Playwright ที่ติดตั้งในที่เก็บเครื่องมือชั่วคราวได้ โดยไม่ต้องเปลี่ยน dependencies ของแอป ตั้ง `FACTORYCHECK_PLAYWRIGHT_MODULE` เป็นไฟล์ module และ `FACTORYCHECK_BROWSER_PATH` เป็น Chromium executable หากไม่ได้ใช้ default Playwright browser
4. ตั้ง `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080`, `FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099` แล้วรัน `node scripts/qa-ux-phase1.mjs`

Seeder เพิ่ม/ตั้งข้อมูล fixture ใน demo emulator เท่านั้น ไม่ลบข้อมูล production ไม่ส่งเมลจริง Script จะปฏิเสธ host ของ emulator หรือ project ของ browser ที่ไม่ตรง demo และบล็อก browser request ออกนอก localhost

## ข้อจำกัดและสิ่งที่ยังค้าง

- ยังไม่ deploy, ไม่ได้ทดลองกับพนักงานหน้างาน มือถือจริง หรือ production account และไม่ใช่การตรวจ WCAG/โปรแกรมอ่านหน้าจอเต็มรูปแบบ
- งาน operator ใช้ owner+date index เดิม โหลดครั้งละ 50; หากชุดแรกเป็นงานเสร็จแล้ว ระบบบอกว่ายังมีข้อมูลและให้โหลดเพิ่ม ไม่อ้างว่าไม่มีงานทั้งหมด จำนวนที่แสดงไม่ใช่ยอดรวมจนโหลดครบ เพื่อไม่เพิ่ม index/แก้ฐานข้อมูลใน Phase นี้
- ตารางรายงาน/ประวัติรองยังเลื่อนแนวนอนภายในตารางบนหน้าจอเล็ก คิวงานหลักใช้การ์ด
- การรับรอง/รับทราบจริงใน Browser ไม่ได้ commit ใน QA รอบนี้; server write/workflow/signature ตรวจด้วย regression Rules tests เดิมครบ ไม่ส่งอีเมลจริง
- Phase 2 คงเดิม: Excel/PDF pipeline, Auth/re-auth, Gmail/Apps Script, schema, signature, backup และ workflow ไม่มีการรื้อหรือ migrate ในรอบนี้
