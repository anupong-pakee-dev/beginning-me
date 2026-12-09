# ระบบงบประมาณส่วนตัว (Personal Budget)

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
| `npm test` | ทดสอบทั้งหมด (server 35 ข้อ + web 7 ข้อ) |
| `npm run build` | build เว็บ (`web/dist`) และ API (`server/dist`) |
| `npm start` | รัน API แบบ production — เสิร์ฟหน้าเว็บจาก `web/dist` ด้วย |
| `npm run migrate` | รัน migration · `npm run migrate:down -w server` ย้อน 1 ขั้น |

## Production

1. ตั้งค่าตาม `server/.env.example` อย่างน้อย: `NODE_ENV=production`, `DATABASE_URL=postgres://…`, `APP_URL=https://your-domain`, `EMAIL_PROVIDER=resend` + `RESEND_API_KEY`
2. `npm run build` แล้ว `npm start`
3. วางหลัง reverse proxy ที่ทำ HTTPS (ตั้ง `TRUST_PROXY=true`) — cookie เป็น `Secure` อัตโนมัติใน production และมี HSTS/CSP

## โครงสร้าง

```
server/src
  app.ts                  ประกอบระบบ: hooks (CSRF, session, locale), error handler, routes
  modules/
    auth/      repo · service · routes   สมัคร, login/logout, ยืนยันอีเมล, ลืม/รีเซ็ตรหัส (เจ้าของตาราง users, auth_tokens, sessions)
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
  components/DateField.tsx ช่องเลือกวันที่ที่แสดงปี พ.ศ. แต่ส่งค่า ค.ศ.
  pages/                   Login/Register/Forgot/Reset/Verify, Dashboard, Charts, Settings
```

## สิ่งที่ตัดสินใจเพิ่มจากเอกสารออกแบบ

- **Backend:** Fastify + TypeScript (เบากว่า NestJS แต่แบ่งโมดูลตามเอกสารเหมือนกัน), รหัสผ่าน argon2id, validation ด้วย zod
- **ฐานข้อมูลตอน dev:** PGlite แทนการติดตั้ง PostgreSQL — SQL ชุดเดียวกัน สลับเป็น PostgreSQL จริงแค่ตั้ง `DATABASE_URL`
- **CSRF:** double-submit cookie (`csrf_token` + header `X-CSRF-Token`) ทุกคำขอที่ไม่ใช่ GET
- **ช่องเลือกวันที่:** ใช้ dropdown วัน/เดือน/ปี เพราะ `<input type="date">` บังคับให้แสดง พ.ศ. ไม่ได้
- **Rate limit:** เก็บในหน่วยความจำ (พอสำหรับเครื่องเดียว — ถ้ารันหลายเครื่องให้เปลี่ยนไปใช้ Redis ผ่าน interface เดิม)
- เปลี่ยนรหัสผ่านในหน้าตั้งค่าจะออกจากระบบ**อุปกรณ์อื่น**ทั้งหมด แต่คงเครื่องปัจจุบันไว้; รีเซ็ตรหัสผ่านจะออกจากระบบทุกเครื่อง
- เพิ่มรายการขณะดูเดือนอื่น วันที่เริ่มต้นเป็นวันที่ 1 ของเดือนนั้น (ถ้าดูเดือนปัจจุบันเป็นวันนี้)
- API ปฏิเสธปี > 2200 เพื่อกันปี พ.ศ. หลุดเข้ามาโดยไม่ตั้งใจ
