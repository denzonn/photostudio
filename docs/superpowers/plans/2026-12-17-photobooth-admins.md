# Photobooth Admins Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admin utama membuat akun admin photobooth (nama + PIN); tiap admin hanya mengelola event/template/foto miliknya dan punya PIN kiosk sendiri.

**Architecture:** Tabel `admins` dengan hash PIN deterministik (unik di DB). Sesi admin/kiosk membawa pemilik (`super` | UUID). Semua query admin dan kiosk difilter `owner_id` di server; milik orang lain → 404.

**Tech Stack:** Next.js 16.5 (webpack build), React 19, Supabase.

**Spec:** `docs/superpowers/specs/2026-12-17-photobooth-admins-design.md`

## Global Constraints

- Migration hanya menambah (lihat memory apply-supabase-migrations); terapkan ke Supabase hosted setelah dry run.
- PIN baru 6–12 angka; PIN lama tetap berlaku. Bentrok PIN dihitung sebagai login gagal (throttle 5 / 10 menit / IP).
- Hash deterministik: `scrypt(pin, "photobooth:" + scope, 32)` hex, scope `admin` | `kiosk`.
- Akses milik orang lain → 404. Owner `null` = admin utama.
- GET dari browser tanpa `Origin`: GET admin memakai `getAdminSession`, bukan `requireAdmin`.

## Review Focus

- Admin A memanggil PATCH/DELETE event/foto/template milik B lewat API → 404 (smoke).
- Kiosk A upload ke event B → 409 (smoke tidak bisa tanpa PIN asli; dicek manual).
- Admin dinonaktifkan saat masih login → request berikutnya 401.
- PIN baru = PIN admin utama → ditolak "sudah dipakai".
- Event admin photobooth memakai template milik admin lain → 400.

---

### Task 1: Data & identitas
- Create `supabase/migrations/202612170002_admins.sql` (tabel `admins`, `events.owner_id`, `templates.owner_id`, index).
- Create `src/lib/auth/admins.ts`: `pinLookup(pin, scope)`, `findAdminByPin(pin)`, `findKioskOwnerByPin(pin)`, `listAdmins()`, `createAdmin(name, pin)`, `updateAdmin(id, {name?, pin?, isActive?})`, `setKioskPin(ownerId, pin)`, `isPinTaken(pin, scope, exceptOwner)`.
- Modify `src/lib/auth/session.ts`: token `<owner>.<expires>.<sig>`; `getAdminSession(req): Promise<{ownerId: string|null, isSuper: boolean, name: string} | null>`; `getKioskOwner(req): Promise<string|null|undefined>` (undefined = tidak login); `requireAdmin(req)` → `{ session } | { denied: Response }`; login PIN mencari pemilik.

### Task 2: Kepemilikan di server
- events store/routes, templates store/routes, photos (upload + delete) memakai owner filter.
- `/api/admins` + `/api/admins/[id]` (super), `/api/admin/session` GET mengembalikan role/name, `/api/admin/pins` per peran.

### Task 3: UI
- `admins-master.tsx` (super), `pin-master.tsx` per peran, header "Masuk sebagai", tombol keluar (`DELETE /api/admin/session`).
- Smoke test + docs. Terapkan migration. Commit.
