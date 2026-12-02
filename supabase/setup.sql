-- ===========================================================================
-- RECEIPTS APP: COMPLETE UNIFIED SUPABASE SETUP SCRIPT
-- ===========================================================================
-- Safe to re-run; uses IF NOT EXISTS and CREATE OR REPLACE throughout.
-- Run in Supabase Dashboard: SQL Editor > New query > Paste entire script > Run.
--
-- Covers:
-- 1. Profiles & Auth triggers (Google / Apple / Email)
-- 2. Groups & Group Memberships + RLS
-- 3. Group RPCs (create_group, join_group, get_group, leave_group, delete_group,
--    remove_group_member)
-- 4. Receipts & Receipt Items (US 2.1) + RLS
-- 5. Item Claims (US 2.3 Member Claims) + RLS
-- 6. Receipt Guest Tokens & Anonymous Web Claiming (US 2.5) + Public RPCs
-- 7. Finalizing (US 3.3) and payments: mark paid / confirm (US 3.4)
-- 8. Click counter (starter utility)
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Profiles: created/updated automatically on sign-up / OAuth login
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now()
);

create or replace function public.handle_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := coalesce(
    nullif(new.raw_user_meta_data ->> 'full_name', ''),
    nullif(new.raw_user_meta_data ->> 'name', '')
  );
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(v_name, split_part(new.email, '@', 1)))
  on conflict (id) do update
    set display_name = coalesce(v_name, public.profiles.display_name);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_user_profile();

drop trigger if exists on_auth_user_updated on auth.users;
create trigger on_auth_user_updated
  after update of raw_user_meta_data on auth.users
  for each row execute function public.handle_user_profile();

-- ---------------------------------------------------------------------------
-- 2. Groups & Group Memberships
-- ---------------------------------------------------------------------------

create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  invite_code text not null unique
    default upper(substr(md5(gen_random_uuid()::text), 1, 8)),
  created_by uuid not null default auth.uid()
    references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Helper to generate 8-character invite code (no look-alikes)
create or replace function public.generate_invite_code()
returns text
language plpgsql
as $$
declare
  chars text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  result text := '';
  i int;
begin
  for i in 1..8 loop
    result := result || substr(chars, floor(random() * length(chars) + 1)::int, 1);
  end loop;
  return result;
end;
$$;

-- Ensure default on invite_code in case groups table already existed
alter table public.groups
  alter column invite_code set default public.generate_invite_code();

create index if not exists groups_invite_code_lower_idx
  on public.groups (lower(invite_code));

create table if not exists public.group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  unique (group_id, user_id)
);

create index if not exists group_members_user_idx
  on public.group_members (user_id);
create index if not exists group_members_group_idx
  on public.group_members (group_id);

-- Realtime (US 3.2): open group screens subscribe to group_members changes
-- filtered by group_id, so a removed member disappears on every phone.
-- Supabase only filters DELETE events when replica identity is FULL.
alter table public.group_members replica identity full;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'group_members'
  ) then
    alter publication supabase_realtime add table public.group_members;
  end if;
end;
$$;

-- Helper functions for RLS
drop function if exists public.is_group_member(uuid) cascade;
create or replace function public.is_group_member(p_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.group_members
    where group_id = p_group_id and user_id = auth.uid()
  ) or exists (
    select 1 from public.groups
    where id = p_group_id and created_by = auth.uid()
  );
$$;

drop function if exists public.shares_group_with(uuid) cascade;
create or replace function public.shares_group_with(p_other_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.group_members mine
    join public.group_members theirs on theirs.group_id = mine.group_id
    where mine.user_id = auth.uid() and theirs.user_id = p_other_user
  ) or exists (
    select 1
    from public.groups g
    join public.group_members m on m.group_id = g.id
    where (g.created_by = auth.uid() and m.user_id = p_other_user)
       or (g.created_by = p_other_user and m.user_id = auth.uid())
  );
$$;

revoke execute on function public.is_group_member(uuid) from public, anon;
revoke execute on function public.shares_group_with(uuid) from public, anon;
grant execute on function public.is_group_member(uuid) to authenticated;
grant execute on function public.shares_group_with(uuid) to authenticated;

-- Automatically make creator the owner of the group
create or replace function public.add_group_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.group_members (group_id, user_id, role)
  values (new.id, new.created_by, 'owner')
  on conflict (group_id, user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_group_created on public.groups;
create trigger on_group_created
  after insert on public.groups
  for each row execute function public.add_group_owner();

-- ---------------------------------------------------------------------------
-- 3. Receipts & Receipt Items (US 2.1)
-- ---------------------------------------------------------------------------

create table if not exists public.receipts (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  total_cents bigint not null default 0 check (total_cents >= 0),
  tax_cents bigint not null default 0,
  tip_cents bigint not null default 0,
  status text not null default 'draft',
  draft_data jsonb default null,
  finalized_at timestamptz default null,
  category text not null default 'miscellaneous',
  created_at timestamptz not null default now()
);

-- Ensure status and draft_data exist if receipts table was created in an earlier migration
alter table public.receipts
  add column if not exists status text not null default 'draft',
  add column if not exists draft_data jsonb default null,
  -- Tax, tip and finalizing (US 3.3). Same as
  -- supabase/migrations/20261117_finalize_receipt.sql.
  add column if not exists tax_cents bigint not null default 0,
  add column if not exists tip_cents bigint not null default 0,
  add column if not exists finalized_at timestamptz default null,
  -- Spending category (US 4.1). Same as
  -- supabase/migrations/20261201_receipt_category.sql.
  add column if not exists category text not null default 'miscellaneous';

alter table public.receipts drop constraint if exists receipts_category_check;
alter table public.receipts
  add constraint receipts_category_check
  check (category in ('groceries', 'dining', 'transportation', 'miscellaneous'));

alter table public.receipts drop constraint if exists receipts_tax_cents_check;
alter table public.receipts
  add constraint receipts_tax_cents_check check (tax_cents >= 0);
alter table public.receipts drop constraint if exists receipts_tip_cents_check;
alter table public.receipts
  add constraint receipts_tip_cents_check check (tip_cents >= 0);

-- Replace whichever check constraint(s) limit status (older setups only
-- allowed draft/submitted).
do $$
declare
  v_name text;
begin
  for v_name in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.receipts'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%status%'
  loop
    execute format('alter table public.receipts drop constraint %I', v_name);
  end loop;
end $$;

alter table public.receipts
  add constraint receipts_status_check
  check (status in ('draft', 'submitted', 'finalized'));

alter table public.receipts
  alter column created_by set default auth.uid();

create or replace function public.set_receipt_created_by()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.created_by is null then
    new.created_by := auth.uid();
  end if;
  return new;
end;
$$;

drop trigger if exists on_receipt_insert on public.receipts;
create trigger on_receipt_insert
  before insert on public.receipts
  for each row execute function public.set_receipt_created_by();

create index if not exists idx_receipts_group_id on public.receipts (group_id);
create index if not exists idx_receipts_created_at on public.receipts (created_at desc);

create table if not exists public.receipt_items (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid not null references public.receipts (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  amount_cents bigint not null default 0 check (amount_cents >= 0),
  created_at timestamptz not null default now()
);

-- Ensure receipt_id is uuid if created in an earlier migration
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'receipt_items'
      and column_name = 'receipt_id' and data_type = 'text'
  ) then
    alter table public.receipt_items alter column receipt_id type uuid using receipt_id::uuid;
  end if;
end $$;

create index if not exists idx_receipt_items_receipt_id on public.receipt_items (receipt_id);

-- ---------------------------------------------------------------------------
-- 4. Item Claims (US 2.3 Member Claims)
-- ---------------------------------------------------------------------------

create table if not exists public.item_claims (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.receipt_items (id) on delete cascade,
  receipt_id uuid not null references public.receipts (id) on delete cascade,
  user_id uuid default null references auth.users (id) on delete cascade,
  guest_name text default null,
  claimed_at timestamptz not null default now(),
  constraint chk_claimant_present check (
    (user_id is not null) or (guest_name is not null and length(trim(guest_name)) > 0)
  )
);

create index if not exists idx_item_claims_item_id on public.item_claims (item_id);
create index if not exists idx_item_claims_receipt_id on public.item_claims (receipt_id);

-- Enforce unique claim per member and unique claim per guest name on the same item
create unique index if not exists idx_item_claims_user_unique
  on public.item_claims (item_id, user_id)
  where user_id is not null;

create unique index if not exists idx_item_claims_guest_unique
  on public.item_claims (item_id, lower(trim(guest_name)))
  where guest_name is not null;

-- Ensure columns are uuid and receipt_id is nullable if table already existed
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'item_claims'
      and column_name = 'receipt_id' and data_type = 'text'
  ) then
    alter table public.item_claims alter column receipt_id type uuid using receipt_id::uuid;
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'item_claims'
      and column_name = 'item_id' and data_type = 'text'
  ) then
    alter table public.item_claims alter column item_id type uuid using item_id::uuid;
  end if;
