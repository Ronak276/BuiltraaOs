do $$
declare constraint_name text;
begin
  select conname into strict constraint_name from pg_constraint
  where conrelid = 'public.project_payments'::regclass and contype = 'c'
    and pg_get_constraintdef(oid) like '%paid_out%bill_id IS NOT NULL%';
  execute format('alter table public.project_payments drop constraint %I', constraint_name);
end;
$$;

alter table public.project_payments
  add column bill_splits jsonb not null default '{}' check (jsonb_typeof(bill_splits) = 'object'),
  add column coi_release_reason text,
  add column refund_of uuid,
  add column applied_amount numeric(14,2),
  add column retainer_id uuid,
  add unique (project_id, id),
  add foreign key (project_id, refund_of) references public.project_payments(project_id, id) deferrable initially deferred,
  add check (applied_amount is null or (receivable_id is not null and applied_amount > 0 and applied_amount <= amount)),
  add check (
    (direction = 'received' and bill_id is null and bill_splits = '{}' and refund_of is null) or
    (direction = 'paid_out' and retainer_id is null and
      ((refund_of is not null and bill_id is null and bill_splits = '{}') or
       (refund_of is null and ((bill_id is not null) <> (bill_splits <> '{}')))))
  );

create index project_payment_refunds_idx on public.project_payments(refund_of) where refund_of is not null;

create table public.project_retainers (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  label text not null check (btrim(label) <> ''),
  amount numeric(14,2) not null check (amount > 0 and amount < 'Infinity'::numeric),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (project_id, id)
);
alter table public.project_payments add foreign key (project_id, retainer_id)
  references public.project_retainers(project_id, id) deferrable initially deferred;
create unique index project_retainer_receipt_idx on public.project_payments(retainer_id)
  where retainer_id is not null and void_reason is null;

alter table public.project_retainers enable row level security;
revoke all on public.project_retainers from public, anon, authenticated;
grant select on public.project_retainers to authenticated;
grant insert(project_id, label, amount), update(sent_at) on public.project_retainers to authenticated;
create policy retainers_read on public.project_retainers for select to authenticated
  using(public.project_payment_access(project_id,'read'));
create policy retainers_create on public.project_retainers for insert to authenticated
  with check(public.project_payment_access(project_id,'edit'));
create policy retainers_send on public.project_retainers for update to authenticated
  using(public.project_payment_access(project_id,'edit')) with check(public.project_payment_access(project_id,'edit'));

grant insert (bill_splits, coi_release_reason, refund_of, applied_amount, retainer_id),
      update (bill_splits, coi_release_reason, applied_amount)
  on public.project_payments to authenticated;

create function public.payout_coi_warning(project_key uuid, bill_keys uuid[], as_of date)
returns boolean language sql stable security definer set search_path = ''
as $$
  select public.project_payment_access(project_key, 'edit') and exists (
    select 1 from public.project_bills b
    join public.projects p on p.id = b.project_id
    where b.project_id = project_key and b.id = any(bill_keys)
      and not exists (
        select 1
        from public.company_vendors v
        left join public.companies c on c.id = v.company_id
        left join public.app_settings a on a.key = 'vendor_compliance:' || v.id::text
        where lower(btrim(v.name)) = lower(btrim(b.vendor))
          and (select count(*) from public.company_vendors v2
            where v2.company_id is not distinct from v.company_id
              and lower(btrim(v2.name)) = lower(btrim(v.name))) = 1
          and (v.owner_id = p.owner_id or c.owner_id = p.owner_id or exists (
            select 1 from public.company_members m where m.company_id = c.id and m.user_id = p.owner_id and m.status = 'active'
          ))
          and coalesce(nullif(a.value::jsonb->>'coi_url', ''), nullif(to_jsonb(v)->>'coi_url','')) is not null
          and coalesce(nullif(a.value::jsonb->>'coi_expiration_date',''), nullif(to_jsonb(v)->>'coi_expiration_date',''))::date
            >= greatest(as_of, current_date)
      )
  );
$$;
revoke all on function public.payout_coi_warning(uuid, uuid[], date) from public, anon;
grant execute on function public.payout_coi_warning(uuid, uuid[], date) to authenticated;

