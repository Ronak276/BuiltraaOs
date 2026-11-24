create table public.project_bills (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  vendor text not null check (btrim(vendor) <> ''),
  bill_number text not null check (btrim(bill_number) <> ''),
  amount numeric(14,2) not null check (amount > 0 and amount < 'Infinity'::numeric),
  paid_amount numeric(14,2) not null default 0 check (paid_amount >= 0 and paid_amount <= amount),
  balance numeric(14,2) generated always as (amount - paid_amount) stored,
  unique (project_id, id)
);

create unique index project_bills_vendor_number_idx
  on public.project_bills (project_id, lower(btrim(vendor)), lower(btrim(bill_number)));

create table public.project_payments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  bill_id uuid,
  direction text not null check (direction in ('received', 'paid_out')),
  payment_date date not null check (isfinite(payment_date)),
  method text not null check (method in ('Check', 'Wire', 'ACH', 'Cash', 'Card', 'Other')),
  reference text,
  check_number text,
  amount numeric(14,2) not null check (amount > 0 and amount < 'Infinity'::numeric),
  attachment_path text check (
    attachment_path is null or (
      split_part(attachment_path, '/', 1) = project_id::text
      and split_part(attachment_path, '/', 2) = id::text
    )
  ),
  void_reason text check (void_reason is null or btrim(void_reason) <> ''),
  updated_at timestamptz not null default clock_timestamp(),
  foreign key (project_id, bill_id) references public.project_bills(project_id, id)
    on delete no action deferrable initially deferred,
  check ((direction = 'paid_out') = (bill_id is not null)),
  check (method <> 'Check' or coalesce(btrim(check_number), '') <> '')
);

create index project_payments_ledger_idx
  on public.project_payments (project_id, payment_date desc, id desc);

create table public.project_payment_audit (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  payment_id uuid not null references public.project_payments(id) on delete cascade,
  actor_id uuid not null,
  action text not null check (action in ('created', 'edited', 'voided')),
  before_data jsonb,
  after_data jsonb not null,
  created_at timestamptz not null default clock_timestamp()
);

create index project_payment_audit_history_idx
  on public.project_payment_audit (project_id, created_at desc, id desc);

alter table public.project_bills enable row level security;
alter table public.project_payments enable row level security;
alter table public.project_payment_audit enable row level security;

revoke all on public.project_bills, public.project_payments, public.project_payment_audit
  from public, anon, authenticated;
grant select on public.project_bills, public.project_payments, public.project_payment_audit
  to authenticated;
grant insert (project_id, vendor, bill_number, amount) on public.project_bills to authenticated;
grant insert (id, project_id, bill_id, direction, payment_date, method, reference, check_number, amount, attachment_path),
  update (bill_id, payment_date, method, reference, check_number, amount, attachment_path, void_reason)
  on public.project_payments to authenticated;

create policy "Project owners read bills" on public.project_bills for select to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()));
create policy "Project owners add bills" on public.project_bills for insert to authenticated
  with check (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()));
create policy "Project owners read payments" on public.project_payments for select to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()));
create policy "Project owners add payments" on public.project_payments for insert to authenticated
  with check (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()));
create policy "Project owners update active payments" on public.project_payments for update to authenticated
  using (void_reason is null and exists (
    select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()
  ))
  with check (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()));
create policy "Project owners read payment history" on public.project_payment_audit for select to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = auth.uid()));

insert into storage.buckets (id, name, public, file_size_limit)
values ('project-payment-files', 'project-payment-files', false, 10485760);

create policy "Project owners read payment files" on storage.objects for select to authenticated
  using (bucket_id = 'project-payment-files' and exists (
    select 1 from public.projects p
    where p.id::text = (storage.foldername(name))[1] and p.owner_id = auth.uid()
  ));
create policy "Project owners upload payment files" on storage.objects for insert to authenticated
  with check (bucket_id = 'project-payment-files' and exists (
    select 1 from public.projects p
    where p.id::text = (storage.foldername(name))[1] and p.owner_id = auth.uid()
  ));

create function public.apply_project_payment() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  previous_bill uuid;
  previous_amount numeric := 0;
  affected_bill uuid;
  bill_change numeric;
  event_action text := 'created';
  before_snapshot jsonb;
begin
  if tg_op = 'UPDATE' then
    if old.void_reason is not null then
      raise exception 'Voided payments cannot be changed.';
    end if;
    before_snapshot := to_jsonb(old);
    previous_bill := old.bill_id;
    previous_amount := old.amount;
    event_action := 'edited';
    if new.void_reason is not null then
      if (to_jsonb(new) - 'void_reason' - 'updated_at') <> (before_snapshot - 'void_reason' - 'updated_at') then
        raise exception 'Void the payment without changing its details.';
      end if;
      event_action := 'voided';
    end if;
  end if;

  if new.bill_id is not null and not exists (
    select 1 from public.project_bills b where b.id = new.bill_id and b.project_id = new.project_id
  ) then
    raise exception 'Select a bill from this project.';
  end if;

  if new.attachment_path is not null and (
    tg_op = 'INSERT' or new.attachment_path is distinct from old.attachment_path
  ) and not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'project-payment-files' and o.name = new.attachment_path
  ) then
    raise exception 'Upload the payment attachment before saving.';
  end if;

  -- Lock both affected bills in a stable order before changing either balance.
  for affected_bill in
    select b.id from public.project_bills b
    where b.project_id = new.project_id and b.id in (previous_bill, new.bill_id)
    order by b.id for update
  loop
    bill_change := 0;
    if affected_bill = previous_bill then
      bill_change := bill_change - previous_amount;
    end if;
    if affected_bill = new.bill_id and new.void_reason is null then
      bill_change := bill_change + new.amount;
    end if;

    update public.project_bills
    set paid_amount = paid_amount + bill_change
    where id = affected_bill and paid_amount + bill_change between 0 and amount;
    if not found then
      raise exception 'The payment exceeds the outstanding bill balance.';
    end if;
  end loop;

  -- An AFTER trigger can reference the persisted payment from the audit table.
  insert into public.project_payment_audit (project_id, payment_id, actor_id, action, before_data, after_data)
  values (new.project_id, new.id, auth.uid(), event_action, before_snapshot, to_jsonb(new));
  return null;
end;
$$;

create function public.touch_project_payment() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

revoke all on function public.apply_project_payment(), public.touch_project_payment()
  from public, anon, authenticated;

create trigger project_payment_touch before update on public.project_payments
  for each row execute function public.touch_project_payment();
create trigger project_payment_apply after insert or update on public.project_payments
  for each row execute function public.apply_project_payment();