end $$;

-- Allow receipt_id to be populated automatically from item_id if omitted
alter table public.item_claims
  alter column receipt_id drop not null;

create or replace function public.set_item_claim_receipt_id()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.receipt_id is null and new.item_id is not null then
    select receipt_id into new.receipt_id
    from public.receipt_items
    where id = new.item_id;
  end if;
  return new;
end;
$$;

drop trigger if exists on_item_claim_insert on public.item_claims;
create trigger on_item_claim_insert
  before insert on public.item_claims
  for each row execute function public.set_item_claim_receipt_id();

-- ---------------------------------------------------------------------------
-- 5. Receipt Guest Tokens (US 2.5 Anonymous Web Claiming)
-- ---------------------------------------------------------------------------

create table if not exists public.receipt_guest_tokens (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid not null references public.receipts (id) on delete cascade,
  token text unique not null default encode(gen_random_bytes(16), 'hex'),
  created_by uuid default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  expires_at timestamptz default (now() + interval '7 days')
);

create index if not exists idx_receipt_guest_tokens_token on public.receipt_guest_tokens (token);
create index if not exists idx_receipt_guest_tokens_receipt_id on public.receipt_guest_tokens (receipt_id);

-- ---------------------------------------------------------------------------
-- 6. Row Level Security Policies
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.receipts enable row level security;
alter table public.receipt_items enable row level security;
alter table public.item_claims enable row level security;
alter table public.receipt_guest_tokens enable row level security;

-- Profiles
revoke all on public.profiles from anon;
grant select, update on public.profiles to authenticated;

drop policy if exists "Members can view profiles" on public.profiles;
create policy "Members can view profiles"
  on public.profiles for select
  to authenticated
  using (id = auth.uid() or public.shares_group_with(id));

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- Groups
revoke all on public.groups from anon;
grant select, insert, update, delete on public.groups to authenticated;

drop policy if exists "Members can view their groups" on public.groups;
create policy "Members can view their groups"
  on public.groups for select
  to authenticated
  using (
    created_by = auth.uid() or
    exists (
      select 1 from public.group_members
      where group_id = groups.id and user_id = auth.uid()
    )
  );

drop policy if exists "Signed-in users can create groups" on public.groups;
create policy "Signed-in users can create groups"
  on public.groups for insert
  to authenticated
  with check (created_by = auth.uid());

drop policy if exists "Owners can update their groups" on public.groups;
create policy "Owners can update their groups"
  on public.groups for update
  to authenticated
  using (created_by = auth.uid())
  with check (created_by = auth.uid());

drop policy if exists "Owners can delete their groups" on public.groups;
create policy "Owners can delete their groups"
  on public.groups for delete
  to authenticated
  using (created_by = auth.uid());

-- Group Members
revoke all on public.group_members from anon;
grant select, delete on public.group_members to authenticated;

drop policy if exists "Members can view other members in same group" on public.group_members;
create policy "Members can view other members in same group"
  on public.group_members for select
  to authenticated
  using (public.is_group_member(group_id));

drop policy if exists "Members can leave groups or owner can remove" on public.group_members;
create policy "Members can leave groups or owner can remove"
  on public.group_members for delete
  to authenticated
  using (
    user_id = auth.uid() or
    exists (
      select 1 from public.groups g
      where g.id = group_id and g.created_by = auth.uid()
    )
  );

-- Receipts
revoke all on public.receipts from anon;
grant select, insert, update, delete on public.receipts to authenticated;

drop policy if exists "Members view receipts" on public.receipts;
create policy "Members view receipts"
  on public.receipts for select
  to authenticated
  using (public.is_group_member(group_id));

drop policy if exists "Members insert receipts" on public.receipts;
create policy "Members insert receipts"
  on public.receipts for insert
  to authenticated
  with check (
    public.is_group_member(group_id)
    and (created_by is null or created_by = auth.uid())
  );

drop policy if exists "Members update own receipts or drafts" on public.receipts;
create policy "Members update own receipts or drafts"
  on public.receipts for update
  to authenticated
  using (
    public.is_group_member(group_id)
    and (created_by = auth.uid() or status = 'draft')
    and status <> 'finalized'
  )
  with check (
    public.is_group_member(group_id)
    -- Only finalize_receipt (security definer) may set 'finalized'.
    and status in ('draft', 'submitted')
  );

drop policy if exists "Members delete own drafts" on public.receipts;
create policy "Members delete own drafts"
  on public.receipts for delete
  to authenticated
  using (
    public.is_group_member(group_id)
    and (created_by = auth.uid() or status = 'draft')
  );

-- Receipt Items
grant select, insert, update, delete on public.receipt_items to authenticated;

drop policy if exists "Members view items" on public.receipt_items;
create policy "Members view items"
  on public.receipt_items for select
  to authenticated
  using (
    exists (
      select 1 from public.receipts r
      where r.id = receipt_items.receipt_id and public.is_group_member(r.group_id)
    )
  );

drop policy if exists "Members insert items" on public.receipt_items;
create policy "Members insert items"
  on public.receipt_items for insert
  to authenticated
  with check (
    exists (
      select 1 from public.receipts r
      where r.id = receipt_items.receipt_id
        and public.is_group_member(r.group_id)
        and r.status <> 'finalized'
    )
  );

drop policy if exists "Members update items" on public.receipt_items;
create policy "Members update items"
  on public.receipt_items for update
  to authenticated
  using (
    exists (
      select 1 from public.receipts r
      where r.id = receipt_items.receipt_id
        and public.is_group_member(r.group_id)
        and r.status <> 'finalized'
    )
  )
  with check (
    exists (
      select 1 from public.receipts r
      where r.id = receipt_items.receipt_id
        and public.is_group_member(r.group_id)
        and r.status <> 'finalized'
    )
  );

drop policy if exists "Members delete items" on public.receipt_items;
create policy "Members delete items"
  on public.receipt_items for delete
  to authenticated
  using (
    exists (
      select 1 from public.receipts r
      where r.id = receipt_items.receipt_id
        and public.is_group_member(r.group_id)
        and r.status <> 'finalized'
    )
  );

