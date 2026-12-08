# FactoryCheck — Phase 2 Workflow Refactor

วันที่ 7 พฤศจิกายน 2026 (Asia/Bangkok) — **แก้และทดสอบในเครื่องแล้ว ยังไม่ deploy และยังไม่รับรองการพิมพ์จริงทุกเครื่อง**

## ตรวจ Phase 1 จากสิ่งที่มีอยู่จริง

โฟลเดอร์ `/Users/triratwongsit/Thanapakdee/factory-inspection` ไม่มี Git repository เก็บสำเนาก่อนแก้ใน `work/phase2-before/` และรายการ hash ของโค้ดที่เปลี่ยนใน `docs/qa/phase2/change-manifest.json` ไม่สร้างแอปใหม่

พบโค้ดหน้าแรกตามบทบาท เมนูแยก admin การ์ดงานค้าง ปุ่มตรวจ / X ฟอร์มไม่มีช่องนาที ตัวกันออกจากฟอร์ม และหลักฐาน Phase 1 จริง ก่อนเริ่มแก้ unit tests ผ่าน 102/102 การทวน Chromium หลังแก้ผ่าน 13 กลุ่มเดิม รวมหน้าจอ 320/375px, drawer/focus, direct URL, ถอนสิทธิ์, ข้อมูลคงอยู่หลังยกเลิกออกจากหน้า และ offline → reconnect → save ไม่มี page runtime error ดู `docs/qa/ux-phase1/phase1-browser-results.json`

Phase 2 ไม่เปลี่ยน routes, role navigation, dashboard, repository workflow, signature service, Gmail/Apps Script หรือดัชนี Firestore สิทธิ์ operator/reviewer/acknowledger/admin, snapshots, anti-duplicate slots และ audit เดิมยังผ่าน regression tests

## สิ่งที่มีอยู่ก่อน Phase 2 และสิ่งที่แก้เพิ่มจริง

ระบบเดิมมีการนำเข้าครั้งเดียว เก็บ SHA-256/ต้นฉบับแบ่งส่วน และส่งออกแบบฟอร์มชีตเดียวอยู่แล้ว รอบนี้ตรวจและต่อยอดเส้นทางจริง ไม่ได้อ้างว่าสร้างทั้งหมดใหม่

- Reports อ่านต้นฉบับที่เก็บไว้ก่อนส่งออกทั้ง XLS/XLSX รวมทางแยก export เดิม ตรวจ source hash อีกครั้งก่อนใช้ไฟล์ ไม่ใช้ฟอร์มเครื่องอื่นแทน
- เพิ่มปุ่มดาวน์โหลดต้นฉบับในหน้ารายงานเป็นทางออกเมื่อการแปลงยังไม่ครบ ชื่อปุ่มและข้อความระบุว่า **ยังไม่มีผลตรวจหรือลายเซ็นจากระบบ** ไฟล์นี้คือไฟล์เดิมตาม hash อาจมีหลายชีตตามต้นฉบับ จึงแยกชัดเจนจากปุ่มส่งออกผลตรวจที่ต้องมีชีตเดียว
- ตรวจขนาดไฟล์ก่อนอ่านเข้าสู่หน่วยความจำ จำกัด 4 MiB; ตรวจ metadata จำนวนส่วน/ขนาด/hash ก่อนสร้าง Firestore reads จำกัดไม่เกิน 32 ส่วน ข้อมูลแต่ละส่วน 128 KiB ก่อน base64 ไม่ตัดไฟล์ทิ้ง
- แก้ตัวอ่าน OpenXML ที่จับ self-closing XF/border ผิดจน style index เลื่อน ทำให้ F5 ไม่ wrap และ Preview ของ Erector XLSX ล้มเหลว เพิ่มการตาม workbook relationship แทนเดา `sheetN.xml` และเก็บสีตัวอักษร RGB เช่น footer สีแดง
- ล้างช่องความผิดปกติที่ mapping ระบุไว้ก่อนเติมรายงานเดือนใหม่ ป้องกันข้อความจากเดือนเก่าติดมา ไม่แตะคอลัมน์เวลามาตรฐาน
- ล็อกตัวเลือกเครื่อง/เดือน/เวอร์ชันขณะสร้างรายงาน ปรับข้อความให้ไม่บอกว่าตรงต้นฉบับหรือพร้อมพิมพ์เพียงเพราะ renderer สร้างไฟล์ได้
- คงช่องวันที่ 1–31 เป็น `/`, `X` หรือว่างเท่านั้น ไม่มีนาทีจริงใน UI/ช่องรายวัน คงข้อมูล minutes ของ legacy ในฐานข้อมูลและคอลัมน์เวลาที่ควรใช้เดิม
- ไม่สร้างชีต “ผลตรวจและการลงนาม” หรือ “ลายเซ็นเอกสาร” ในการส่งออกผลตรวจ ไม่ลงภาพลายเซ็นก่อนสถานะที่ลงนามแล้ว และใช้ immutable snapshots ตามเดิม

