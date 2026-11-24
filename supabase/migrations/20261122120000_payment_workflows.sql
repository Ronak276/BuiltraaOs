create function public.project_payment_access(target uuid, capability text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.projects p where p.id = target
    and public.cu_project_entity_allowed(p.owner_id, p.id)
    and public.cu_workspace_permission(p.owner_id, 'deal_financials')
    and (capability = 'read' or
      (capability = 'edit' and public.cu_workspace_permission(p.owner_id, 'edit')) or
      (capability = 'approve' and public.cu_workspace_permission(p.owner_id, 'team_manage')))
  );
$$;
revoke all on function public.project_payment_access(uuid, text) from public, anon;
grant execute on function public.project_payment_access(uuid, text) to authenticated;

create table public.project_payment_settings (
  project_id uuid primary key references public.projects(id) on delete cascade,
  payout_approval_limit numeric(14,2) check (payout_approval_limit >= 0 and payout_approval_limit < 'Infinity'::numeric)
);
create table public.project_receivables (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  kind text not null check (kind in ('Invoice', 'Milestone')),
  label text not null check (btrim(label) <> ''),
  due_date date,
  amount numeric(14,2) not null check (amount > 0 and amount < 'Infinity'::numeric),
  paid_amount numeric(14,2) not null default 0 check (paid_amount between 0 and amount),
  balance numeric(14,2) generated always as (amount - paid_amount) stored,
  unique (project_id, id)
);

alter table public.project_payment_settings enable row level security;
alter table public.project_receivables enable row level security;
revoke all on public.project_payment_settings, public.project_receivables from public, anon, authenticated;
grant select on public.project_payment_settings, public.project_receivables to authenticated;
grant insert (project_id, payout_approval_limit), update (project_id, payout_approval_limit)
  on public.project_payment_settings to authenticated;
grant insert (project_id, kind, label, due_date, amount) on public.project_receivables to authenticated;

create policy payment_settings_read on public.project_payment_settings for select to authenticated
  using (public.project_payment_access(project_id, 'read'));
create policy payment_settings_insert on public.project_payment_settings for insert to authenticated
  with check (public.project_payment_access(project_id, 'approve'));
create policy payment_settings_update on public.project_payment_settings for update to authenticated
  using (public.project_payment_access(project_id, 'approve'))
  with check (public.project_payment_access(project_id, 'approve'));
create policy receivables_read on public.project_receivables for select to authenticated
  using (public.project_payment_access(project_id, 'read'));
create policy receivables_insert on public.project_receivables for insert to authenticated
  with check (public.project_payment_access(project_id, 'edit'));

alter table public.project_payments
  add column receivable_id uuid,
  add column receipt_source text check (receipt_source in ('Client', 'Lender', 'Self-funded', 'Other')),
  add column funding_draw_id uuid unique,
  add column submitted_by uuid,
  add column approved_by uuid,
  add column approval_status text not null default 'posted' check (approval_status in ('posted', 'pending')),
  add constraint payment_receivable_scope foreign key (project_id, receivable_id)
    references public.project_receivables(project_id, id) deferrable initially deferred,
  add check (direction = 'received' or (receipt_source is null and receivable_id is null and funding_draw_id is null));

alter table public.project_payment_audit drop constraint project_payment_audit_action_check;
alter table public.project_payment_audit add check (action in ('created', 'edited', 'voided', 'approved'));

grant insert (receivable_id, receipt_source), update (receivable_id, receipt_source)
  on public.project_payments to authenticated;

drop policy "Project owners read bills" on public.project_bills;
drop policy "Project owners add bills" on public.project_bills;
drop policy "Project owners read payments" on public.project_payments;
drop policy "Project owners add payments" on public.project_payments;
drop policy "Project owners update active payments" on public.project_payments;
drop policy "Project owners read payment history" on public.project_payment_audit;
drop policy "Project owners read payment files" on storage.objects;
drop policy "Project owners upload payment files" on storage.objects;

