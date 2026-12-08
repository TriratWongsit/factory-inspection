# สถานะการพัฒนา FactoryCheck

## คืน UI เดิมและเพิ่มปุ่มลงนามรายเดือน (7 พฤศจิกายน 2569)

ตามคำขอผู้ใช้ ย้อน Hosting ไป release ก่อนหน้าแล้ว Deploy รุ่นที่ใช้ snapshot หน้าเดิมจาก 5 พ.ย. เป็นฐาน โดยเพิ่มปุ่มในแผงงานเดิมเท่านั้น; ไม่ Deploy Rules/Indexes ไม่แตะข้อมูลตรวจหรือลายเซ็น Production. ตรวจหน้าโปรไฟล์เดิมบนเว็บและ hash Dashboard ตรงกับ build ที่เผยแพร่

ปุ่มโหลดเอกสารทุกหน้าตามช่วงวันที่บน Dashboard (ค่าเริ่มต้นต้นเดือนถึงวันนี้) เลือก/ยืนยันเป็นชุดและลงนามรายเอกสารตามสิทธิ์; แบบจำลอง 56 เอกสารข้ามหน้าเลือกปกติ 55 รายการและทดสอบลงนาม 20+20 ผ่าน, 2 confirmation, 0 popup, ไม่มีส่งเมลจริง. ข้อจำกัด X ยังต้องตรวจรายเอกสารตาม [รายงาน Bulk](BULK_WORKFLOW_STATUS.md)

**สำคัญสำหรับการพัฒนาต่อ:** source ที่ตรงกับ UI ซึ่ง Deploy ขณะนี้อยู่ที่ `work/live-ui-base/src` และ build ที่ `work/live-ui-base/dist` ขณะที่ `src/` ระดับรากยังเก็บงาน Phase 1–3 ที่เคยเปลี่ยน UI ไว้ ไม่ควร Deploy root `dist` ซ้ำโดยไม่ตรวจ เพราะจะนำ UI ใหม่กลับไปอีก. Build รุ่นหน้าเดิม: จาก `work/live-ui-base` รัน `npx tsc --noEmit -p tsconfig.web.json` แล้ว `npx vite build --config vite.config.ts`; ใช้ `.env` จากรากและ symlink dependencies/public/scripts ที่เตรียมไว้. การทดสอบมือถือบน local Vite พบข้อจำกัดการโหลดฟอนต์ผ่าน symlink แต่ build จริงรวมฟอนต์ และหน้าเว็บจริงโหลด UI เดิมได้

## Bulk Workflow — Deploy Hosting (7 พฤศจิกายน 2569)

Deploy หน้าเว็บ build ปัจจุบันไป `machine-inspection-e3ab5.web.app` ตามคำสั่งผู้ใช้แล้ว โดยใช้บัญชีโรงงานและ Deploy เฉพาะ Hosting; Rules/Indexes ไม่เปลี่ยน ตรวจหน้าเข้าสู่ระบบและไฟล์ Dashboard ที่ให้บริการจริงตรง build แล้ว ยังไม่ได้ลงนามเอกสาร Production เพื่อทดสอบ และข้อจำกัด X ในรายงาน Bulk ยังคงอยู่

## Bulk Review / Acknowledgment — 7 พฤศจิกายน 2569

**Completed ในเครื่อง:** เพิ่มการเลือกรายการปกติหลายรายการสำหรับผู้ตรวจสอบ/ผู้รับทราบ พร้อมยืนยันชุดเดียว ความคืบหน้า ผลแยกรายการ และ retry; ใช้ transaction, Snapshot, Audit และสิทธิ์รายเอกสารเดิม; ยืนยัน Google ไม่เกินหนึ่งครั้งต่อชุดและยังบังคับ recent authentication หนึ่งชั่วโมง

**Partially Completed:** ยังไม่รองรับเลือกเอกสาร X ในชุด เนื่องจาก Inspection ไม่มี Critical/Hold ที่เชื่อถือได้ จึงบล็อก X ใน UI ทั้งหมดและให้ดำเนินการรายเอกสาร; ยังไม่ได้ทดสอบการส่ง Gmail จากชุดจริงหรือ Export PDF/Excel ของชุด 20 ฉบับแบบ end-to-end

**Validation:** unit 116/116, Firestore Rules/integration 57/57, browser emulator 20+20 พร้อม 2 confirmation/0 popup, lint, TypeScript/build ผ่านตามรายละเอียดและข้อจำกัดใน [รายงาน Bulk](BULK_WORKFLOW_STATUS.md) ไม่ Deploy หรือเขียนข้อมูล Production

## Gmail Worker 4 — OAuth, ผู้รับ และ Gmail ทดสอบผ่าน (7 พฤศจิกายน 2569)

**Completed:** ผู้ใช้อนุญาต OAuth; แก้ `SERVICE_DISABLED` โดยใช้ Firebase project เป็น quota project; Worker จริงรายงานรุ่น 4, Auth พร้อม และผู้ตรวจสอบ/ผู้รับทราบพร้อม; แก้รหัสทดสอบซ้ำ ตรวจอีเมลใหม่ Sent และผู้ใช้ยืนยันได้รับ; unit 111/111, Rules/integration 56/56, lint/build และ UI จำลอง 4 กรณีผ่าน

**Partially Completed:** ยังไม่ทดสอบ Gmail จากเหตุการณ์ X, Reviewed, Returned แบบครบวงจรใน cloud test environment และหน้า Settings ใหม่ยังไม่ได้ Deploy

**Blocked:** คง `emergencyStop=true` และยังไม่เปิดส่ง Workflow จริงจนกว่าจะตรวจเหตุการณ์จริงได้โดยไม่สร้างข้อมูลปลอมใน Production; ไม่มีข้อมูลผู้ทดสอบ/สภาพแวดล้อม Cloud ทดสอบแยกที่พร้อมใช้งาน

ดูหลักฐานและข้อจำกัดที่ [รายงานอีเมล](EMAIL_NOTIFICATION_FIX_REPORT.md)

## Gmail Worker 4 — ติดตั้งโค้ดแล้ว รอสิทธิ์และทดสอบ (7 พฤศจิกายน 2569)

**Partially Completed:** ตรวจ Apps Script จริง พบ Trigger notificationTick ของบัญชีโรงงาน 1 ตัว ทุก 5 นาที; สำรอง Code.gs/manifest เดิม บันทึก bundle รุ่น 4 และ manifest ใหม่ในโปรเจกต์เดิม ตรวจโค้ดตรง bundle; unit แจ้งเตือน 30/30 ผ่าน

**Blocked:** Google ขอ OAuth เพิ่มสำหรับ Worker รุ่นใหม่ ยังไม่ได้รับการอนุญาตและยังไม่ยืนยันการอ่าน Firebase Auth หรือการรันรุ่น 4; Firestore ตั้ง `emergencyStop=true` ไว้ชั่วคราวและต้องคงไว้จนตรวจครบ ห้ามอ้างว่าส่งอัตโนมัติได้แล้ว

**Not Started:** ทดสอบ Gmail/Workflow จริงด้วยสภาพแวดล้อมและผู้รับที่อนุญาต, ยืนยัน heartbeat รุ่น 4 และปลดหยุดอย่างปลอดภัย; หน้า Settings รุ่นใหม่ยังไม่ได้ Deploy ดู [รายงานอีเมล](EMAIL_NOTIFICATION_FIX_REPORT.md)

## Phase 3 — ตรวจซ้ำและป้องกันข้อมูลหน้าตรวจถูกโหลดทับ (7 พฤศจิกายน 2569)

**Completed:** ตรวจหลักฐาน Phase 1/2 และ Phase 3 เดิม; ปรับหน้าตรวจไม่ให้โหลดข้อมูลเดิมทับผลตรวจที่ยังไม่บันทึกเพียงเพราะรายการเครื่องจักรหรือข้อมูลบัญชีเปลี่ยน; ทวน unit 110/110, lint และ production build ในเครื่อง

**Partially Completed:** การป้องกันดังกล่าวผ่านการตรวจโค้ดและชุดทดสอบทั่วไป แต่ยังต้องทดสอบ UI โดยกระตุ้นการเปลี่ยนข้อมูลบัญชี/เครื่องจักรระหว่างกรอกจริง; ผล emulator และ browser ที่บันทึกในรายงานก่อนหน้านี้ยังไม่ได้ทวนหลังแก้ครั้งล่าสุด

**Blocked:** การทวน Firestore Rules และ browser E2E ที่ใช้ emulator ในเครื่องครั้งนี้ติดขัดเพราะไม่พบ Java Runtime; การรับรองอีเมลจริง เครื่องพิมพ์ และมือถือยังต้องทดสอบในสภาพแวดล้อมที่เหมาะสม

**Not Started:** UAT จากพนักงาน 5–8 คนและวัด Task Completion Rate; ไม่ได้ Deploy หรือแก้ฐานข้อมูล Production ในรอบนี้ ดูรายละเอียดใน [รายงาน Phase 3](PHASE3_USABILITY_REPORT.md)

หมายเหตุ: หลังรายงาน Gmail Worker ด้านล่าง สามารถเปิดหน้า Apps Script ของบัญชีโรงงานผ่าน Browser ได้แล้ว แต่ยังไม่ได้ติดตั้ง Worker 4 หรือทดสอบการส่งอัตโนมัติ

## Gmail Worker 4 — ตรวจและแก้ในเครื่อง 7 พฤศจิกายน 2569

**Partially Completed:** ตรวจ Production แบบอ่านอย่างเดียว พบ Worker รายงานรุ่น 1, คิว Test 4 รายการ Sent, ไม่มี Workflow outbox ในชุดที่อ่าน; CLI อ่าน Auth ได้และพบ Reviewer/Acknowledger อย่างละ 1 บัญชีที่ Active/Approved และยืนยัน Google แต่ยังไม่ได้พิสูจน์สิทธิ์ Apps Script. Source Worker 4 มีอยู่และปรับ health ผู้รับ, การจัดการ stream error และหน้า Settings พร้อม bundle แล้ว; ไม่มีการส่งอีเมลหรือเปลี่ยน Production ในรอบนี้

**Blocked:** Browser ควบคุมไม่ได้ และ Apps Script API ผ่าน Firebase CLI ตอบ 403 `insufficient authentication scopes`; ยังไม่ตรวจ Trigger/Executions จริง ติดตั้ง Worker หรือให้ consent ไม่ได้ ต้องให้เจ้าของบัญชีดำเนินการตามคู่มือ

