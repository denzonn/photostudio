# Admin photobooth: banyak admin, masing-masing mengurus event sendiri

Tanggal: 2026-12-17 · Status: menunggu persetujuan

## Kenapa

Pemilik aplikasi punya beberapa orang yang masing-masing menangani photobooth/acara sendiri.
Sekarang hanya ada satu PIN admin dan satu PIN kiosk: semua orang melihat dan bisa mengubah semua event.
Tujuannya: tiap orang punya akun sendiri dan hanya mengurus event miliknya.

## Peran

- **Admin utama** (pemilik, PIN admin yang sekarang): membuat, mengganti PIN, dan menonaktifkan akun
  admin photobooth; melihat dan mengelola **semua** event, template, dan foto.
- **Admin photobooth**: dibuat oleh admin utama dengan **nama + PIN**. Login ke `/master` hanya dengan
  PIN. Hanya melihat dan mengelola **event, foto, dan template miliknya**. Mengatur **PIN kiosk sendiri**.
- **Kiosk**: login di `/setup` dengan PIN kiosk; PIN itu menentukan admin mana pemiliknya, dan `/setup`
  hanya menampilkan event aktif milik admin tersebut.

## Sasaran

- Halaman `/master` bagian baru **Admin photobooth** (hanya admin utama): daftar admin (nama, jumlah
  event, aktif/nonaktif), tambah admin (nama + PIN), ganti PIN, nonaktifkan/aktifkan.
- Login `/master` dengan PIN saja: PIN admin utama atau PIN salah satu admin photobooth.
- Event dan template punya pemilik. Admin photobooth hanya melihat miliknya (+ template bawaan).
- PIN kiosk per admin. Upload foto dari kiosk hanya diterima untuk event milik pemilik kiosk itu.
- Data lama tetap: event dan template yang sudah ada menjadi milik admin utama.

## Bukan sasaran

- Username/email, lupa PIN lewat email, log aktivitas, hak akses per event.
- Admin photobooth membuat admin lain.
- Menghapus akun admin beserta datanya (hanya nonaktifkan; data tetap ada).

## Anti-sasaran

- Admin A tidak boleh bisa membaca, mengubah, atau menghapus event/foto/template admin B, dan kiosk A
  tidak boleh bisa mengupload ke event B — termasuk lewat API langsung, bukan hanya disembunyikan di UI.
- Pesan "PIN sudah dipakai" tidak boleh menjadi cara menebak PIN orang lain.
- Tidak ada data yang hilang saat migrasi.

## Pendekatan

Dipertimbangkan: (1) pilih nama + PIN, (2) PIN saja yang unik, (3) ketik username + PIN.
**Dipilih pemilik: (2) PIN saja**, karena lebih sederhana untuk tim. Risiko (2) — admin A mencoba
memasang PIN dan mendapat "sudah dipakai" sehingga tahu PIN orang lain — ditutup dengan:

1. **PIN baru minimal 6 angka** (6–12), 1 juta kemungkinan.
2. **Percobaan memasang PIN yang ditolak karena bentrok dihitung sama seperti login gagal**
   (5 kali / 10 menit per IP, lalu ditolak sementara). Menebak lewat jalur ini sama sulitnya dengan
   menebak lewat layar login.
3. **PIN admin photobooth hanya bisa diatur admin utama** (orang tepercaya). Admin photobooth hanya
   mengatur PIN kiosk miliknya.

## Rancangan

### Data (migration baru, hanya menambah)

```sql
create table public.admins (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  pin_lookup text not null unique,          -- hash deterministik PIN login
  kiosk_pin_lookup text unique,             -- hash deterministik PIN kiosk (null = belum diatur)
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.events    add column if not exists owner_id uuid references public.admins(id);
alter table public.templates add column if not exists owner_id uuid references public.admins(id);
-- owner_id null = milik admin utama (semua data lama).
```

**Hash deterministik** `scrypt(pin, "photobooth:<scope>", 32)` (scope `admin` / `kiosk`): sama PIN →
sama hash, sehingga login PIN-saja cukup satu query dan keunikan dijaga **indeks unik di database**
(tidak ada race). Tidak bergantung pada `SESSION_SECRET`.

