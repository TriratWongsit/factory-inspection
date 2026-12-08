# CLAUDE.md — FactoryCheck (factory-inspection)

ระบบตรวจสภาพเครื่องจักรโรงงาน (ภาษาไทย) — React 19 + Vite + TypeScript + Tailwind 4 + Firebase Auth / Firestore / Hosting (แผน Spark)
ภาพรวมฟังก์ชันดู [README.md](README.md) สถานะล่าสุดดู [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) (บนสุด = ล่าสุด)

## คำสั่ง
- `npm ci` · `npm run dev -- --port 5187`
- `npm test` (vitest unit) · `npm run lint` · `npm run build` (`tsc -b && vite build`)
- `npm run test:rules` — Firestore Rules ผ่าน emulator ต้องมี Java 21+, ใช้ demo project เท่านั้น
- `npm run deploy` — **ห้ามรันเองโดยไม่ได้รับคำสั่งชัดเจน** (Production: `machine-inspection-e3ab5`)

## โครงสร้าง
`src/pages` หน้าจอ · `src/components` · `src/lib` parsing/workflow/PDF/Excel · `src/services` Firestore transactions · `src/types` · `src/data` · `scripts` seed/backup/restore/analyze · `tests` unit + rules · `apps-script` Gmail Worker

## ⚠️ ข้อควรระวังสำคัญ
- UI ที่ Deploy อยู่จริงมาจาก `work/live-ui-base/src` (ไม่ใช่ `src/` ระดับราก ซึ่งมีงาน Phase 1–3 ที่เปลี่ยน UI) — ห้าม deploy root `dist` โดยไม่ตรวจ
- ห้ามเปิด Billing / Cloud Functions / Cloud Storage
- ห้ามเขียนข้อมูล Production หรือส่งอีเมลจริงโดยไม่ได้รับอนุญาต; `emergencyStop=true` ของการแจ้งเตือนต้องคงไว้จนกว่าผู้ใช้สั่ง
- ไม่แก้ไฟล์ต้นฉบับ Excel ใน `../MA-02`, `../OSP-FM-MA-07 ปี 68`
- `.env` มีค่า Firebase — ห้ามแสดง/commit
- โฟลเดอร์นี้ยังไม่เป็น git repository

## ข้อตกลง
- ข้อความ UI และเอกสารเป็นภาษาไทย; บันทึกสถานะงานใหม่ไว้บนสุดของ IMPLEMENTATION_STATUS.md แยก Completed / Partially / Blocked / Not Started
- การเปลี่ยนสถานะเอกสารต้องผ่าน transaction + revision + audit log
- รัน test + lint + build ก่อนสรุปว่าเสร็จ; ไม่อ้างว่าผ่านหากไม่ได้รันจริง

## โปรเจกต์พี่น้อง
`../factory-inspection-bottling` — สำเนาสำหรับหน่วยบรรจุสุรา (Firebase `factorycheck-bottling-2570`) ต้องระบุ `--project` ทุกครั้ง
