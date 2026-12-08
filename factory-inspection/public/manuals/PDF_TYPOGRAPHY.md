# PDF Export: จับคู่ PDF อ้างอิงของโรงงาน

อัปเดต 4 พฤศจิกายน 2026 ตามข้อกำหนดล่าสุด ใช้ `ป้อนกล่อง.pdf` เป็นแบบอ้างอิง และเก็บ `output/pdf/factory-inspection-f14.pdf` ผลลัพธ์ก่อนแก้ไว้เหมือนเดิม ข้อกำหนดขนาดหลัง Export ตามอ้างอิงรอบนี้แทนการกำหนด14/12ptตรงใน PDF รอบก่อน

## รูปแบบและแนวทาง

แก้ `scripts/build-angsana-background.ts` และ Export เดิม ใช้เนื้อหา PDF อ้างอิงเป็นพื้นหลัง vector/text โดยรักษา content streams, font programs, text matrices, เส้นตาราง, การตัดบรรทัด และองค์ประกอบคงที่ ไม่แปลงเป็นรูป ไม่วาดตารางทับ และไม่ scale พื้นหลังซ้ำ ระบบยังเติมเดือน/ปี ผลตรวจ และ Signature Snapshot ด้วย `monthlyPdf` เดิม

สำเนาอ้างอิงอยู่ `docs/reference/robot-layout-reference.pdf` SHA-256 `f8a1483b23b724722072d35cae22bc75853b524d2b6c68492fcc49795e6eb9db` ตรงกับไฟล์ Downloads ที่ผู้ใช้ระบุ ไม่เขียนทับไฟล์ทั้งสอง ข้อมูลรายการ/ลำดับ/สูตร/Workflow และไฟล์ Excel เดิมไม่ถูกแก้

## พิกัดที่วัดได้

ทุกค่าเป็น pt อ้างจากมุมซ้ายบน แปลงแกน Y ตอนวาดด้วย `pageHeight-top-height` เท่านั้น

- MediaBox และ CropBox ทั้งสองหน้า: `[0,0,1008,612]` แนวนอน
- ตารางซ้าย12.84 ขวา977.04 บน107.64; ความกว้างคอลัมน์ A–F: 26.28,74.76,128.16,156.36,27.36,41.64
- วันที่เริ่ม467.40 จำนวน31ช่อง กว้าง16.44เท่ากัน (ความต่างจากการวัด float ต่ำกว่า0.0001pt)
- หน้า1รายการ1–11สูง25.56; หน้า2รายการ12–14สูง35.76 และ15–16สูง36.00; แถบหมวด/ช่องเซ็น/ตารางความผิดปกติใช้ความสูงแต่ละหน้าตามอ้างอิง ไม่ขยายหน้า2เต็มกระดาษ
- เส้นเป็น filled rectangle หนา0.72pt ใช้กึ่งกลางความหนาเป็น cell edge; แถบเขียว `#92D050`
- `src/data/pdf-form-layout.json` เป็นชุดพิกัดเดียวสำหรับเติมผล เดือน Mapping Preview และลายเซ็น รายละเอียดเส้น/ฟอนต์/ช่องสรุปอยู่ `docs/pdf-reference-measurements.json`

## ฟอนต์และข้อความ

Excel nominal14/12pt กับขนาดที่ปรากฏหลัง Export เป็นคนละค่า รุ่นนี้ใช้ค่าหลัง Export ที่วัดได้โดยตรง: หัวเอกสาร/หัวตารางส่วนใหญ่9.593625pt และเนื้อหารายการส่วนใหญ่8.274525pt บางตำแหน่งมี9.594,11.033,12.352ptตามอ้างอิง จึงรักษาขนาดแต่ละตำแหน่งไว้ ไม่มีการลดทุกส่วนเป็นขนาดเดียวหรือใช้สเกลซ้ำ

Angsana New Regular/Bold เดิมในอ้างอิงฝังเป็น subset ที่ไม่ครบข้อความใหม่ จึงรักษา subset ไว้กับงานคงที่ และฝังโปรแกรมเต็มจาก Angsa.ttf/Angsab.ttf ที่ผู้ใช้จัดเตรียมสำหรับเดือน/ชื่อ/ข้อความใหม่ ตรวจ family/น้ำหนัก/glyph/embedding flags และ SHA ของ font program ไม่วาง TTF ดิบใน public; Calibri ใช้ตัวเลขหน้าและ Tahoma ใช้ `/` ตามอ้างอิงเท่านั้น ไม่เลือกเป็นฟอนต์สำรองของข้อความไทย

- ตำแหน่ง/line height/baseline และการตัดบรรทัดคงที่ตรงอ้างอิงโดยไม่จัดข้อความใหม่ รายการ3ชื่อสองบรรทัดและ `(R-L)` ไม่หลุดเป็นบรรทัดสาม รายการ11เกณฑ์และรายการ16วิธีตรวจสองบรรทัด
- เดือนจริงภาษาไทย+พ.ศ.อยู่หนึ่งบรรทัดกลางช่องเดิม ใช้9.593625ptที่ Text Matrix1× ไม่มี print scaling ซ้ำ
- หัวเวลาเป็นสองบรรทัด “เวลาที่ควรใช้” และ “(นาที)” ตามอ้างอิง
- ผล / X ใช้8.274525pt จัดกลางทั้งสองแกนด้วย glyph ink metrics/GSUB/GPOS รวมสระวรรณยุกต์ ฟอนต์ล้นหรือขาดglyphจะปฏิเสธ
- ไม่มี BLANK TEMPLATE หรือ Footer อังกฤษส่วนเกิน คำอธิบาย/หมายเหตุไทยของต้นฉบับคงครบ

