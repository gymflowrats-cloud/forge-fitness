-- Forge cloud sync schema. Run once in Supabase → SQL Editor.
-- One generic table holds every synced record as JSON; Row Level Security limits each user to their own rows.

create table if not exists public.forge_records (
  user_id           uuid        not null references auth.users (id) on delete cascade,
  table_name        text        not null,             -- local table, e.g. 'sets', 'foodLogs', 'settings'
  record_id         text        not null,             -- that table's key as text (id, date, weekday or setting key)
  payload           jsonb       not null default '{}'::jsonb,  -- the full local record ({} for deleted rows)
  updated_at        timestamptz not null,             -- when the change was made on the device (last-write-wins)
  deleted_at        timestamptz,                      -- set when the record was deleted (tombstone)
  server_updated_at timestamptz not null default clock_timestamp(), -- set by the server on every write; devices pull by this
  primary key (user_id, table_name, record_id)
);

create index if not exists forge_records_user_updated_idx on public.forge_records (user_id, updated_at);
create index if not exists forge_records_user_server_idx  on public.forge_records (user_id, server_updated_at);

-- Last write wins: an incoming change that is older than what the server has is ignored,
-- and every accepted write gets a fresh server_updated_at (the pull cursor).
create or replace function public.forge_records_lww()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then
    return null;  -- keep the newer server row
  end if;
  new.server_updated_at := clock_timestamp();
  return new;
end;
$$;

drop trigger if exists forge_records_lww on public.forge_records;
create trigger forge_records_lww
  before insert or update on public.forge_records
  for each row execute function public.forge_records_lww();

alter table public.forge_records enable row level security;

grant select, insert, update, delete on public.forge_records to authenticated;

drop policy if exists "owner can read"   on public.forge_records;
drop policy if exists "owner can insert" on public.forge_records;
drop policy if exists "owner can update" on public.forge_records;
drop policy if exists "owner can delete" on public.forge_records;

create policy "owner can read"   on public.forge_records for select to authenticated using (user_id = auth.uid());
create policy "owner can insert" on public.forge_records for insert to authenticated with check (user_id = auth.uid());
create policy "owner can update" on public.forge_records for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "owner can delete" on public.forge_records for delete to authenticated using (user_id = auth.uid());

-- Lets a signed-in person delete their own account (Settings → Cloud sync → Delete account).
-- It takes no input and only ever deletes the caller; their forge_records go with it (on delete cascade).
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Read-only viewer account (optional). Fill in BOTH placeholders, then remove the leading "-- "
-- from the three lines below and run just this part.
--   <VIEWER_EMAIL>     the viewer account's email address
--   <OWNER_USER_UUID>  your main account's user id (Authentication → Users)
-- IMPORTANT: keep "Confirm email" ON in Authentication → Providers → Email, or create the viewer
-- account before running this. Otherwise someone else could sign up with the viewer's email first.
-- ---------------------------------------------------------------------------------------------
-- drop policy if exists "viewer can read owner" on public.forge_records;
-- create policy "viewer can read owner" on public.forge_records for select to authenticated
--   using ((auth.jwt() ->> 'email') = '<VIEWER_EMAIL>' and user_id = '<OWNER_USER_UUID>'::uuid);