create function public.payment_bill_map(payment public.project_payments)
returns jsonb language sql immutable set search_path = ''
as $$
  select case when payment.bill_id is not null then jsonb_build_object(payment.bill_id::text, payment.amount)
    else payment.bill_splits end;
$$;
revoke all on function public.payment_bill_map(public.project_payments) from public, anon, authenticated;

create function public.validate_extended_payment() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  splits jsonb := public.payment_bill_map(new);
  bill_keys uuid[];
  split_total numeric;
  bill_count integer;
  vendor_count integer;
  original public.project_payments%rowtype;
  reserved numeric;
begin
  if new.void_reason is not null then
    if new.direction = 'received' then
      if exists (select 1 from public.project_payments p where p.refund_of = new.id and p.void_reason is null) then
        raise exception 'Void linked refunds before voiding this receipt.';
      end if;
    end if;
    return new;
  end if;

  if splits <> '{}' then
    select array_agg(key::uuid), sum(value::numeric) into bill_keys, split_total from jsonb_each_text(splits);
    if split_total is distinct from new.amount or exists (
      select 1 from jsonb_each_text(splits) where value !~ '^[0-9]+(\.[0-9]{1,2})?$' or value::numeric <= 0
    ) then raise exception 'Bill splits must be positive and add up to the payment amount.'; end if;
    select count(*), count(distinct lower(btrim(b.vendor))) into bill_count, vendor_count
    from public.project_bills b where b.project_id = new.project_id and b.id = any(bill_keys);
    if bill_count <> cardinality(bill_keys) or vendor_count <> 1 then
      raise exception 'Select bills from one vendor on this project.';
    end if;
    if public.payout_coi_warning(new.project_id, bill_keys, new.payment_date)
       and nullif(btrim(new.coi_release_reason), '') is null then
      raise exception 'Missing or expired vendor COI. Enter a release reason before posting.';
    end if;
  end if;

  if new.refund_of is not null then
    select * into original from public.project_payments p
    where p.id = new.refund_of and p.project_id = new.project_id and p.direction = 'received'
    for update;
    if not found or original.void_reason is not null then raise exception 'Choose an active received payment.'; end if;
    select coalesce(sum(p.amount), 0) into reserved from public.project_payments p
    where p.refund_of = original.id and p.void_reason is null and p.id <> new.id;
    if new.amount + reserved > original.amount - coalesce(original.applied_amount, case when original.receivable_id is not null then original.amount else 0 end) then
      raise exception 'The refund exceeds available credit.';
    end if;
  elsif new.direction = 'received' then
    select coalesce(sum(p.amount), 0) into reserved from public.project_payments p where p.refund_of = new.id and p.void_reason is null;
    if reserved > new.amount - coalesce(new.applied_amount, case when new.receivable_id is not null then new.amount else 0 end) then
      raise exception 'The remaining credit is reserved for linked refunds.';
    end if;
  end if;

  if new.retainer_id is not null and not exists (
    select 1 from public.project_retainers r where r.id = new.retainer_id and r.project_id = new.project_id and r.amount = new.amount
  ) then raise exception 'Record the requested retainer amount.'; end if;
  return new;
end;
$$;
revoke all on function public.validate_extended_payment() from public, anon, authenticated;
create trigger project_payment_validate before insert or update on public.project_payments
  for each row execute function public.validate_extended_payment();
create or replace function public.apply_project_payment() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  previous_bills jsonb := '{}';
  next_bills jsonb := public.payment_bill_map(new);

  previous_receivable uuid;
  previous_receipt numeric := 0;
  affected_receivable uuid;
  receipt_change numeric;
  affected_bill uuid;
  bill_change numeric;
  event_action text := 'created';
  before_snapshot jsonb;