create policy payment_bills_read on public.project_bills for select to authenticated
  using (public.project_payment_access(project_id, 'read'));
create policy payment_bills_insert on public.project_bills for insert to authenticated
  with check (public.project_payment_access(project_id, 'edit'));
create policy payments_read on public.project_payments for select to authenticated
  using (public.project_payment_access(project_id, 'read'));
create policy payments_insert on public.project_payments for insert to authenticated
  with check (public.project_payment_access(project_id, 'edit'));
create policy payments_update on public.project_payments for update to authenticated
  using (void_reason is null and public.project_payment_access(project_id, 'edit'))
  with check (public.project_payment_access(project_id, 'edit'));
create policy payment_audit_read on public.project_payment_audit for select to authenticated
  using (public.project_payment_access(project_id, 'read'));
create policy payment_files_read on storage.objects for select to authenticated
  using (bucket_id = 'project-payment-files' and exists (
    select 1 from public.projects p where p.id::text = (storage.foldername(name))[1]
    and public.project_payment_access(p.id, 'read')
  ));
create policy payment_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'project-payment-files' and exists (
    select 1 from public.projects p where p.id::text = (storage.foldername(name))[1]
    and public.project_payment_access(p.id, 'edit')
  ));

create function public.prepare_project_payment() returns trigger
language plpgsql set search_path = ''
as $$
declare
  approval_limit numeric;
begin
  if tg_op = 'INSERT' then
    new.submitted_by := coalesce(new.submitted_by, auth.uid());
  elsif old.funding_draw_id is not null and current_user = 'authenticated' and
      (to_jsonb(new) - 'receivable_id' - 'updated_at') <>
      (to_jsonb(old) - 'receivable_id' - 'updated_at') then
    raise exception 'Update draw funding in Funding Setup.';
  end if;

  if new.direction = 'paid_out' and new.void_reason is null then
    if tg_op = 'INSERT' or
       (new.bill_id, new.amount, new.payment_date, new.method, new.reference, new.check_number, new.attachment_path)
       is distinct from
       (old.bill_id, old.amount, old.payment_date, old.method, old.reference, old.check_number, old.attachment_path) then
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
revoke all on function public.prepare_project_payment() from public, anon, authenticated;
create trigger project_payment_prepare before insert or update on public.project_payments
for each row execute function public.prepare_project_payment();

create function public.approve_project_payout(payment_key uuid, expected_updated_at timestamptz) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  payout public.project_payments%rowtype;
begin
  select * into payout from public.project_payments p where p.id = payment_key for update;
  if not found or not public.project_payment_access(payout.project_id, 'approve') then
    raise exception 'Payout approval permission required.';
  end if;
  if payout.submitted_by is null or payout.submitted_by = auth.uid() then
    raise exception 'A different authorized user must approve this payout.';
  end if;
  if payout.direction <> 'paid_out' or payout.approval_status <> 'pending' or payout.void_reason is not null then
    raise exception 'This payout is no longer pending approval.';
  end if;
  if payout.updated_at is distinct from expected_updated_at then
    raise exception 'This payout changed. Review the latest details before approving.';
  end if;
  update public.project_payments set approval_status = 'posted', approved_by = auth.uid()
  where id = payment_key;
end;
$$;
revoke all on function public.approve_project_payout(uuid, timestamptz) from public, anon;
grant execute on function public.approve_project_payout(uuid, timestamptz) to authenticated;

create function public.project_payment_capabilities(project_key uuid) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object('edit', public.project_payment_access(project_key, 'edit'),
    'approve', public.project_payment_access(project_key, 'approve'), 'userId', auth.uid());
$$;
revoke all on function public.project_payment_capabilities(uuid) from public, anon;
grant execute on function public.project_payment_capabilities(uuid) to authenticated;