Admin utama tetap memakai PIN yang sekarang (`settings.admin_pin_hash` / `ADMIN_PIN_HASH`, hash bergaram)
dan PIN kiosk-nya (`settings.kiosk_pin_hash`). Saat memasang PIN baru untuk siapa pun, PIN itu juga
dicek tidak sama dengan PIN admin/kiosk admin utama.

### Sesi

- Cookie admin dan kiosk menyimpan **siapa pemiliknya**: `<pemilik>.<expiresAt>.<signature>`, pemilik =
  `super` atau UUID admin. Tanda tangan HMAC mencakup scope, pemilik, dan sidik jari PIN saat ini
  → ganti PIN atau nonaktifkan admin = sesi lamanya langsung tidak berlaku.
- Login `/master`: cek PIN admin utama dulu, lalu cari `admins.pin_lookup` (aktif saja).
- Login kiosk: cek PIN kiosk admin utama, lalu `admins.kiosk_pin_lookup` (pemilik aktif saja).
- **PIN kiosk selalu wajib** saat ini (saklar "Wajibkan PIN kiosk" dihapus): tanpa login, kiosk tidak
  tahu event siapa yang ditampilkan.

### Hak akses di server (semua route admin)

`requireAdmin` mengembalikan `{ ownerId: string | null, isSuper: boolean }`. Setiap query event,
template, dan foto diberi filter `owner_id` kecuali admin utama. Akses ke milik orang lain dijawab
**404** (bukan 403), supaya keberadaannya tidak bocor. Event baru dan template baru otomatis
milik admin yang login. Admin utama yang membuat event tetap null (miliknya sendiri).

Event: pemilik hanya bisa memilih template miliknya atau bawaan. Hapus template: ditolak jika dipakai
event mana pun.

Kiosk: `GET /api/events` untuk kiosk hanya mengembalikan event milik pemilik sesi kiosk;
`POST /api/photos` menolak (409) `eventId` yang bukan milik pemilik kiosk.

### API baru

| Route | Akses | Fungsi |
|---|---|---|
| `GET /api/admins` | admin utama | daftar `{ id, name, isActive, eventCount, kioskPinSet }` |
| `POST /api/admins` | admin utama | `{ name, pin }` buat admin |
| `PATCH /api/admins/[id]` | admin utama | `{ name?, pin?, isActive? }` |
| `GET /api/admin/session` | – | `{ authenticated, role: "super" \| "admin", name }` |
| `PUT /api/admin/pins` | admin | admin utama: seperti sekarang; admin photobooth: hanya `kioskPin` |

### UI

- `/master` menampilkan "Masuk sebagai: <nama>" dan tombol keluar.
- Bagian **Admin photobooth** (admin utama saja):
  ```
  Nama            Event  PIN kiosk  Status
  Budi              3    ✓          Aktif     [Ganti PIN] [Nonaktifkan]
  [ Nama ____ ]  [ PIN ______ ]  [+ Tambah admin]
  ```
- Bagian PIN untuk admin photobooth: hanya "PIN kiosk saya".
- Daftar event/template/foto otomatis terfilter.

## Keputusan saya (bisa dikoreksi)

- Template: admin photobooth melihat template bawaan + miliknya sendiri; admin utama melihat semua.
- Nonaktifkan, bukan hapus, untuk akun admin; event-nya tetap ada (galerinya tetap bisa dibuka),
  tapi admin dan kiosknya tidak bisa login.
- PIN kiosk selalu wajib (lihat Sesi).
- PIN baru 6–12 angka; PIN lama 4–5 angka yang sudah ada tetap berlaku sampai diganti.
- Admin utama tetap satu (PIN yang sekarang).

## Diserahkan ke builder

- Tata letak dan teks UI, ukuran batas jumlah admin (tidak dibatasi).

## Cara cek

- Smoke test: admin A tidak bisa GET/PATCH/DELETE event/foto/template milik B (404); kiosk A tidak bisa
  upload ke event B; PIN bentrok ditolak dan ikut throttle; admin nonaktif tidak bisa login; data lama
  tetap muncul untuk admin utama.
- Uji manual: buat 2 admin, masing-masing buat event + PIN kiosk, login kiosk dengan PIN masing-masing,
  pastikan `/setup` hanya menampilkan event pemiliknya.
