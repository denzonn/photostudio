# Deployment (Vercel + Supabase)

## 1. Supabase

1. Buat project di <https://supabase.com> (Free).
2. Tautkan dan terapkan skema + bucket dari repo:
   ```powershell
   supabase link --project-ref <project-ref>
   supabase db push
   ```
   Migration membuat tabel `events`/`photos`, mengaktifkan RLS, membuat bucket `photos` (private, 1 MiB) dan satu event awal.
   Migration `202612150001_templates.sql` menambah tabel `templates` dan bucket `templates` (public, PNG, 5 MiB)
   untuk halaman `/master`; `202612160001_event_gallery.sql` menambah `events.template_id` dan
   `events.gallery_code` (link galeri); `202612170001_settings.sql` membuat tabel `settings` untuk PIN yang
   diatur dari `/master` (menimpa `KIOSK_PIN_HASH`, `ADMIN_PIN_HASH` di env); `202612170002_admins.sql` membuat
   tabel `admins` (admin photobooth) dan kolom `owner_id` di `events`/`templates`. Project yang sudah berjalan cukup `supabase db push` lagi, atau
   jalankan isi file-file tersebut di SQL Editor.
3. Ambil UUID event aktif (SQL Editor): `select id, name, retention_days, max_photos from public.events where is_active;`
4. Ambil kunci di *Project Settings → API Keys*: **Project URL** dan **service_role / secret key**.

## 2. Variabel environment

Set di Vercel (*Settings → Environment Variables*, Production + Preview) dan di `.env` lokal.

| Variabel | Wajib | Keterangan |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` (atau `SUPABASE_URL`) | ✅ | `https://<ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | ✅ | Kunci **service_role**/secret. **Server only**, jangan beri prefiks `NEXT_PUBLIC_`. Jangan tertukar dengan anon key. |
| `NEXT_PUBLIC_EVENT_ID` | – | Cadangan untuk kiosk lama. Event sekarang dibuat di `/master` dan dipilih di `/setup`. |
| `SUPABASE_TARGET` | – | `hosted` di produksi / `local` di lokal. Guard agar tidak salah target. |
| `CRON_SECRET` | ✅ prod | String acak ≥ 32 karakter; dikirim Vercel sebagai Bearer ke cron |
| `KIOSK_PIN_HASH` | – | PIN kiosk awal admin utama. Buat dengan `node scripts/hash-pin.mjs <PIN>`; bisa juga diatur di `/master`. |
| `SESSION_SECRET` | ✅ | String acak ≥ 32 karakter untuk menandatangani cookie |
| `ADMIN_PIN_HASH` | untuk `/master` (login pertama) | PIN admin halaman master template. Buat dengan `node scripts/hash-pin.mjs <PIN>`. Kosong = `/master` tidak bisa dipakai. |
| `NEXT_PUBLIC_LOCAL_ARCHIVE_ENABLED` | – | Jangan set di Vercel. `true` hanya untuk server lokal sendiri. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_APP_URL` | – | Belum dipakai kode (dicadangkan). |

Membuat string acak: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

> **Setiap perubahan env di Vercel baru berlaku setelah _Redeploy_.**

## 3. Vercel

1. Import repo GitHub ke Vercel (framework: Next.js; build default).
2. Isi variabel di atas, lalu deploy.
3. `vercel.json` menjadwalkan `/api/cron/cleanup` sekali sehari (batas plan Hobby). Di luar Vercel (mis. Hostinger)
   server menjalankannya sendiri: 10 menit setelah start, lalu tiap 24 jam (`src/instrumentation.ts`).
4. Buka `https://<domain>/api/health`, harus `status: "ok"`.

## 4. Checklist sebelum hari-H

- [ ] `/api/health` → `ok` di domain produksi
- [ ] Upload satu foto dari kiosk, QR terbuka dari iOS **dan** Android
- [ ] QR tetap bisa dipindai setelah > 10 menit
- [ ] `curl` ke `/api/cron/cleanup` tanpa secret → 401; dengan secret → `{"status":"ok"}`
- [ ] Cek *Storage* Supabase: sisa kuota cukup untuk perkiraan jumlah tamu (±0,9 MB/foto)
- [ ] Uji jaringan buruk: putuskan Wi-Fi saat upload; tombol "Coba simpan online lagi" muncul
- [ ] Izin kamera diberikan; kamera sudah dikunci di `/setup`
- [ ] Jalankan 30+ sesi berturut-turut tanpa reload
- [ ] Admin photobooth yang bertugas sudah membuat PIN kiosk sendiri di `/master` dan membuat eventnya

## 5. Troubleshooting

| Gejala | Penyebab umum | Solusi |
| --- | --- | --- |
| Upload 503, `/api/health` 503 `database: unavailable` | `SUPABASE_SERVICE_ROLE_KEY` salah (mis. anon key / terpotong), URL salah, atau project di-pause | Salin ulang key, cek URL, buka dashboard Supabase untuk *Restore*, **redeploy** |
| `/api/health` → `not_configured` | Env belum ada | Lengkapi env lalu redeploy |
| Upload 401 "Sesi kiosk berakhir" | Belum login, PIN kiosk diganti, akun dinonaktifkan, atau `SESSION_SECRET` kosong | Muat ulang halaman, masukkan PIN |
| Login PIN selalu salah | `KIOSK_PIN_HASH` bukan hasil `scripts/hash-pin.mjs` | Buat ulang hash, set, redeploy |
| Upload 409 | Event tidak aktif atau `max_photos` tercapai | Perbarui baris `events` |
| Upload 429 | > 20 upload/menit | Tunggu; periksa apakah ada trafik tak wajar |
| QR "belum tersedia" di localhost | Normal bila upload gagal | Lihat pesan error di panel review |
| Kamera tidak terbuka | Bukan HTTPS/localhost, izin ditolak, kamera dipakai aplikasi lain | Gunakan HTTPS, izinkan kamera, tutup Zoom/OBS |
| Foto hilang dari QR | `expires_at` terlewati / dihapus cron | Naikkan `events.retention_days` (maks. 30); hanya berlaku untuk foto yang diunggah sesudahnya |

Lihat log runtime di Vercel → *Logs*; pesan error server diawali konteks, mis. `Supabase health check failed: ...`.

## 6. Menjalankan lokal terhadap Supabase hosted

Isi `.env` dengan kunci hosted dan `SUPABASE_TARGET=hosted`. Arsip lokal (`archive_photo/`) aktif otomatis saat development
dan menyimpan salinan kualitas tinggi di mesin lokal; folder ini di-ignore git dan tidak dihapus otomatis.