-- Public read for items when accessed with a valid guest token
drop policy if exists "Public read items with valid guest token" on public.receipt_items;
create policy "Public read items with valid guest token"
  on public.receipt_items for select
  to anon
  using (
    exists (
      select 1 from public.receipt_guest_tokens t
      where t.receipt_id = receipt_items.receipt_id
        and (t.expires_at is null or t.expires_at > now())
    )
  );

-- Receipt Guest Tokens
grant select, insert on public.receipt_guest_tokens to authenticated;
grant select on public.receipt_guest_tokens to anon;

drop policy if exists "Anyone can read valid guest tokens" on public.receipt_guest_tokens;
create policy "Anyone can read valid guest tokens"
  on public.receipt_guest_tokens for select
  to anon, authenticated
  using (
    (expires_at is null or expires_at > now())
    or exists (
      select 1 from public.receipts r
      where r.id = receipt_guest_tokens.receipt_id and public.is_group_member(r.group_id)
    )
  );

drop policy if exists "Members insert guest tokens" on public.receipt_guest_tokens;
create policy "Members insert guest tokens"
  on public.receipt_guest_tokens for insert
  to authenticated
  with check (
    exists (
      select 1 from public.receipts r
      where r.id = receipt_guest_tokens.receipt_id and public.is_group_member(r.group_id)
    )
  );

-- Item Claims
grant select, insert, delete on public.item_claims to authenticated;
grant select on public.item_claims to anon;

drop policy if exists "Members view claims" on public.item_claims;
create policy "Members view claims"
  on public.item_claims for select
  to authenticated
  using (
    exists (
      select 1 from public.receipts r
      where r.id = item_claims.receipt_id and public.is_group_member(r.group_id)
    ) or exists (
      select 1 from public.receipt_items i
      join public.receipts r on r.id = i.receipt_id
      where i.id = item_claims.item_id and public.is_group_member(r.group_id)
    )
  );

-- Only members of the receipt's group can claim or unclaim (US 2.3). Same as
-- supabase/migrations/20261111_item_claims_member_only.sql. The check joins
-- from item_id and doesn't trust item_claims.receipt_id.
drop policy if exists "Users insert own claim" on public.item_claims;
create policy "Users insert own claim"
  on public.item_claims for insert
  to authenticated
  with check (
    user_id = auth.uid()
    -- Members claim as themselves, never under a guest name.
    and guest_name is null
    and exists (
      select 1
      from public.receipt_items i
      join public.receipts r on r.id = i.receipt_id
      where i.id = item_claims.item_id
        and (item_claims.receipt_id is null or item_claims.receipt_id = i.receipt_id)
        and public.is_group_member(r.group_id)
    )
  );

drop policy if exists "Users delete own claim" on public.item_claims;
create policy "Users delete own claim"
  on public.item_claims for delete
  to authenticated
  using (
    user_id = auth.uid()
    and exists (
      select 1
      from public.receipt_items i
      join public.receipts r on r.id = i.receipt_id
      where i.id = item_claims.item_id
        and public.is_group_member(r.group_id)
    )
  );

drop policy if exists "Public read claims with valid guest token" on public.item_claims;
create policy "Public read claims with valid guest token"
  on public.item_claims for select
  to anon
  using (
    exists (
      select 1 from public.receipt_guest_tokens t
      where t.receipt_id = item_claims.receipt_id
        and (t.expires_at is null or t.expires_at > now())
    )
  );

-- ---------------------------------------------------------------------------
-- 7. App RPCs
-- ---------------------------------------------------------------------------

-- RPC: create_group(p_name text)
drop function if exists public.create_group(text) cascade;
create or replace function public.create_group(p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_group public.groups%rowtype;
  v_code text;
  v_attempts int := 0;
begin
  if v_user is null then
    raise exception 'Sign in to create a group' using errcode = '42501';
  end if;

  if p_name is null or length(trim(p_name)) = 0 then
    raise exception 'Group name cannot be empty' using errcode = '22023';
  end if;

  loop
    v_code := public.generate_invite_code();
    begin
      insert into public.groups (name, created_by, invite_code)
      values (trim(p_name), v_user, v_code)
      returning * into v_group;
      exit;
    exception when unique_violation then
      v_attempts := v_attempts + 1;
      if v_attempts > 5 then
        raise exception 'Failed to generate unique invite code' using errcode = '54000';
      end if;
    end;
  end loop;

  -- Ensure creator is immediately recorded as group owner in group_members
  insert into public.group_members (group_id, user_id, role)
  values (v_group.id, v_user, 'owner')
  on conflict (group_id, user_id) do nothing;

  return jsonb_build_object(
    'success', true,
    'message', format('Group "%s" created successfully', v_group.name),
    'group', jsonb_build_object(
      'id', v_group.id,
      'name', v_group.name,
      'invite_code', v_group.invite_code,
      'created_at', v_group.created_at
    )
  );
end;
$$;

revoke execute on function public.create_group(text) from public, anon;
grant execute on function public.create_group(text) to authenticated;

-- RPC: join_group(p_invite_code text)
drop function if exists public.join_group(text) cascade;
drop function if exists public.join_group(text, text) cascade;
create or replace function public.join_group(p_invite_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_group public.groups%rowtype;
  v_inserted int;
begin
  if v_user is null then
    raise exception 'Sign in to join a group' using errcode = '42501';
  end if;

  if p_invite_code is null or trim(p_invite_code) = '' then
    return jsonb_build_object(
      'success', false,
      'error', 'EMPTY_CODE',
      'message', 'Please enter an invite code'
    );
  end if;

  select * into v_group
  from public.groups
  where lower(invite_code) = lower(trim(p_invite_code))
  limit 1;

  if not found then
    return jsonb_build_object(
      'success', false,
      'error', 'INVALID_CODE',
      'message', 'No group found with that invite code'
    );
  end if;

  insert into public.group_members (group_id, user_id)
  values (v_group.id, v_user)
  on conflict (group_id, user_id) do nothing;
  get diagnostics v_inserted = row_count;

  return jsonb_build_object(
    'success', true,
    'status', case when v_inserted = 0 then 'ALREADY_MEMBER' else 'JOINED' end,
    'group', jsonb_build_object(
      'id', v_group.id,
      'name', v_group.name,
      'invite_code', v_group.invite_code,
      'created_by', v_group.created_by,
      'created_at', v_group.created_at
    ),
    'message', case
      when v_inserted = 0 then 'You are already in this group'
      else format('Joined %s successfully', v_group.name)
    end
  );
end;
$$;

revoke execute on function public.join_group(text) from public, anon;
grant execute on function public.join_group(text) to authenticated;

-- RPC: get_group(p_group_id text)
-- Returns group metadata, member profiles, and real receipts list
drop function if exists public.get_group(text) cascade;
drop function if exists public.get_group(uuid) cascade;
create or replace function public.get_group(p_group_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_group public.groups%rowtype;
  v_group_uuid uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in to view groups' using errcode = '42501';
  end if;

  begin
    v_group_uuid := p_group_id::uuid;
  exception when others then
    raise exception 'Not a member of this group' using errcode = '42501';
  end;

  select g.* into v_group
  from public.groups g
  where g.id = v_group_uuid and public.is_group_member(g.id);

  if not found then
    raise exception 'Not a member of this group' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'group', jsonb_build_object(
      'id', v_group.id,
      'name', v_group.name,
      'invite_code', v_group.invite_code,
      'created_by', v_group.created_by,
      'created_at', v_group.created_at
    ),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', m.user_id,
        'display_name', p.display_name,
        'role', m.role,
        'joined_at', m.joined_at
      ) order by m.joined_at)
      from public.group_members m
      left join public.profiles p on p.id = m.user_id
      where m.group_id = v_group.id
    ), '[]'::jsonb),
    'receipts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id,
        'title', r.title,
        'total_cents', r.total_cents,
        'status', r.status,
        'created_at', r.created_at
      ) order by r.created_at desc)
      from public.receipts r
      where r.group_id = v_group.id
    ), '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.get_group(text) from public, anon;
