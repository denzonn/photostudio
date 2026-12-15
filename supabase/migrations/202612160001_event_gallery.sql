-- Events become selectable at the kiosk: each event carries its template and a secret gallery code.
-- template_id is text because the built-in template ("builtin-natal-2026") lives in code, not in the table.

alter table public.events
  add column if not exists template_id text not null default 'builtin-natal-2026',
  add column if not exists gallery_code text not null
    default encode(extensions.gen_random_bytes(12), 'hex');

do $$
begin
  alter table public.events add constraint events_gallery_code_key unique (gallery_code);
exception
  when duplicate_object or duplicate_table then null;
end
$$;

do $$
begin
  alter table public.events
    add constraint events_name_length check (char_length(name) between 1 and 120);
exception
  when duplicate_object then null;
end
$$;

-- Gallery listing: newest ready photos of one event.
create index if not exists photos_event_status_created_idx
  on public.photos (event_id, status, created_at desc);
