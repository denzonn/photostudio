# Master Template: upload frame & pilih di setup

Tanggal: 2026-12-15 · Status: menunggu persetujuan

## Kenapa

Sekarang template (PNG frame + posisi foto) ditanam di kode
(`src/features/booth/constants.ts` + CSS preview). Ganti template = edit kode + deploy.
Tujuannya: operator bisa upload frame baru, mengatur posisi foto dengan menggeser kotak,
lalu memilih template di `/setup`, tanpa menyentuh kode.

## Sasaran

- Halaman `/master` (dikunci PIN admin): daftar template, upload PNG baru, edit slot, hapus.
- Editor slot visual: seret kotak untuk pindah, tarik sudut untuk ubah ukuran, slider rotasi,
  tambah/hapus slot. Jumlah slot = jumlah foto per sesi (1–6).
- `/setup`: dropdown pilih template (di samping pilih kamera), disimpan di perangkat kiosk.
- `/capture`: jumlah foto, posisi kolase, preview review, dan teks mengikuti template terpilih.
- Ukuran kolase mengikuti ukuran PNG (portrait/landscape bebas).

## Bukan sasaran

- Deteksi otomatis lubang transparan (opsi B) — bisa ditambah nanti sebagai posisi awal.
- Template per event / multi-event, riwayat versi template, editor teks/stiker.
- Drag-rotate dengan mouse (rotasi lewat slider).

## Anti-sasaran

- Kiosk tidak boleh macet di tengah acara karena template: template yang gagal dimuat
  harus memberi pesan jelas dan jalan kembali ke `/setup`, bukan layar kosong.
- `/master` tidak boleh bisa dipakai tanpa PIN admin, termasuk saat PIN kiosk dimatikan.

## Pendekatan yang dipertimbangkan

1. **Supabase (tabel + Storage), editor tanpa library** — dipilih. Sesuai stack yang ada,
   tidak ada dependency baru, editor ~150 baris pointer events.
2. Supabase + `react-moveable` — rotasi dengan mouse lebih enak, tapi dependency baru dan
   kompatibilitas React/Next versi ini belum pasti. Ditolak untuk sekarang.
3. Simpan file ke `public/` — tidak jalan di Vercel (filesystem read-only). Ditolak.

## Rancangan

### Data

Migration baru `supabase/migrations/202612150001_templates.sql`:

```sql
create table public.templates (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  frame_path text not null unique,          -- path di bucket `templates`
  width integer not null check (width between 300 and 3000),
  height integer not null check (height between 300 and 3000),
  slots jsonb not null,                     -- array PhotoSlot (lihat bawah)
  created_at timestamptz not null default now()
);
alter table public.templates enable row level security;
-- bucket `templates`: public, PNG saja, 5 MiB
```

**Slot disimpan sebagai pecahan 0–1** dari lebar/tinggi frame, bukan piksel:
`{ cx, cy, w, h, rotation }` (`cx`,`w` relatif ke lebar; `cy`,`h` relatif ke tinggi;
`rotation` derajat searah jarum jam). Dengan begitu editor dan preview cukup pakai `%`,
dan kolase tinggal mengalikan dengan ukuran PNG.

**Template bawaan**: frame Natal 2026 tetap di `public/` dan didefinisikan di kode dengan
id tetap `"builtin-natal-2026"` (slot lama dikonversi ke pecahan). Selalu muncul pertama di
daftar, tidak bisa dihapus/diedit. Jadi tidak perlu seeding Storage, dan kiosk tetap punya
template walau tabel kosong.

### API

| Route | Akses | Fungsi |
|---|---|---|
| `GET /api/templates` | publik | daftar `{id,name,frameUrl,width,height,slots}`, bawaan + DB |
| `POST /api/templates` | admin | multipart: `name`, `frame` (PNG), `slots` (JSON) |
| `PATCH /api/templates/[id]` | admin | ubah `name` dan/atau `slots` |
| `DELETE /api/templates/[id]` | admin | hapus baris + file |
| `GET/POST /api/admin/session` | — | cek / login PIN admin |

