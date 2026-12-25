# Arsitektur

## Gambaran besar

```mermaid
flowchart LR
  subgraph Browser["Browser kiosk"]
    UI["features/booth<br/>kamera + kolase (canvas)"]
  end
  subgraph Vercel["Vercel (serverless)"]
    API["app/api/*<br/>route handlers"]
    LIB["lib/photos, lib/auth"]
    CRON["Cron harian<br/>/api/cron/cleanup"]
  end
  subgraph Supabase["Supabase (free)"]
    DB[("Postgres<br/>events, photos")]
    ST[("Storage<br/>bucket 'photos' (private)")]
  end
  Phone["Ponsel tamu"]

  UI -- "POST kolase JPEG (<=1 MiB)" --> API
  API --> LIB
  LIB -- "service-role key" --> DB
  LIB -- "service-role key" --> ST
  UI -- "QR berisi /p/slug" --> Phone
  Phone -- "GET /p/slug" --> API
  API -- "302 signed URL" --> Phone
  Phone -- "unduh gambar" --> ST
  CRON --> LIB
```

Prinsip utama:

1. **Browser tidak pernah memegang kunci Supabase.** Semua akses data lewat route handler yang
   memakai `SUPABASE_SERVICE_ROLE_KEY` (hanya server). Bucket bersifat *private*; RLS aktif tanpa policy publik.
2. **Kolase dibuat di browser** (canvas), bukan di server, agar hemat kuota function Vercel.
3. **Foto sementara.** Setiap foto punya `expires_at`; cron harian menghapus yang kedaluwarsa.
4. **Link QR permanen, URL file sementara.** QR memuat `/p/<slug>`; setiap scan menghasilkan signed URL baru (10 menit).

## Lapisan kode

| Lapisan | Lokasi | Aturan |
| --- | --- | --- |
| Routing | `src/app/**` | Tipis. Halaman hanya merakit komponen `features/*`; route handler hanya memvalidasi request lalu memanggil `lib/*`. |
| Fitur UI | `src/features/<fitur>/` | Client components, hooks, dan klien API milik satu fitur. Tidak mengimpor dari fitur lain. |
| Domain & infrastruktur | `src/lib/**` | Logika bersama tanpa UI. `lib/photos` = aturan bisnis foto; `lib/supabase` = klien; `lib/auth` = PIN/sesi. |
| Data | `supabase/migrations/` | Satu-satunya sumber skema. Perubahan skema = migration baru. |

Aturan impor: `app → features → lib`. `lib` tidak boleh mengimpor dari `features` atau `app`.
File server-only memakai `import "server-only"` agar build gagal jika terbawa ke bundle browser.

### Modul penting

| File | Peran |
| --- | --- |
| `features/booth/capture-booth.tsx` | Memuat template terpilih, lalu state machine sesi foto (kamera → 1 foto per slot → review → QR). Request async diberi *request id* di ref; hasil basi diabaikan saat sesi berubah. |
| `features/booth/collage.ts` | Menyusun kolase di canvas dan meng-encode JPEG ≤ 1 MiB (tangga kualitas, lalu downscale 75%). |
| `features/booth/api.ts` | Klien HTTP browser: upload dengan retry (3×, backoff), arsip lokal, penentuan link QR. |
| `features/booth/constants.ts` | Batas ukuran upload, timeout, retry. |
| `lib/templates/model.ts` | Tipe template/slot, template bawaan (`public/frame-natal-2026.png`), validasi slot & PNG. Dipakai server dan browser. |
| `lib/events/store.ts` | Daftar/buat/ubah event, halaman galeri (signed URL thumbnail), cek template dipakai. |
| `features/gallery/` | Halaman galeri tamu `/g/[code]`: grid thumbnail, lihat & unduh. |
| `lib/templates/store.ts` | CRUD template di tabel `templates` + bucket publik `templates`. |
| `features/master/` | Halaman `/master`: upload frame, editor kotak foto (pointer events). |
| `lib/photos/upload.ts` | Menyimpan kolase ke Storage + baris metadata (aman diulang: slug dihitung dari event + isi gambar, jadi retry tidak membuat duplikat). |
| `lib/photos/cleanup.ts` | Menghapus foto kedaluwarsa dan objek yatim dalam batch aman. |
| `lib/photos/access.ts` | Satu-satunya tempat yang memutuskan apakah slug boleh dilihat/diunduh dan membuat signed URL. |
| `lib/photos/quota.ts` | Rate limit (20 upload/menit) dan batas `max_photos`, dihitung di Postgres. |
| `lib/auth/session.ts` | Hash PIN (scrypt), token sesi HMAC per scope (`kiosk` / `admin`) dan pemilik (`super` / id admin), login PIN + throttle. |
| `lib/auth/admins.ts` | Akun admin photobooth: PIN disimpan sebagai hash deterministik + unique index, jadi PIN saja menentukan pemiliknya. |
| `lib/auth/scope.ts` | Filter `owner_id` (`DataScope`) untuk event, template dan upload. |
| `lib/auth/cron.ts` | Validasi timing-safe untuk header `Authorization: Bearer $CRON_SECRET`. |
| `lib/supabase/admin.ts` | Membuat klien service-role + guard salah target (local vs hosted). |
| `lib/supabase/health.ts` | Cek DB, event aktif, dan bucket `photos` dengan cache in-memory 30 detik. |

