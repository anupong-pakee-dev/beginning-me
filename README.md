# ระบบงบประมาณส่วนตัว (Personal Budget)

**เวอร์ชัน 1.5.0** (26 ธ.ค. 2569) — [ประวัติการแก้ไข](design/budget-app-design.md#ประวัติการแก้ไข)

สร้างตาม [budget-app-design.md](design/budget-app-design.md) — `เงินคงเหลือ = รายรับรวม − รายจ่ายรวม`, ไทย/อังกฤษ, ปี พ.ศ./ค.ศ. ตามภาษา

## เริ่มใช้งาน (development)

ต้องมี Node.js 22+ เท่านั้น ไม่ต้องติดตั้ง PostgreSQL: ถ้าไม่ได้ตั้ง `DATABASE_URL` ระบบจะใช้ **PGlite** (PostgreSQL ตัวจริงที่ฝังในโปรเซส) เก็บข้อมูลที่ `server/data/pglite`

```powershell
npm install
npm run dev
```

- เว็บ: http://localhost:5173 (Vite ส่งต่อ `/api` ไปที่ API)
- API: http://localhost:3000/api/v1
- อีเมล (ยืนยัน/รีเซ็ตรหัสผ่าน) จะ**พิมพ์ลงเทอร์มินัล**ของ API พร้อมลิงก์ — เปิดลิงก์นั้นในเบราว์เซอร์ได้เลย
- migration รันอัตโนมัติตอนเริ่ม API (ปิดได้ด้วย `AUTO_MIGRATE=false`)

## คำสั่ง

| คำสั่ง | ทำอะไร |
|---|---|
| `npm run dev` | รัน API + เว็บพร้อมกัน |
| `npm test` | ทดสอบทั้งหมด (server 86 ข้อ + web 55 ข้อ) |
| `npm run build` | build เว็บ (`web/dist`) และ API (`server/dist`) |
| `npm start` | รัน API แบบ production — เสิร์ฟหน้าเว็บจาก `web/dist` ด้วย |
| `npm run migrate` | รัน migration · `npm run migrate:down -w server` ย้อน 1 ขั้น |

## Production

1. ตั้งค่าตาม `server/.env.example` อย่างน้อย: `NODE_ENV=production`, `DATABASE_URL=postgres://…`, `APP_URL=https://your-domain`, `EMAIL_PROVIDER=resend` + `RESEND_API_KEY`
2. `npm run build` แล้ว `npm start`
3. วางหลัง reverse proxy ที่ทำ HTTPS (ตั้ง `TRUST_PROXY=true`) — cookie เป็น `Secure` อัตโนมัติใน production และมี HSTS/CSP

## Deploy ฟรี (Vercel + Neon)

[vercel.json](vercel.json) ตั้งค่า build, region (Singapore) และเส้นทางไว้แล้ว: Vercel เสิร์ฟหน้าเว็บจาก `web/dist` ส่วน `/api/*` เข้า [api/index.mjs](api/index.mjs) → `server/src/vercel.ts`

1. สร้างโปรเจกต์ที่ [Neon](https://neon.com) (region Singapore) แล้วคัดลอก connection string แบบ pooled
2. `npx vercel login` แล้ว `npx vercel link` ในโฟลเดอร์นี้ (Root Directory ปล่อยเป็นโฟลเดอร์หลัก)
3. ที่หน้าโปรเจกต์ใน Vercel → **Settings → Environment Variables** เพิ่มเฉพาะ **Production**: `DATABASE_URL` และ `DEMO_MODE=true`
4. `npx vercel deploy --prod` (migration รันตอน build ของ production)

- `DEMO_MODE=true` เพิ่มปุ่ม **ลองเล่นด้วยข้อมูลจำลอง** (บัญชีแยกของแต่ละคน พร้อมข้อมูลตัวอย่าง 6 เดือน) ข้าง ๆ การสมัครจริง ป้ายทดลองใช้ขึ้นเฉพาะบัญชีทดลอง ใช้พร้อม `SSO_ISSUER` ไม่ได้
- ถ้ายังไม่ได้ตั้งผู้ให้บริการอีเมล (`EMAIL_PROVIDER=console` ใน production) แอปจะซ่อนการยืนยันอีเมลและลืมรหัสผ่าน และเตือนตอนสมัครว่ายังกู้รหัสผ่านไม่ได้
- บัญชีทดลองใช้ได้ 7 วัน บัญชีที่หมดอายุจะถูกลบถาวรเมื่อมีคนกดทดลองใช้ครั้งถัดไป บัญชีที่สมัครเองไม่ถูกลบอัตโนมัติ
- `APP_URL` ไม่ต้องตั้งบน Vercel ยกเว้นใช้โดเมนของตัวเอง
- ทางเลือก: [render.yaml](render.yaml) สำหรับ Render ต้องใส่เองแค่ `DATABASE_URL` (แพ็กเกจฟรีหลับเมื่อไม่มีคนเข้า 15 นาที)

## จัดลำดับและลบด้วยการลาก

ลากที่จับ (จุด 6 จุด) หน้ารายการขึ้นลงเพื่อจัดลำดับในวันเดียวกัน กด **คืนลำดับเดิม** เพื่อล้าง · ลากลงแถบถังขยะด้านล่างเพื่อลบ แล้วกด **เลิกทำ** ได้ถ้าลบผิด

หน้าออมใช้แบบเดียวกัน: ลากการ์ดเป้าหมาย หรือเงินที่ออมแต่ละครั้งในหน้าต่างประวัติ

## คัดลอกรายการจากเดือนก่อน

ปุ่ม **คัดลอกจากเดือนก่อน** ในหน้าหลัก เลือกรายรับหรือรายจ่ายของเดือนก่อนหน้ามาใส่เดือนที่ดูอยู่ได้ทีละรายการหรือทั้งหมด วันที่เป็นวันเดียวกันของเดือน รายการที่เดือนนี้มีชื่อเดียวกันอยู่แล้วจะไม่ถูกติ๊กไว้ให้ เพื่อกันการคัดลอกซ้ำ

## ส่งออกตารางรายรับ-รายจ่าย

ปุ่ม **ส่งออก** ในหน้าหลัก สร้างไฟล์ **รูปภาพ (PNG)**, **Excel (.xlsx)** หรือ **PDF** ของเดือนที่ดูอยู่ หรือช่วงวันที่ที่กำหนดเอง (ไม่เกิน 366 วัน) กรองเฉพาะรายรับ/รายจ่ายได้ และเลือกได้ว่าจะแสดง **ชื่อ + จำนวนเงิน**, **จำนวนเงินอย่างเดียว** หรือ **เฉพาะสรุปยอด** (ไม่มีรายการ)

ถ้าช่วงวันที่คร่อมหลายเดือน เลือกยอดคงเหลือได้ว่าจะ **แยกแต่ละเดือน** (มีตารางสรุปรายเดือน) หรือ **รวมทั้งช่วง**

ไฟล์สร้างในเบราว์เซอร์ ไม่ถูกส่งหรือเก็บไว้ที่ไหน รายละเอียดอยู่ใน [เอกสารออกแบบ 6.4](design/budget-app-design.md#64-ไฟล์ที่ส่งออก)

## เข้าสู่ระบบด้วยบัญชี note_me (SSO)

ตั้งค่าได้ให้ใช้บัญชีเดียวกับ [note_me](../note_me) — สมัคร/ยืนยันอีเมล/ลืมรหัส/เปลี่ยนรหัส ทำที่ note_me ทั้งหมด ถ้าไม่ตั้ง `SSO_ISSUER` ระบบใช้อีเมล + รหัสผ่านของตัวเองเหมือนเดิม

- เข้าสู่ระบบในหน้าของแอปนี้ได้เลยด้วยอีเมล + รหัสผ่านเดียวกับ note_me เซิร์ฟเวอร์ส่งไปให้ note_me ตรวจ ไม่เก็บรหัสไว้ที่นี่ แต่ละเว็บเข้าสู่ระบบแยกกัน
- ถ้าเข้า note_me ค้างไว้แล้ว กด **ใช้บัญชีที่เข้า note_me ค้างไว้** เพื่อเข้าโดยไม่ต้องพิมพ์รหัส
- กด **โน้ต** หรือเปิดโน้ตที่แนบไว้ จะเข้า note_me ด้วยบัญชีเดียวกันทันทีโดยไม่ต้องเข้าสู่ระบบอีก
- เข้าครั้งแรก: ถ้ามีบัญชีที่อีเมลตรงกันอยู่แล้ว จะผูกกับบัญชีนั้น ข้อมูลเดิมอยู่ครบ ถ้าไม่มีจะสร้างใหม่
- แอปนี้ขึ้นเป็นอุปกรณ์ "งบประมาณ · …" ในหน้าตั้งค่าของ note_me — สั่งออกจากระบบตรงนั้น, เปลี่ยนรหัส, ถูกระงับ หรือลบบัญชีที่ note_me จะออกจากแอปนี้ภายใน `SSO_CHECK_SECONDS` (ค่าเริ่มต้น 5 นาที)
- ออกจากระบบที่แอปนี้ จะยกเลิก session ของแอปนี้ที่ note_me ด้วย แต่ไม่ออกจาก note_me
- ถ้า note_me ติดต่อไม่ได้ คนที่เข้าอยู่แล้วยังใช้ต่อได้ (ตรวจซ้ำคำขอถัดไป) แต่เข้าสู่ระบบใหม่ไม่ได้จนกว่า note_me จะกลับมา

**ตั้งค่าตอนพัฒนา (เครื่องเดียว)** — note_me ใช้ API 3001 + เว็บ 5174 ส่วนแอปนี้ใช้ 3000 + 5173 สร้างรหัสลับร่วมด้วย `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`

`note_me/.env`
```
PORT=3001
APP_URL=http://localhost:5174
SSO_CLIENT_ID=budget
SSO_CLIENT_SECRET=<รหัสลับร่วม>
SSO_CLIENT_NAME=งบประมาณ
SSO_REDIRECT_URIS=http://localhost:5173/api/v1/auth/sso/callback
```

`beginning_me/server/.env`
```
SSO_ISSUER=http://localhost:5174
SSO_CLIENT_ID=budget
SSO_CLIENT_SECRET=<รหัสลับร่วม>
```

**Production:** `SSO_ISSUER` = โดเมนของ note_me, `SSO_REDIRECT_URIS` = `https://<โดเมนแอปนี้>/api/v1/auth/sso/callback` ใช้คนละโดเมนหรือ subdomain ก็ได้ (คุกกี้ไม่ต้องแชร์กัน)

## โครงสร้าง

```
server/src
  app.ts                  ประกอบระบบ: hooks (CSRF, session, locale), error handler, routes
  modules/
    auth/      repo · service · routes   สมัคร, login/logout, ยืนยันอีเมล, ลืม/รีเซ็ตรหัส (เจ้าของตาราง users, auth_tokens, sessions)
               sso                       เข้าสู่ระบบผ่าน note_me (authorization code + PKCE)
    account/   routes                    /me, ตั้งค่าภาษา, เปลี่ยนรหัส — คุยผ่าน AuthService เท่านั้น
    ledger/    repo · service · routes   CRUD รายการ (repo บังคับกรอง user_id ผ่าน forUser())
    reports/   service · routes          สรุป/กราฟ — อ่านผ่าน LedgerService ไม่แตะตาราง entries
  shared/     db (pg | PGlite) · migrate · i18n · errors · validation · events · featureFlags · email · rateLimit · time
  migrations/ index.ts                   ทุก migration มี up/down
  locales/    th.ts · en.ts              ข้อความ error และอีเมลฝั่งเซิร์ฟเวอร์
web/src
  lib/format.ts            ฟอร์แมตวันที่ (พ.ศ./ค.ศ.), เงิน, แปลงจำนวนเงิน → สตางค์
  lib/api.ts               เรียก API (+ CSRF header, Accept-Language)
  locales/th.json, en.json ข้อความทุกข้อความในหน้าจอ
  lib/export/              สร้างไฟล์ส่งออก PNG, PDF, Excel ในเบราว์เซอร์
  components/DateField.tsx ช่องเลือกวันที่ที่แสดงปี พ.ศ. แต่ส่งค่า ค.ศ.
  pages/                   Login/Register/Forgot/Reset/Verify, Dashboard, Charts, Settings
```