**Not Started:** ทดสอบ Gmail/Workflow X, Reviewed, Returned จริงในสภาพแวดล้อมและบัญชีที่ได้รับอนุญาต ตรวจ Inbox และเปิดใช้งานจริง; ยังไม่ถือว่า Completed หรือพร้อมส่งอัตโนมัติ รายละเอียดและขั้นตอน: [EMAIL_NOTIFICATION_FIX_REPORT.md](EMAIL_NOTIFICATION_FIX_REPORT.md)

## แก้ท้ายฟอร์มล้นหน้าสำหรับเครื่องกดไส้กล่อง — 7 พฤศจิกายน 2569

- ปรับการคำนวณหน้าเฉพาะกรณีไม่มีจุดแบ่งหน้าที่กำหนดเองและหน้าใหม่มีเฉพาะท้ายเอกสาร เพื่อไม่ให้ระบบเข้าใจผิดว่าต้องมีช่องลายเซ็นในหน้าท้าย; ยังไม่รวมหน้าที่มีรายการตรวจหรือเนื้อหาอื่นเข้าด้วยกัน
- ไฟล์ `MA-07 กดไส้กล่อง.xls` ใช้พื้นที่พิมพ์ A1:AK34, ช่องลงนาม D22–D24; คำนวณสเกล 68% จาก 69% เพื่อรวมแถวท้าย และแสดงหมายเหตุเรื่องสเกลในการ Preview
- รูปแบบที่เคย Import และมีเฉพาะข้อผิดพลาด `ไม่มีช่อง operator หน้า 2` จะถูกตรวจคำนวณและ Render ใหม่อัตโนมัติขณะอ่าน โดยไม่เขียนทับ Profile, Template หรือ Snapshot; รูปแบบที่มีปัญหาอื่นยังรอตรวจตามเดิม
- ตรวจข้อมูล Production แบบอ่านอย่างเดียว พบเครื่อง TD-19000000695 มีต้นฉบับเก็บแล้วและมีข้อผิดพลาดนี้เพียงรายการเดียว; ไม่แก้ข้อมูล Production
- ทดสอบ Unit 108, Firestore Rules/Integration 56, lint/build ผ่าน; ตรวจ PDF ตัวอย่างหนึ่งหน้าและ Excel หนึ่งชีตด้วยลายเซ็นสังเคราะห์ รวมเอกสารเก่าที่ลายเซ็นยังไม่ผูกตำแหน่ง **ยังไม่ Deploy และยังไม่ได้พิมพ์จริง**

## Phase 3 — Usability Testing & Final UX — 7 พฤศจิกายน 2569

**Completed:** ตรวจโค้ด Phase 1/2 และหน้าตามบทบาท; เพิ่มยืนยันเครื่อง/วัน/ชื่อก่อนลงนาม ป้องกันกดซ้ำ และแจ้งสถานะเมื่อบันทึกสำเร็จแต่โหลดผลล่าสุดไม่สำเร็จ; ปรับข้อความเครือข่าย/สิทธิ์และคำบนหน้า; จัดทำรายงาน คู่มือ และ UAT checklist; ทดสอบ Unit 107, Rules/service integration 55, lint/build และ Browser บน emulator ด้วยข้อมูลสังเคราะห์

**Partially Completed:** ทดสอบ Chromium viewport 360/390/430/768/1440 และการนำเข้า/Export Erector กับ Palletizer; ทดสอบ Draft/keyboard/offline ในระบบจำลอง ยังไม่แทนการใช้อุปกรณ์จริงหรือรับรองรูปแบบเอกสารของทุกเครื่อง

**Blocked:** การทดสอบพนักงานจริงและเซ็นด้วยนิ้ว/พิมพ์จริงต้องมีบุคคลและอุปกรณ์โรงงาน; การรับรองอีเมล Workflow จริงต้องตั้งค่า Worker และทดสอบในสภาพแวดล้อมที่เหมาะสม

**Not Started:** วัด Task Completion Rate/UAT 5–8 คน และรับรองการพิมพ์จริง; ไม่ Deploy หรือเปลี่ยนข้อมูล Production ใน Phase 3

รายละเอียด วิธีทดสอบ และข้อค้าง: [PHASE3_USABILITY_REPORT.md](PHASE3_USABILITY_REPORT.md), [คู่มือผู้ใช้](FACTORYCHECK_USER_GUIDE_TH.md), [แบบทดสอบ UAT](UAT_CHECKLIST_TH.md)

## Phase 2 — Workflow Refactor — 7 พฤศจิกายน 2026

**สถานะ: แก้และทดสอบในเครื่องแล้ว ยังไม่ deploy / ไม่แก้ข้อมูล production / ยังรอตรวจรับการพิมพ์จริง**

- ตรวจ Phase 1 จากโค้ดจริงและทวน Chromium ผ่าน 13 กลุ่ม รักษา UX ตามบทบาทและฟอร์ม / X เดิม
- Import/Export ใช้ต้นฉบับที่เก็บไว้ต่อเวอร์ชัน ตรวจ hash/ขนาด/จำนวนส่วนก่อนอ่าน แก้ XLSX style index และ worksheet relationship, คงสี RGB/เวลามาตรฐาน ล้างความผิดปกติเดือนเก่า และเพิ่ม fallback ดาวน์โหลดต้นฉบับที่แยกจากผลตรวจชัดเจน
- **Google recent authentication = 1 ชั่วโมงตามคำขอล่าสุดของผู้ใช้** ทั้ง client และ Rules (client เผื่อส่งคำขอ 10 วินาที) ใช้ token auth_time/provider จริง รวม popup ที่กำลังทำอยู่และตรวจซ้ำหลัง reauth ไม่ลด role/signature verification
- ลดการอ่านค่า minutes ซ้ำใน Rules แก้ partial X/no-minute save ชน expression limit โดยคง validation เดิม ทดสอบ 16/32 รายการ
- Unit 107/107; form tests เฉพาะหลังเพิ่มตรวจสี 14/14; Rules/service integration 54/54; lint/build ผ่าน; Phase 2 Chromium 9 กลุ่มผ่าน ไม่มี runtime error หรือ popup เพิ่มระหว่าง fresh login
- Browser จริงใน local demo ผ่าน Erector XLS (13 รายการ) และ Palletizer XLSX ที่สร้างจากฟอร์มของเครื่องนั้น (17 รายการ): import → inspect → sign สามบทบาท → complete → reload reports → PDF/Excel โดยไม่อัปโหลดซ้ำ ตรวจไฟล์ดาวน์โหลดจริง Excel ชีตเดียว, 31 ช่องวันมีเพียง / X/ว่าง, เวลามาตรฐานครบ, PDF 2 หน้า 1008×612 pt
- Visual QA เทียบ App PDF/Excel ที่แปลงด้วย LibreOfficeครบทั้งสองหน้าและเทียบ XLS ของแต่ละเครื่อง **ยังมีความต่างด้าน font/wrapping/margins และ scale จึงไม่อ้างว่าตรงต้นฉบับ 100%** ยังต้องตรวจ Microsoft Excel/เครื่องพิมพ์โรงงานและฟอร์มอื่นรายเครื่อง
- เตรียม migration refresh XLSX reader รุ่นใหม่แบบ optional/guard/CAS/audit โดยอ่าน archive ได้ ไม่รัน migration ใดกับ Cloud และไม่เปลี่ยน template/inspection/signature snapshot เดิม
- รายละเอียดไฟล์ที่แก้ วิธีทวน หลักฐาน และงานค้าง: [WORKFLOW_PHASE2_AUDIT.md](docs/WORKFLOW_PHASE2_AUDIT.md) รูปเปรียบเทียบและ JSON ใน `docs/qa/phase2/`

**ข้อความอายุ recent authentication 2 ชั่วโมง/7200 วินาทีในประวัติด้านล่างเป็นสถานะเก่า ค่าล่าสุดของโค้ดคือ 1 ชั่วโมง ยังไม่ใช่การยืนยันว่า Rules บน production ถูก deploy แล้ว**


## Phase 1 — UX Refactor ตามบทบาท — 5 พฤศจิกายน 2026

**สถานะ: ปรับโค้ดและผ่านการทดสอบในเครื่องแล้ว ยังไม่ deploy และยังรอทดลองกับพนักงาน/อุปกรณ์จริง**