## Google Sign-in / Reauthentication — ค่าล่าสุด 1 ชั่วโมง

ตรวจพบค่าก่อนเริ่มงานเป็น **7200 วินาที** ทั้ง client และ `freshGoogle()` ไม่ใช่ 300 วินาทีตามข้อความตั้งต้น ผู้ใช้แก้ข้อกำหนดระหว่างงานให้เป็น **1 ชั่วโมง** จึงตั้ง client เป็น 3600 วินาทีและ Rules เป็นอายุน้อยกว่า 3600 วินาทีตรงกัน

ใช้ `getIdTokenResult()` ของ SDK อ่าน `auth_time`/`authTime` และตรวจ provider เป็น Google ไม่ใช้ `iat`, token refresh, localStorage timestamp หรือเวลาออก token ใหม่แทนการยืนยันจริง Client เผื่อเวลาให้คำขอถึง server 10 วินาที จึงเริ่มยืนยันใหม่เมื่อใกล้ครบชั่วโมงที่ 59 นาที 50 วินาที ส่วน Rules เป็นผู้ตัดสินสุดท้ายและปฏิเสธ `auth_time` ในอนาคต

เก็บกลไกรวมคำขอยืนยันที่กำลังทำอยู่ให้เปิด popup ครั้งเดียว หลัง popup ต้องอ่าน token และตรวจซ้ำ; ยกเลิก/ล้มเหลวไม่ commit และลองใหม่ได้ ไม่เรียก popup ซ้ำเพราะสลับบทบาทหรือ reload หาก token ยังสด เพิ่มข้อความบัญชีไม่ตรง/การยืนยันหมดอายุให้เข้าใจง่าย ไม่ retry permission-denied ด้วยการเปิด Google อัตโนมัติจนวนซ้ำหรือข้ามสิทธิ์

Browser demo ใช้การลงชื่อ Google สังเคราะห์ผ่าน Auth Emulator เพื่อทดสอบเส้นทางจริงของ Firebase SDK และ Firestore ไม่ได้ใช้บัญชี Google production ส่วน popup หมดอายุ/cancel/concurrent/account-change ทดสอบด้วย unit guard และ Rules; ยังไม่ถือว่าได้ทดสอบ OAuth popup กับบัญชีโรงงานจริง

พบ regression ที่บันทึก partial X/no-minutes ชนขีดจำกัด 1000 expressions ของ Rules แก้ `itemOK` ให้ผูกค่า minutes เพียงครั้งเดียว แล้วใช้เงื่อนไขตรวจเดิมครบ เพิ่มกรณี 16/32 รายการไม่มีฟิลด์ minutes บันทึกได้จริง พร้อม tests ปฏิเสธข้อมูลผิด

## ผลทดสอบ

| การตรวจ | ผล |
| --- | --- |
| Unit regression ทั้งชุด | 107/107 ผ่าน (`npx vitest run --no-file-parallelism`) |
| แบบฟอร์ม/ต้นฉบับเฉพาะหลังเพิ่มการตรวจสี | 14/14 ผ่าน |
| Firestore Rules + service integration | 54/54 ผ่าน project `demo-factory-inspection` |
| Phase 1 Chromium regression | 13 กลุ่มผ่าน |
| Phase 2 Chromium workflow | 9 กลุ่มผ่าน ไม่มี page errors และ popup เพิ่ม 0 |
| Lint / TypeScript / production build | ผ่าน; มีคำเตือน dependency annotation ของ Zod เดิมระหว่าง build |
| ตรวจไฟล์ดาวน์โหลดจริง | 2 เครื่องผ่าน hash, sheet, 31 ช่องวัน, เวลามาตรฐาน, จำนวนภาพลายเซ็นและขนาดหน้า |

