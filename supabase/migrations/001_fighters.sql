-- Arena Battle Online: persistent multi-fighter roster per coder (backend-only via service_role/secret key)
create table if not exists public.fighters (
  slot text not null check (slot in ('coder1', 'coder2')),
  id text not null check (id ~ '^[a-z0-9_-]{1,32}$'),
  display_name text not null check (char_length(display_name) between 1 and 64),
  code text not null,
  is_active boolean not null default false,
  last_saved_at timestamptz not null default now(),
  primary key (slot, id)
);

-- At most one active fighter per coder
create unique index if not exists idx_fighters_one_active_per_slot
  on public.fighters (slot)
  where is_active = true;

-- Ordered roster lookup per coder
create index if not exists idx_fighters_slot_saved
  on public.fighters (slot, last_saved_at asc);

-- Defense in depth: completely closed to anon/authenticated Data API clients.
-- Only the Node server holding SUPABASE_SERVICE_ROLE_KEY accesses this table.
alter table public.fighters enable row level security;
revoke all on table public.fighters from anon, authenticated;