- [x] ตรวจโค้ดจริง/routes/สิทธิ์ก่อนแก้ใน repository เดิม ไม่มี `.git` จึงเก็บ snapshot ก่อนเปลี่ยนและเทียบไฟล์ ไม่สร้างโปรเจกต์/Git repository ใหม่
- [x] หน้าหลักเข้า dashboard ของพื้นที่ล่าสุดที่ยังมีสิทธิ์ บทบาทเดียวไม่มีขั้นเลือก; หลายบทบาทสลับเฉพาะ operator/reviewer/acknowledger ที่อยู่ใน `users.roles` และพื้นที่ admin เฉพาะ `admin=true` ไม่เพิ่ม role/schema ใหม่
- [x] Sidebar/mobile navigation แยกพื้นที่ผู้ดูแล ไม่แสดงเครื่องมือ admin ปนในงานประจำ เมนูมือถือหลักไม่เกิน 4 รายการ มี drawer/keyboard trap/Escape/คืน focus/skip link และตำแหน่งหน้าปัจจุบัน
- [x] Operator มี “เริ่มตรวจ / ตรวจต่อ” พร้อมการ์ด Draft/Returned ของตน; reviewer มีงานรอตรวจสอบ; acknowledger มีงานรอรับทราบและปิดงานของตนตาม workflow เดิม คัดงานตนเอง/งานที่ลงนามไม่ได้ออกจากคิว
- [x] คิวงานค้นทุกวัน ไม่จำกัดเดือนปัจจุบัน reviewer/acknowledger ใช้ status+date index เดิม แยกค้นประวัติย้อนหลังจากคิวงาน ไม่เปลี่ยน workflow หรือเพิ่มดัชนีฐานข้อมูล
- [x] ฟอร์มเลือก / หรือ X เท่านั้น เปิดช่องอธิบายเมื่อ X ไม่แสดง/ถามนาทีจริง และไม่ลบฟิลด์นาทีเดิม; มี progress, ลัดไปข้อที่ยังไม่ตรวจ/ปุ่มบันทึก, inline help และลิงก์แก้ข้อผิดพลาดพร้อม focus
- [x] เพิ่มตัวกันออกจากฟอร์มโดยยังไม่บันทึก ทั้งลิงก์และ browser Back; ก่อนสลับบทบาทต้องบันทึกแบบร่าง ปรับ router เฉพาะ UI เพื่อใช้ตัวกันเปลี่ยนหน้า ไม่แก้ Auth/re-auth
- [x] ข้อความไทย/ปุ่ม/feedback/empty/loading/error ชัดเจน แถบออฟไลน์แจ้งว่าข้อมูลอาจเก่า เก็บข้อความเมื่อบันทึกล้มเหลว และบันทึกซ้ำได้หลังกลับมาออนไลน์
- [x] Direct URL ตรวจสิทธิ์จริง ไม่ใช้เมนูเป็นการอนุญาต; admin-only/reviewer/acknowledger เข้าเริ่มตรวจไม่ได้, pending/suspended ถูกกัน, ปลอม UI role ไม่ผ่าน Rules ไม่แก้ `firestore.rules`
- [x] `npm run lint` ผ่าน; `npm run build` ผ่าน; unit 102/102 และ Firestore Rules Emulator 49/49 ผ่าน รวม regression pipeline เดิม, admin-only โหลดรายงานได้ และกรณีปลอม role/admin จาก client
- [x] Chromium + Auth/Firestore Emulator ผ่าน 13 กลุ่มกรณี: desktop 1440×1000, mobile 375×812/320×640, landscape 812×375, drawer/focus/touch/no page overflow, root/direct URLs/role switch/ถอนสิทธิ์, /X/note/save/reload, ยกเลิกออกจากฟอร์มและ browser Back, empty/pending, offline failure → คงข้อความ → reconnect/save สำเร็จ ไม่มี page runtime errors
- [x] เก็บ audit ก่อน/หลัง รายการไฟล์ สิทธิ์ ผลทดสอบ วิธีรันทวน และข้อจำกัดใน [UX_PHASE1_AUDIT.md](docs/UX_PHASE1_AUDIT.md); หลักฐาน JSON/ภาพหน้าจอใน `docs/qa/ux-phase1/` และ Browser QA scripts ใน `scripts/qa-ux-phase1*.mjs` ใช้เฉพาะ local demo emulator
- [x] ไม่เปลี่ยน Firestore Rules/indexes/schema, Auth/re-auth policy, Excel/PDF/import/export pipeline, signature service, notification/Gmail/Apps Script, backup หรือ backend workflow ไม่ migrate/ล้างข้อมูล production ไม่ส่งเมลจริง
- [ ] ยังไม่ได้ deploy / ใช้ production accounts / ทดลองกับพนักงานหรือมือถือจริง / ตรวจด้วย screen reader เต็มรูปแบบ
- [ ] Operator ใช้ owner+date index เดิมและ pagination 50 รายการ หากงานค้างอยู่หน้าถัดไปต้องกด “ดูรายการเพิ่มเติม”; ข้อความระบุว่าเลขที่แสดงยังไม่ใช่ยอดทั้งหมด ไม่มีการเพิ่ม composite index ใน Phase นี้

**ไฟล์ที่แก้:** `src/App.tsx`; `src/lib/access.ts` และเพิ่ม `workspace-tasks.ts`; `src/components/{AppContext,Layout,AccessGate,UI,InspectionStart,InspectionTable}.tsx`; `src/pages/{Roles,Dashboard,Inspection,Machines,Template,PrintTemplate,Reinspections,Profile}.tsx`; `src/services/repository.ts` เฉพาะ read query `inspectionPage`; `src/styles.css`; `tests/{auth-access.test,workspace-ux.test,rules.integration}.ts`; เพิ่ม `scripts/qa-ux-phase1.mjs`, `scripts/qa-ux-phase1-seed.mjs`, audit/QA และสถานะนี้

รายละเอียดก่อน/หลัง: Home ที่เน้นสถิติ/กราฟและปุ่มส่งรายงาน → หน้างานตามบทบาทพร้อมงานที่เปิดทำต่อได้; Home → Machines → Start → Form → ลดเป็น Home → Start → Form หรือกดตรวจต่อจาก Home; เมนูผู้ดูแลปนทุกบทบาท → แยกพื้นที่ admin; ฟอร์มมือถือเล็ก/ข้อความทางเทคนิค → ตัวหนังสืออ่านง่าย ปุ่ม ≥44px และคำอธิบายตามจังหวะงาน ขั้นตอนลงนามและอนุมัติ backend เดิมทั้งหมด


## ผลตรวจรายวันเฉพาะ / และ X — 5 พฤศจิกายน 2026

- หน้าตรวจไม่ถามเวลาที่ใช้จริง และผลตรวจใหม่ไม่เพิ่มฟิลด์นาที; ข้อมูลนาทีของรายการเดิมยังคงอยู่
- Validation และ Firestore Rules รองรับผลตรวจที่ไม่มีนาที โดย X ยังต้องมีรายละเอียด; Excel/PDF เติมเฉพาะเครื่องหมายในช่องวันที่ และคงเวลามาตรฐานจากต้นฉบับ
- ทดสอบ Unit, Firestore Emulator, lint และ production build; ไฟล์ QA ใช้ข้อมูลและลายเซ็นสังเคราะห์ ไม่ได้ทดสอบด้วยเครื่องพิมพ์จริง


## Unified original form — 5 พฤศจิกายน 2026

- โค้ด Import/Export ปรับให้อ่านไฟล์ครั้งเดียว เก็บต้นฉบับแบบแบ่งส่วนพร้อม SHA-256 และผูกแบบฟอร์มกับ Template Version; Excel เติม Worksheet ของเครื่องนั้นเพียงชีตเดียว และ PDF Preview ใช้ไฟล์เดียวกับที่ดาวน์โหลด
- Robot ใช้ PDF ที่ตรวจรับแล้วเฉพาะต้นฉบับตรงกัน; ทดสอบ Palletizer 17 รายการ, Erector 13 รายการ และ Air compressor 9 รายการ ฟอร์มหนึ่งหน้า โดยไม่ใช้รายการ Robot แทน
- Unit 96 และ Firestore Emulator 48 ผ่าน รวม Workflow ลายเซ็นและการปฏิเสธไฟล์ผิด; lint/build ผ่าน รูปเปรียบเทียบ Robot นอกช่องเดือน/ปีตรงอ้างอิงทั้งสองหน้า ตัวอย่างใช้ลายเซ็นสังเคราะห์
- ข้อจำกัด: Palletizer/Erector ปรับ Print Scale 65→60% และ 69→67%; วัตถุ XLS ที่อ่านไม่ครบ, XLSX drawing/conditional formatting และ Mapping ที่ไม่แน่ชัดยังต้องตรวจหรือพัฒนาตัวแปลงเฉพาะส่วน ยังไม่ได้ทดสอบพิมพ์จริงหรือ Workflow บน Browser ในรอบนี้ ดู [คู่มือและข้อจำกัด](docs/ORIGINAL_FORM_PIPELINE.md)
- Migration ใช้ source hash/worksheet/รายการตรงกัน ตรวจเอกสารเดิมและไม่เขียนทับผลตรวจ ลายเซ็น หรือ audit; ดูผลจริงใน `docs/qa/original-form/migration-applied.json` หากมีไฟล์ดังกล่าว


## Duplicate Inspection Prevention — 5 พฤศจิกายน 2026