begin
  if tg_op = 'UPDATE' then
    if old.void_reason is not null and old.funding_draw_id is null then
      raise exception 'Voided payments cannot be changed.';
    end if;
    before_snapshot := to_jsonb(old);
    if old.void_reason is null and old.approval_status = 'posted' then
      previous_bills := public.payment_bill_map(old);

      previous_receivable := old.receivable_id;
      previous_receipt := coalesce(old.applied_amount, old.amount);
    end if;
    event_action := 'edited';
    if new.approved_by is distinct from old.approved_by and new.approved_by is not null then
      event_action := 'approved';
    end if;
    if new.void_reason is distinct from old.void_reason and new.void_reason is not null then
      if (to_jsonb(new) - 'void_reason' - 'updated_at' - 'submitted_by') <> (before_snapshot - 'void_reason' - 'updated_at' - 'submitted_by') then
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

  for affected_bill in
    select b.id from public.project_bills b
    where b.project_id = new.project_id and ((previous_bills ? b.id::text) or (next_bills ? b.id::text))
    order by b.id for update
  loop
    bill_change := -coalesce((previous_bills->>affected_bill::text)::numeric, 0);
    if new.void_reason is null and new.approval_status = 'posted' then
      bill_change := bill_change + coalesce((next_bills->>affected_bill::text)::numeric, 0);
    end if;
    update public.project_bills set paid_amount = paid_amount + bill_change
    where id = affected_bill and paid_amount + bill_change between 0 and amount;
    if not found or (
      new.void_reason is null and new.approval_status = 'pending' and exists (
        select 1 from public.project_bills b where b.id = affected_bill
        and b.balance < (next_bills->>affected_bill::text)::numeric
      )
    ) then raise exception 'The payment exceeds an outstanding bill balance.'; end if;
  end loop;
  for affected_receivable in
    select r.id from public.project_receivables r
    where r.project_id = new.project_id and r.id in (previous_receivable, new.receivable_id)
    order by r.id for update
  loop
    receipt_change := 0;
    if affected_receivable = previous_receivable then
      receipt_change := receipt_change - previous_receipt;
    end if;
    if affected_receivable = new.receivable_id and new.void_reason is null then
      receipt_change := receipt_change + coalesce(new.applied_amount, new.amount);
    end if;
    update public.project_receivables
    set paid_amount = paid_amount + receipt_change
    where id = affected_receivable and paid_amount + receipt_change between 0 and amount;
    if not found then
      raise exception 'The receipt exceeds the remaining invoice or milestone balance.';
    end if;
  end loop;

  -- An AFTER trigger can reference the persisted payment from the audit table.
  insert into public.project_payment_audit (project_id, payment_id, actor_id, action, before_data, after_data)
  values (new.project_id, new.id, coalesce(auth.uid(), new.submitted_by), event_action, before_snapshot, to_jsonb(new));
  return null;
end;
$$;




create or replace function public.prepare_project_payment() returns trigger
language plpgsql set search_path = ''
as $$
declare
  approval_limit numeric;
begin
  if tg_op = 'INSERT' then
    new.submitted_by := coalesce(new.submitted_by, auth.uid());
  elsif old.funding_draw_id is not null and current_user = 'authenticated' and
      (to_jsonb(new) - 'receivable_id' - 'applied_amount' - 'updated_at') <>
      (to_jsonb(old) - 'receivable_id' - 'applied_amount' - 'updated_at') then
    raise exception 'Update draw funding in Funding Setup.';
  end if;

  if new.direction = 'paid_out' and new.void_reason is null then
    if tg_op = 'INSERT' or
       (new.bill_id, new.bill_splits, new.coi_release_reason, new.amount, new.payment_date, new.method, new.reference, new.check_number, new.attachment_path)
       is distinct from
       (old.bill_id, old.bill_splits, old.coi_release_reason, old.amount, old.payment_date, old.method, old.reference, old.check_number, old.attachment_path) then
      select s.payout_approval_limit into approval_limit
      from public.project_payment_settings s where s.project_id = new.project_id;
      new.approval_status := case when new.amount > approval_limit then 'pending' else 'posted' end;
      new.approved_by := null;
      new.submitted_by := auth.uid();
    end if;
  end if;
  return new;
end;
$$;


create table public.payment_accounting_preferences (
  user_id uuid primary key default auth.uid(),
  received_account text not null check (btrim(received_account) <> ''),
  paid_out_account text not null check (btrim(paid_out_account) <> ''),
  class_name text,
  cost_code text
);
alter table public.payment_accounting_preferences enable row level security;
revoke all on public.payment_accounting_preferences from public, anon, authenticated;
grant select, insert, update on public.payment_accounting_preferences to authenticated;
create policy accounting_preferences_own on public.payment_accounting_preferences for all to authenticated
  using (user_id = auth.uid()) with check(user_id = auth.uid());

