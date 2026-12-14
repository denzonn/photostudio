# Referensi API

Semua endpoint ada di `src/app/**/route.ts`. Error API selalu berbentuk `{ "error": "<pesan>" }`.
Endpoint yang mengubah data (`POST`) mewajibkan header `Origin` sama dengan `Host` (same-origin).

| Method & path | Auth | Fungsi |
| --- | --- | --- |
| `GET /api/health` | – | Cek DB, event aktif, bucket (di-cache 30 dtk) |
| `GET /api/kiosk/session` | – | Apakah sesi kiosk valid |
| `POST /api/kiosk/session` | same-origin | Login PIN, set cookie sesi |
| `POST /api/photos` | same-origin + sesi kiosk* | Upload kolase |
| `GET /p/[slug]` | – | Link QR permanen → 302 ke signed URL (10 mnt) |
| `GET /api/photos/[slug]/share` | – | Signed URL sebagai JSON (hanya dipakai di localhost) |
| `GET /api/photos/[slug]/download` | – | 302 ke signed URL yang memaksa unduhan (5 mnt) |
| `POST /api/photos/archive` | localhost saja | Simpan salinan HQ ke `archive_photo/` |
| `GET /api/cron/cleanup` | `Bearer CRON_SECRET` | Hapus foto kedaluwarsa + objek yatim |

\* Sesi kiosk hanya diperiksa jika `KIOSK_AUTH_ENABLED=true`.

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

`multipart/form-data` dengan field `image` (JPEG ≤ 1.048.576 byte).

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