Validasi server (semua mutasi): same-origin, sesi admin, PNG (signature + MIME),
≤ 5 MiB, ukuran dibaca dari header IHDR (300–3000 px per sisi), slots 1–6 item dengan
angka valid (`cx,cy ∈ [0,1]`, `w,h ∈ (0,1.5]`, `rotation ∈ [-180,180]`), nama 1–80 karakter.

### Auth admin

- `ADMIN_PIN_HASH` (format sama dengan kiosk, dibuat `scripts/hash-pin.mjs`) + `SESSION_SECRET`.
- Cookie terpisah `admin_session`, ditandatangani HMAC dengan scope `admin.` (kiosk `kiosk.`),
  jadi cookie kiosk tidak bisa dipakai sebagai admin.
- **Selalu wajib** — tidak ikut `KIOSK_AUTH_ENABLED`. Kalau `ADMIN_PIN_HASH` kosong,
  `/master` menampilkan "Master belum dikonfigurasi" dan mutasi menjawab 503.
- Logika sign/verify di `src/lib/auth/kiosk.ts` digeneralisasi dengan parameter scope;
  gate UI `KioskGate` dipakai ulang dengan prop endpoint/label.

### UI

`/master`:
```
Template: [Natal 2026 (bawaan) ▾]  [+ Upload PNG]  [Hapus]
┌───────────────┐   Nama: [__________]
│ ┌──1──┐       │   Slot terpilih: 2
│ └─────┘       │   Rotasi: [────●────] -3°
│    ┌──2──┐◢   │   [+ Slot] [Hapus slot]
│    └─────┘    │   [Simpan]
└───────────────┘
```
- Upload PNG → langsung masuk editor dengan 1 slot di tengah; tersimpan setelah "Simpan".
- Kotak slot = `div` absolut dengan `%` + `transform: translate(-50%,-50%) rotate()`,
  digambar **di bawah** PNG semi-transparan supaya lubang terlihat. Pointer events:
  seret badan = pindah, handle sudut = ubah ukuran (dalam sumbu slot), klik = pilih.
- Template bawaan hanya bisa dilihat.

`/setup`: dropdown "Template" di atas pilihan kamera; nilai disimpan di localStorage
`TEMPLATE_STORAGE_KEY`. Default: template bawaan.

`/capture`:
- Muat daftar dari `GET /api/templates`, ambil yang id-nya tersimpan. Tidak ada / gagal
  dimuat → pesan error + link ke `/setup` (sama seperti kamera belum dikunci).
- `PHOTO_SLOTS`/`FRAME_SRC`/`COLLAGE_*` diganti data template. `composeCollage` menerima
  template; frame dimuat dengan `crossOrigin = "anonymous"` (canvas tidak boleh tainted).
- Preview review: slot dari data (style inline `%`), `aspect-ratio` dari width/height,
  `<img>` biasa (bukan `next/image`, supaya tak perlu `remotePatterns`). CSS
  `.capture-frame-slot-1..3` dihapus. Teks "Tiga jepretan" → "{n} jepretan".

## Keputusan saya (bisa dikoreksi)

- Slot sebagai pecahan 0–1; template bawaan di kode; bucket `templates` publik
  (frame tidak rahasia); batas 1–6 slot, PNG ≤ 5 MiB, sisi 300–3000 px.
- Template yang dihapus saat masih dipilih kiosk → kiosk menampilkan error, bukan diam-diam
  pindah ke bawaan.
- `GET /api/templates` publik (tanpa sesi), karena isinya hanya frame.

## Diserahkan ke builder

- Detail styling halaman master, ukuran handle, langkah slider.
- Cara konversi slot lama (piksel → pecahan) — hitung dari 1620×2880.

## Cara cek

- `npm run lint` + `next build` lulus.
- Satu self-check untuk validasi slots + pembacaan ukuran PNG (logika keamanan di boundary).
- Uji manual: upload PNG 2 slot → atur → simpan → pilih di setup → sesi 2 foto → kolase &
  QR benar; template bawaan tetap sama seperti sekarang.
