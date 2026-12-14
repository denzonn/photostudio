create extension if not exists pgcrypto with schema extensions;

do $$
begin
  create type public.photo_status as enum ('pending', 'ready', 'failed', 'deleted');
exception
  when duplicate_object then null;
end
$$;

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  is_active boolean not null default true,
  retention_days integer not null default 7 check (retention_days between 1 and 30),
  max_photos integer not null default 2000 check (max_photos > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.photos (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  slug text not null unique
    check (slug ~ '^[0-9A-Za-z]{22}$'),
  storage_path text not null unique,
  thumb_path text,
  status public.photo_status not null default 'pending',
  size_bytes integer check (size_bytes between 0 and 1048576),
  thumb_size_bytes integer check (thumb_size_bytes between 0 and 1048576),
  download_count integer not null default 0 check (download_count >= 0),
  device_id text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  completed_at timestamptz
);

create index if not exists photos_status_expiry_idx
  on public.photos (status, expires_at);

create index if not exists photos_event_created_idx
  on public.photos (event_id, created_at desc);

alter table public.events enable row level security;
alter table public.photos enable row level security;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 1048576, array['image/jpeg', 'image/png'])
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

insert into public.events (name)
select 'Christmas Celebration · PPGT Klasis Makassar Timur 2026'
where not exists (
  select 1
  from public.events
  where name = 'Christmas Celebration · PPGT Klasis Makassar Timur 2026'
);