- [x] ป้องกันซ้ำระดับ Firestore ด้วย inspectionSlots และ Transaction: Machine + Form Family + daily/weekly + Inspection Date ไม่รวม UID หรือ Template Version ทั้งรหัสเอกสารใหม่และ Rules บังคับร่วมกัน
- [x] วันที่เริ่มต้น Asia/Bangkok อัปเดตเมื่อข้ามเที่ยงคืนหากยังไม่ได้เลือกวันเอง ตรวจซ้ำมีวันที่ตรวจจริงแยกจากวันที่ต้นฉบับ รองรับการซ่อมคนละวัน
- [x] หน้าเริ่มตรวจเลือกเครื่อง/ประเภท/เวอร์ชัน/วันและตรวจ Slot ก่อนเปิดปุ่ม เริ่มแล้วจองพร้อม Draft/Sections/Audit แบบ Atomic; Refresh กลับมา “ตรวจต่อ” Draft/Returned ของตนได้
- [x] เครื่องที่มีรายการของผู้อื่นแสดงสถานะและปิดการสร้างใหม่ ชื่อและลิงก์แสดงเฉพาะสิทธิ์อ่านเอกสาร Slot ร่วมไม่มีชื่อผู้ตรวจ ผลตรวจ หรือลายเซ็น
- [x] Submitted/Reviewed/Acknowledged/Completed ยังยึดช่องเดิม Returned แก้เอกสารเดิม ไม่มีการปลดช่องหรือลบประวัติเพื่อเปิดรายการใหม่
- [x] Reinspection Workflow: เจ้าหน้าที่ขอพร้อมเหตุผล/วันที่จริง, Reviewer หรือ Admin คนอื่นอนุมัติ/ปฏิเสธพร้อมเหตุผล, ห้ามอนุมัติเองแม้ถือหลายบทบาท, ผู้ขอใช้คำอนุมัติได้ครั้งเดียว สร้างเอกสารใหม่พร้อม Consumed/Audit ใน Transaction เดียว
- [x] reinspectionAuditLogs แยกจาก Audit ผลตรวจและแก้ย้อนหลังไม่ได้ UI แสดงชื่อผู้ขอ/ผู้พิจารณาที่ตรวจเทียบกับบัญชีจริง มีหน้าจัดการ Draft ค้างผ่านการขอตรวจซ้ำ ไม่โอนเจ้าของหรือเขียนทับเอกสารเดิม
- [x] รายงานปกติรายเดือนไม่รวมตรวจซ้ำโดยปริยาย เลือก Export ฉบับตรวจซ้ำแยกได้ Export เดิมยังปฏิเสธหลายเอกสารในช่องวันเดียว ป้องกันภาพลายเซ็นทับกัน Layout/PDF/Excel และ Signature Snapshot เดิมไม่เปลี่ยน
- [x] เพิ่ม 4 Collections: inspectionSlots, inspectionControl, reinspectionRequests, reinspectionAuditLogs; Backup v3 ปัจจุบัน 29 Collections อ่าน Backup เก่าได้ ตรวจ Slot/Approval/Child/Audit และตั้ง Control needs-migration หลัง Restore
- [x] Rules คง Firebase Auth/RBAC และ recent Google 2 ชั่วโมง ตรวจความสัมพันธ์ getAfter; ปฏิเสธ ID แบบ UID+Version, ปลอม Family/Slot, จองช่องลอย, ข้าม approval, ใช้คำอนุมัติของผู้อื่น/ซ้ำ และแก้ Control จาก Client
- [x] ปรับการประเมินสิทธิ์ซ้ำใน Rules โดยยังต้องผ่าน member ที่ parent write และตรวจ fresh Google เท่าเดิม รองรับผลตรวจและการลงนามก่อน Print Setup พร้อมโดยไม่ชนขีดจำกัด expression
- [x] ทดสอบ Unit 86 และ Firestore Emulator 47 ผ่าน รวมสอง Client พร้อมกัน (บัญชีเดียว/ต่างบัญชี), เริ่มซ้ำ, Refresh/Returned/Completed, Version/Frequency, เที่ยงคืนไทย, approval/ห้ามอนุมัติเอง/ใช้ซ้ำ, Legacy ID ลงนามต่อ, ธุรกรรมถูก Server ปฏิเสธ, Backup ของการตรวจซ้ำ และ regression Email/Signature/PDF/Excel/Import; lint/build ผ่าน
- [x] Migration อ่านอย่างเดียวก่อน Deploy: เอกสารเดิม 5 ฉบับ ไม่พบซ้ำ/identity error จากนั้น Deploy Rules/Indexes → guard พักเขียน → สร้าง Slot แบบ create-only 5 ช่อง → ตรวจ updateTime ของต้นฉบับครบ → guard ready ไม่มีการแก้ inspection/signature/audit เดิม
- [x] Migration มี CAS/run ID/lease และ Resume หลัง 10 นาที หากค้างหรือผิดพลาดไม่ปล่อย ready ถ้าพบข้อมูลซ้ำสร้าง Conflict Slot และรายงาน IDs/สถานะ ไม่ลบ รวม หรือเลือกเอกสารแทนอัตโนมัติ
- [x] Deploy Hosting แล้ว ตรวจ JavaScript และคู่มือบนเว็บตรง Build ตรวจ Control ready / Slot ตรงเอกสารเดิมทั้ง 5 / Index สำหรับคำขอตรวจซ้ำ READY ดู docs/duplicate-inspection-cloud-verification.json และ docs/inspection-slots-migration-applied.json
- [ ] ยังไม่ได้ทดสอบ UI ด้วยมือถือ/คอมพิวเตอร์จริง หรือตัดเครือข่ายจริงใน Browser การทดสอบสองอุปกรณ์เป็น Firebase Client จำลอง และทดสอบ transaction failure จาก Server จริงใน Emulator ไม่อ้างว่าเป็นการทดสอบเครือข่ายบนมือถือจริง
- [ ] สถานะ Apps Script จากงานก่อนคงเดิม Cloud Worker 1 ยังรออัปเดตเป็น 4 ไม่ส่งอีเมล Workflow จริงหรือเปลี่ยนคิว/Logs ใน Migration รอบนี้ ชุดทดสอบ Email เดิมผ่าน

คู่มือ [DUPLICATE_INSPECTION_PREVENTION.md](DUPLICATE_INSPECTION_PREVENTION.md) ผู้ใช้ควร Refresh เว็บเพื่อรับ Client รุ่นใหม่ก่อนบันทึก รุ่นเก่าที่ไม่อัปเดต Slot จะถูก Rules ปฏิเสธ คง ID/ลิงก์/ประวัติเอกสารเดิมทั้งหมด

## Automatic Role-Based Email Notification — 5 พฤศจิกายน 2026

ข้อกำหนดล่าสุดแทนการผูก Notification Routes/Recipients/Machine Assignment สำหรับอีเมลในรุ่นก่อน ส่วนเอกสารย้อนหลังด้านล่างคงไว้เป็นประวัติ ไม่ใช่ขั้นตอนตั้งค่าปัจจุบัน

- [x] Worker 4: Submitted เฉพาะมี X → reviewer ทุกบัญชีที่ Active/Approved; ผลปกติไม่สร้างอีเมล แต่ Workflow/Dashboard เดิมทำงานตามปกติ
- [x] Reviewed → acknowledger ทุกครั้ง รวมผลตรวจปกติ; Returned → เจ้าของเอกสารตาม ownerUid ไม่ส่งให้เจ้าหน้าที่ทั้งบทบาท
- [x] ค้น users/{uid}.roles จริงและอ่าน Firebase Auth ใหม่ก่อนส่ง ตรวจ Google provider/emailVerified/disabled ไม่ใช้อีเมลโปรไฟล์, Cache, UI Role, รายชื่อใน Outbox จากผู้เรียก หรืออีเมลที่ Hardcode
- [x] ผู้รับหลายบัญชีในบทบาทเดียวกันรับทุกบัญชีที่ผ่านการตรวจและตัดอีเมลซ้ำ แบ่งหน้า query ไม่ตัดรายชื่อเงียบ ถ้าเกินขอบเขต/ข้อจำกัด MailApp จะไม่ส่งบางส่วนและแจ้งผู้ดูแล
- [x] ไม่มี valid recipient → Failed/NO_VALID_RECIPIENT พร้อม Notification Log และ Admin Alert ถาวรใน Settings ไม่ถือ Sent ไม่ส่งหาผู้รับสำรองโดยเดา
- [x] Worker อ่านเฉพาะ Audit ที่ commit แล้ว ตรวจ ID/Revision/สถานะ/เวลา ไม่มีการส่งจากการเปิดหน้าหรือ UI click; ดัก normal Submitted ที่ค้างจากรุ่นเดิมก่อน MailApp ด้วย
- [x] Settings ไม่มีฟอร์ม Routes/Recipients/Assignment และไม่มีสวิตช์เปิด Workflow รายเหตุการณ์ ใช้บทบาทจากหน้าผู้ใช้งานและแสดงสถานะ/รายชื่อ/คิว/Logs อัตโนมัติ
- [x] Advanced Settings คงการหยุดฉุกเฉิน (Admin+recent Auth), การตั้งผู้ส่ง/ทดสอบ และ Test; Retry ที่ผลไม่แน่นอนยังต้องตรวจ Sent และยอมรับความเสี่ยงซ้ำ
- [x] เริ่มส่งอัตโนมัติเมื่อ Worker 4/Auth access/Test ของผู้ส่งพร้อมและไม่ emergencyStop; ระหว่างหยุดยัง ingest Audit และเก็บคิว/เดิน Cursor ปล่อยหยุดแล้วส่งต่อ ไม่เริ่ม Cursor ใหม่
- [x] workflowEnabled เดิมคง false เพื่อไม่ให้ Worker รุ่นเก่าส่งด้วยนโยบายเก่า รุ่น 4 ไม่ใช้ค่านี้เป็นสวิตช์ Legacy Routes/Recipients/คิว/Logs ไม่ถูกลบ; นโยบายใหม่ไม่สร้าง Overdue/Acknowledged/Completed เพิ่ม คิวเก่าประเภทเหล่านี้ปิดเป็น SUPERSEDED เมื่อประมวลผล
- [x] Backup เดิมครบ 25 Collections; Restore เพิ่ม emergencyStop=true และล้าง effective/Auth/Test readiness เพื่อไม่ให้เปิดส่งอัตโนมัติจากผลยืนยันเก่า
- [x] ทดสอบ Unit 81 และ Firestore Emulator 38 ผ่าน รวม 4 เหตุการณ์, ไม่มี Audit/ธุรกรรมไม่สำเร็จ, เปลี่ยนบทบาท, Auth ไม่ผ่าน, ผู้รับมากกว่า 20, ซ้ำ/โควตา/CAS/Unknown, หยุด-เปิดคิวต่อ, Backup และ regression ลายเซ็น/PDF/Excel/Import เดิม; lint/build ผ่าน
- [x] ตรวจข้อมูลจริงแบบอ่านอย่างเดียวบน machine-inspection-e3ab5: 5 โปรไฟล์ Google verified, ผู้ตรวจสอบที่ผ่านเงื่อนไข 2 บัญชี ผู้รับทราบ 1 บัญชี Query Role ใช้งานได้ ไม่เปลี่ยน Role/Assignment และไม่ส่งอีเมลในการตรวจนี้
- [x] Deploy หน้าเว็บและ Firestore Rules แล้ว; ตรวจ HTTP และ hash ของ JavaScript บน Hosting ตรง Build และคู่มือใหม่แสดงได้ ดู docs/automatic-role-email-status.json
- [ ] **ยังต้องอัปเดต Apps Script เดิมเป็น Worker 4 และอนุญาต identitytoolkit scope**: Cloud ยังเป็น Worker 1 และยังไม่เปิดส่ง Workflow จริง เครื่องมือ Browser ยังรายงาน Local browser use disabled จึงวางโค้ด/ทำ consent บน Google ไม่ได้ ไม่มีการขอให้เปิด Work Settings ซ้ำ
- [ ] หลังอัปเดต ให้รัน notificationTick ตรวจ workerVersion=4/authLookupReady แล้วตรวจ Inbox จริงทั้ง X, ปกติ (ไม่มีเมล), Reviewed และ Returned การทดสอบจำลองไม่ใช่หลักฐานส่ง Workflow จริง

ไฟล์พร้อมนำไปอัปเดต: apps-script/dist/Code.gs และ apps-script/dist/appsscript.json; ใช้ Apps Script/Trigger ทุก 5 นาทีเดิม ไม่สร้างโปรเจกต์ใหม่และไม่ล้างข้อมูล คู่มือ [EMAIL_NOTIFICATIONS.md](EMAIL_NOTIFICATIONS.md) และ [EMAIL_RECIPIENTS.md](EMAIL_RECIPIENTS.md)

## Default Email Recipient จาก Firebase Auth + UID/Role/Machine Assignment — 4 พฤศจิกายน 2026

