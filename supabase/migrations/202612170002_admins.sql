-- Photobooth admins: each one manages their own events/templates and has their own kiosk PIN.
-- Additive only: existing events/templates get owner_id = null, which means "main admin".

create table if not exists public.admins (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  -- Deterministic scrypt hashes, so a PIN alone identifies its owner and the DB enforces uniqueness.
  pin_lookup text not null unique,
  kiosk_pin_lookup text unique,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.admins enable row level security;

alter table public.events add column if not exists owner_id uuid references public.admins(id);
alter table public.templates add column if not exists owner_id uuid references public.admins(id);

create index if not exists events_owner_idx on public.events (owner_id);
create index if not exists templates_owner_idx on public.templates (owner_id);