Integration ครอบคลุม import → archive restore → inspect → operator/reviewer/acknowledger sign → completed → PDF → Excel ของ Erector XLS, Palletizer XLS และ Erector XLSX ที่สร้างจากฟอร์มของเครื่องนั้น มีการปฏิเสธ import ซ้ำ/ไฟล์ไม่ครบ/แก้ template chunks/สิทธิ์ผิด และ regression reports/backup/notifications/legacy signatures เดิม

Browser ใช้ Erector `.xls` จริง และ Palletizer `.xlsx` ที่สร้างจากฟอร์ม Palletizer เดิมเป็น input ทดสอบ อัปโหลดผ่านหน้าจอจริง ใช้ 4 บัญชีสังเคราะห์แยก admin/operator/reviewer/acknowledger ตรวจ X พร้อมข้อความผิดปกติ บันทึก/ลงนามครบ แล้วโหลดรายงานจากหน้าใหม่และดาวน์โหลดโดยไม่อัปโหลดอีก

| เครื่อง | รายการ | ชีตใน Excel ผลตรวจ | PDF | ลายเซ็นหลังลงนามครบ |
| --- | ---: | --- | --- | ---: |
| Erector — TD-1900000019-1 | 13 | `Erector_2024` ชีตเดียว | 2 หน้า 1008×612 pt | 12 ภาพ รวมช่องรายวันและสรุปทั้งสองหน้า |
| Palletizer — TD-19000000624 | 17 | `Paletizer_2026` ชีตเดียว | 2 หน้า 1008×612 pt | 12 ภาพ รวมช่องรายวันและสรุปทั้งสองหน้า |

หลักฐาน: `docs/qa/phase2/browser/results.json`, `download-verification.json`, ภาพหน้าจอและ PDF/XLSX ที่ดาวน์โหลดจริงใน `docs/qa/phase2/browser/` ผลลัพธ์ทั้งหมดใช้ข้อมูลและลายเซ็นสังเคราะห์ ไม่ใช่บันทึกตรวจจริง

มีการรัน unit tests แบบขนานกับ Rules/LibreOffice ครั้งหนึ่งแล้ว 2 กรณีหมดเวลา 5 วินาที จากนั้นรันแบบไม่ขนานผ่านทั้งชุด และทวนเฉพาะแบบฟอร์มหลังแก้เพิ่มเติม ไม่ซ่อนผลรอบที่ล้มเหลวไว้เป็นการอ้างว่าทุกครั้งผ่าน

## Visual QA และข้อจำกัดที่ยังเหลือ

เปิดดูภาพเรนเดอร์ครบ 2 หน้าของทั้งสองเครื่อง ทั้ง App PDF และ Excel ที่ส่งออกแล้วแปลงด้วย LibreOffice เห็นผล `/`/`X` ในวันที่ลงนามจริง รายการตรวจ ตารางผิดปกติและภาพลงนามอยู่ในส่วนของแบบฟอร์มนั้น ตรวจเทียบกับการแปลง XLS ต้นฉบับของแต่ละเครื่องด้วย

ภาพ `docs/qa/phase2/phase2-output-comparison.png` แสดง App PDF เทียบ Excel ที่ดาวน์โหลดครบ 4 หน้า; `phase2-source-comparison.png` แสดงต้นฉบับและผลส่งออกหน้าแรกของแต่ละเครื่อง

**ไม่ตรงต้นฉบับทุกพิกัด:** ขนาดตัวอักษร/line wrapping/ระยะขอบใน LibreOffice ต่างจาก App PDF; การแปลง workbook ต้นฉบับทั้งเล่มด้วย LibreOffice ได้ Erector 8 หน้า และ Palletizer 4 หน้า รวมการแยกแนวนอน ส่วนผลส่งออกเฉพาะ worksheet ที่เลือกได้ 2 หน้าและเห็นวันที่ครบ 1–31 แอปคงการปรับ scale อัตโนมัติเดิม Erector 69→67%, Palletizer 65→60% จึงไม่ใช่การยืนยันว่าเหมือนการพิมพ์ต้นฉบับด้วย Microsoft Excel

