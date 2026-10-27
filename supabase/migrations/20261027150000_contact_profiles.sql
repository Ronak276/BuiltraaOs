create table if not exists public.company_contact_locations (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.company_contacts(id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  label text not null default 'Primary',
  street text,
  city text,
  state text,
  postal_code text,
  country text not null default 'US',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.company_contact_messages (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.company_contacts(id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  direction text not null check (direction in ('inbound', 'outbound', 'internal')),
  channel text not null default 'note',
  subject text,
  body text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.company_contact_activity (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.company_contacts(id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  activity_type text not null,
  title text not null,
  details text,
  created_at timestamptz not null default now()
);

create index if not exists company_contact_locations_contact_idx on public.company_contact_locations(contact_id);
create index if not exists company_contact_messages_contact_created_idx on public.company_contact_messages(contact_id, created_at desc);
create index if not exists company_contact_activity_contact_created_idx on public.company_contact_activity(contact_id, created_at desc);

alter table public.company_contact_locations enable row level security;
alter table public.company_contact_messages enable row level security;
alter table public.company_contact_activity enable row level security;

create policy "Workspace manages contact locations" on public.company_contact_locations
  for all to authenticated
  using (exists (select 1 from public.company_contacts c where c.id = contact_id and (c.owner_id = auth.uid() or c.owner_id in (select public.workspace_user_ids(auth.uid())))))
  with check (owner_id = auth.uid() and exists (select 1 from public.company_contacts c where c.id = contact_id and (c.owner_id = auth.uid() or c.owner_id in (select public.workspace_user_ids(auth.uid())))));

create policy "Workspace manages contact messages" on public.company_contact_messages
  for all to authenticated
  using (exists (select 1 from public.company_contacts c where c.id = contact_id and (c.owner_id = auth.uid() or c.owner_id in (select public.workspace_user_ids(auth.uid())))))
  with check (owner_id = auth.uid() and exists (select 1 from public.company_contacts c where c.id = contact_id and (c.owner_id = auth.uid() or c.owner_id in (select public.workspace_user_ids(auth.uid())))));

create policy "Workspace manages contact activity" on public.company_contact_activity
  for all to authenticated
  using (exists (select 1 from public.company_contacts c where c.id = contact_id and (c.owner_id = auth.uid() or c.owner_id in (select public.workspace_user_ids(auth.uid())))))
  with check (owner_id = auth.uid() and exists (select 1 from public.company_contacts c where c.id = contact_id and (c.owner_id = auth.uid() or c.owner_id in (select public.workspace_user_ids(auth.uid())))));

grant select, insert, update, delete on public.company_contact_locations to authenticated;
grant select, insert, update, delete on public.company_contact_messages to authenticated;
grant select, insert, update, delete on public.company_contact_activity to authenticated;
