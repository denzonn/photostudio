-- Photo templates (frame PNG + photo slot positions), managed from /master.
-- Slots are fractions of the frame size: [{ "cx", "cy", "w", "h", "rotation" }].

create table if not exists public.templates (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  frame_path text not null unique,
  width integer not null check (width between 300 and 3000),
  height integer not null check (height between 300 and 3000),
  slots jsonb not null check (
    jsonb_typeof(slots) = 'array'
    and jsonb_array_length(slots) between 1 and 6
  ),
  created_at timestamptz not null default now()
);

create index if not exists templates_created_idx on public.templates (created_at);

-- Only the server (service role) touches this table.
alter table public.templates enable row level security;

-- Frames are not secret: a public bucket lets the kiosk draw them on a canvas (CORS-enabled).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('templates', 'templates', true, 5242880, array['image/png'])
on conflict (id) do update
set public = true,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