create table public.payment_accounting_exports (
  payment_id uuid primary key references public.project_payments(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  exported_at timestamptz not null default now(),
  exported_by uuid not null
);
alter table public.payment_accounting_exports enable row level security;
revoke all on public.payment_accounting_exports from public, anon, authenticated;
grant select on public.payment_accounting_exports to authenticated;
create policy accounting_exports_read on public.payment_accounting_exports for select to authenticated
  using (public.project_payment_access(project_id, 'read'));

create function public.export_project_payments(project_key uuid, payment_keys uuid[])
returns table(payment_date date, direction text, received numeric, paid_out numeric,
  account text, class_project text, cost_code text, reference text)
language plpgsql security definer set search_path = ''
as $$
declare cfg public.payment_accounting_preferences%rowtype;
begin
  if not public.project_payment_access(project_key, 'edit') then raise exception 'Payment export permission required.'; end if;
  select * into cfg from public.payment_accounting_preferences s where s.user_id = auth.uid();
  if not found then raise exception 'Set the QuickBooks accounts in Settings > Accounting.'; end if;
  return query
  with ledger as (
    select p.* from public.project_payments p where p.project_id = project_key and p.id = any(payment_keys)
      and p.void_reason is null and p.approval_status = 'posted'
    order by p.id for update
  ), marked as (
    insert into public.payment_accounting_exports (payment_id, project_id, exported_by)
    select l.id, project_key, auth.uid() from ledger l
    on conflict (payment_id) do update set exported_at = clock_timestamp(), exported_by = auth.uid()
    returning payment_id
  )
  select l.payment_date, l.direction,
    case when l.direction = 'received' then l.amount end,
    case when l.direction = 'paid_out' then l.amount end,
    case when l.direction = 'received' then cfg.received_account else cfg.paid_out_account end,
    coalesce(nullif(cfg.class_name,''), p.name), cfg.cost_code, coalesce(l.reference,l.check_number)
  from ledger l join marked m on m.payment_id = l.id join public.projects p on p.id = project_key
  order by l.payment_date, l.id;
end;
$$;
revoke all on function public.export_project_payments(uuid, uuid[]) from public, anon;
grant execute on function public.export_project_payments(uuid, uuid[]) to authenticated;

create function public.vendor_project_balance(vendor_key uuid)
returns numeric language sql stable security definer set search_path = ''
as $$
  select coalesce(sum(b.balance),0) from public.project_bills b
  join public.company_vendors v on v.id = vendor_key and lower(btrim(b.vendor)) = lower(btrim(v.name))
  join public.projects p on p.id = b.project_id
  left join public.companies c on c.id = v.company_id
  where public.project_payment_access(p.id, 'read')
    and (v.owner_id = p.owner_id or c.owner_id = p.owner_id or exists (
      select 1 from public.company_members m where m.company_id = c.id and m.user_id = p.owner_id and m.status = 'active'
    ));
$$;
revoke all on function public.vendor_project_balance(uuid) from public, anon;
grant execute on function public.vendor_project_balance(uuid) to authenticated;

create table public.draw_funding_notices (
  draw_id uuid not null references public.funding_draws(id) on delete cascade,
  document_key text not null,
  amount numeric(14,2) not null,
  primary key (draw_id, document_key)
);
alter table public.draw_funding_notices enable row level security;
revoke all on public.draw_funding_notices from public, anon, authenticated;

create function public.record_draw_funding_notice(deal_key uuid, draw_number_arg integer,
  document_key_arg text, paid_amount_arg numeric, paid_date_arg date, reference_arg text)
returns void language plpgsql security definer set search_path = ''
as $$
declare target_project uuid; target_draw uuid; draw_count integer;
begin
  select p.id into target_project from public.projects p where coalesce(p.deal_id,p.source_deal_id) = deal_key
  order by (p.deal_id is not null) desc,p.created_at,p.id limit 1;
  if not public.project_payment_access(target_project,'edit') then raise exception 'Project payment edit permission required.'; end if;
  if nullif(btrim(document_key_arg),'') is null or paid_amount_arg is null or paid_amount_arg <= 0 or
     paid_amount_arg > 999999999999.99 or paid_date_arg is null or not isfinite(paid_date_arg) then
    raise exception 'Enter the notice amount, funded date, and document reference.';
  end if;
  select (array_agg(d.id))[1], count(*) into target_draw, draw_count
  from public.funding_draws d join public.project_funding f on f.id = d.funding_id
  where f.deal_id = deal_key and f.mode in ('loan','lender') and d.draw_number = draw_number_arg;
  if draw_count <> 1 then raise exception 'Find a unique matching lender draw in Funding Setup first.'; end if;
  perform 1 from public.funding_draws d where d.id = target_draw for update;
  insert into public.draw_funding_notices values(target_draw,document_key_arg,paid_amount_arg)
    on conflict do nothing;
  if not found then return; end if;
  update public.funding_draws d set amount_funded = coalesce(d.amount_funded,0) + paid_amount_arg,
    date_funded = greatest(d.date_funded,paid_date_arg), funding_notice_reference = reference_arg
  where id = target_draw;
end;
$$;
revoke all on function public.record_draw_funding_notice(uuid, integer, text, numeric, date, text) from public, anon;
grant execute on function public.record_draw_funding_notice(uuid, integer, text, numeric, date, text) to authenticated;

alter table public.project_bills add column estimate_bill_id uuid unique
  references public.estimate_item_bills(id) on delete set null;

create function public.import_project_estimate_bills(project_key uuid)
returns integer language plpgsql security definer set search_path = ''
as $$
declare imported integer;
begin
  if not public.project_payment_access(project_key,'edit') then raise exception 'Bill edit permission required.'; end if;
  insert into public.project_bills (project_id,vendor,bill_number,amount,paid_amount,estimate_bill_id)
  select p.id, coalesce(nullif(btrim(v.name),''),nullif(btrim(b.vendor_name),'')),
    coalesce(nullif(btrim(b.reference),''),b.id::text),b.amount,
    case when lower(b.status) = 'paid' then b.amount else least(b.amount,greatest(0,coalesce(b.paid_amount,0))) end,b.id
  from public.projects p
  join public.estimates e on (e.id = p.estimate_id or (p.estimate_id is null and e.project_id = p.id))
  join public.estimate_item_bills b on b.estimate_id = e.id
  left join public.company_vendors v on v.id = b.vendor_id
  where p.id = project_key and b.amount > 0 and b.amount < 'Infinity'::numeric
    and lower(b.status) not in ('void','voided')
    and coalesce(nullif(btrim(v.name),''),nullif(btrim(b.vendor_name),'')) is not null
  on conflict do nothing;
  get diagnostics imported = row_count;
  return imported;
end;
$$;
revoke all on function public.import_project_estimate_bills(uuid) from public, anon;
grant execute on function public.import_project_estimate_bills(uuid) to authenticated;

create function public.update_estimate_bill_payment() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.estimate_item_bills b set paid_amount = new.paid_amount,
    status = case when new.balance = 0 then 'paid' when new.paid_amount > 0 then 'partial' else 'unpaid' end
  where b.id = new.estimate_bill_id and lower(b.status) not in ('void','voided');
  if not found then raise exception 'The linked estimate bill has been voided or removed.'; end if;
  return null;
end;
$$;
revoke all on function public.update_estimate_bill_payment() from public, anon, authenticated;
create trigger estimate_bill_payment_sync after update of paid_amount on public.project_bills
for each row when (new.estimate_bill_id is not null and new.paid_amount <> old.paid_amount)
execute function public.update_estimate_bill_payment();

create function public.clear_changed_payment_export() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.payment_accounting_exports e where e.payment_id = new.id;
  return null;
end;
$$;
revoke all on function public.clear_changed_payment_export() from public, anon, authenticated;
create trigger clear_changed_payment_export after update on public.project_payments for each row
when ((to_jsonb(old) - 'updated_at') is distinct from (to_jsonb(new) - 'updated_at'))
execute function public.clear_changed_payment_export();