## Alur upload

```mermaid
sequenceDiagram
  participant B as Browser (kiosk)
  participant A as POST /api/photos
  participant D as Postgres
  participant S as Storage

  B->>B: 3 foto -> canvas -> JPEG <= 1 MiB
  B->>A: multipart image
  A->>A: same-origin, sesi kiosk, ukuran, tipe, magic bytes
  A->>D: event aktif? kuota?
  A->>S: upload {event}/{slug}.jpg
  A->>D: insert photos (status ready, expires_at)
  alt insert gagal
    Note over A,S: file dibiarkan; dipakai lagi oleh retry atau dihapus cleanup
  end
  A-->>B: 201 {sharePath, viewPath, expiresAt}
  B->>B: QR = origin + /p/slug
```

## Model data

- `events` — satu baris per acara: `is_active`, `retention_days` (1–30), `max_photos`, `template_id`, `gallery_code`
  (24 hex acak, link `/g/<code>`). Dibuat di `/master`, dipilih per perangkat kiosk di `/setup`.
- `photos` — satu baris per kolase: `slug` (unik, 22 karakter), `storage_path`, `status`, `expires_at`.
- Bucket `photos` — private, batas 1 MiB, hanya `image/jpeg|png`.

## Keamanan

| Ancaman | Mitigasi |
| --- | --- |
| Upload massal oleh pihak luar | Cek `Origin`, sesi kiosk (PIN), rate limit 20/menit, `max_photos`, validasi MIME + magic bytes + ukuran |
| Brute force PIN | Throttle 5 gagal/10 menit per klien, 50 per pengunjung di belakang CDN, 300 per IP proxy terakhir (per instance) + scrypt |
| Menebak URL foto | Slug acak 22 karakter, bucket private, signed URL singkat |
| Kebocoran kunci | Service-role hanya di server (`server-only`); `.env*` di-ignore git |
| Endpoint cron dipanggil publik | Wajib `Authorization: Bearer $CRON_SECRET` |

PIN kiosk **selalu wajib**. Admin utama dan tiap admin photobooth punya PIN admin dan PIN kiosk sendiri;
PIN menentukan pemilik sesi, dan semua data dibatasi `owner_id` (null = admin utama). Event/template lama
tetap milik admin utama.

## Batasan free tier yang memengaruhi desain

| Sumber daya | Batas (perkiraan) | Dampak / mitigasi |
| --- | --- | --- |
| Supabase Storage | 1 GB | ±1.100 kolase @ 0,9 MB. Kolase dibatasi 1 MiB; cron menghapus yang kedaluwarsa; `max_photos`. |
| Supabase project | Di-pause setelah ±7 hari tanpa aktivitas | Cron harian ikut menjadi keep-alive. |
| Vercel Hobby cron | Maks. 1×/hari | `vercel.json`: `0 19 * * *` (UTC). |
| Vercel function body | 4,5 MB | Kolase ≤ 1 MiB sehingga aman. |
| Vercel Logs | Retensi singkat | Error dicatat via `console.error`; lihat saat acara berlangsung. |

## Batasan yang diketahui

- Rate limit login bersifat per instance serverless (best-effort). Untuk perlindungan penuh gunakan Vercel Firewall.
- Arsip lokal (`/api/photos/archive`) hanya untuk localhost/server sendiri; di Vercel filesystem read-only.
- Foto mentah hanya ada di memori browser; jika upload gagal dan halaman ditutup, foto hilang.
- Variabel `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_APP_URL` saat ini **belum dipakai** kode.