ยังต้องรับรองด้วย Microsoft Excel รุ่นโรงงาน กระดาษ/driver/เครื่องพิมพ์จริง และพนักงานจริง ไม่รับรองเครื่องอื่นทั้งหมดจากการผ่านสองเครื่องนี้ XLS บางวัตถุหรือ XLSX drawing/conditional formatting/font ที่ renderer ไม่รองรับยังต้องแจ้งข้อจำกัด/ให้ผู้ดูแลตรวจ ไม่สร้าง PDF ปลอมหรือใช้ Robot แทน ถ้าข้อมูลผิดปกติเกินจำนวนช่องเดิม export จะหยุดและแจ้ง ไม่เพิ่มชีตหรือตัดข้อมูล

พบไฟล์ export ผิดใน Downloads ชื่อ `inspection-TD-19000000624-2026-11.xlsx` มีเพียงสองชีตสรุปตามที่ผู้ใช้ระบุ ไม่ได้นำไฟล์นั้นมาเป็น template พบ `ป้อนกล่อง.pdf` 2 หน้า F14 ใน Downloads แต่ไม่พบชื่อ `ป้อนกล่อง(1).pdf` ในตำแหน่งที่ตรวจ ไม่ถือว่าสองชื่อนี้เป็นไฟล์เดียวกัน ตัวอย่าง Robot เป็นเพียงเกณฑ์คุณภาพและใช้ background เดิมเฉพาะ Robot ที่ source hash/รายการ/เครื่องตรงเท่านั้น

## Legacy / migration / Spark

`SourceLayout.format=1` และ schema ฐานข้อมูลเดิมยังอ่านได้ เพิ่ม `readerVersion:2` เป็น metadata ที่ไม่บังคับใน JSON ไม่เปลี่ยนผลตรวจหรือ snapshots เดิม โปรไฟล์เก่าที่ยังไม่มีต้นฉบับจะแจ้งตามจริง การมีเพียงรายการตรวจไม่เพียงพอจะกู้รูปแบบเดิมโดยไม่พบไฟล์ต้นฉบับ

เตรียม `scripts/migrate-original-forms.ts --refresh-xlsx-layouts` สำหรับอ่าน bytes ที่ archive ไว้แล้วและสร้างแผน refresh style จากตัวอ่านรุ่นใหม่ ใช้ source hash/worksheet/checklist ตรวจเวอร์ชัน ต้องมี profile source-sheet ที่ล็อกแล้ว และ mapping ลายเซ็นต้องเหมือนเดิมทุกค่า หากตำแหน่งเปลี่ยนให้หยุดและใช้เวอร์ชันใหม่ มี CAS, create-only migration event และตรวจเอกสารที่ห้ามเปลี่ยน โดยไม่เขียนทับ template/inspection/receipt/signature mapping

สคริปต์ migration เป็น dry-run ตามเดิมจนระบุ `--apply` ชัดเจน **รอบนี้ไม่ได้รันกับ Cloud ทั้ง dry-run หรือ apply และยังต้องตรวจแผน/สำรอง/Visual QA ก่อนใช้จริง** การรองรับ migration ในเครื่องไม่ใช่หลักฐานว่าฐาน production ถูกปรับแล้ว

ไม่เพิ่ม Cloud Functions, Cloud Storage หรือบริการแปลงฝั่ง server ที่ต้องเปิด billing ใช้ Firestore chunk เดิมและ client renderer ข้อมูล base64 มี overhead ประมาณ 4/3 บวก layout/versions เก็บ immutable ต่อเวอร์ชัน จึงยังต้องติดตาม quota/storage จริง ไม่รับประกัน Spark เพียงเพราะแต่ละ document เล็กกว่า 1 MiB ดัชนี layoutJson/data ที่ยกเว้นไว้เดิมยังคงอยู่

