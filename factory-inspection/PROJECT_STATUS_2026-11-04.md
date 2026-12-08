# สถานะงาน Factory Machine Inspection Web Application

> เอกสารนี้เป็นภาพสถานะเวลา 14:25 น. ก่อนปรับ Authentication/RBAC/จัดการผู้ใช้ ข้อมูลล่าสุดหลังจากนั้นอยู่ใน [AUTH_RBAC.md](AUTH_RBAC.md) และ [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) นโยบายบัญชีใหม่ปัจจุบันเป็นรออนุมัติ และ Backup รองรับ 21 Collections

## ข้อมูลรายงานและขอบเขตการตรวจ

- วันที่รายงาน: **4 พฤศจิกายน 2026 (พ.ศ. 2569)** เวลาอ้างอิงประเทศไทย `Asia/Bangkok`
- โปรเจกต์เดิม: `/Users/triratwongsit/Thanapakdee/factory-inspection`
- เว็บที่ Deploy แล้ว: [FactoryCheck](https://machine-inspection-e3ab5.web.app)
- หน้าตั้งค่า: [Settings](https://machine-inspection-e3ab5.web.app/settings)
- ตรวจจาก Source Code ปัจจุบัน ผลทดสอบล่าสุด หลักฐาน PDF และข้อมูล Firestore แบบอ่านอย่างเดียว
- อ่านสถานะ Cloud ล่าสุดเวลา **14:25:49 น.** ไม่ได้ส่งอีเมลใหม่หรือเปลี่ยนการตั้งค่าระบบเพื่อจัดทำรายงานนี้
- จำนวนผลทดสอบในรายงานเป็นผลการรันล่าสุดที่บันทึกไว้ ไม่ใช่การรันทดสอบใหม่ในรอบจัดทำเอกสาร

**สถานะรวม: พัฒนาและ Deploy ระบบหลักแล้ว ส่งอีเมลทดสอบผ่านคิวจริงได้ แต่ยังไม่ผ่านการตรวจรับ Production ครบทุกด้าน และการแจ้งเตือนเอกสารจริงยังปิดอยู่**

## ภาพรวมสถานะปัจจุบัน

| ส่วนงาน                      | สถานะล่าสุด                                        | สิ่งที่ยังต้องทำ                                                         |
| ---------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------ |
| เว็บหลักและหน้าใช้งานภาษาไทย | พัฒนาและ Deploy แล้ว                               | ตรวจรับกับผู้ใช้งานโรงงาน                                                |
| Firebase Hosting / Firestore | เชื่อมจริงและ Deploy Rules/Indexes แล้ว            | ตรวจ Recovery และภาระใช้งานจริง                                          |
| บัญชี Google                 | เปิดใช้แล้ว บัญชีใหม่ลงทะเบียนเจ้าหน้าที่อัตโนมัติ | ตรวจบัญชี Google ที่สองบน Cloud เพิ่มเติม                                |
| ผู้ดูแลระบบ                  | บัญชีโรงงานเข้า Settings และอ่านประวัติจริงได้     | กำหนดผู้ดูแลสำรอง                                                        |
| ตรวจเครื่องจักรและ Workflow  | พัฒนาและผ่าน Emulator Integration                  | ตรวจครบวงจรด้วยสามบัญชีจริงบน Cloud                                      |
| ลายเซ็น                      | พัฒนา Canvas/Upload/Version/Snapshot/Mapping แล้ว  | ทดสอบนิ้ว/ปากกา อุปกรณ์จริง และลายเซ็นบุคคลจริง                          |
| PDF Robot สองหน้า            | จับคู่ PDF อ้างอิงและตรวจภาพแล้ว                   | พิมพ์ F14 ด้วยเครื่องโรงงานจริง                                          |
| Excel Export                 | พัฒนาและตรวจภาพ/ลายเซ็นด้วยเครื่องมือในเครื่องแล้ว | ตรวจใน Microsoft Excel ของโรงงาน                                         |
| อีเมล Gmail + Apps Script    | ส่งผ่าน Outbox และปุ่มเว็บจริงได้                  | ตั้งผู้รับและเปิดแจ้งเตือนเอกสารจริงหลังตรวจรับ                          |
| Backup/Restore               | รุ่น v3 รองรับ 18 Collections ผ่าน Emulator        | ซ้อมกู้คืนบน Cloud พร้อม Auth UID/IAM                                    |
| ปัญหาต้องยืนยัน Google บ่อย  | ระบุสาเหตุจากโค้ดแล้ว                              | **ยังไม่ได้แก้**                                                         |
| Git / GitHub / CI            | มีไฟล์ CI configuration                            | Directory ปัจจุบันยังไม่เป็น Git repository และยังไม่ได้รัน CI บน GitHub |

## งานที่พัฒนาและทดสอบแล้ว

### โครงสร้างและหน้าจอ

- ใช้ React, Vite, TypeScript, Tailwind, Firebase Authentication และ Cloud Firestore
- มีหน้าเลือกบทบาท Dashboard เครื่องจักร/Template นำเข้าแบบฟอร์ม ประวัติ รายงาน ลายเซ็น Mapping และ Settings
- แยกการเลือกบทบาทหน้าจอออกจากสิทธิ์จริงของบัญชี
- มีข้อความสถานะการเชื่อมต่อ การบันทึกผิดพลาด และการปฏิเสธสิทธิ์
- มีการตรวจ responsive ของหน้าฟอร์มและหน้าลายเซ็นตามชุด QA ที่บันทึกไว้ แต่ยังไม่ใช่การตรวจรับบนอุปกรณ์จริงครบทุกขนาด

### เครื่องจักรและ Template

- รองรับ Import `.xls` และ `.xlsx` พร้อมเลือก Sheet, Preview และ Mapping
- ตรวจ Source Hash, รูปแบบข้อมูล และการนำเข้าซ้ำ
- เก็บ Template Version และ Signature Mapping แบบแก้ย้อนหลังไม่ได้จาก Client
- แบบอ้างอิงที่วิเคราะห์ละเอียดแล้วคือ **MA-07 Robot ป้อนกล่อง.xls** ฉบับไม่มี `(1)` ตามที่ผู้ใช้ยืนยัน
- แบบ Robot มี 16 รายการ แบ่ง 4 กลุ่ม เวลามาตรฐานรวม 35 นาที
- รองรับการแก้ข้อมูลหลักและเปิด/ปิดใช้งานเครื่องจักรโดยผู้ดูแล
- อีก 17 ไฟล์เครื่องจักรยังไม่ได้วิเคราะห์ Print Profile และตรวจรูปแบบ PDF แยกครบทุกเครื่อง

### ผลตรวจและ Workflow

- บันทึกแบบร่าง แก้ผลตรวจ และส่งเอกสารได้
- เลือก `/` หรือ `X` บันทึกเวลาที่ใช้จริง และบังคับหมายเหตุเมื่อพบ `X`
- ตรวจวันที่ จำนวนรายการ รหัสรายการ เวลา และข้อมูลให้สัมพันธ์กับ Template
- ใช้ Transaction และ revision ตรวจการแก้ไขชนกัน
- สถานะหลัก: `Draft → Submitted → Reviewed → Acknowledged → Completed`
- รองรับ `Submitted → Returned → แก้ไข → Submitted`
- ผู้ตรวจสอบต้องต่างจากเจ้าของเอกสาร และผู้รับทราบต้องต่างจากทั้งเจ้าของและผู้ตรวจสอบ
- ผลตรวจที่อยู่ในขั้นล็อกแล้วไม่เปิดให้แก้จาก Client
- Audit Log เขียนร่วมกับการเปลี่ยนสถานะ และแก้/ลบย้อนหลังจาก Client ไม่ได้

### Dashboard ประวัติ และรายงาน

- ค้นหา/กรองตามช่วงวันที่และเครื่องจักร พร้อมแบ่งหน้า
- ประวัติผลตรวจและกราฟคำนวณจากข้อมูลที่โหลดมา
- ประวัติผลตรวจโหลดครั้งละ 50 เอกสาร ไม่ได้คำนวณยอดทั้งฐานข้อมูลโดยอัตโนมัติ
- ข้อมูล Master เครื่องจักรจำกัดการโหลด 100 เครื่องในรุ่นปัจจุบัน

## ระบบลายเซ็นและการยืนยันตัวตน

### การสร้างและเก็บลายเซ็น

- วาดด้วย Signature Canvas ที่รองรับ Pointer Events สำหรับเมาส์ ปากกา และการสัมผัส
- มีการล้าง/ย้อนเส้นและ Preview ก่อนบันทึก
- อัปโหลด PNG, JPG และ WebP ได้ โดยไฟล์ต้นทางสูงสุด 5 MB
- ตัดพื้นที่ว่าง รักษาสัดส่วน และแปลงเป็น PNG พร้อมตัวเลือกตัดพื้นหลังขาว
- ภาพที่จะจัดเก็บมีขนาดสูงสุด 900 × 300 พิกเซล และ 24 KiB
- เก็บภาพใน Firestore โดยแยกเอกสาร ไม่ใช้ Firebase Storage
- เก็บ Default Signature แยก UID และบทบาท พร้อมเวอร์ชันถาวร

### การลงนามและความคงสภาพเอกสาร

- เมื่อ Submitted สำเร็จ เก็บ Snapshot เจ้าหน้าที่ตามวันที่ตรวจจริง
- เมื่อ Reviewed สำเร็จ เพิ่ม Snapshot ผู้ตรวจสอบ
- เมื่อ Acknowledged สำเร็จ เพิ่ม Snapshot ผู้รับทราบ
- ไม่เติมลายเซ็นของขั้นตอนที่ยังไม่เกิดขึ้น และไม่เติมในวันที่ไม่มีเอกสารยืนยัน
- เปลี่ยนลายเซ็นหลักแล้วไม่เปลี่ยน Snapshot เอกสารเดิม
- ส่งกลับแก้ไขจะล้าง active refs ตาม Workflow แต่เก็บ Snapshot เก่าและ Audit ไว้
- Export อ่าน Snapshot ของเอกสาร ไม่ดึงลายเซ็นหลักล่าสุดมาแทนเอกสารเก่า
- Audit ระบุ UID เอกสาร บทบาท เวลา และเวอร์ชันลายเซ็น
- ใช้ Google Authentication และ Firestore Rules เป็นกลไกยืนยันบัญชี ไม่ได้พัฒนา PIN ที่ตรวจเฉพาะ Frontend
- ระบบนี้ยืนยันบัญชีและเก็บภาพ/Audit ไม่ใช่ระบบตรวจลายมือหรือ PKI

### บัญชีและสิทธิ์ตามข้อกำหนดล่าสุด

- ทุกบัญชี Google ที่ยืนยันอีเมลแล้วลงทะเบียนเป็น `operator` ได้อัตโนมัติ
- การสมัครสร้างได้เฉพาะ `users/{uid}` ของตนเอง โดยเป็น `admin:false`, `active:true`, `roles:["operator"]`
- `reviewer`, `acknowledger` และ `admin` ต้องกำหนดแยกผ่าน Console หรือ trusted Admin SDK
- บัญชีใหม่เพิ่มสิทธิ์ตัวเองหรือสร้างบัญชีผู้อื่นจาก Client ไม่ได้
- ไม่เขียนทับสิทธิ์ของบัญชีเดิม และไม่เปิดบัญชีที่ถูกตั้ง `active:false` ใหม่จากการสมัคร
- บัญชี `machine.inspection.notify@gmail.com` ได้รับสิทธิ์ผู้ดูแลตามที่ผู้ใช้อนุญาต โดย **ไม่ได้รับบทบาทลงนาม Workflow**
- ทดสอบการเข้าเว็บของผู้ดูแลจริงแล้ว ส่วนการสมัครด้วยบัญชี Google ที่สองบน Cloud ยังไม่ได้ตรวจใน Browser

### ปัญหาปัจจุบัน: ต้องยืนยัน Google ซ้ำบ่อย

**ยังไม่ได้แก้ไข** หลังจากผู้ใช้สอบถามครั้งล่าสุดได้ตรวจพบว่า:

1. `src/lib/firebase.ts` มี helper `verifySignature()` ซึ่งเรียก `reauthenticateWithPopup()` ทุกครั้งที่ถูกเรียก
2. จุดเรียกอยู่ในงานบันทึกลายเซ็น เปลี่ยนสถานะเอกสาร บันทึกการตั้งค่า/ผู้รับอีเมล ส่งทดสอบ และ Retry
3. Firestore Rules ยอมรับการยืนยัน Google ที่มีอายุไม่ถึง 300 วินาที แต่ Frontend ยังไม่ได้ใช้เงื่อนไขนี้เพื่อข้าม Popup ที่ไม่จำเป็น
4. มีการคงสถานะ Firebase Auth และตรวจ `onAuthStateChanged`; ปัญหานี้ไม่ควรถูกสรุปว่าเป็นการหลุดออกจากระบบทุกครั้ง
5. `sessionStorage.viewRole` เก็บบทบาทหน้าจอ แยกจากสถานะ Firebase Auth

แนวทางที่เสนอแต่ยังไม่ได้ลงมือ: ใช้ผลยืนยันเดิมภายในช่วงที่ Rules อนุญาต ยืนยันซ้ำเมื่อใกล้/เกินเวลา หรือเมื่อบัญชีเปลี่ยน และคงการตรวจสิทธิ์ฝั่ง Firestore ไว้ ต้องทดสอบภายใน/เกิน 5 นาที รวมการยกเลิก Popup และการหมดอายุระหว่างทำรายการ

## PDF, Excel และ Print Preview

### รูปแบบล่าสุดที่ใช้อ้างอิง

- ใช้ **ป้อนกล่อง.pdf** เป็นอ้างอิง และเก็บ `factory-inspection-f14.pdf` ผลลัพธ์รุ่นก่อนหน้าไว้
- ข้อกำหนดปัจจุบันยึดขนาดที่ปรากฏหลัง Export ใน PDF อ้างอิง แทนข้อกำหนดเดิมที่บังคับ 14/12 pt ตรงใน PDF
- แบบฟอร์มหลักมี **2 หน้า แนวนอน MediaBox/CropBox 1008 × 612 pt** หรือ 355.6 × 215.9 มม. ทั้งสองหน้า
- ใช้ Angsana New Regular/Bold ฝังใน PDF; เก็บ Calibri/Tahoma เฉพาะตำแหน่งที่ต้นฉบับใช้อยู่ เช่นเลขหน้า/สัญลักษณ์
- ขนาดหัวเอกสาร/หัวตารางส่วนใหญ่ประมาณ 9.593625 pt และเนื้อหาส่วนใหญ่ 8.274525 pt ตามอ้างอิง ไม่ scale ซ้ำ
- ใช้เนื้อหาอ้างอิงแบบ vector/text สำหรับส่วนคงที่ แล้วเติมเดือน ผลตรวจ และ Signature Snapshot
- ใช้ชุดพิกัดร่วมสำหรับผลตรวจ/วันที่/ลายเซ็น คงช่องวันที่ 1–31 ครบ
- กริดซ้ายประมาณ 12.84 pt ขวา 977.04 pt วันที่เริ่ม 467.40 pt ช่องละ 16.44 pt สีเขียว `#92D050`
- คงจุดแบ่งหน้าระหว่างรายการ 11 กับ 12 และไม่ขยายหน้า 2 ให้เต็มกระดาษ
- ลบ `BLANK TEMPLATE` และข้อความอังกฤษส่วนเกินที่ไม่ได้อยู่ในต้นฉบับแล้ว เก็บคำอธิบายไทยและ `/`, `X` จากต้นฉบับ
- PDF และ Print Preview ใช้ไฟล์ PDF ชุดเดียวกัน
- Excel Export เติมข้อมูลลงสำเนา Template ฝัง PNG และมีชีตข้อมูล/รายละเอียดเพิ่มเติม

### ผลตรวจที่มีหลักฐาน

| รายการตรวจ             | ผล                                                    |
| ---------------------- | ----------------------------------------------------- |
| จำนวนหน้าแบบฟอร์มหลัก  | 2 หน้า                                                |
| MediaBox/CropBox       | 1008 × 612 pt ทั้งสองหน้า                             |
| ช่องวันที่             | 31 ช่อง ความกว้างเท่ากันตามอ้างอิง                    |
| เส้นกริดเทียบอ้างอิง   | ความคลาดสูงสุด 0 pt ในชุด QA                          |
| ฟอนต์                  | Audit ระบุฝังครบและตรงโปรแกรมฟอนต์ที่ตรวจไว้          |
| Footer อังกฤษส่วนเกิน  | ไม่พบในผล Audit                                       |
| Render เปรียบเทียบ     | 144 DPI, 2016 × 1224 px ต่อหน้า                       |
| ภาพต่างนอกช่องเดือน/ปี | 0 พิกเซลทั้งสองหน้าในชุดแบบฟอร์ม QA ที่เทียบ          |
| ลายเซ็นทดสอบ           | ใช้ภาพสังเคราะห์ตามที่ผู้ใช้อนุญาต วางตามวันที่/บทบาท |

ผลภาพ 0 พิกเซลเป็นผลของไฟล์ QA ที่แยกความต่างของข้อมูลเดือน/ปีออกแล้ว ไม่ได้หมายความว่าได้ตรวจผลตรวจจริงทุกเดือน/ทุกเครื่อง หรือพิมพ์กระดาษจริงแล้ว

**ยังค้าง:** พิมพ์ F14/Legal ด้วยเครื่องโรงงานที่ Actual Size 100%, ตรวจ Microsoft Excel จริง, ทดสอบภาพลายเซ็นบุคคลจริง และวิเคราะห์ Print Profile ของเครื่องอื่น

## Firebase และการเปิดใช้งานจริง

| รายการ                           | ค่าปัจจุบัน/หลักฐาน                            |
| -------------------------------- | ---------------------------------------------- |
| Project ID                       | `machine-inspection-e3ab5`                     |
| Hosting                          | `https://machine-inspection-e3ab5.web.app`     |
| Database                         | `(default)`                                    |
| Region                           | `asia-southeast1`                              |
| Plan                             | Spark ตามที่ตรวจ Console ในรอบตั้งค่า/Deploy   |
| Firestore API                    | เปิดแล้วตามที่ผู้ใช้อนุญาต                     |
| Google Sign-in                   | เปิดแล้ว                                       |
| Rules / Hosting                  | Deploy แล้ว รวมการสมัครเจ้าหน้าที่อัตโนมัติ    |
| Composite Indexes                | Deploy และตรวจ Enabled ทั้ง 8 รายการแล้ว       |
| Firebase configuration ในเครื่อง | ใช้ไฟล์ `.env`; มี `.env.example` เป็นตัวอย่าง |
| CLI target / Worker              | ชี้โปรเจกต์ใหม่ตรงกัน                          |

### ข้อมูลที่ตรวจจาก Cloud เวลา 14:25:49 น.

| Collection               | ผลตรวจแบบอ่านอย่างเดียว    |
| ------------------------ | -------------------------- |
| `machines`               | พบเอกสารอย่างน้อย 1 รายการ |
| `templateVersions`       | พบเอกสารอย่างน้อย 1 รายการ |
| `inspections`            | พบเอกสารอย่างน้อย 1 รายการ |
| `notificationRoutes`     | ไม่พบเอกสาร                |
| `notificationRecipients` | ไม่พบเอกสาร                |

การตรวจนี้ใช้ Query จำกัด 1 เอกสารและขอเฉพาะชื่อเอกสาร เพื่อเช็กว่ามีข้อมูลหรือไม่ ไม่ใช่การนับทั้งหมด และไม่ได้ตรวจว่าเอกสารที่พบเป็นงานจริงหรือข้อมูลทดสอบ รวมถึงไม่ได้ดึงภาพลายเซ็นบุคคลมาประกอบรายงาน

โปรเจกต์เก่า `inspection-b081b` และบัญชีผู้ส่งเก่าเป็นประวัติ ไม่ใช่เป้าหมาย Deploy ปัจจุบัน ไม่มีการย้ายข้อมูลเก่าทั้งฐานโดยอัตโนมัติ

## ระบบอีเมลแจ้งเตือน

### สิ่งที่ทำแล้ว

- แยก Notification Logic, Notification Service และ Email Provider ออกจาก UI และ Workflow หลัก
- ใช้ Apps Script + `MailApp` เป็นผู้ส่งภายใต้บัญชีที่สร้าง Trigger
- Worker เชื่อม Firestore ฝั่ง Server ด้วย OAuth ของบัญชีโรงงาน ไม่มี Service Account Private Key ใน Frontend
- ไม่มี Public Web App สำหรับให้ React เรียกส่ง Gmail โดยตรง
- ใช้ `notificationOutbox`, `notificationLogs`, Settings, Routes, Recipients, Runtime และ Test Limits
- ป้องกันงานซ้ำด้วย Event ID, Transaction precondition/CAS และ Script Lock
- รองรับ `Pending`, `Sent`, `Failed`, `Retry`, โควตา และการพักผลส่งไม่แน่นอน
- หากผลส่งอาจสำเร็จแล้วแต่ยืนยันไม่ได้ จะพัก `Unknown/uncertain` ไม่ส่งซ้ำอัตโนมัติ; Manual Retry ต้องยอมรับความเสี่ยงซ้ำ
- ไม่อ้างว่า MailApp กับ Firestore รับประกัน exactly-once ข้ามระบบ
- หน้า Settings จัดผู้รับตามเครื่อง/บทบาท กำหนดรายการวิกฤต ส่งทดสอบ อ่านประวัติ และ Retry ได้ตามสิทธิ์ผู้ดูแล
- เมื่อเปลี่ยนผู้ส่งในอนาคต ต้องเปลี่ยนบัญชี Worker/เจ้าของ Trigger และทดสอบใหม่ การแก้ช่องอีเมลบนเว็บเพียงอย่างเดียวไม่เปลี่ยนผู้ส่ง Gmail

### เหตุการณ์ที่พัฒนา Logic แล้ว

| เหตุการณ์        | ผู้รับตามการตั้งค่า                             | สถานะ                                |
| ---------------- | ----------------------------------------------- | ------------------------------------ |
| ส่งเอกสารปกติ    | ผู้ตรวจสอบ                                      | Logic พร้อม ยังไม่เปิดส่งเอกสารจริง  |
| ส่งเอกสารและพบ X | ผู้ตรวจสอบ + หัวหน้าที่กำหนด โดยรวมผู้รับไม่ซ้ำ | Logic พร้อม ยังไม่เปิดจริง           |
| ส่งกลับแก้ไข     | เจ้าหน้าที่เจ้าของเอกสารตาม UID                 | Logic พร้อม ยังไม่เปิดจริง           |
| ผู้ตรวจสอบรับรอง | ผู้รับทราบ                                      | Logic พร้อม ยังไม่เปิดจริง           |
| เอกสารค้าง       | ผู้รับผิดชอบขั้นตอนปัจจุบัน                     | Logic พร้อม ยังไม่เปิดจริง           |
| X ระดับวิกฤต     | เพิ่มผู้เกี่ยวข้องตาม critical item policy      | Logic พร้อม รอกำหนดนโยบาย/ผู้รับจริง |

อีเมลมีชื่อเครื่อง รหัสทรัพย์สิน วันที่ตรวจ ผู้ตรวจ รายการผิดปกติ ความรุนแรง สถานะ และลิงก์เอกสาร โครงสร้างผลตรวจเดิมมีวันที่ตรวจ แต่ไม่มีเวลาเริ่มตรวจจริงแยกเฉพาะ จึงแสดงเวลาส่ง/เวลาเหตุการณ์ด้วยป้ายกำกับตามข้อมูลที่มี ไม่สมมติเวลาเริ่มตรวจ

### ผลส่งจริงที่ตรวจแล้ว

ผู้ส่งปัจจุบัน: **machine.inspection.notify@gmail.com** → ผู้รับทดสอบ: **pawaris2020@gmail.com**

| การทดสอบ วันที่ 4 พ.ย. 2026           | ผล                                                                                                 |
| ------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Bootstrap เวลา 10:50 น.               | MailApp ส่งสำเร็จ และผู้ใช้ยืนยันได้รับ                                                            |
| Firestore Outbox เวลา 13:17:53 น.     | Sent, attempts 1, uncertain false และผู้ใช้ยืนยันได้รับ                                            |
| รัน Event เดิมซ้ำเวลา 13:19 น.        | attempts ยังคง 1 และ sentAt เดิม ไม่มีการส่งเพิ่ม                                                  |
| ปุ่มทดสอบหน้าเว็บ เข้าคิว 14:01 น.    | ผ่าน Google reauthentication และสร้างคิวสำเร็จ                                                     |
| Trigger ส่งคิวจากเว็บเวลา 14:04:21 น. | Sent ครั้งเดียว มี Outbox/Logs และหน้าเว็บแสดงประวัติได้; ยังไม่มีการยืนยัน Inbox แยกสำหรับฉบับนี้ |

### Trigger และสถานะล่าสุด

- ติดตั้ง `notificationTick` ทุก **5 นาที** แล้ว 1 รายการ
- โดยปกติเหตุการณ์รอรอบประมาณ 0–5 นาที รวมเวลาประมวลผล และอาจนานขึ้นจากคิว/โควตา/บริการ Google
- ช่วงแรกพบ API ปิด, ฐานข้อมูลยังไม่สร้าง และ Index ยังไม่พร้อม แก้ผ่านแล้ว
- เคยมี Google LockService Server Error รอบ 13:44 น. ก่อนอ่านคิว รอบ 13:49 น. และรอบถัดมาทำงานสำเร็จ
- ตรวจ Cloud ล่าสุด: `heartbeatAt = 14:24:15 น.`, `lastError = ""`
- **`workflowEnabled = false`**: การส่งทดสอบใช้งานได้ แต่ยังไม่เปิดแจ้งเตือนเอกสารจริง
- ค่าเอกสารค้างปัจจุบันตั้ง 24 ชั่วโมง
- ยังไม่มี `notificationRoutes` และ `notificationRecipients` บน Cloud ณ เวลาอ่านสถานะ จึงต้องกำหนดผู้รับและนโยบายเครื่องจักรก่อนเปิดใช้งานจริง

## ผลการทดสอบและหลักฐาน

| การตรวจล่าสุดที่บันทึกไว้ | ผล              | ขอบเขต                                                                                                           |
| ------------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------- |
| `npm test`                | **49 ผ่าน**     | Core, ลายเซ็น, Route, PDF, Notification Logic/Service และ REST Error                                             |
| `npm run test:rules`      | **29 ผ่าน**     | Firestore Emulator: Service/Rules/Transaction, Workflow, Snapshot, Backup/Restore, การสมัครและป้องกันเพิ่มสิทธิ์ |
| `npm run lint`            | ผ่าน            | ESLint                                                                                                           |
| `npm run build`           | ผ่าน            | TypeScript และ Production Build                                                                                  |
| Firebase Deploy           | สำเร็จ          | Rules, Indexes, Hosting และอัปเดตคู่มือ                                                                          |
| Cloud / Browser           | ตรวจจริงบางส่วน | ผู้ดูแลเข้าเว็บ อ่าน Settings/Logs ส่ง Test ผ่านคิว และ Scheduled Trigger                                        |
| PDF QA                    | ตรวจทั้งสองหน้า | พิกัด ฟอนต์ ข้อความ ภาพเทียบข้างกัน/ซ้อน และลายเซ็นสังเคราะห์                                                    |

Integration Tests ใช้ `demo-factory-inspection` บน Emulator แยกจากข้อมูล Cloud ของโรงงาน การทดสอบผ่านใน Emulator ไม่แทนการตรวจรับอุปกรณ์จริงหรือ Cloud ครบทุกกรณี

หลักฐานสำคัญ:

- [ผลอีเมลและบัญชีล่าสุด](/Users/triratwongsit/Thanapakdee/factory-inspection/docs/email-notification-live-test.json)
- [ผลตรวจคิวจากหน้าเว็บ](/Users/triratwongsit/Thanapakdee/factory-inspection/docs/notification-cloud-verification.json)
- [สถานะ Cloud ที่อ่านเพื่อรายงานนี้](/Users/triratwongsit/Thanapakdee/factory-inspection/docs/status-cloud-snapshot-2026-11-04.json)
- [ภาพหน้าเว็บที่แสดงส่งสำเร็จ](/Users/triratwongsit/Thanapakdee/factory-inspection/docs/qa/notification-access-and-mail-live.jpg)
- [ภาพ Scheduled Executions](/Users/triratwongsit/Thanapakdee/factory-inspection/docs/qa/notification-scheduled-executions.jpg)
- [ผล Audit PDF](/Users/triratwongsit/Thanapakdee/factory-inspection/docs/reference-matched-export-audit.json)
- [ผลเปรียบเทียบภาพ PDF](/Users/triratwongsit/Thanapakdee/factory-inspection/docs/reference-visual-comparison.json)

### Backup และการส่งมอบ

- Backup ปัจจุบันเป็น **v3 รวม 18 Collections** และอ่าน v1/v2 ได้
- มี Validator ตรวจ Schema, Timestamp, ความสัมพันธ์ Template/ลายเซ็น/Snapshot/Audit
- Restore แบบ create-only ไม่เขียนทับฐานที่กำลังมีข้อมูล
- Restore จะปิดแจ้งเตือน Workflow ล้างผลยืนยัน Test ของ Runtime และพักคิวที่ยังไม่ Sent เพื่อไม่ส่งอีเมลย้อนหลังอัตโนมัติ
- ผ่านการ Backup/Restore จริงใน Emulator รวมข้อมูลลายเซ็นและคิวแจ้งเตือน
- Backup ไม่ใช่ Atomic Snapshot ต้องพักการเขียนตามคู่มือ
- Auth users/UID, IAM, env และ Hosting configuration ต้องกู้คืนแยก ไม่ได้ถูกย้ายครบโดย Backup Firestore เพียงไฟล์เดียว
- มี `.github/workflows/ci.yml` แต่ Directory นี้ยังไม่เป็น Git repository และยังไม่มีผล CI จาก GitHub

## ปัญหาและงานค้าง

| ลำดับ | งานค้าง/ข้อจำกัด                          | สถานะที่ต้องเข้าใจ                                                                                                    |
| ----- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| 1     | ยืนยัน Google บ่อยเกินจำเป็น              | พบสาเหตุแล้ว ยังไม่ได้แก้ helper ให้ใช้ช่วง 5 นาที                                                                    |
| 2     | ผู้รับอีเมลจริงและนโยบายวิกฤต             | ยังไม่มี Route/Recipient บน Cloud และ Workflow notifications ยังปิด                                                   |
| 3     | Workflow ครบสามบัญชีจริงบน Cloud          | Emulator ผ่าน แต่ยังไม่ตรวจรับ Draft/Refresh/Submit/Return/Review/Acknowledge/Complete ครบชุดจริง                     |
| 4     | Google สมัครเจ้าหน้าที่บัญชีที่สอง        | Rules/Service ผ่าน Emulator และ Deploy แล้ว แต่ยังไม่ได้ตรวจ Browser ด้วยบัญชีที่สองจริง                              |
| 5     | ลายเซ็นบนมือถือ/แท็บเล็ตจริง              | ต้องตรวจนิ้ว ปากกา หมุนหน้าจอ และ Refresh ข้ามอุปกรณ์                                                                 |
| 6     | พิมพ์/Export ตรวจรับโรงงาน                | ต้องตรวจ F14 จริง, Microsoft Excel จริง และลายเซ็นบุคคลจริง                                                           |
| 7     | แบบฟอร์มเครื่องอื่น                       | อีก 17 ไฟล์ยังไม่มี Print Profile ที่วิเคราะห์และตรวจรับครบ                                                           |
| 8     | Network failure / concurrency ข้ามเครื่อง | มี Service/Emulator tests แต่ยังไม่ตรวจ Cloud แบบผู้ใช้จริงครบ                                                        |
| 9     | Recovery Cloud                            | ยังไม่ซ้อมกู้คืนทั้ง Firestore/Auth UID/IAM/Hosting บน Recovery Project                                               |
| 10    | Source ownership และ CI                   | ยังต้องจัด Git repository, remote, CI จริง และผู้ดูแลหลัก/สำรอง                                                       |
| 11    | Dependency และ quota                      | มีบันทึก audit รุ่นก่อน ต้องตรวจใหม่ก่อนรับมอบ; ไม่ได้รัน npm audit ใหม่ในรอบรายงานนี้                                |
| 12    | คู่มือบางส่วนเป็นประวัติ                  | README/คู่มือบางย่อหน้ายังกล่าวถึง allowlist, Backup v2 หรือยังไม่มี Cloud จากช่วงก่อนหน้า ต้องปรับให้สอดคล้องทั้งชุด |

ข้อจำกัดการใช้งานที่ยังอยู่: ไม่มี Offline Draft, ไม่มีหลายกะต่อคนต่อวัน, หนึ่งเอกสารต่อ UID/เครื่อง/Template/วันที่, ยังไม่มีระบบแนบภาพความผิดปกติ, Master โหลดสูงสุด 100 เครื่อง และกราฟไม่ใช่ยอดรวมทั้งฐานอัตโนมัติ

ข้อมูล quota/Spark ต้องติดตาม Usage ของโปรเจกต์จริง ไม่มีการรับประกันใช้งานฟรีแบบไม่จำกัดจำนวนเอกสารหรืออีเมล

## ลำดับงานถัดไป

1. ปรับการยืนยัน Google ซ้ำให้สอดคล้องกับช่วงเวลาใน Rules โดยไม่ลดการตรวจสิทธิ์ฝั่ง Server
2. ตรวจสมัคร Google บัญชีที่สองจริง และเตรียมบัญชีผู้ตรวจสอบ/ผู้รับทราบแยกบุคคล
3. ตรวจ Master/Template ที่มีบน Cloud ว่าตรงต้นฉบับ และทำ Workflow พร้อมลายเซ็นครบสามบัญชี
4. ตั้งผู้รับรายเครื่อง อีเมลเจ้าของเอกสาร ระดับวิกฤต และรอบเอกสารค้าง แล้วทดสอบทั้ง 6 เหตุการณ์ก่อนเปิด `workflowEnabled`
5. ตรวจการวาด/อัปโหลด/Refresh และ Snapshot บนอุปกรณ์จริง รวมพิมพ์ F14 และเปิด Excel ที่โรงงาน
6. ซ้อม Recovery Cloud จัด Git/CI สิทธิ์เจ้าของระบบ และปรับคู่มือเก่าให้ตรงสถานะล่าสุด
7. ให้โรงงานตรวจรับและลงชื่อในรายการ Acceptance Criteria ก่อนถือว่า Production-Ready

รายการข้างต้นเป็นงานถัดไปที่แนะนำ ยังไม่ได้ดำเนินการเพิ่มเติมเพียงเพราะจัดทำรายงานนี้

## ไฟล์ส่งมอบและเอกสารอ้างอิง

| รายการ                            | ตำแหน่ง                                                                                                                                                                                      |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| สถานะสะสม/ประวัติงาน              | [IMPLEMENTATION_STATUS.md](/Users/triratwongsit/Thanapakdee/factory-inspection/IMPLEMENTATION_STATUS.md)                                                                                     |
| คู่มืออีเมล/เปลี่ยนผู้ส่ง         | [EMAIL_NOTIFICATIONS.md](/Users/triratwongsit/Thanapakdee/factory-inspection/EMAIL_NOTIFICATIONS.md)                                                                                         |
| ติดตั้ง/บัญชีและสิทธิ์            | [SETUP.md](/Users/triratwongsit/Thanapakdee/factory-inspection/SETUP.md)                                                                                                                     |
| คู่มือผู้ใช้                      | [USER_MANUAL.md](/Users/triratwongsit/Thanapakdee/factory-inspection/USER_MANUAL.md)                                                                                                         |
| ระบบลายเซ็น                       | [SIGNATURE_MANAGEMENT.md](/Users/triratwongsit/Thanapakdee/factory-inspection/SIGNATURE_MANAGEMENT.md)                                                                                       |
| PDF/ฟอนต์/F14                     | [PDF_TYPOGRAPHY.md](/Users/triratwongsit/Thanapakdee/factory-inspection/PDF_TYPOGRAPHY.md)                                                                                                   |
| ฐานข้อมูล/สิทธิ์                  | [DATABASE_SCHEMA.md](/Users/triratwongsit/Thanapakdee/factory-inspection/DATABASE_SCHEMA.md)                                                                                                 |
| Deploy                            | [DEPLOYMENT.md](/Users/triratwongsit/Thanapakdee/factory-inspection/DEPLOYMENT.md)                                                                                                           |
| Backup/Restore                    | [BACKUP_RESTORE.md](/Users/triratwongsit/Thanapakdee/factory-inspection/BACKUP_RESTORE.md)                                                                                                   |
| การดูแล/โควตา                     | [MAINTENANCE.md](/Users/triratwongsit/Thanapakdee/factory-inspection/MAINTENANCE.md)                                                                                                         |
| Apps Script พร้อมวาง              | [Code.gs](/Users/triratwongsit/Thanapakdee/factory-inspection/apps-script/dist/Code.gs) และ [Manifest](/Users/triratwongsit/Thanapakdee/factory-inspection/apps-script/dist/appsscript.json) |
| PDF ผลลัพธ์สำหรับตรวจรับ          | [factory-inspection-reference-matched.pdf](/Users/triratwongsit/Thanapakdee/factory-inspection/output/pdf/factory-inspection-reference-matched.pdf)                                          |
| ไฟล์อ้างอิง PDF ที่เก็บในโปรเจกต์ | [robot-layout-reference.pdf](/Users/triratwongsit/Thanapakdee/factory-inspection/docs/reference/robot-layout-reference.pdf)                                                                  |
| Worker บน Google                  | [FactoryCheck Notification Worker](https://script.google.com/u/1/home/projects/1pC_2jhSsQnviVU9hF283V6u_B02EHuwhvApbgzPMcK10-i0mReu8py_r/edit)                                               |

เอกสารสถานะสะสมมีผลทดสอบและข้อจำกัดของรุ่นก่อนปะปนเป็นประวัติ เช่นข้อความว่ายังไม่มี Firebase/ยังไม่ Deploy รายงานฉบับนี้สรุปสถานะล่าสุดและแยกส่วนที่ตรวจจริงออกจากสิ่งที่ยังค้างแล้ว
