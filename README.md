# Photobooth Natal PPGT 2026

Photobooth kiosk web app untuk **Christmas Celebration PPGT Klasis Makassar Timur 2026**.
Tamu mengambil 3 foto, aplikasi menyusunnya menjadi satu kolase berframe, mengunggahnya ke
Supabase, lalu menampilkan **QR code** agar foto bisa dibuka dan disimpan dari ponsel.

- **Stack**: Next.js 16 (App Router) · React 19 · TypeScript · Supabase (Postgres + Storage) · Vercel
- **Target biaya**: free tier Vercel (Hobby) + Supabase (Free)
- **Bahasa UI**: Indonesia

> Next.js versi ini memiliki perubahan API. Baca [AGENTS.md](AGENTS.md) dan dokumen di
> `node_modules/next/dist/docs/` sebelum mengubah konvensi framework (mis. `proxy`, `cacheComponents`).

## Mulai cepat (lokal)

```powershell
npm install
copy .env.example .env        # lalu isi nilainya, lihat docs/DEPLOYMENT.md
npm.cmd run dev -- --hostname 127.0.0.1
```

Buka <http://localhost:3000> dan cek <http://localhost:3000/api/health>.
Respons sehat: `{"status":"ok","database":"connected","event":"active","storage":"ready"}`.

> Di Windows PowerShell gunakan `npm.cmd` / `npx.cmd` jika muncul error *running scripts is disabled*.

## Perintah

| Perintah | Fungsi |
| --- | --- |
| `npm run dev` | Server development |
| `npm run build` / `npm start` | Build dan jalankan produksi |
| `npm run lint` | ESLint |
| `npx tsc --noEmit` | Type-check |
| `node scripts/smoke-test.mjs` | Uji integrasi di build produksi (butuh `npm run build` dulu; tidak menulis foto) |
| `node scripts/hash-pin.mjs <PIN>` | Membuat nilai `KIOSK_PIN_HASH` / `ADMIN_PIN_HASH` |

## Alur pengguna

```
/  ->  /setup (pilih event & kunci kamera)  ->  /capture (1 foto per slot -> kolase -> upload -> QR)
/display (monitor tamu; di perangkat ini atau perangkat lain, login PIN kiosk tim yang sama)
                        ->  mengikuti /capture tim itu lewat WebRTC: kamera live layar penuh,
                            hitung mundur, kilatan, kolase + QR; tanpa tombol
/master (PIN admin)  ->  buat event (nama + template) + link/QR galeri, upload frame PNG + atur posisi foto
                        admin utama juga membuat akun admin photobooth (nama + PIN); tiap admin
                        hanya melihat event/template miliknya dan mengatur PIN kiosknya sendiri
/g/<kode>  ->  galeri tamu: semua foto event, lihat & unduh
```

QR berisi `https://<domain>/p/<slug>`; saat dipindai, server membuat signed URL baru dan
mengarahkan ke gambar. Foto dihapus otomatis setelah `events.retention_days`.

## Struktur proyek

```
src/
  app/                    Routing saja (tipis): halaman + route handler API
    api/                  Endpoint HTTP, lihat docs/API.md
    capture/ setup/ p/    Halaman & link publik
  features/               Kode UI per fitur (client components)
    booth/                Sesi foto: kamera, kolase, upload, QR
    setup/                Pemilihan event & kamera
    gallery/              Galeri foto event untuk tamu
    master/               Upload template + editor posisi foto
    kiosk/                Gerbang PIN kiosk
  lib/                    Logika bersama, tanpa UI
    photos/               Aturan domain foto (akses, kuota, slug, konstanta)
    supabase/             Klien Supabase (service-role, server only)
    auth/                 PIN, sesi kiosk/admin, akun admin photobooth
    http/ config/ client/ Helper kecil
supabase/migrations/      Skema database + bucket
scripts/                  Utilitas CLI & smoke test
docs/                     Dokumentasi
vercel.json               Jadwal cron harian
```

## Dokumentasi

| Dokumen | Isi |
| --- | --- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Arsitektur, alur data, keputusan desain, batasan free tier |
| [docs/API.md](docs/API.md) | Semua endpoint, request/response, kode error |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Setup Supabase + Vercel, variabel env, checklist hari-H |
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) | Konvensi kode, cara menambah fitur, pengujian, troubleshooting |