แหล่งอ้างอิงทางเทคนิคที่ตรวจระหว่างงาน: [Firebase Auth API](https://firebase.google.com/docs/reference/js/auth), [Firestore quotas](https://firebase.google.com/docs/firestore/quotas), [Firestore pricing](https://firebase.google.com/docs/firestore/pricing)

## ไฟล์ที่แก้

| ไฟล์ | จุดประสงค์ |
| --- | --- |
| `src/lib/auth-policy.ts`, `firestore.rules` | อายุ Google 1 ชั่วโมง, provider/future-time check, ลดการประเมิน minutes ซ้ำ |
| `src/components/AppContext.tsx` | ข้อความ auth ผิดบัญชี/หมดอายุ |
| `src/lib/source-layout.ts`, `src/types/print-profile.ts` | อ่าน XF/border/worksheet relationship/RGB และ reader metadata |
| `src/lib/template-archive.ts`, `src/services/template-archives.ts` | จำกัด metadata/read fan-out และตรวจ hash |
| `src/lib/original-form.ts`, `src/lib/document-mapping.ts` | ตรวจต้นฉบับ XLS/XLSX และล้างความผิดปกติเดือนเก่า |
| `src/pages/{Import,Reports,PrintTemplate,Inspection}.tsx` | จำกัด import, ใช้ archived source, fallback download, loading และข้อความยืนยัน 1 ชั่วโมง |
| `src/components/PrintProfilePreview.tsx` | แจ้งสถานะการแปลงโดยไม่อ้างว่าได้รับรองการพิมพ์แล้ว |
| `scripts/migrate-original-forms.ts` | แผน refresh XLSX เดิมแบบมี guard/CAS/audit |
| `tests/{auth-access,original-form}.test.ts`, `tests/rules.integration.ts` | auth/security/archive/style/workflow และ no-minute 16/32 กรณี |
| `scripts/qa-ux-phase1.mjs` | diagnostics หาก browser regression ไม่ครบ |
| `scripts/{prepare-phase2-qa,verify-phase2-downloads}.ts`, `scripts/qa-workflow-phase2.mjs` | สร้าง input ทดสอบ/ทำ browser workflow/ตรวจไฟล์ที่ดาวน์โหลด |
| `IMPLEMENTATION_STATUS.md`, เอกสาร/หลักฐานใต้ `docs/qa/phase2/` | สถานะและหลักฐานรอบนี้ |

ไม่เปลี่ยน `package.json`, lockfile หลัก, Firestore indexes, backend transition/signature/notification services หรือ Apps Script ไม่ deploy ไม่ส่งอีเมลจริง ไม่ migrate/ล้าง/เขียน production การล้าง fixtures เพื่อรันทดสอบซ้ำเกิดเฉพาะ demo emulator ที่ localhost

## วิธีทวนในเครื่อง

1. `npm run lint`, `npm run build`, `npx vitest run --no-file-parallelism`, `npm run test:rules` (ต้องมี Java 21 ขึ้นไป)
2. สร้าง input ด้วย `npx vite-node scripts/prepare-phase2-qa.ts` โดยมี XLS ต้นฉบับใน `../MA-02/`
3. เปิด Auth/Firestore emulators project `demo-factory-inspection` ที่ 9099/8080 และ Vite 5188 ด้วย env `VITE_FIREBASE_PROJECT_ID=demo-factory-inspection`, API key/app ID แบบ demo, `VITE_USE_EMULATORS=true` ต้องตั้งค่า authDomain ให้เป็น demo ด้วย
4. ตั้ง `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080`, `FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099`, `FACTORYCHECK_PLAYWRIGHT_MODULE` และ `FACTORYCHECK_BROWSER_PATH` ให้ตรงเครื่อง แล้วรัน `node scripts/qa-workflow-phase2.mjs` บน emulator ว่าง จากนั้น `npx vite-node scripts/verify-phase2-downloads.ts` ในวันเดียวกันกับ browser run
5. ทวน Phase 1 ด้วย `node scripts/qa-ux-phase1.mjs` แยกจากรอบ Phase 2 เพื่อไม่ให้ fixtures แข่งกัน ต้องใช้ local demo เท่านั้น Browser runner บล็อก request ออกนอก localhost