create or replace function public.apply_project_payment() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  previous_bill uuid;
  previous_amount numeric := 0;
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
      previous_bill := old.bill_id;
      previous_amount := old.amount;
      previous_receivable := old.receivable_id;
      previous_receipt := old.amount;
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
    if affected_bill = new.bill_id and new.void_reason is null and new.approval_status = 'posted' then
      bill_change := bill_change + new.amount;
    end if;

    update public.project_bills
    set paid_amount = paid_amount + bill_change
    where id = affected_bill and paid_amount + bill_change between 0 and amount;
    if not found or (
      affected_bill = new.bill_id and new.void_reason is null and new.approval_status = 'pending'
      and exists (select 1 from public.project_bills b where b.id = affected_bill and b.balance < new.amount)
    ) then
      raise exception 'The payment exceeds the outstanding bill balance.';
    end if;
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
      receipt_change := receipt_change + new.amount;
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



alter table public.funding_draws
  add column date_submitted date,
  add column funding_notice_reference text;

create function public.normalize_funding_draw() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.amount_funded > 0 then
    new.status := case when new.amount_requested > new.amount_funded then 'partially_funded' else 'funded' end;
    new.date_funded := coalesce(new.date_funded, new.date_requested, current_date);
  elsif new.status in ('funded', 'partially_funded') then
    new.status := case when new.date_requested is not null or new.date_submitted is not null then 'requested' else 'future' end;
  end if;
  return new;
end;
$$;

create trigger funding_draw_status before insert or update on public.funding_draws
for each row execute function public.normalize_funding_draw();

create function public.sync_funding_draw_payment() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  draw public.funding_draws%rowtype;
  linked_project uuid;
  funding_mode text;
  receipt_source text;
  payment_reference text;
  actor uuid;
begin
  if tg_op = 'DELETE' then draw := old; else draw := new; end if;
  actor := coalesce(auth.uid(), draw.owner_id);

  if tg_op = 'DELETE' or coalesce(draw.amount_funded, 0) <= 0 then
    update public.project_payments
    set void_reason = case when tg_op = 'DELETE' then 'Funding draw removed' else 'Funding amount cleared' end,
        submitted_by = actor
    where funding_draw_id = draw.id and void_reason is null;
    return null;
  end if;

  select p.id, f.mode into linked_project, funding_mode
  from public.project_funding f
  join public.projects p on coalesce(p.deal_id, p.source_deal_id) = f.deal_id
  where f.id = draw.funding_id
  order by (p.deal_id is not null) desc, p.created_at, p.id
  limit 1;

  if linked_project is null then return null; end if;
  receipt_source := case
    when funding_mode in ('loan', 'lender') then 'Lender'
    when funding_mode = 'self_funded' then 'Self-funded'
    else 'Client'
  end;
  payment_reference := coalesce(nullif(btrim(draw.funding_notice_reference), ''), 'Draw #' || draw.draw_number);

  insert into public.project_payments as payment
    (id, project_id, direction, payment_date, method, reference, amount, receipt_source, funding_draw_id, submitted_by)
  values
    (gen_random_uuid(), linked_project, 'received', draw.date_funded,
     case when receipt_source = 'Lender' then 'Wire' else 'Other' end,
     payment_reference, draw.amount_funded, receipt_source, draw.id, actor)
  on conflict (funding_draw_id) do update
    set amount = excluded.amount, payment_date = excluded.payment_date, reference = excluded.reference,
        receipt_source = excluded.receipt_source, void_reason = null, submitted_by = actor
    where (payment.amount, payment.payment_date, payment.reference, payment.receipt_source, payment.void_reason)
      is distinct from (excluded.amount, excluded.payment_date, excluded.reference, excluded.receipt_source, null::text);
  return null;
end;
$$;
revoke all on function public.normalize_funding_draw(), public.sync_funding_draw_payment()
  from public, anon, authenticated;

create trigger funding_draw_payment after insert or update or delete on public.funding_draws
for each row execute function public.sync_funding_draw_payment();

-- Preserve legacy request dates as submission dates where that is the only recorded date.
update public.funding_draws set date_submitted = date_requested
where date_requested is not null or amount_funded > 0;
