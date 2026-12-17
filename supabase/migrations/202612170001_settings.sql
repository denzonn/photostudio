-- App settings managed from /master (currently the kiosk/admin PINs). Values override the .env defaults.
create table if not exists public.settings (
  key text primary key check (key in ('kiosk_pin_hash', 'kiosk_auth_enabled', 'admin_pin_hash')),
  value text not null,
  updated_at timestamptz not null default now()
);

-- Only the server (service role) reads or writes this table.
alter table public.settings enable row level security;
