# Referensi API

Semua endpoint ada di `src/app/**/route.ts`. Error API selalu berbentuk `{ "error": "<pesan>" }`.
Endpoint yang mengubah data (`POST`) mewajibkan header `Origin` sama dengan `Host` (same-origin).

| Method & path | Auth | Fungsi |
| --- | --- | --- |
| `GET /api/health` | – | Cek DB, event aktif, bucket (di-cache 30 dtk) |
| `GET /api/kiosk/session` | – | Apakah sesi kiosk valid |
| `POST /api/kiosk/session` | same-origin | Login PIN, set cookie sesi |
| `POST /api/photos` | same-origin + sesi kiosk | Upload kolase; event harus milik pemilik PIN kiosk (selain itu 409) |
| `GET /p/[slug]` | – | Link QR permanen → 302 ke signed URL (10 mnt) |
| `GET /api/photos/[slug]/share` | – | Signed URL sebagai JSON (hanya dipakai di localhost) |
| `GET /api/photos/[slug]/download` | – | 302 ke signed URL yang memaksa unduhan (5 mnt) |
| `POST /api/photos/archive` | localhost saja | Simpan salinan HQ ke `archive_photo/` |
| `GET /api/cron/cleanup` | `Bearer CRON_SECRET` | Hapus foto kedaluwarsa + objek yatim |
| `GET /api/admin/session` | – | `{ authenticated, role: "super" \| "admin", name }` |
| `POST /api/admin/session` | same-origin | Login PIN: admin utama (`ADMIN_PIN_HASH`/settings) atau admin photobooth; cookie `admin_session` (2 jam) |
| `DELETE /api/admin/session` | same-origin | Keluar |
| `GET /api/admin/pins` | sesi admin | Status PIN milik admin yang login, tanpa hash |
| `PUT /api/admin/pins` | same-origin + sesi admin | `{ kioskPin?, adminPin?, currentAdminPin? }`, PIN baru 6–12 angka dan belum dipakai orang lain (409). `adminPin` hanya admin utama. Ganti PIN = sesi lama dengan PIN itu keluar |
| `GET /api/admins` | sesi admin utama | Daftar admin photobooth (nama, aktif, PIN kiosk sudah ada, jumlah event) |
| `POST /api/admins` | same-origin + admin utama | `{ name, pin }` buat akun |
| `PATCH /api/admins/[id]` | same-origin + admin utama | `{ name?, pin?, isActive? }`; PIN baru / nonaktif = akun itu langsung keluar |
| `GET /api/events` | sesi admin atau kiosk | Admin: eventnya sendiri (admin utama: semua) + kode galeri, jumlah foto, `ownerName`. Kiosk atau `?for=kiosk`: event milik pemilik PIN kiosk |
| `POST /api/events` | same-origin + sesi admin | Buat event `{ name, templateId, retentionDays }` |
| `PATCH /api/events/[id]` | same-origin + sesi admin | Ubah `name`, `templateId`, `isActive`, `retentionDays` |
| `GET /api/events/[id]/photos?before=` | sesi admin | Foto event (sama seperti galeri), untuk dikelola di `/master` |
| `DELETE /api/events/[id]/photos` | same-origin + sesi admin | `{ slugs: string[] }` (1–100): hapus permanen baris + file foto & thumbnail |
| `GET /api/display` | sesi kiosk | `/capture`: layar tamu milik pemilik PIN kiosk yang sama yang menunggu tersambung. `?id=`: jawaban untuk layar tamu |
| `POST /api/display` | same-origin + sesi kiosk | `/display` mengirim offer WebRTC (SDP) |
| `PUT /api/display` | same-origin + sesi kiosk | `/capture` menjawab `{ id, answer }`. Video lewat langsung antar perangkat, bukan lewat server |
| `GET /api/gallery/[code]?before=<nextCursor>` | – (kode = rahasia) | Satu halaman (48) foto event, terbaru dulu, thumbnail signed URL 1 jam |
| `GET /g/[code]` | – | Halaman galeri untuk tamu (noindex) |
| `GET /api/templates` | – | Bawaan dulu, lalu hasil upload. Dengan sesi admin: hanya yang boleh dipakai admin itu. `?for=kiosk`: semua |
| `POST /api/templates` | same-origin + sesi admin | Upload template baru (multipart) |
| `PATCH /api/templates/[id]` | same-origin + sesi admin | Ubah nama/slot |
| `DELETE /api/templates/[id]` | same-origin + sesi admin | Hapus template + file frame |

Event dan template milik admin lain dijawab 404. Event baru hanya boleh memakai template bawaan atau
template milik admin itu sendiri (400).

