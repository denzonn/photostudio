# Panduan pengembangan

## Prasyarat

- Node.js 20+ dan npm
- (Opsional) Supabase CLI untuk menjalankan migration
- Browser dengan kamera (Chrome/Edge); kamera hanya bekerja di HTTPS atau `localhost`

## Konvensi

- **Bahasa**: teks UI dan pesan error API dalam bahasa Indonesia; kode, nama, dan komentar dalam bahasa Inggris.
- **Route handler tipis**: validasi request → panggil fungsi di `src/lib` → kembalikan response. Aturan bisnis jangan ditulis di `route.ts`.
- **Satu sumber kebenaran**: konstanta foto (`MAX_PHOTO_BYTES`, `PHOTOS_BUCKET`, `DOWNLOAD_FILE_NAME`) berada di
  `lib/photos/constants.ts` dan dipakai bersama oleh server maupun client (`features/booth/constants.ts`).
  Pastikan nilai `MAX_PHOTO_BYTES` tetap sama dengan `file_size_limit` pada migration Supabase.
- **Error API**: gunakan `jsonError(pesan, status)` dari `lib/http/responses.ts`.
- **Server-only**: file yang memakai service-role key harus `import "server-only"`.
- **Jangan log rahasia**: log hanya `error.message`, tidak pernah key/PIN/URL bertanda tangan.
- **Skema DB**: ubah lewat migration baru di `supabase/migrations/` (format `YYYYMMDDNNNN_nama.sql`), jangan edit migration lama yang sudah diterapkan.

## Menambah fitur: contoh

**Endpoint baru** (mis. daftar foto untuk admin):
1. Tambah logika di `src/lib/<domain>/…` (query, aturan).
2. Buat `src/app/api/<nama>/route.ts` yang memanggilnya; lindungi (same-origin / auth) sesuai kebutuhan.
3. Dokumentasikan di `docs/API.md` dan tambahkan kasus di `scripts/smoke-test.mjs`.

**Layar/komponen baru**: buat folder di `src/features/<fitur>/`, halaman tipis di `src/app/<rute>/page.tsx`.

**Menambah frame/template**: tidak perlu ubah kode. Buka `/master` (PIN `ADMIN_PIN_HASH`), upload PNG
dengan lubang transparan, atur kotak foto, Simpan. Lalu pilih template di `/setup` pada perangkat kiosk.
Template bawaan ada di `lib/templates/model.ts` (`BUILTIN_TEMPLATE`).

## Pengujian

```powershell
npx.cmd tsc --noEmit
npm.cmd run lint
npm.cmd run build
node scripts/smoke-test.mjs
```

> Catatan: smoke test memakai PIN uji dari env (`4242` kiosk, `8686` admin). Jika PIN sudah diatur di `/master`,
> nilai di tabel `settings` yang berlaku. Jalankan dengan PIN aslinya:
> `$env:SMOKE_KIOSK_PIN="<pin kiosk>"; $env:SMOKE_ADMIN_PIN="<pin admin>"; node scripts/smoke-test.mjs`.

`smoke-test.mjs` menjalankan `next start` di port 3111 dengan PIN uji `4242` dan memeriksa: halaman, login/PIN,
cookie palsu/kedaluwarsa, penolakan upload (tanpa sesi, JPEG palsu, > 1 MiB), cron tanpa secret, throttle login,
dan `/api/health` ke Supabase asli. Skrip ini **tidak menulis foto** dan **tidak menjalankan cleanup**.

Yang belum diotomasi (uji manual di perangkat): alur kamera → 3 foto → QR, memindai QR di iOS/Android,
upload melalui jaringan lambat, sesi panjang. Lihat checklist di [DEPLOYMENT.md](DEPLOYMENT.md#4-checklist-sebelum-hari-h).

## Catatan implementasi

- **Race di sesi foto**: upload/arsip/QR diberi request id di ref (`uploadRequestRef`, dst). Setiap kali sesi berubah
  (`invalidateCollage`, `closeQrModal`) id dinaikkan sehingga respons lama diabaikan. Pertahankan pola ini saat mengubah alur.
- **Kamera**: dibuka saat stage `capture` dan dilepas saat keluar; jangan menyimpan `MediaStream` di state.
- **PowerShell 5.1** tidak mengirim header `Cookie` kustom lewat `Invoke-WebRequest`; uji cookie dengan Node (`fetch`) atau `curl.exe`.
- **Next.js 16**: `cacheComponents` aktif, sehingga halaman yang membaca `cookies()`/request di server harus dibungkus `<Suspense>`.
  Karena itu gerbang PIN dibuat sebagai client component yang memanggil `/api/kiosk/session`.

## Ide pengembangan lanjutan

- Panel admin foto (memakai sesi admin `/master`): daftar foto, hapus manual, statistik, ekspor.
- Antrean offline (IndexedDB) agar foto tidak hilang saat internet putus total.
- Rate limit terdistribusi (Vercel Firewall / Upstash) menggantikan throttle per instance.
- Kompresi `frame-natal-2026.png` (1,1 MB) ke WebP dan pre-load sekali.
- Pemantauan error (Sentry free tier) dan alert kuota storage.