- Worker รุ่น 3 แยก FirebaseAuth adapter และ RecipientResolver อ่าน Auth accounts.lookup จริงก่อนส่ง ตรวจ UID/Google provider/emailVerified/disabled ไม่ใช้ users.email ที่ Admin แก้ได้
- Query ผู้รับตาม machineIds ของเครื่องจริง แล้วกรองบทบาท/active/approval ผู้รับ Reviewed คือ Acknowledger ที่รับผิดชอบเครื่องนั้นและไม่ใช่เจ้าของ/Reviewer ไม่มีการส่งให้ทั้งบทบาททั่วโรงงาน
- Returned ใช้ ownerUid ของเอกสารที่ยังมี operator; หัวหน้า/วิกฤตใช้ UID ที่ระบุและยังมี Machine Assignment
- Settings แสดงผู้รับอัตโนมัติ กำหนดเฉพาะอีเมลสำรอง (default/backup/both) หรือภายนอกที่ opt-in ชัดเจน รายชื่ออีเมลเก่าไม่เปิดเป็น external ให้อัตโนมัติ
- เพิ่ม userAuthEmails แบบ Cache แสดงผล เจ้าของ Sync ได้เฉพาะอีเมลใน Google Token ที่ Rules ตรวจ Admin เขียน Cache ของผู้อื่นจาก Client ไม่ได้ Worker ยังคงใช้ Auth จริง ไม่ใช้ Cache ตอนส่ง
- คง MailApp/Provider/Outbox/Event ID/Lock/CAS/Retry/Unknown และ Audit Workflow เดิม เพิ่ม recipientBindings ใน Outbox/Notification Logs อธิบาย UID/Role/Machine/ที่มา
- Rules เปิด Workflow ต้อง Worker >=3, authLookupReady=true และ proof บัญชีสามบทบาทคนละ UID พร้อม Assignment ไม่บังคับ Admin กรอกอีเมลซ้ำ
- Backup v3 รวม 25 Collections อ่านไฟล์เก่าได้ Restore ล้างความน่าเชื่อถือ Auth Cache และ Runtime ต้องตรวจจาก Auth ปลายทางใหม่
- Unit 74 และ Firestore Emulator 38 ผ่าน รวม Assignment/Role ที่ถูกถอน/ผู้รับเครื่องอื่น/Google disabledหรือไม่ verified/อีเมล profile ถูกแก้/Backup/External/ปลอม Cache และ regression PDF/Excel/ลายเซ็น/Workflow เดิม
- อ่าน Auth จริงบน machine-inspection-e3ab5 ด้วยบัญชี CLI โรงงานสำเร็จ 5 profiles ทั้งหมด Google verified; Query machineIds ARRAY_CONTAINS ผ่าน ไม่มีการส่งเมลหรือแก้ Role/Assignment ดู docs/auth-email-cache-dry-run.json
- Deploy หน้าเว็บและ Rules แล้ว ตรวจไฟล์ JavaScript บน Hosting ตรง Build คู่มือใหม่เข้าถึงได้ Sync Cache อีเมล Google จริงให้บัญชีเดิม 5 บัญชีแล้ว โดยไม่เปลี่ยน Role/Assignment และไม่ส่งเมล ดู docs/uid-email-notifications-status.json และ docs/auth-email-cache-applied.json
- โค้ดพร้อมใน apps-script/dist/Code.gs และ appsscript.json ต้องเพิ่ม OAuth scope identitytoolkit และให้เจ้าของ Worker อนุญาตครั้งแรกเพื่ออ่าน Auth
- **Cloud Worker ยังเป็นรุ่น 1, Workflow ยังปิด:** Browser tools รายงาน disabled จึงยังวาง bundle/อนุญาต scope ใหม่หรือทดสอบส่ง Workflow ด้วย Gmail รุ่น 3 จริงไม่ได้ ไม่ขอเปิด Browser ซ้ำและไม่อ้างว่า Deploy เว็บเท่ากับอัปเดต Apps Script
- คู่มือใช้และติดตั้งส่วนที่เหลือ [EMAIL_RECIPIENTS.md](EMAIL_RECIPIENTS.md)


## Unified Machine Import + Print Template — 4 พฤศจิกายน 2026

- Wizard 5 ขั้น อัปโหลด Excel ครั้งเดียว อ่าน Workbook ครั้งเดียว แล้วเตรียม Machine/Checklist/Template Version/Print Profile/Signature Mapping ที่รองรับในชุดเดียว ก่อนยืนยันมี Preview PDF
- เก็บโครงสร้าง Worksheet/Merge/แถว/คอลัมน์/Font/Border/Alignment/Print Area/Page Setup และเซลล์/สูตรที่อ่านได้ใน printProfiles.layoutJson ไม่เกิน 700 KB ยกเว้น Index ไม่ใช้ Storage/Billing
- Robot จับคู่ Renderer/PDF/Mapping ที่ตรวจแล้วอัตโนมัติ Machine แสดง Ready เครื่องใหม่เช่น Erector สร้าง Print Setup Required พร้อม Preview จากข้อมูลที่จัดเก็บ ไม่อ้างว่าพร้อมพิมพ์
- หน้า /forms และ /templates/:id/print เปิดรูปแบบเดิมได้ ไม่มี File Upload มีตัวเลือกปรับระยะ ขนาดกระดาษ เซลล์ ฟอนต์ ความสูงแถว/กว้างคอลัมน์ และการจัดแนว พร้อมตั้งค่าขั้นสูง
- Ready และ Template ที่บันทึกแล้ว immutable การปรับ Ready สร้าง Template Version ใหม่จากข้อมูลเดิม ไม่แก้ Checklist หรือรูปแบบของเอกสารเก่า
- Rules บังคับ Template/Profile/Import Job เชื่อมกันใน Atomic Transaction พร้อม Machine/Source Index/Mapping ปฏิเสธการนำเข้าไม่ครบและป้องกันนำเข้าไฟล์/ชีตเดิมซ้ำหรือกดพร้อมกัน
- เพิ่ม importErrors และ Import Job สำหรับข้อผิดพลาด/การเชื่อมข้อมูลเดิม/การสร้างเวอร์ชันรูปแบบ อ่านประวัติได้จาก Wizard
- Print Setup Required ยังตรวจและลงนามครบ Workflow ได้ เก็บ Snapshot/Audit จริงด้วย mappingId ว่างอย่างชัดเจน ไม่สร้างตำแหน่งปลอม ไม่วางภาพลง PDF ที่ยังไม่ตรวจ Excel ส่งออกข้อมูล/หลักฐานภาพลงนามได้
- Source Metadata อ่านรหัสทรัพย์สินตัวพิมพ์เล็กและเลขต่อท้ายครบ เช่น Erector TD-1900000019-1
- Backup v3 ปัจจุบันครบ 24 Collections เพิ่ม printProfiles/importSources/importErrors อ่าน Backup เก่าได้และตรวจ Profile/Snapshot ที่ยังไม่ผูกตำแหน่ง
- Unit 67 ผ่าน; Firestore Emulator 37 ผ่าน รวมไฟล์ Robot/Erector จริง, XLSX Styles, Import Atomic/ซ้ำ/concurrency, Immutable Ready, Workflow Draft Profile ครบสามบทบาท, Backup และ Excel Receipt ลายเซ็น
- PDF QA Render Robot ก่อน/หลังครบสองหน้าที่ DPI เดียวกันต่างกัน 0 ช่องสี ขนาด 1008×612 pt; Erector Draft สร้างได้ 2 หน้าโดยไม่อ่าน Excel ซ้ำ ตรวจภาพแล้ว ดู docs/unified-import-pdf-qa.json และ docs/qa/unified-import/
- Deploy Rules/Indexes/Hosting แล้ว Migration Cloud สร้าง Print Profile/Source Index และเชื่อม Robot เดิม 1 เครื่องเป็น Ready สำเร็จ ไม่มีข้อผิดพลาด ตรวจ Template/Master fields/Mapping เดิมไม่เปลี่ยน ไม่เขียนเอกสารตรวจ/ภาพลงนาม/Audit รัน Dry Run ซ้ำได้ 0 รายการเพิ่ม
- ตรวจ Cloud หลัง Deploy: เครื่อง/Template/Profile อย่างละ 1, Ready 1, Mapping ผ่าน Validator 1, ลิงก์ครบ หน้าเว็บ HTTP 200 และ JavaScript ตรง Build ล่าสุด คู่มือใหม่แสดงได้ ดู docs/unified-import-cloud-verification.json และ docs/unified-import-migration-applied.json
- Browser tools ยังรายงาน disabled จึงไม่ได้ตรวจ Wizard ด้วย Browser จริง ไม่ขอให้ผู้ใช้สลับ Work Settings ซ้ำ ตรวจ UX มือถือและพิมพ์จริงเพิ่มเติมก่อนตรวจรับ
- ข้อจำกัดที่แสดงต่อผู้ใช้: Draft อาจอ่านฟอนต์/ภาพ/รูปวาด/Printer Features ไม่ครบ และจุดแบ่งหน้าอาจเป็นข้อเสนอจากหัวซ้ำ ต้องมี Renderer/Mapping และการตรวจต้นฉบับครบก่อน Ready ไม่เปิดปุ่มรับรอง Ready สำหรับ Layout ที่ยังไม่รองรับ
- คู่มือและขั้น Migration: [UNIFIED_IMPORT.md](UNIFIED_IMPORT.md) ไฟล์ PDF ใหม่ output/pdf/unified-robot-preview.pdf และ output/pdf/unified-erector-draft.pdf ไม่เขียนทับ PDF อ้างอิง


## ปรับ Google Reauthentication เป็น 2 ชั่วโมง — 4 พฤศจิกายน 2026

- ผู้ใช้แก้ข้อกำหนดจาก 300 เป็น 7,200 วินาที ใช้เหมือนกันทั้ง Frontend และ Firestore Rules; Safety Margin 10 วินาที จึงขอ Popup เมื่ออายุการยืนยันถึง 7,190 วินาที
- verifySignature รอ Auth Persistence/คืนสถานะบัญชี ตรวจ ID Token auth_time ไม่ใช้ issuedAt/เวลาที่ Refresh Token หรือ timestamp ที่ตั้งเอง
- ทุก Component ใช้ in-flight Promise กลาง จึงไม่เปิด Popup ซ้อนกัน ตรวจ Token/UID หลัง Reauthentication ก่อนอนุญาตให้เขียน และปล่อย lock หลังสำเร็จ/ยกเลิก/ผิดพลาด
- ครอบคลุมส่งตรวจ รับรอง รับทราบ เปลี่ยนลายเซ็นหลัก และงาน Admin ที่เรียก helper เดียวกัน ไม่เปลี่ยนรายการตรวจ Workflow และข้อมูลลายเซ็น/Audit
- Unit 61 ผ่าน และ Firestore Integration 32 ผ่าน รวมช่วง 2 ชั่วโมง, การส่งงานด้วย auth_time อายุ 1 ชั่วโมงพร้อม Signature/Audit จริงบน Emulator, concurrency, cancellation/retry และไม่ใช้ token issuance แทน authentication
- Deploy Rules/Hosting สำเร็จ ตรวจหน้าเว็บและ Hash ของ JavaScript ที่เผยแพร่ตรง Build รุ่นนี้ เวลา 15:42 น. หลักฐาน `docs/reauth-two-hour-qa.json`
- ผู้ใช้แจ้งจะทดสอบ Google Login บนเว็บ Deploy ด้วยตนเอง จึงยังไม่อ้างว่าทดสอบ Popup บน Google จริงครบในรอบนี้