grant execute on function public.get_group(text) to authenticated;

-- RPC: leave_group(p_group_id text) (US 2.4)
-- Removes the caller from a group. Owners are refused; they must delete it.
-- Kept in sync with supabase/migrations/20261110_leave_delete_group.sql.
drop function if exists public.leave_group(text) cascade;
drop function if exists public.leave_group(uuid) cascade;
create or replace function public.leave_group(p_group_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_group_uuid uuid;
  v_group public.groups%rowtype;
  v_role text;
begin
  if v_user is null then
    raise exception 'Sign in to leave a group' using errcode = '42501';
  end if;

  begin
    v_group_uuid := p_group_id::uuid;
  exception when others then
    return jsonb_build_object('success', false, 'error', 'NOT_FOUND', 'message', 'Group not found');
  end;

  select * into v_group from public.groups where id = v_group_uuid;
  if not found then
    return jsonb_build_object('success', false, 'error', 'NOT_FOUND', 'message', 'Group not found');
  end if;

  select role into v_role
  from public.group_members
  where group_id = v_group_uuid and user_id = v_user;

  if v_group.created_by = v_user or v_role = 'owner' then
    return jsonb_build_object(
      'success', false,
      'error', 'OWNER_CANNOT_LEAVE',
      'message', 'Owners can''t leave their group. Delete the group or transfer ownership instead.'
    );
  end if;

  if v_role is null then
    return jsonb_build_object('success', false, 'error', 'NOT_FOUND', 'message', 'Group not found');
  end if;

  delete from public.group_members
  where group_id = v_group_uuid and user_id = v_user;

  return jsonb_build_object(
    'success', true,
    'group_id', v_group.id,
    'group_name', v_group.name,
    'message', format('Left %s', v_group.name)
  );
end;
$$;

revoke execute on function public.leave_group(text) from public, anon;
grant execute on function public.leave_group(text) to authenticated;

-- RPC: delete_group(p_group_id text) (US 2.4)
-- Owner-only: permanently deletes the group for every member.
-- The foreign keys already cascade (groups -> group_members, receipts ->
-- receipt_items -> item_claims, receipts -> receipt_guest_tokens), but older
-- databases built from 20261027_guest_claim_tokens.sql may lack some of them,
-- so each table is cleared explicitly. Everything runs in one transaction.
drop function if exists public.delete_group(text) cascade;
drop function if exists public.delete_group(uuid) cascade;
create or replace function public.delete_group(p_group_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_group_uuid uuid;
  v_group public.groups%rowtype;
  v_is_member boolean;
begin
  if v_user is null then
    raise exception 'Sign in to delete a group' using errcode = '42501';
  end if;

  begin
    v_group_uuid := p_group_id::uuid;
  exception when others then
    return jsonb_build_object('success', false, 'error', 'NOT_FOUND', 'message', 'Group not found');
  end;

  -- Lock the row so a concurrent join/receipt insert can't race the delete.
  select * into v_group from public.groups where id = v_group_uuid for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'NOT_FOUND', 'message', 'Group not found');
  end if;

  if v_group.created_by is distinct from v_user then
    select exists (
      select 1 from public.group_members
      where group_id = v_group_uuid and user_id = v_user
    ) into v_is_member;

    if v_is_member then
      return jsonb_build_object(
        'success', false,
        'error', 'FORBIDDEN',
        'message', 'Only the group owner can delete this group'
      );
    end if;
    return jsonb_build_object('success', false, 'error', 'NOT_FOUND', 'message', 'Group not found');
  end if;

  delete from public.item_claims
  where receipt_id::text in (
    select id::text from public.receipts where group_id = v_group_uuid
  )
  or item_id::text in (
    select i.id::text
    from public.receipt_items i
    join public.receipts r on r.id::text = i.receipt_id::text
    where r.group_id = v_group_uuid
  );

  delete from public.receipt_items
  where receipt_id::text in (
    select id::text from public.receipts where group_id = v_group_uuid
  );

  delete from public.receipt_guest_tokens
  where receipt_id::text in (
    select id::text from public.receipts where group_id = v_group_uuid
  );

  delete from public.receipts where group_id = v_group_uuid;
  delete from public.group_members where group_id = v_group_uuid;
  delete from public.groups where id = v_group_uuid;

  return jsonb_build_object(
    'success', true,
    'group_id', v_group.id,
    'group_name', v_group.name,
    'message', format('%s deleted', v_group.name)
  );
end;
$$;

revoke execute on function public.delete_group(text) from public, anon;
grant execute on function public.delete_group(text) to authenticated;

-- RPC: remove_group_member(p_group_id text, p_target_user_id text)
-- Teammate helper: allows group owner to remove another member
drop function if exists public.remove_group_member(text, text) cascade;
drop function if exists public.remove_group_member(uuid, uuid) cascade;
create or replace function public.remove_group_member(p_group_id text, p_target_user_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_group_uuid uuid := p_group_id::uuid;
  v_target_uuid uuid := p_target_user_id::uuid;
  v_is_owner boolean;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  select exists(
    select 1 from public.group_members
    where group_id = v_group_uuid and user_id = v_user and role = 'owner'
  ) into v_is_owner;

  if not v_is_owner then
    return jsonb_build_object('success', false, 'message', 'Only group owners can remove members');
  end if;

  if v_user = v_target_uuid then
    return jsonb_build_object('success', false, 'message', 'Cannot remove yourself as owner');
  end if;

  if exists (
    select 1 from public.group_members
    where group_id = v_group_uuid and user_id = v_target_uuid and role = 'owner'
  ) then
    return jsonb_build_object('success', false, 'message', 'The group owner can''t be removed');
  end if;

  delete from public.group_members
  where group_id = v_group_uuid and user_id = v_target_uuid;

  return jsonb_build_object('success', true, 'message', 'Member removed successfully');
end;
$$;

revoke execute on function public.remove_group_member(text, text) from public, anon;
grant execute on function public.remove_group_member(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Anonymous Guest Claiming RPCs (US 2.5)
-- ---------------------------------------------------------------------------

-- RPC: get_receipt_by_guest_token(p_token text)
drop function if exists public.get_receipt_by_guest_token(text) cascade;
create or replace function public.get_receipt_by_guest_token(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token_rec record;
  v_receipt public.receipts%rowtype;
  v_items jsonb;
begin
  select * into v_token_rec
  from public.receipt_guest_tokens
  where token = p_token
    and (expires_at is null or expires_at > now());

  if not found then
    return null;
  end if;

  select * into v_receipt
  from public.receipts
  where id = v_token_rec.receipt_id;

  if not found then
    v_receipt.title := 'Receipt';
    v_receipt.total_cents := 0;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', i.id,
        'receipt_id', i.receipt_id,
        'name', i.name,
        'amount_cents', i.amount_cents,
        'created_at', i.created_at,
        'claims', coalesce(
          (
            select jsonb_agg(
              jsonb_build_object(
                'id', c.id,
                'user_id', c.user_id,
                'guest_name', c.guest_name,
                'display_name', coalesce(c.guest_name, p.display_name, 'Member')
              )
            )
            from public.item_claims c
            left join public.profiles p on p.id = c.user_id
            where c.item_id = i.id
          ),
          '[]'::jsonb
        )
      )
      order by i.created_at asc
    ),
    '[]'::jsonb
  )
  into v_items
  from public.receipt_items i
  where i.receipt_id = v_token_rec.receipt_id;

  return jsonb_build_object(
    'token', v_token_rec.token,
    'receipt_id', v_token_rec.receipt_id,
    'title', coalesce(v_receipt.title, 'Receipt'),
    'total_cents', coalesce(v_receipt.total_cents, 0),
    'created_at', v_token_rec.created_at,
    'expires_at', v_token_rec.expires_at,
    'items', v_items
  );
end;
$$;

revoke execute on function public.get_receipt_by_guest_token(text) from public;
grant execute on function public.get_receipt_by_guest_token(text) to anon, authenticated;

-- RPC: claim_item_as_guest(p_token text, p_item_id text, p_guest_name text, p_claimed boolean)
drop function if exists public.claim_item_as_guest(text, text, text, boolean) cascade;
drop function if exists public.claim_item_as_guest(text, text, text) cascade;
create or replace function public.claim_item_as_guest(
  p_token text,
  p_item_id text,
  p_guest_name text,
  p_claimed boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token_rec record;
  v_item record;
  v_trimmed_name text;
  v_item_uuid uuid;
begin
  v_trimmed_name := trim(coalesce(p_guest_name, ''));
  if length(v_trimmed_name) = 0 then
    return jsonb_build_object(
      'success', false,
      'error', 'EMPTY_NAME',
      'message', 'Please enter a name before claiming items.'
    );
  end if;

  begin
    v_item_uuid := p_item_id::uuid;
  exception when others then
    return jsonb_build_object(
      'success', false,
      'error', 'ITEM_NOT_FOUND',
      'message', 'The requested item was not found on this receipt.'
    );
  end;

  select * into v_token_rec
  from public.receipt_guest_tokens
  where token = p_token
    and (expires_at is null or expires_at > now());

  if not found then
    return jsonb_build_object(
      'success', false,
      'error', 'INVALID_TOKEN',
      'message', 'This claim link is invalid or has expired.'
    );
  end if;

  select * into v_item
  from public.receipt_items
  where id = v_item_uuid and receipt_id = v_token_rec.receipt_id;

  if not found then
    return jsonb_build_object(
      'success', false,
      'error', 'ITEM_NOT_FOUND',
      'message', 'The requested item was not found on this receipt.'
    );
  end if;

  if p_claimed then
    if not exists (
      select 1 from public.item_claims
      where item_id = v_item_uuid and lower(trim(guest_name)) = lower(v_trimmed_name)
    ) then
      insert into public.item_claims (item_id, receipt_id, guest_name)
      values (v_item_uuid, v_token_rec.receipt_id, v_trimmed_name);
    end if;
  else
    delete from public.item_claims
    where item_id = v_item_uuid
      and lower(trim(guest_name)) = lower(v_trimmed_name);
  end if;

  return jsonb_build_object(
    'success', true,
    'item_id', p_item_id,
    'guest_name', v_trimmed_name,
    'claimed', p_claimed
  );
end;
$$;

revoke execute on function public.claim_item_as_guest(text, text, text, boolean) from public;
grant execute on function public.claim_item_as_guest(text, text, text, boolean) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 8b. Claims can't change on a finalized receipt (US 3.3)
-- ---------------------------------------------------------------------------
--
-- A trigger rather than RLS so it also covers claim_item_as_guest (security
-- definer, which skips RLS). It locks the receipt row FOR SHARE, so it waits
-- for a finalize_receipt in progress (FOR UPDATE) and can't slip a change in
-- between finalize's "all claimed" check and its update.
--
-- Cascaded deletes (deleting an item, receipt, group or user) run at trigger
-- depth > 1 and are let through.

create or replace function public.block_claims_on_finalized_receipt()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item_id uuid;
  v_status text;
begin
  if pg_trigger_depth() > 1 then
    return coalesce(new, old);
  end if;

  v_item_id := case when tg_op = 'DELETE' then old.item_id else new.item_id end;

  -- Look the receipt up from the item: receipt_id on the claim may not be
  -- set yet (set_item_claim_receipt_id is another BEFORE trigger).
  select r.status into v_status
  from public.receipts r
  join public.receipt_items i on i.receipt_id = r.id
  where i.id = v_item_id
  for share of r;

  if v_status = 'finalized' then
    raise exception 'This receipt is finalized, so claims can''t change.'
      using errcode = '42501';
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists block_claims_on_finalized_receipt on public.item_claims;
create trigger block_claims_on_finalized_receipt
  before insert or delete on public.item_claims
  for each row execute function public.block_claims_on_finalized_receipt();

-- ---------------------------------------------------------------------------
-- 8c. RPC: finalize_receipt(p_receipt_id text)
-- ---------------------------------------------------------------------------

create or replace function public.finalize_receipt(p_receipt_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_receipt_id uuid;
  v_receipt public.receipts%rowtype;
  v_item_count integer;
  v_unclaimed_count integer;
  v_finalized_at timestamptz;
begin
  if v_user_id is null then
    return jsonb_build_object(
      'success', false,
      'error', 'NOT_SIGNED_IN',
      'message', 'Please sign in and try again.'
    );
  end if;

  begin
    v_receipt_id := p_receipt_id::uuid;
  exception when others then
    return jsonb_build_object(
      'success', false,
      'error', 'NOT_FOUND',
      'message', 'Receipt not found.'
    );
  end;

  -- Lock the receipt so claims can't change while we check them.
  select * into v_receipt
  from public.receipts
  where id = v_receipt_id
  for update;

  if not found or not public.is_group_member(v_receipt.group_id) then
    return jsonb_build_object(
      'success', false,
      'error', 'NOT_FOUND',
      'message', 'Receipt not found.'
    );
  end if;

  if v_receipt.created_by <> v_user_id then
    return jsonb_build_object(
      'success', false,
      'error', 'NOT_UPLOADER',
      'message', 'Only the person who uploaded this receipt can finalize it.'
    );
  end if;

  if v_receipt.status = 'finalized' then
    return jsonb_build_object(
      'success', false,
      'error', 'ALREADY_FINALIZED',
      'message', 'This receipt is already finalized.'
    );
  end if;

  if v_receipt.status <> 'submitted' then
    return jsonb_build_object(
      'success', false,
      'error', 'NOT_SUBMITTED',
      'message', 'Submit this receipt before finalizing it.'
    );
  end if;

  select count(*) into v_item_count
  from public.receipt_items
  where receipt_id = v_receipt_id;

  if v_item_count = 0 then
    return jsonb_build_object(
      'success', false,
      'error', 'NO_ITEMS',
      'message', 'This receipt has no items to split.'
    );
  end if;

  select count(*) into v_unclaimed_count
  from public.receipt_items i
  where i.receipt_id = v_receipt_id
    and not exists (select 1 from public.item_claims c where c.item_id = i.id);

  if v_unclaimed_count > 0 then
    return jsonb_build_object(
      'success', false,
      'error', 'UNCLAIMED_ITEMS',
      'message', 'Every item needs to be claimed before finalizing.',
      'unclaimed_count', v_unclaimed_count
    );
  end if;

  update public.receipts
  set status = 'finalized', finalized_at = now()
  where id = v_receipt_id
  returning finalized_at into v_finalized_at;

  return jsonb_build_object(
    'success', true,
    'receipt_id', v_receipt_id,
    'finalized_at', v_finalized_at
  );
end;
$$;

revoke execute on function public.finalize_receipt(text) from public, anon;
grant execute on function public.finalize_receipt(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 8d. Receipt payments (US 3.4): mark paid and confirm
-- ---------------------------------------------------------------------------
--
-- One row per person who owes on a finalized receipt, once they (or the
-- uploader, for guests) do something about it. No row means "unpaid".
-- payer_key is a member's user id, or 'guest:' + their trimmed, lowercased
-- name, the same key the app splits guest claims under (guestClaimKey).
-- Only mark_share_paid and respond_to_payment write here.

create table if not exists public.receipt_payments (
  receipt_id uuid not null references public.receipts (id) on delete cascade,
  payer_key text not null check (length(payer_key) > 0),
  state text not null check (state in ('paid', 'confirmed', 'not_received')),
  marked_paid_at timestamptz default null,
  responded_at timestamptz default null,
  updated_at timestamptz not null default now(),
  primary key (receipt_id, payer_key)
);

alter table public.receipt_payments enable row level security;

revoke all on public.receipt_payments from anon, authenticated;
grant select on public.receipt_payments to authenticated;

drop policy if exists "Members view payments" on public.receipt_payments;
create policy "Members view payments"
  on public.receipt_payments for select
  to authenticated
  using (
    exists (
      select 1 from public.receipts r
      where r.id = receipt_payments.receipt_id
        and public.is_group_member(r.group_id)
    )
  );

-- Whether someone (by payer key) has a claim on a receipt.
create or replace function public.receipt_has_payer(p_receipt_id uuid, p_payer_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.item_claims c
    join public.receipt_items i on i.id = c.item_id
    where i.receipt_id = p_receipt_id
      and case
        when c.user_id is not null then c.user_id::text
        else 'guest:' || lower(trim(c.guest_name))
      end = p_payer_key
  );
$$;

revoke execute on function public.receipt_has_payer(uuid, text) from public, anon, authenticated;

-- RPC: mark_share_paid(p_receipt_id text)
-- A member marks their own share of a finalized receipt as paid.
create or replace function public.mark_share_paid(p_receipt_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_receipt_id uuid;
  v_receipt public.receipts%rowtype;
  v_payment public.receipt_payments%rowtype;
begin
  if v_user_id is null then
    return jsonb_build_object(
      'success', false,
      'error', 'NOT_SIGNED_IN',
      'message', 'Please sign in and try again.'
    );
  end if;

  begin
    v_receipt_id := p_receipt_id::uuid;
  exception when others then
    return jsonb_build_object(
      'success', false,
      'error', 'NOT_FOUND',
      'message', 'Receipt not found.'
    );
  end;

  -- Lock the receipt so a response can't race this.
  select * into v_receipt
  from public.receipts
  where id = v_receipt_id
  for update;

  if not found or not public.is_group_member(v_receipt.group_id) then
    return jsonb_build_object(
      'success', false,
      'error', 'NOT_FOUND',
      'message', 'Receipt not found.'
    );
  end if;

  if v_receipt.status <> 'finalized' then
    return jsonb_build_object(
      'success', false,
      'error', 'NOT_FINALIZED',
      'message', 'This receipt needs to be finalized before shares can be paid.'
    );
  end if;

  if v_receipt.created_by = v_user_id then
    return jsonb_build_object(
      'success', false,
      'error', 'IS_UPLOADER',
      'message', 'You paid for this receipt, so you don''t owe anyone.'
    );
  end if;

  if not public.receipt_has_payer(v_receipt_id, v_user_id::text) then
    return jsonb_build_object(
      'success', false,
      'error', 'NO_SHARE',
      'message', 'You don''t have a share on this receipt.'
    );
  end if;

  select * into v_payment
  from public.receipt_payments
  where receipt_id = v_receipt_id and payer_key = v_user_id::text;

  if found and v_payment.state = 'confirmed' then
    return jsonb_build_object(
      'success', false,
      'error', 'ALREADY_CONFIRMED',
      'message', 'Your payment was already confirmed.'
    );
  end if;

  if not found or v_payment.state <> 'paid' then
    insert into public.receipt_payments
      (receipt_id, payer_key, state, marked_paid_at, responded_at, updated_at)
    values (v_receipt_id, v_user_id::text, 'paid', now(), null, now())
    on conflict (receipt_id, payer_key) do update
      set state = 'paid',
          marked_paid_at = excluded.marked_paid_at,
          responded_at = null,
          updated_at = excluded.updated_at
    returning * into v_payment;
  end if;

  return jsonb_build_object(
    'success', true,
    'payer_key', v_payment.payer_key,
    'state', v_payment.state,
    'marked_paid_at', v_payment.marked_paid_at,
    'responded_at', v_payment.responded_at
  );
end;
$$;

revoke execute on function public.mark_share_paid(text) from public, anon;
grant execute on function public.mark_share_paid(text) to authenticated;

-- RPC: respond_to_payment(p_receipt_id text, p_payer_key text, p_received boolean)
-- The uploader confirms a payment or says it wasn't received. Guests can't
-- mark paid in the app, so their shares can be confirmed directly.
create or replace function public.respond_to_payment(
  p_receipt_id text,
  p_payer_key text,
  p_received boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_receipt_id uuid;
  v_receipt public.receipts%rowtype;
  v_payment public.receipt_payments%rowtype;
  v_payer_key text := trim(coalesce(p_payer_key, ''));
  v_received boolean := coalesce(p_received, false);
  v_is_guest boolean;
begin
  if v_user_id is null then
    return jsonb_build_object(
      'success', false,
      'error', 'NOT_SIGNED_IN',
      'message', 'Please sign in and try again.'
    );
  end if;

  begin
    v_receipt_id := p_receipt_id::uuid;
  exception when others then
    return jsonb_build_object(
      'success', false,
      'error', 'NOT_FOUND',
      'message', 'Receipt not found.'
    );
  end;

  select * into v_receipt
  from public.receipts
  where id = v_receipt_id
  for update;

  if not found or not public.is_group_member(v_receipt.group_id) then
    return jsonb_build_object(
      'success', false,
      'error', 'NOT_FOUND',
      'message', 'Receipt not found.'
    );
  end if;

  if v_receipt.created_by <> v_user_id then
    return jsonb_build_object(
      'success', false,
      'error', 'NOT_UPLOADER',
      'message', 'Only the person who uploaded this receipt can confirm payments.'
    );
  end if;

  if v_receipt.status <> 'finalized' then
    return jsonb_build_object(
      'success', false,
      'error', 'NOT_FINALIZED',
      'message', 'This receipt needs to be finalized before payments can be confirmed.'
    );
  end if;

  if v_payer_key = ''
    or v_payer_key = v_receipt.created_by::text
    or not public.receipt_has_payer(v_receipt_id, v_payer_key)
  then
    return jsonb_build_object(
      'success', false,
      'error', 'NO_SHARE',
      'message', 'That person doesn''t have a share on this receipt.'
    );
  end if;

  v_is_guest := v_payer_key like 'guest:%';

  select * into v_payment
  from public.receipt_payments
  where receipt_id = v_receipt_id and payer_key = v_payer_key;

  if found and v_payment.state = 'confirmed' then
    return jsonb_build_object(
      'success', false,
      'error', 'ALREADY_CONFIRMED',
      'message', 'This payment was already confirmed.'
    );
  end if;

  -- Members mark paid first. Guests can only be confirmed directly.
  if (not found or v_payment.state <> 'paid') and (not v_is_guest or not v_received) then
    return jsonb_build_object(
      'success', false,
      'error', 'NOT_MARKED_PAID',
      'message', 'This share hasn''t been marked as paid.'
    );
  end if;

  insert into public.receipt_payments
    (receipt_id, payer_key, state, marked_paid_at, responded_at, updated_at)
  values (
    v_receipt_id,
    v_payer_key,
    case when v_received then 'confirmed' else 'not_received' end,
    null,
    now(),
    now()
  )
  on conflict (receipt_id, payer_key) do update
    set state = excluded.state,
        responded_at = excluded.responded_at,
        updated_at = excluded.updated_at
  returning * into v_payment;

  return jsonb_build_object(
    'success', true,
    'payer_key', v_payment.payer_key,
    'state', v_payment.state,
    'marked_paid_at', v_payment.marked_paid_at,
    'responded_at', v_payment.responded_at
  );
end;
$$;

revoke execute on function public.respond_to_payment(text, text, boolean) from public, anon;
grant execute on function public.respond_to_payment(text, text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 8e. Pay me (US 3.5): push tokens and the one-hour cooldown
-- ---------------------------------------------------------------------------
--
-- Same as supabase/migrations/20261119_pay_me.sql. Every table here is
-- written only through security definer RPCs; clients can read what they
-- need but never write directly, and never see anyone else's push token.
-- "Already paid" comes from receipt_payments (US 3.4).

-- One row per device. The token is the key, so a phone that signs into a
-- different account moves to that account instead of notifying both.
create table if not exists public.push_tokens (
  token text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  platform text not null check (platform in ('ios', 'android')),
  updated_at timestamptz not null default now()
);

create index if not exists push_tokens_user_idx on public.push_tokens (user_id);

alter table public.push_tokens enable row level security;

drop policy if exists "Users read own push tokens" on public.push_tokens;
create policy "Users read own push tokens"
  on public.push_tokens for select
  to authenticated
  using (user_id = auth.uid());

revoke all on public.push_tokens from anon, authenticated;
grant select on public.push_tokens to authenticated;

-- When each receipt last sent a Pay me. One row per receipt.
create table if not exists public.pay_me_nudges (
  receipt_id uuid primary key references public.receipts (id) on delete cascade,
  last_sent_at timestamptz not null default now()
);

alter table public.pay_me_nudges enable row level security;

drop policy if exists "Members read pay me nudges" on public.pay_me_nudges;
create policy "Members read pay me nudges"
  on public.pay_me_nudges for select
  to authenticated
  using (
    exists (
      select 1 from public.receipts r
      where r.id = pay_me_nudges.receipt_id
        and public.is_group_member(r.group_id)
    )
  );

revoke all on public.pay_me_nudges from anon, authenticated;
grant select on public.pay_me_nudges to authenticated;

-- RPC: register_push_token(p_token text, p_platform text)
create or replace function public.register_push_token(p_token text, p_platform text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_token text := trim(coalesce(p_token, ''));
begin
  if v_user_id is null then
    return jsonb_build_object(
      'success', false,
      'error', 'NOT_SIGNED_IN',
      'message', 'Please sign in and try again.'
    );
  end if;

  if length(v_token) > 255
    or v_token !~ '^Expo(nent)?PushToken\[[^\]]+\]$'
    or p_platform is null
    or p_platform not in ('ios', 'android') then
    return jsonb_build_object(
      'success', false,
      'error', 'INVALID_TOKEN',
      'message', 'That isn''t a valid push token.'
    );
  end if;

  insert into public.push_tokens (token, user_id, platform, updated_at)
  values (v_token, v_user_id, p_platform, now())
  on conflict (token) do update
    set user_id = excluded.user_id,
        platform = excluded.platform,
        updated_at = excluded.updated_at;

  return jsonb_build_object('success', true);
end;
$$;

revoke execute on function public.register_push_token(text, text) from public, anon;
grant execute on function public.register_push_token(text, text) to authenticated;

-- RPC: unregister_push_token(p_token text)
create or replace function public.unregister_push_token(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return jsonb_build_object(
      'success', false,
      'error', 'NOT_SIGNED_IN',
      'message', 'Please sign in and try again.'
    );
  end if;

  delete from public.push_tokens
  where token = trim(coalesce(p_token, '')) and user_id = auth.uid();

  return jsonb_build_object('success', true);
end;
$$;

revoke execute on function public.unregister_push_token(text) from public, anon;
grant execute on function public.unregister_push_token(text) to authenticated;

-- RPC: start_pay_me(p_receipt_id text, p_user_id uuid)
-- Called only by the send-pay-me Edge Function (service role), which has
-- already verified p_user_id from the caller's JWT. Returns push tokens, so
-- app clients must never be able to run it.
create or replace function public.start_pay_me(p_receipt_id text, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_receipt_id uuid;
  v_receipt public.receipts%rowtype;
  v_owing_count integer;
  v_recipients jsonb;
  v_sent_at timestamptz;
  v_last_sent_at timestamptz;
  v_uploader_name text;
begin
  if p_user_id is null then
    return jsonb_build_object(
      'success', false,
      'error', 'NOT_SIGNED_IN',
      'message', 'Please sign in and try again.'
    );
  end if;

  begin
    v_receipt_id := p_receipt_id::uuid;
  exception when others then
    return jsonb_build_object(
      'success', false,
      'error', 'NOT_FOUND',
      'message', 'Receipt not found.'
    );
  end;

  select * into v_receipt from public.receipts where id = v_receipt_id;

  if not found or not (
    exists (
      select 1 from public.group_members gm
      where gm.group_id = v_receipt.group_id and gm.user_id = p_user_id
    ) or exists (
      select 1 from public.groups g
      where g.id = v_receipt.group_id and g.created_by = p_user_id
    )
  ) then
    return jsonb_build_object(
      'success', false,
      'error', 'NOT_FOUND',
      'message', 'Receipt not found.'
    );
  end if;

  if v_receipt.created_by <> p_user_id then
    return jsonb_build_object(
      'success', false,
      'error', 'NOT_UPLOADER',
      'message', 'Only the person who uploaded this receipt can send a Pay me.'
    );
  end if;

  if v_receipt.status <> 'finalized' then
    return jsonb_build_object(
      'success', false,
      'error', 'NOT_FINALIZED',
      'message', 'Finalize this receipt before asking people to pay.'
    );
  end if;

  -- Who still owes: current members with a claim on an item over $0, other
  -- than the uploader, whose share isn't marked paid or confirmed (US 3.4).
  -- not_received still owes. Guests have no account, so no phone.
  with owing as (
    select distinct c.user_id
    from public.item_claims c
    join public.receipt_items i on i.id = c.item_id
    where i.receipt_id = v_receipt_id
      and c.user_id is not null
      and c.user_id <> v_receipt.created_by
      and i.amount_cents > 0
      and exists (
        select 1 from public.group_members gm
        where gm.group_id = v_receipt.group_id and gm.user_id = c.user_id
      )
      and not exists (
        select 1 from public.receipt_payments p
        where p.receipt_id = v_receipt_id
          and p.payer_key = c.user_id::text
          and p.state in ('paid', 'confirmed')
      )
  )
  select
    count(*)::integer,
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'user_id', o.user_id,
          'tokens', coalesce(
            (select jsonb_agg(t.token order by t.token)
             from public.push_tokens t
             where t.user_id = o.user_id),
            '[]'::jsonb
          )
        )
        order by o.user_id
      ),
      '[]'::jsonb
    )
  into v_owing_count, v_recipients
  from owing o;

  if v_owing_count = 0 then
    return jsonb_build_object(
      'success', false,
      'error', 'NOBODY_OWES',
      'message', 'Everyone has paid.'
    );
  end if;

  -- Claim the cooldown atomically: only one Pay me per receipt per hour,
  -- even if two taps arrive at once.
  insert into public.pay_me_nudges as n (receipt_id, last_sent_at)
  values (v_receipt_id, now())
  on conflict (receipt_id) do update
    set last_sent_at = excluded.last_sent_at
    where n.last_sent_at <= now() - interval '1 hour'
  returning n.last_sent_at into v_sent_at;

  if v_sent_at is null then
    select last_sent_at into v_last_sent_at
    from public.pay_me_nudges
    where receipt_id = v_receipt_id;

    return jsonb_build_object(
      'success', false,
      'error', 'COOLDOWN',
      'message', 'You can only send a Pay me once an hour.',
      'last_sent_at', v_last_sent_at,
      'retry_after_seconds', greatest(
        1,
        ceil(extract(epoch from (v_last_sent_at + interval '1 hour' - now())))
      )::integer
    );
  end if;

  select nullif(trim(display_name), '') into v_uploader_name
  from public.profiles
  where id = p_user_id;

  return jsonb_build_object(
    'success', true,
    'receipt_id', v_receipt_id,
    'receipt_title', v_receipt.title,
    'uploader_name', coalesce(v_uploader_name, 'Someone'),
    'sent_at', v_sent_at,
    'owing_count', v_owing_count,
    'recipients', v_recipients
  );
end;
$$;

revoke execute on function public.start_pay_me(text, uuid) from public, anon, authenticated;
grant execute on function public.start_pay_me(text, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 9. Starter Counter Utility
-- ---------------------------------------------------------------------------

create table if not exists public.counter (
  id int primary key default 1 check (id = 1),
  clicks bigint not null default 0
);

insert into public.counter (id) values (1) on conflict (id) do nothing;

alter table public.counter enable row level security;

drop policy if exists "Signed-in users can read the counter" on public.counter;
create policy "Signed-in users can read the counter"
  on public.counter for select
  to authenticated
  using (true);

revoke all on public.counter from anon;
grant select on public.counter to authenticated;

drop function if exists public.increment_clicks() cascade;
create or replace function public.increment_clicks()
returns bigint
language sql
security definer
set search_path = ''
as $$
  update public.counter set clicks = clicks + 1 where id = 1 returning clicks;
$$;

revoke execute on function public.increment_clicks() from public, anon;
grant execute on function public.increment_clicks() to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Delete user account (US 4.3 Task 1)
-- ---------------------------------------------------------------------------
drop function if exists public.delete_user_account() cascade;

create or replace function public.delete_user_account()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_owned_group_ids uuid[];
begin
  if v_user is null then
    raise exception 'Sign in to delete your account' using errcode = '42501';
  end if;

  -- 1. Identify all groups owned by the user (created_by or role = 'owner')
  select coalesce(array_agg(distinct g_id), '{}') into v_owned_group_ids
  from (
    select id as g_id from public.groups where created_by = v_user
    union
    select group_id as g_id from public.group_members where user_id = v_user and role = 'owner'
  ) owned;

  -- 2. Delete all owned groups and their associated data
  if array_length(v_owned_group_ids, 1) > 0 then
    -- Delete push nudges and payments for receipts in owned groups
    delete from public.pay_me_nudges
    where receipt_id in (
      select id from public.receipts where group_id = any(v_owned_group_ids)
    );

    delete from public.receipt_payments
    where receipt_id in (
      select id from public.receipts where group_id = any(v_owned_group_ids)
    );

    -- Delete claims for receipts in owned groups
    delete from public.item_claims
    where receipt_id in (
      select id from public.receipts where group_id = any(v_owned_group_ids)
    )
    or item_id in (
      select i.id
      from public.receipt_items i
      join public.receipts r on r.id = i.receipt_id
      where r.group_id = any(v_owned_group_ids)
    );

    -- Delete items for receipts in owned groups
    delete from public.receipt_items
    where receipt_id in (
      select id from public.receipts where group_id = any(v_owned_group_ids)
    );

    -- Delete guest tokens for receipts in owned groups
    delete from public.receipt_guest_tokens
    where receipt_id in (
      select id from public.receipts where group_id = any(v_owned_group_ids)
    );

    -- Delete receipts in owned groups
    delete from public.receipts where group_id = any(v_owned_group_ids);

    -- Delete members of owned groups
    delete from public.group_members where group_id = any(v_owned_group_ids);

    -- Delete the owned groups themselves
    delete from public.groups where id = any(v_owned_group_ids);
  end if;

  -- 3. In other groups where user is a non-owner member:
  -- Clean up any receipts uploaded by the user in remaining groups (and their children)
  delete from public.pay_me_nudges
  where receipt_id in (
    select id from public.receipts where created_by = v_user
  );

  delete from public.receipt_payments
  where receipt_id in (
    select id from public.receipts where created_by = v_user
  );

  delete from public.item_claims
  where receipt_id in (
    select id from public.receipts where created_by = v_user
  )
  or item_id in (
    select i.id
    from public.receipt_items i
    join public.receipts r on r.id = i.receipt_id
    where r.created_by = v_user
  );

  delete from public.receipt_items
  where receipt_id in (
    select id from public.receipts where created_by = v_user
  );

  delete from public.receipt_guest_tokens
  where receipt_id in (
    select id from public.receipts where created_by = v_user
  );

  delete from public.receipts where created_by = v_user;

  -- Detach any guest tokens the user created on other people's receipts
  update public.receipt_guest_tokens
  set created_by = null
  where created_by = v_user;

  -- Anonymize user's claims to 'Deleted user' with user_id = null so that
  -- foreign key to auth.users won't cascade-delete them, preserving roommates' balances!
  -- Guard against idx_item_claims_guest_unique if a 'Deleted user' claim already exists.
  delete from public.item_claims c
  where c.user_id = v_user
    and exists (
      select 1 from public.item_claims existing
      where existing.item_id = c.item_id
        and existing.guest_name is not null
        and lower(trim(existing.guest_name)) = 'deleted user'
    );

  update public.item_claims
  set user_id = null,
      guest_name = 'Deleted user'
  where user_id = v_user;

  -- Migrate payment records (keyed by payer_key) to 'guest:deleted user' when absent,
  -- then remove any remaining rows for this user.
  update public.receipt_payments rp
  set payer_key = 'guest:deleted user'
  where rp.payer_key = v_user::text
    and not exists (
      select 1 from public.receipt_payments existing
      where existing.receipt_id = rp.receipt_id
        and existing.payer_key = 'guest:deleted user'
    );

  delete from public.receipt_payments where payer_key = v_user::text;

  -- Remove group membership in remaining groups
  delete from public.group_members where user_id = v_user;

  -- 4. Delete push tokens registered for this user
  delete from public.push_tokens where user_id = v_user;

  -- 5. Delete profile record
  delete from public.profiles where id = v_user;

  -- 6. Delete user from auth.users (cascading anything remaining)
  delete from auth.users where id = v_user;

  return jsonb_build_object(
    'success', true,
    'message', 'Account deleted successfully'
  );
end;
$$;

revoke execute on function public.delete_user_account() from public, anon;
grant execute on function public.delete_user_account() to authenticated;

-- Make the Data API pick up new or changed functions immediately.
notify pgrst, 'reload schema';
