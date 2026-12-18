-- Guest monitor (/display) <-> operator (/capture) on another device: a WebRTC handshake per display.
-- The display posts its offer, the operator of the same kiosk owner answers. Rows are short-lived
-- (the API deletes rows older than 10 minutes); nothing else references this table.
-- Additive only.

create table if not exists public.display_signals (
  id uuid primary key default gen_random_uuid(),
  -- 'super' (main admin's kiosk) or a photobooth admin's id: only the same owner's kiosks pair.
  owner_key text not null,
  offer text not null check (char_length(offer) <= 20000),
  answer text check (char_length(answer) <= 20000),
  created_at timestamptz not null default now()
);

alter table public.display_signals enable row level security;

create index if not exists display_signals_owner_idx on public.display_signals (owner_key, created_at desc);