## `GET /api/health`

`200` → `{"status":"ok","database":"connected","event":"active","storage":"ready"}`
`503` → salah satu bagian `"unavailable"` atau `status: "not_configured"` (env belum lengkap). Detail ada di Vercel Logs.

## `POST /api/kiosk/session`

Body: `{ "pin": "1234" }`. Sukses `200 {"authenticated":true}` + cookie `kiosk_session`
(HttpOnly, SameSite=Strict, 12 jam). Jika PIN nonaktif, selalu `200`.

| Status | Arti |
| --- | --- |
| 401 | PIN salah |
| 429 | 5 kali gagal dalam 10 menit |
| 503 | `KIOSK_PIN_HASH` / `SESSION_SECRET` belum diset |

## `POST /api/photos`

`multipart/form-data` dengan field `image` (JPEG ≤ 1.048.576 byte), `eventId` (UUID event yang dipilih
di `/setup`; tanpa field ini dipakai `NEXT_PUBLIC_EVENT_ID`), dan opsional `thumb` (JPEG kecil untuk galeri,
disimpan sebagai `<event>/<slug>_thumb.jpg`). Event tidak ditemukan / ditutup → `409`. Opsional `replaces` (slug versi sebelumnya saat tamu
mengulang foto): versi itu disembunyikan dari galeri, tetapi QR-nya tetap berlaku sampai kedaluwarsa.

`201`:

```json
{
  "status": "ready",
  "downloadPath": "/api/photos/<slug>/download",
  "sharePath": "/api/photos/<slug>/share",
  "viewPath": "/p/<slug>",
  "expiresAt": "2026-12-28T10:00:00.000Z"
}
```

| Status | Arti | Client mencoba ulang? |
| --- | --- | --- |
| 400 | Bukan multipart / bukan JPEG / magic bytes salah | tidak |
| 401 | Sesi kiosk tidak valid | tidak |
| 403 | Bukan same-origin | tidak |
| 409 | Event tidak aktif atau kuota `max_photos` penuh | tidak |
| 413 | File > 1 MiB | tidak |
| 429 | > 20 upload per menit | ya |
| 502 | Storage/DB menolak penyimpanan | ya |
| 503 | Konfigurasi/DB tidak tersedia | ya |

## Template

`GET /api/templates` → `{ templates: [{ id, name, frameUrl, width, height, slots, builtin }] }`.
Template bawaan (`builtin-natal-2026`) selalu ada; jika DB gagal, hanya template bawaan yang dikembalikan.

Slot = pecahan ukuran frame: `{ cx, cy, w, h, rotation }` (`cx`,`w` terhadap lebar; `cy`,`h` terhadap
tinggi; `rotation` derajat searah jarum jam). Batas: 1–6 slot, `cx,cy ∈ [0,1]`, `w,h ∈ [0.01,1.5]`,
`rotation ∈ [-180,180]`.

`POST /api/templates` (multipart): `name` (1–80 karakter), `slots` (JSON), `frame` (PNG ≤ 5 MiB,
300–3000 px per sisi; signature dan ukuran dibaca dari header PNG). `PATCH` menerima JSON `{ name?, slots? }`.

| Status | Arti |
| --- | --- |
| 400 | Data tidak valid, bukan PNG, atau mengubah/menghapus template bawaan |
| 401 | Sesi admin tidak valid |
| 403 | Bukan same-origin |
| 404 | Template tidak ditemukan |
| 413 | Frame > 5 MiB |
| 502 / 503 | Storage/DB menolak atau tidak tersedia; `503` juga jika `ADMIN_PIN_HASH` belum diset |

## `GET /p/[slug]` dan turunannya

| Status | Arti |
| --- | --- |
| 302 | Redirect ke signed URL gambar |
| 404 | Slug tidak valid / tidak ditemukan |
| 410 | `status != ready` atau `expires_at` terlewati |
| 503 | DB/Storage tidak tersedia |

`/p/*` mengembalikan halaman HTML sederhana untuk error; `/api/photos/[slug]/*` mengembalikan JSON.

## `GET /api/cron/cleanup`

Dipanggil Vercel Cron harian dengan header `Authorization: Bearer <CRON_SECRET>`.
Menghapus foto dengan `expires_at` terlewati (storage + baris) dan objek storage berumur > 1 jam tanpa baris
metadata. Respons: `{"status":"ok","deleted":N,"orphans":M}`. Panggil manual:

```powershell
curl.exe -H "Authorization: Bearer $env:CRON_SECRET" https://<domain>/api/cron/cleanup
```
