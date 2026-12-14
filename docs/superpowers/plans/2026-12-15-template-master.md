# Template Master Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upload frame PNG + atur slot di `/master`, pilih template di `/setup`, sesi foto mengikuti template.

**Architecture:** Model template bersama (client+server) di `src/lib/templates/model.ts`; persistensi server-only di `store.ts` (Supabase tabel `templates` + bucket publik `templates`). Auth admin memakai ulang tanda tangan sesi kiosk dengan scope berbeda. Booth membaca template terpilih dari `GET /api/templates`.

**Tech Stack:** Next.js 16.5 (App Router, cacheComponents), React 19, Supabase JS 2.

**Spec:** `docs/superpowers/specs/2026-12-15-template-master-design.md`

## Global Constraints

- Tidak ada dependency baru.
- Teks UI & pesan error dalam bahasa Indonesia; kode/komentar bahasa Inggris (docs/DEVELOPMENT.md).
- Route handler tipis; logika di `src/lib`; error via `jsonError`.
- Slot: `{ cx, cy, w, h, rotation }`, pecahan 0–1; `cx,cy ∈ [0,1]`, `w,h ∈ (0,1.5]`, `rotation ∈ [-180,180]`; 1–6 slot.
- PNG ≤ 5 MiB (5242880), sisi 300–3000 px, signature PNG wajib.
- Nama 1–80 karakter. Template bawaan id `builtin-natal-2026`, tidak bisa diubah/dihapus.
- Mutasi: same-origin + sesi admin. `ADMIN_PIN_HASH` kosong → 503.
- `params` route = `Promise<{ id: string }>`; GET yang membaca DB memanggil `await connection()`.

## Review Focus

- PNG palsu (MIME image/png tapi bukan PNG) → 400 (smoke test).
- `slots` bukan JSON / >6 / angka di luar batas → 400 (smoke test).
- Cookie kiosk dipakai ke endpoint admin → 401 (smoke test).
- PATCH/DELETE template bawaan → 400 (smoke test).
- Template tersimpan di kiosk sudah dihapus → capture tampilkan error + link setup (uji manual).

---

### Task 1: Model, migration, store

**Files:** Create `supabase/migrations/202612150001_templates.sql`, `src/lib/templates/model.ts`, `src/lib/templates/store.ts`

**Interfaces — Produces:**
- `type TemplateSlot = { cx: number; cy: number; w: number; h: number; rotation: number }`
- `type PhotoTemplate = { id: string; name: string; frameUrl: string; width: number; height: number; slots: TemplateSlot[]; builtin: boolean }`
- `BUILTIN_TEMPLATE: PhotoTemplate`, `MAX_TEMPLATE_SLOTS = 6`, `MAX_FRAME_BYTES`, `TEMPLATES_BUCKET = "templates"`
- `parseSlots(value: unknown): TemplateSlot[] | null`, `parseName(value: unknown): string | null`, `readPngSize(bytes: Uint8Array): { width: number; height: number } | null`
- store: `listTemplates(): Promise<PhotoTemplate[]>`, `createTemplate(name, slots, png: Buffer)`, `updateTemplate(id, { name?, slots? })`, `deleteTemplate(id)` → `{ ok: true, template? } | { ok: false; status; error }`

- [ ] Migration: tabel + bucket publik `templates` (image/png, 5242880).
- [ ] model.ts tanpa import alias/server (dipakai client).
- [ ] store.ts `server-only`; create: upload → insert, rollback file bila insert gagal.
- [ ] `npx.cmd tsc --noEmit` lulus. Commit.

### Task 2: Admin auth

**Files:** Modify `src/lib/auth/kiosk.ts`, `src/app/api/kiosk/session/route.ts`; Create `src/lib/auth/pin-login.ts`, `src/app/api/admin/session/route.ts`

**Produces:** `isAdminRequest(request): boolean`, `ADMIN_COOKIE = "admin_session"`; `pinLogin(request, { pinHash, cookie, scope })` (throttle + cookie, logika lama kiosk dipindah).

- [ ] Token sign memakai `${scope}.${expiresAt}`; kiosk scope `kiosk`, admin scope `admin`.
- [ ] Admin selalu wajib (tidak ikut `KIOSK_AUTH_ENABLED`).
- [ ] Smoke test: cookie kiosk → `GET /api/admin/session` `authenticated:false`; mutasi template tanpa sesi → 401. Commit.

### Task 3: Templates API

**Files:** Create `src/app/api/templates/route.ts` (GET, POST), `src/app/api/templates/[id]/route.ts` (PATCH, DELETE)

- [ ] Guard: same-origin → admin → (POST) content-length ≤ MAX_FRAME_BYTES+64K → field validasi → store.
- [ ] Smoke test (dengan login admin uji): PNG palsu 400, slots invalid 400, PATCH bawaan 400. Commit.

### Task 4: Booth & setup pakai template

**Files:** Modify `src/features/booth/{constants,collage,capture-booth}.tsx?`, `src/lib/client/storage-keys.ts`, `src/features/setup/camera-setup.tsx` atau baru `src/features/setup/template-picker.tsx`, `src/app/setup/page.tsx`, `src/app/globals.css`; Create `src/lib/templates/client.ts` (`fetchTemplates(): Promise<PhotoTemplate[]>`)

- [ ] `composeCollage(photos, template, includeArchive)`; frame `crossOrigin="anonymous"`; kanvas = width×height template.
- [ ] Review preview: slot inline style %, aspect-ratio dari template, `<img>`; hapus `.capture-frame-slot-1..3`; "{n} jepretan".
- [ ] Setup: dropdown template, simpan `TEMPLATE_STORAGE_KEY`, default bawaan.
- [ ] `npm.cmd run build` lulus; template bawaan menghasilkan kolase sama seperti sebelumnya. Commit.

### Task 5: Halaman master + editor

**Files:** Create `src/app/master/page.tsx`, `src/features/master/template-master.tsx`, `src/features/master/slot-editor.tsx`; Modify `src/features/kiosk/kiosk-gate.tsx` (prop `endpoint`, `label`)

- [ ] Editor: drag badan = pindah, handle sudut = resize (sumbu slot), slider rotasi -45..45 + input angka, +Slot/Hapus slot, nomor urut.
- [ ] Upload PNG → editor dengan 1 slot tengah → Simpan = POST. Edit = PATCH. Hapus = konfirmasi → DELETE.
- [ ] Docs: API.md, DEPLOYMENT.md (`ADMIN_PIN_HASH`, migration), DEVELOPMENT.md (ganti bagian "Mengganti frame/template"). Commit.