## Authentication / RBAC / User Management / Email Worker 2 — ล่าสุด 4 พฤศจิกายน 2026

- แก้การเปิด Google Popup ทุกการกระทำ: ตรวจ Token authTime ใช้การยืนยันเดิมต่ำกว่า 7,190 วินาที (2 ชั่วโมง เผื่อส่งข้อมูล 10 วินาที) (Rules ยังบังคับต่ำกว่า 7,200 วินาที) การดูหน้า/สลับบทบาท/บันทึก Draft ไม่ยืนยันใหม่ มี Shared Session / Personal Persistence ในหน้าโปรไฟล์ และการยกเลิก Popup ไม่ล้างค่าฟอร์ม
- บัญชีใหม่เป็น Pending/inactive/ไม่มีบทบาท ต้องให้ผู้ดูแลอนุมัติ นโยบายนี้แทน auto-operator ด้านล่างจากรุ่นก่อน โดยไม่เปลี่ยน UID/สิทธิ์บัญชีเดิม
- เพิ่มเมนู/Dashboard และ URL guard ตามบทบาท ผู้มีบทบาทเดียวเข้าหน้าทำงานโดยตรง ผู้ดูแลไม่มีสิทธิ์ลงนามอัตโนมัติ
- หน้า `/settings/users` ค้นหาผู้ใช้จากหน้าที่โหลด อนุมัติ/ระงับ กำหนดหลายบทบาท/Admin แผนก เครื่องรับผิดชอบ และอีเมลได้ มีประวัติก่อน/หลังพร้อมผู้แก้/เวลาใน `/settings/audit`
- Rules บังคับ Profile + User Access Audit + Admin Counter เป็น Transaction เดียว ปฏิเสธยกระดับสิทธิ์ตนเองและป้องกันปิดผู้ดูแลคนสุดท้าย Bootstrap ตัวนับ Cloud จากผู้ดูแลเดิมแล้ว ไม่แก้บทบาทลงนาม
- บัญชี machine.inspection.notify@gmail.com ยังคงเป็น Active Admin หน้า [จัดการผู้ใช้](https://machine-inspection-e3ab5.web.app/settings/users) พร้อมให้กำหนดสิทธิ์เองหลังแต่ละบัญชีลงชื่อครั้งแรก
- Worker 2 เพิ่มผู้รับสำรองตามแผนก สวิตช์เหตุการณ์ หัวข้อ Reviewed รอรับทราบ อีเมลสรุป Acknowledged/Completed แบบเลือกเปิด และตรวจผู้รับก่อนเปิด Workflow; UI กรอง Pending/Sent/Failed/Retry ได้
- Backup v3 ปัจจุบันครบ 21 Collections เพิ่ม userAccessLogs/accessControl/notificationDepartments อ่านไฟล์เก่าได้และตรวจตัวนับ Active Admin หากมี
- Unit 61 ผ่าน; Firestore Emulator Integration 32 ผ่าน รวม atomic admin change/last admin/pending signup/หมดอายุการยืนยัน/Draft/RBAC/Workflow/ลายเซ็น/Backup เดิม Lint และ Production Build ผ่าน Rules/Hosting รุ่นใหม่ Deploy แล้ว
- Cloud verification หลัง Deploy รุ่นสุดท้าย เวลา 15:24 น.: Active Admin จริง 1, Workflow ยังปิด, Worker Cloud ยังเป็นรุ่น 1, heartbeat 15:24 น. lastError ว่าง หน้าเว็บและคู่มือรุ่นล่าสุดตอบ HTTP 200 ดู `docs/auth-rbac-cloud-verification.json`
- **ยังไม่ครบการตรวจรับ:** เครื่องมือ Browser รายงาน disabled ทั้งที่ผู้ใช้ยืนยันเปิดอยู่ จึงยังไม่ได้อัปโหลด Worker 2 แทนรุ่น 1 หรือทดสอบ Persistence/Popup/หลายบัญชีจริงครบ ไม่ขอให้ผู้ใช้สลับตั้งค่าซ้ำ โค้ดพร้อมที่ `apps-script/dist/Code.gs` คู่มืออัปเดต Worker เดิมอยู่ใน [AUTH_RBAC.md](AUTH_RBAC.md)
- Workflow Notifications จริงยังปิด รอตั้งผู้รับ/อีเมลหัวหน้าและทดสอบหลายบัญชีบน Cloud ไม่มีการเดาผู้รับหรือส่ง Workflow test เพิ่มเอง ไม่แก้ข้อมูลรายการตรวจ/ลำดับ/สูตร/ลายเซ็น/PDF/Excel ในรอบนี้


## ประวัติ Email Notification — ก่อนปรับ Authentication/RBAC รอบล่าสุด (4 พฤศจิกายน 2026)

- MailAppบัญชีใหม่ machine.inspection.notify@gmail.com→pawaris2020@gmail.com ผ่านทั้งBootstrap10:50น.และคิวFirestoreจริง13:17น. ผู้ใช้ยืนยันได้รับทั้งสองฉบับ ดู docs/email-notification-live-test.json
- InitializeFirestoreจริงสำเร็จในโปรเจกต์machine-inspection-e3ab5 หลังเปิดAPIตามผู้ใช้อนุญาตและผู้ใช้สร้างฐานข้อมูล(default)ที่asia-southeast1 ยังคงSpark ไม่เปิดBillingหรือเพิ่มIAM
- คิวจริงSent/attempts1/uncertainfalse รันEventเดิมซ้ำแล้วไม่ส่งเพิ่ม เก็บOutbox/Logsพร้อมผู้ส่ง/ผู้รับ/EventID/เวลา
- Worker/Notification Logic/Email Providerแยกกัน อ่านAuditหลังWorkflowสำเร็จ ไม่มีpublicWebhookหรือSecretในReact ไม่แก้Transactionหลัก
- เพิ่มSettings/Routes/Recipients/Runtime/TestLimitsและUIจัดผู้รับตามเครื่อง/บทบาท เลือกรายการXวิกฤต ทดสอบ ดูประวัติ/Retry; MailAppผลไม่ชัดเจนพักUnknown ไม่อ้างexactly-once
- ติดตั้ง Scheduled Trigger ทุก5นาทีหนึ่งรายการ Indexesทั้ง8รายการ Enabled แล้ว Time-drivenรอบ13:39น.และ Manual Tick13:40น.สำเร็จ มี Google LockService Server Error ชั่วคราวรอบ13:44น. และ heartbeat กลับมาทำงาน13:59น.
- Deploy Rules/Indexes/Hosting ด้วยบัญชีโรงงานแล้ว เปิด Google Sign-in และสร้างผู้ดูแลบัญชีผู้ส่งตามที่อนุญาต โดยไม่มีบทบาทลงนาม Workflow หน้าเว็บอ่าน Settings/Outbox/Logs จริงได้ ปุ่มทดสอบผ่าน reauthentication เข้าคิว14:01น. และ Time-driven Trigger ส่งสำเร็จ14:04:21น. ครั้งเดียว ตรวจ Outbox/Logs และ heartbeat14:09น.ไม่มี lastError ดู docs/notification-cloud-verification.json
- เพิ่มตามผู้ใช้เลือก: Google ที่ยืนยันอีเมลแล้วทุกบัญชีลงทะเบียน operator อัตโนมัติด้วย Transaction และ Rules ผู้ตรวจสอบ/ผู้รับทราบ/admin กำหนดแยก ไม่เขียนทับบทบาทเดิมหรือเปิดบัญชีที่ระงับใหม่
- Unit49และFirestoreEmulator29กรณีผ่าน รวม self-registration, ปลอมสถานะ/ผู้รับ/บทบาท/Cooldown/Retry และ ErrorแบบstreamingREST; lint/buildผ่าน ตรวจ regression ลายเซ็น/PDF/Excelเดิม
- การลงทะเบียน Google ใหม่ผ่าน service จริงบน Emulator และ Deploy Rules/Hosting แล้ว ยังไม่ได้ตรวจด้วยบัญชี Google ที่สองใน Browser บน Cloud; การเข้าเว็บของ admin และการส่ง Test จากปุ่มเว็บตรวจจริงแล้ว
- Backupv3รวมคิว/ประวัติและตั้งค่า RestoreปิดWorkflow/พักคิวไม่Replay อ่านv1/v2ได้
- Workflowแจ้งเตือนจริงยังปิด ต้องตั้งผู้รับเครื่องจักร/บัญชีเจ้าหน้าที่และตรวจCloudWorkflowก่อนเปิด ดู [EMAIL_NOTIFICATIONS.md](EMAIL_NOTIFICATIONS.md)

## ปรับ PDF ล่าสุด: จับคู่ “ป้อนกล่อง.pdf” (4 พฤศจิกายน 2026)

- ข้อกำหนดรอบนี้แทนค่า14/12ptตรงใน PDF รอบก่อน ใช้ขนาดหลัง Export ที่วัดจริงประมาณ9.594/8.275pt และเก็บขนาดอื่นตามตำแหน่งในอ้างอิง
- ใช้ reference vector/text streams ใน Generatorเดิม ไม่วาด/scaleพื้นหลังซ้ำ รักษา MediaBox/CropBox1008×612pt สองหน้า ตำแหน่งหัว/ตาราง/หมายเหตุ/เลขหน้าตามไฟล์จริง
- วัดพิกัด pt มุมซ้ายบน: ตาราง12.84–977.04,บน107.64,วันที่เริ่ม467.40,31ช่อง×16.44,แถวหน้า1สูง25.56 หน้า2สูง35.76/36.00,เส้น0.72 สี#92D050
- รักษา Angsana New Regular/Bold ที่ฝังจริง; เลขหน้า Calibri/Tahoma ตามอ้างอิง ฝัง fullAngsanaเพิ่มสำหรับข้อมูลใหม่ ไม่ใช้ฟอนต์สำรอง
- คงการตัดบรรทัดของอ้างอิง รายการ3ชื่อ/รายการ11เกณฑ์/รายการ16วิธีตรวจสองบรรทัด เดือนจริงบรรทัดเดียว หัวเวลาสองบรรทัด
- ลายเซ็นยึดแถวบทบาท/คอลัมน์วัน/ขีดชื่อที่วัดใหม่ Snapshot/Mapping/Workflow/ข้อมูลรายการ/สูตร/Excelเดิมไม่เปลี่ยน ผู้ใช้ยืนยันให้ใช้ภาพสังเคราะห์ทดสอบก่อน
- ผลตรวจไฟล์ใหม่: เส้นหลักคลาด0pt; Render144DPIครบสองหน้า เปรียบเทียบข้างกันและซ้อน50% พบ0พิกเซลต่างนอกช่องเดือน/ปีที่เป็นข้อมูลจริง ดู docs/reference-matched-export-audit.json และ docs/reference-visual-comparison.json
- ตรวจPDFมีลายเซ็นสังเคราะห์ทั้งสองหน้า ภาพอยู่เฉพาะวันที่3และช่องสรุป ไม่มีภาพวันอื่น ไม่ทับข้อความ ภาคผนวกเดิมยังเลือกเพิ่มได้
- เก็บป้อนกล่อง.pdfและfactory-inspection-f14.pdfเดิม ไม่เขียนทับ สร้าง output/pdf/factory-inspection-reference-matched.pdf และภาพเทียบใหม่
- Unit36กรณี/lint/buildผ่าน (เพิ่มตรวจ content streams/MediaBox/CropBox/Calibri–Tahoma/พิกัดจริงเทียบอ้างอิง); ยังไม่ได้พิมพ์เครื่องจริงหรือทดสอบลายเซ็นบุคคล ดู [PDF_TYPOGRAPHY.md](PDF_TYPOGRAPHY.md)

บันทึกการตรวจ PDFก่อนหน้า14/12ptและLegal/font substitutionด้านล่างเป็นประวัติ ไม่ใช่รูปแบบปัจจุบัน

## Requirement เพิ่มเติม: Signature Management

- พัฒนาต่อในโปรเจกต์เดิม: วาดด้วย Pointer Events / อัปโหลด PNG, JPG, WebP / PNG โปร่งใสสูงสุด 24 KB
- เพิ่มลายเซ็นหลักแยกตาม UID และบทบาท พร้อมเวอร์ชันถาวร, Snapshot ตอน Submitted/Reviewed/Acknowledged, และ Audit metadata
- แยกภาพลายเซ็นหลักส่วนตัวจาก Snapshot ที่ผู้อ่านเอกสารมีสิทธิ์เห็น ใช้ Firebase Google reauthentication และ Rules แทน PIN ที่ตรวจเฉพาะ Frontend
- ใช้ไฟล์ `MA-07 Robot ป้อนกล่อง.xls` ฉบับไม่มี `(1)` ตามที่ผู้ใช้ยืนยันให้ใช้อ้างอิง; ตรวจแถวจริง 20–22/41–43 และ G–AK, ไม่วางภาพลงแถว 23/33 ที่เป็นหัวตาราง
- เพิ่ม Signature Mapping แบบ immutable ต่อ Template Version, PDF/Excel/Print Preview ใช้ภาพ Snapshot ของเอกสาร ไม่อ่านลายเซ็นหลักปัจจุบันมาแทน
- Backup v2 รวม 11 Collections พร้อมตรวจความสัมพันธ์ของภาพ/เวอร์ชัน/Audit และอ่าน Backup v1 ได้ ดูแผนพัฒนาและข้อจำกัดใน [SIGNATURE_MANAGEMENT.md](SIGNATURE_MANAGEMENT.md)
- Unit 27 และ Firestore Emulator integration 20 ผ่าน รวม signed Backup/Restore, เปลี่ยนภาพหลักไม่เปลี่ยนเอกสารเก่า, อ่านใหม่หลังบันทึก, สลับภาพคนอื่นใน Atomic approval ถูกปฏิเสธ และ Workflow ครบสามบทบาทที่มีผล 32 ข้อ
- Browser ทดสอบ Pointer drawing/Preview/ล้าง และเลือก PNG/JPG/WebP จริง ภาพถูกแปลง/ลดขนาดเป็น PNG; ตรวจ Layout 1280px และ 615px ไม่มี horizontal overflow การสัมผัสด้วยนิ้วและหน้าจอ 375px ของหน้าลายเซ็นยังต้องตรวจรับเพิ่มเติม
- ตรวจภาพ PDF ทั้งสองส่วนและ Excel ผ่าน LibreOffice: เฉพาะวันที่ 3 ของข้อมูล QA มีภาพ วันอื่นว่าง ช่องสรุปไม่ทับข้อความ; ภาพขนาดใหญ่ในภาคผนวก/ชีตลายเซ็น ไม่มีลายเซ็นบุคคลจริงในข้อมูล QA
- แก้การอ่านรหัส `%2F` จาก URL ที่ Router เปลี่ยนเป็น `/` ในหน้า Template/Mapping/Inspection ทดสอบผ่าน Router จริง และเปิด Mapping Preview ทั้ง 1/2 และ 2/2 ใน Browser ได้แล้ว
- ยังไม่มี Firebase ของโรงงาน จึงยังไม่ทดสอบการบันทึก/Refresh ลายเซ็นผ่าน Browser บน Cloud หรือ Google reauthentication จริง การเลือกบทบาท/ภาพไม่ใช่หลักฐานตัวตน; รุ่นนี้ยืนยันบัญชีผ่าน Auth/Rules ไม่ใช่การตรวจลายมือหรือ PKI

อัปเดต 3 พฤศจิกายน 2026 — **พัฒนา Source Code และผ่านการทดสอบภายในเครื่องแล้ว แต่ยังไม่ผ่าน Acceptance Criteria ของ Production ทั้งหมด**

## ประวัติผลทดสอบก่อนเชื่อม Cloud — 3 พฤศจิกายน 2026

| Phase | ผล / หลักฐาน |
|---|---|
| 1 Analysis | อ่าน BIFF .xls จริงครบ4ชีต รวม3ชีตซ่อน, สกัด16ข้อครบ4กลุ่ม/35นาที, ตรวจSETUP records Legalแนวนอน, บันทึกทุกเซลล์/merges/rows/columns/sourceHash ใน docs/workbook-analysis.json |
| 2 Foundation | React19/Vite7/TypeScript/Tailwind4, Router, UIภาษาไทย responsive, Google Auth/allowlist, Firestore Rules/Indexes, .env.example และ Firebase Hosting config |
| 3 Core | Import .xls/.xlsx + Mapping/Preview/validation/duplicate checks, version immutable, Masterแก้ข้อมูล/active, แบบฟอร์มจากTemplateจริง, actual minutes, X note, saveDraft/service transactions/revision conflict ผ่าน Emulator |
| 4 Workflow | Draft→Submitted→Reviewed→Acknowledged→Completed และReturned→แก้→ส่งใหม่ ผ่าน Emulator, deny unauthorized/self-role-escalation/forged-signature/locked-result/audit-edit, server timestamps, reauthentication hook, pagination |
| 5 Reporting | DashboardตามบทบาทจากFirestore query, ประวัติ/filter/กราฟ/สรุปตามเครื่อง, PDF backgroundจากต้นฉบับLegal2หน้า + Appendix, ExcelเติมTemplate + data sheet, blank report generation และ mixed-version/duplicate-day guards ผ่าน Unit Tests |
| 6 Handover | คู่มือครบ7ไฟล์, Backup JSON validation/timestamp roundtrip, CLI backup→dryrun restore→restoreจริง→ปฏิเสธoverwrite ผ่าน Emulator, GitHub CI configuration (ยังไม่ได้รันบนGitHub) |

- `npm test`: 27 Unit Tests ผ่าน (เดิม 16 + Signature 10 + Route 1: PNG/dimensions, aspect ratio, Source Mapping, stage/date gating, Snapshot validation, PDF/Excel images และ Backup v1 compatibility)
- `npm run test:rules:run`: 20 Integration Tests ผ่านบน Firestore Emulator v1.22.0 + Java21 รวม actual repository service, import duplicate,32ข้อครบ Workflow, สิทธิ์ลายเซ็น, immutable versions/mapping/snapshots และ signed Backup/Restore จริง
- `npm run lint`: ผ่าน
- `npm run build`: TypeScript + Production Build ผ่าน (ตรวจซ้ำหลังแก้รอบสุดท้าย)
- Browser QA: หน้าเลือกบทบาท, Dashboardempty state,เครื่องจักร,ฟอร์ม16ข้อ,เลือกXแสดงรายละเอียด,Importไฟล์จริง→4ชีต→Preview16ข้อ/35นาทีและปุ่มบันทึกล็อกเมื่อไม่มีสิทธิ์; ฟอร์ม375pxไม่มีhorizontal overflow
- PDF visual QA: ตรวจภาพต้นฉบับที่แปลงตรง4หน้า, ปรับPrint Areaเป็น2หน้าแล้วตรวจทั้ง2หน้า และตรวจoverlayผลทดสอบ บันทึกความแตกต่างใน docs/EXCEL_ANALYSIS.md
- Browser PDF QA: สร้างและดาวน์โหลด PDF ได้จริง ตรวจ Render ชื่อไทย/หมายเหตุหลายบรรทัดใน Appendix แล้ว; ตรวจ Excel output ด้วย LibreOffice และบันทึกความต่างของฟอนต์/กรอบเลขหน้า
- Production Build พร้อม CSP: ใช้ PDF.js แสดง Preview และเปลี่ยนหน้าระหว่าง 1/2 และ 2/2 ได้จริง ไม่พบ Console error ในรอบตรวจนี้
- npm audit --omit=dev: high/critical 0, moderate9ในต้นไม้ExcelJS ดู MAINTENANCE.md ไม่อ้างว่าปลอดช่องโหว่

## สิ่งที่ยังต้องตรวจรับก่อน Production — สถานะล่าสุด

1. Authentication/RBAC รุ่นล่าสุดต้องทดสอบ Refresh/ปิดแท็บ/เปิดใหม่ทั้ง Personal และ Shared, หมดช่วง recent authentication, ยกเลิก Popup แล้วข้อมูลฟอร์มอยู่ครบ และระงับบัญชีระหว่างเปิดหน้า ด้วย Browser จริง
2. ตรวจ Draft → Refresh → Submit → Return → แก้ → Review → Acknowledge → Complete ด้วยบัญชีโรงงานสามบัญชีที่ผู้ดูแลกำหนดจริง พร้อมทดสอบหลายอุปกรณ์/เครือข่ายขัดข้อง/การแข่งขันแก้ไข
3. อัปเดต Apps Script Worker 2 ที่เตรียมไว้แทน Worker 1 เดิม ไม่สร้าง Trigger ซ้ำ ตรวจ Runtime/Test/ผู้รับและทดสอบ Workflow ก่อนเปิดแจ้งเตือนจริง ไม่มีอีเมลหัวหน้ากำหนดไว้แทนเอง
4. PDF Robot จับคู่ต้นฉบับ 2 หน้า 1008×612 pt และ Angsana New ตาม PDF อ้างอิงแล้ว แต่ยังต้องพิมพ์ F14 ด้วยเครื่องโรงงานและลงชื่อรับรองแบบจริง Excel ต้องตรวจด้วย Microsoft Excel รุ่นโรงงานด้วย
5. เครื่องอื่นอีก 17 เครื่องต้องวิเคราะห์ Template/Mapping/Print Profile และตรวจรับรายเครื่อง Print Profile ที่ตรวจแล้วมีเฉพาะ Robot เดิม
6. ซ้อม Recovery บน Cloud ของโรงงานพร้อม Auth UID/IAM เดิม Backup JSON ไม่รวม Firebase Auth/IAM/env/Hosting และไม่ใช่ Atomic Snapshot ต้องพักงานระหว่างสำรอง/กู้คืน
7. ทดสอบนิ้ว/ปากกามือถือและแท็บเล็ตจริง สร้าง/อัปโหลดลายเซ็น Refresh และตรวจเอกสารเก่าไม่เปลี่ยนหลังแก้ลายเซ็นหลัก ทดสอบใน Emulator ผ่านแล้วแต่ไม่แทนการตรวจอุปกรณ์จริง
8. ยังไม่มี Offline Draft/ภาพประกอบ/หลายกะต่อคนต่อวัน (หนึ่งใบต่อ UID+เครื่อง+Template+วัน) Master จำกัด 100 เครื่อง และสถิติ Dashboard อ้างหน้าข้อมูลที่โหลด ไม่ใช่ทั้งฐานอัตโนมัติ
9. Directory/เส้นทางอีเมลและโปรไฟล์ผู้รับผิดชอบต้องดูแลให้ตรงคนจริง แผนก/เครื่องที่มอบหมายยังเป็นข้อมูลรับผิดชอบ ไม่ใช่ขอบเขตสิทธิ์อ่านรายเครื่อง
10. Source directory ยังไม่เป็น Git repository และยังไม่มีหลักฐาน GitHub CI ทำงานจริง ต้องกำหนดที่เก็บ Source ของโรงงานและผู้ดูแลสำรอง ติดตาม Quota/Dependency ตามคู่มือโดยไม่เปิด Billing เอง

## การตรวจรับที่คงค้าง

- [x] กำหนด Project โรงงานและผู้ดูแลหลัก เปิด Google Sign-in
- [x] Deploy Rules/Indexes/Hosting และหน้าแก้สิทธิ์ Admin; Bootstrap ตัวนับจากบัญชีเดิม
- [x] ส่งอีเมล Test ผ่านคิว Cloud และ Trigger เดิมสำเร็จ ผู้ใช้ยืนยันรับแล้ว
- [x] Unit 61 / Firestore Emulator 32 / lint / build ผ่าน รวมสิทธิ์อ่าน Backup ครบ 21 Collections จาก Web Admin
- [ ] กำหนดผู้ดูแลสำรอง/บทบาทจริง หลังแต่ละบัญชีลงชื่อครั้งแรก
- [ ] ทดสอบ Workflow/ลายเซ็น/Authentication UX ด้วยสามบัญชีจริงและอุปกรณ์โรงงาน
- [ ] อัปเดต Worker 2 / ตั้งผู้รับทั้งหมด / ตรวจ Inbox Workflow หลายขั้นก่อนเปิดจริง
- [ ] ตรวจ PDF/Excel และพิมพ์ F14 จริง ลงชื่อรับรองรูปแบบ
- [ ] Backup/Restore บน Recovery project และกู้ Auth UID/IAM ครบ
- [ ] ประเมิน Dependency/โควตาและส่งต่อ Source/สิทธิ์ควบคุมระบบให้โรงงาน

### 2026-11-07 — Closer XLS export dimensions

- Recovered XLS row heights (including BIFF ROW records), column widths and page setup from the hash-verified archived source during Excel export, including for older saved profiles. Restored the workbook Normal font because Excel column-width units depend on it. Kept the existing UI and signature/export mapping.
- Checked MA-07 Closer.xls against a synthetic empty export: one form sheet, column B width 21.42578125, row 3 height 26.25 pt, row 4 height 23.25 pt, Cordia New 14 Normal font and original print settings. The previous output used Calibri 11, 20 pt rows and forced 47% scaling.
- Validation: 16 original-form tests, 5 bulk workflow tests, relevant lint and the live UI production build passed. LibreOffice rendered the new workbook as two Legal landscape pages. Pixel-perfect fidelity and rich-text runs still need verification in the factory Excel and printer. The QA workbook does not contain inspection results.
- Deployed only Firebase Hosting from work/live-ui-base; no Firestore data or rules were changed.

### 2026-11-07 — Windows font investigation (not deployed)

- A Windows screenshot still shows text clipping despite preserved numeric row heights, widths and font names. The previous Mac-only check was insufficient. Root cause is not yet confirmed.
- Prepared a candidate change to preserve the source BIFF font family and charset in reconstructed XLSX output, including recovery from archived XLS for old profiles. The Closer original-form regression, relevant lint and staged build passed. The candidate has not been deployed or verified in Windows.
- A synthetic workbook at work/qa/closer-windows-font-check.xlsx is available for comparison with the original XLS in the same Windows Excel installation. If both show clipping, check the installed Angsana New version and Windows font substitution; if only the reconstructed workbook clips, compare Excel rendering and missing XLS attributes further. Do not claim success before this comparison.

### Windows follow-up

- User confirmed the font-family/charset trial still clips in Windows and original row 8 is 36 pt. The issue is not solved. A 1.5x-height trial is diagnostic only; LibreOffice print preview expanded the original two-page form to four pages, so it must not be deployed as a fix. Windows Excel and original printing still require validation.

### 2026-11-07 — Closer Windows Excel compatibility deployed

- User confirmed the 1.5x row-height trial no longer clipped on Windows and chose two printed pages with smaller print. Applied the adjustment only to machine TD-1900000019-2, Closer-2024, and the exact archived source hash c38c93f3fee91736c7c6bb866799a885aced7418cdcb7b840af4484bc88a8c64. Original template and inspection data remain unchanged.
- Fit to one page wide and two pages tall, retaining the existing row break and using the resized layout when positioning existing signature snapshots. PDF generation logic is unchanged. Windows print scaling has not yet been validated on the factory printer.
- Retrieved and verified the archived source read-only; a synthetic signed export contained 12 images and day-3 X in the expected cell. LibreOffice printed two Legal landscape pages with signatures and results visible. Font appearance/print geometry may differ in Windows. All 17 original-form tests, targeted lint, stage type check and production build passed; Firebase Hosting deployed from work/live-ui-base and served the updated asset.

### 2026-11-07 — Windows form audit (read-only for production)

- Inspected all 18 factory XLS originals in MA-02, selecting the visible inspection form sheet. Created 11 simulated signed XLSX exports from those files plus one for the separately versioned Closer source currently saved in Firestore. Inspection results, identities and signatures in these samples are synthetic.
- The folder copy of Closer repeats item 7 but the active archived version differs and was tested separately. Six other folder files could not produce a complete simulated export using the default import process: EBI, Filler, Labeller and Wrapping report unsupported XLS objects; Robot 4 in 1 lacks a detected asset code; weighing has duplicate item numbers in the tested range. These observations do not establish the state of any other already-imported version.
- All eleven generated exports had one sheet, day-three X in I8 and 6 or 12 synthetic signature images. Closer's synthetic archived-template export was tested separately. Each output was rendered using LibreOffice on Mac; these are not Windows Excel results. Some print into extra pages in LibreOffice and source XLS can also exhibit extra pages, so Windows Excel and factory printing remain unverified. Only the Closer row-height trial was confirmed by the user on Windows.
- Files with multiline Angsana in short rows were flagged as candidates, not confirmed clipping. Full report and UTF-8 test bundle: work/qa/windows-audit/รายงานตรวจ Windows.md and work/qa/factorycheck-windows-test-samples.zip. No production forms, Firestore data, UI or deployment were changed during this audit.

### Latest correction — source dimensions and signing roles

- Removed the Closer-specific 1.5x row expansion and forced 2-page Excel scaling at the user's explicit request to retain source dimensions. Existing XLS row heights and page setup are again preserved. This does not prove Windows Excel clipping is resolved.
- Original-form mapping now separates summary signing rows from daily labels. Operator/reviewer daily signatures use the explicit source label rows; acknowledger signs summary only. Robot PDF's daily coordinates were separately corrected against the original F21/F22 and F42/F43 labels. Signing workflow, snapshots and audit records are unchanged.
- Excel summary pictures are anchored to the right edge of their own cells; daily pictures are narrower and anchored within their date cells. Updated both main source and the deployed old-UI staging source.
- 28 focused tests, lint, type check and production build passed. Generated a synthetic Closer PDF of two 1008x612 pt pages, rendered and visually checked both pages; daily signatures are on rows 22/23 and 52/53 and acknowledger summary-only. Original page/row values are preserved in XLSX. Exact visual equivalence to a PDF printed from Windows Excel remains unverified; a Windows-exported reference PDF is needed for a strict overlay comparison.

- Hosting deployment completed from work/live-ui-base after the signature correction.