## ลายเซ็นและรายละเอียด

Firestore Schema, Snapshot, version, สิทธิ์และเงื่อนไข Workflow ไม่เปลี่ยน Mapping ถาวร1008×612ptยังอยู่ใน reference space เดิม แต่ Export/Mapping Preview ใช้ row anchors20–22/41–43 และ G–AK ของ Layout ที่วัดใหม่ ช่องสรุปวัดจากขีด `_` จริงในอ้างอิง ภาพรักษาสัดส่วนและลงเฉพาะวัน/ขั้นตอนที่ยืนยันแล้ว ไม่อ่านภาพหลักใหม่ไปเปลี่ยนเอกสารเก่า

ตามผู้ใช้ยืนยัน ใช้ลายเซ็นสังเคราะห์ทดสอบก่อน ไม่มีการดึงลายเซ็นบุคคลจาก Firestore ตรวจ image operators จริงพบ6ภาพต่อหน้า: 3บทบาทในวันที่3 และ3ช่องสรุป วันอื่นไม่มีภาพ ภาคผนวกรายละเอียดเดิมยังเลือกแนบได้ แบบฟอร์มหลักสองหน้า ส่วนข้อมูลเวลาจริง/หมายเหตุ/Auditยังอยู่ในประวัติ Excel และภาคผนวก

## สร้างและตรวจซ้ำ

1. ใช้ Python ที่มี pdfplumber รัน `scripts/measure-pdf-reference.py docs/reference/robot-layout-reference.pdf` ตรวจ MediaBox/CropBox เส้นและขนาดฟอนต์จริง
2. `npm run pdf:build -- --regular /path/Angsa.ttf --bold /path/Angsab.ttf --embedding-authorized` สร้าง candidate ใหม่โดยไม่เขียนทับ reference
3. `scripts/audit_pdf_typography.py docs/qa/angsana-template-candidate.pdf --out docs/pdf-typography-audit.json` ตรวจ retained streams, rule geometry, effective font sizes, embedded programs,31วัน, line counts และ Footer
4. Render/ตรวจภาพครบสองหน้า แล้ว `npm run pdf:verify` ตรวจ SHA ของ reference/source/template/layout/audit ก่อนรับ candidate หากไม่ตรงจะปฏิเสธ Export
5. `npx vite-node scripts/qa-reference-pdf.ts` เรียก production exporter สร้าง PDFใหม่ แบบมีลายเซ็นสังเคราะห์ และแบบแนบรายละเอียด โดยไม่อ่าน/เขียนFirestore
6. ตรวจไฟล์ Export ด้วย audit โดยเพิ่ม `--template public/templates/robot-print-template.pdf`; ใช้ `scripts/compare-reference-pdf.py output/pdf/factory-inspection-reference-matched.pdf` สร้างภาพข้างกัน/ซ้อน50%ที่144DPI ทั้งสองหน้า
7. `npm test`, `npm run lint`, `npm run build` ตรวจ regression

## ผลตรวจและความต่างที่ตั้งใจ

- ทั้งสองหน้าคง1008×612pt ทั้ง MediaBox/CropBox แบบหลักมี2หน้า
- เส้นกริด69/73ชิ้นตรงพิกัดอ้างอิง: max delta0pt ต่ำกว่าเป้า1pt; สีแถบเขียวตรง
- เทียบภาพที่144DPIได้2016×1224pxต่อหน้า หลังแยกเฉพาะช่องเดือน/ปีออกจากการเทียบ พบ0พิกเซลต่างนอกช่องนั้นทั้งสองหน้า ดู `docs/reference-visual-comparison.json`
- เดือนจริง “พฤศจิกายน พ.ศ.2569” ต่างจากเส้นจุดในแบบเปล่าโดยตั้งใจ; QAแบบมีผลและลายเซ็นเพิ่มเฉพาะข้อมูลสังเคราะห์ ไม่จัดเป็นความต่างของ Layout
- เปลี่ยน metadataชื่อฟอนต์จากCIDFont+F1…F4เป็นชื่อfamilyจริง และเพิ่ม full Angsana fontสำหรับข้อมูลใหม่ โปรแกรมฟอนต์/ข้อความเดิมไม่เปลี่ยน ภาพไม่ต่างจากการเปลี่ยน metadataนี้
- ไฟล์เดิม/referenceและผลลัพธ์ก่อนแก้ตรวจ SHA ว่าไม่เปลี่ยน; ชุดทดสอบ PDF/Excel/Workflow ผ่าน

## Preview และพิมพ์

Preview/Download ใช้ PDFเดียวกัน กำหนด PrintScaling=None และ PickTrayByPDFSize=true เลือก F14/Legal 8.5×14นิ้ว Landscape Actual size100% ใน Driver หากไม่เลือกอัตโนมัติ การซูมใน Preview ไม่เปลี่ยนpoint size

การตรวจครั้งนี้เป็นการเทียบไฟล์/ภาพในเครื่อง **ยังไม่ได้พิมพ์เครื่องโรงงานจริง** และทดสอบภาพลายเซ็นสังเคราะห์ตามที่ผู้ใช้อนุญาต ยังไม่ใช่การตรวจรับลายเซ็นบุคคลหรือเครื่องพิมพ์จริง
