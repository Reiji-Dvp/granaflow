-- PROPOSTA 5.3.0. Depende de 001 já instalada. Não reaplicar 001.
begin;
set local lock_timeout='4s';
set local statement_timeout='30s';
-- Fail closed on a missing incremental schema or a partially installed 002.
do $check$
begin
 if to_regprocedure('public.gf_pull(bigint)') is null
    or to_regclass('public.gf_changes') is null
    or not exists (select 1 from pg_trigger where tgrelid='public.transactions'::regclass
       and tgname='gf_log' and tgenabled in ('O','A') and tgfoid='public.gf_record_change()'::regprocedure)
 then raise exception 'Incremental sync prerequisite missing'; end if;
 if to_regclass('public.gf_commits') is not null or exists (
   select 1 from pg_proc where pronamespace='public'::regnamespace and proname in ('gf_commit','gf_tx_view')
 ) then raise exception 'Review existing 002 objects'; end if;
end $check$;
create table public.gf_commits (
 user_id uuid not null references auth.users(id) on delete cascade,
 request_id uuid not null,
 kind text not null,
 payload_hash bytea not null,
 committed_at timestamptz not null default now(),
 item_ids bigint[] not null,
 paid_on date, total numeric,
 primary key(user_id,request_id)
);
alter table public.gf_commits enable row level security;
revoke all on public.gf_commits from public,anon,authenticated;
grant select,delete on public.gf_commits to authenticated;
create policy gf_clear_own_commit on public.gf_commits for delete to authenticated using(user_id=(select auth.uid()));
create policy gf_own_commit on public.gf_commits for select to authenticated using(user_id=(select auth.uid()));

-- Compare the synchronized business fields, including nullable legacy defaults.
create function public.gf_tx_view(t public.transactions) returns jsonb
language sql stable set search_path='' as $f$
 select jsonb_build_object('id',t.id,'date',t.date,'due_date',t.due_date,'amount',t.amount,
 'category',t.category,'type',t.type,'purchase_type',t.purchase_type,'group_id',t.group_id,
 'installment_num',coalesce(t.installment_num,1),'total_installments',coalesce(t.total_installments,1),
 'description',coalesce(t.description,''),'beneficiary',coalesce(t.beneficiary,''),
 'notes',coalesce(t.notes,''),'status',t.status)
$f$;
revoke all on function public.gf_tx_view(public.transactions) from public,anon,authenticated;

create function public.gf_commit(request_id uuid,kind text,items jsonb) returns uuid
language plpgsql security definer set search_path='' as $f$
declare
 u uuid:=auth.uid(); e jsonb; a public.transactions; b public.transactions;
 ids bigint[]; paid date; due date; card text; total_amount numeric:=0; prior public.gf_commits;
begin
 if u is null or request_id is null or kind is null or kind not in ('invoice','edit')
    or items is null or jsonb_typeof(items)<>'array' or jsonb_array_length(items) not between 1 and 5000
 then raise exception 'Invalid request'; end if;
 select array_agg((j->'before'->>'id')::bigint order by (j->'before'->>'id')::bigint)
 into ids from jsonb_array_elements(items) j;
 if cardinality(ids)<>(select count(distinct k) from unnest(ids) k) then raise exception 'Invalid IDs'; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,612));
 select * into prior from public.gf_commits c where c.user_id=u and c.request_id=$1;
 if found then
   if prior.kind<>kind or prior.item_ids<>ids
      or prior.payload_hash is distinct from sha256(convert_to(items::text,'UTF8')) then raise exception 'GF_CONFLICT'; end if;
   return request_id;
 end if;
 for e in select j from jsonb_array_elements(items) j order by (j->'before'->>'id')::bigint loop
   select * into a from public.transactions t where t.user_id=u and t.id=(e->'before'->>'id')::bigint for update;
   if not found or public.gf_tx_view(a) is distinct from (e->'before') then raise exception 'GF_CONFLICT'; end if;
   if e->'after'='null'::jsonb and kind='edit' then
     delete from public.transactions where user_id=u and id=a.id;
     continue;
   end if;
   if jsonb_typeof(e->'after') is distinct from 'object' then raise exception 'Invalid change'; end if;
   b:=jsonb_populate_record(a,e->'after');
   if b.id is distinct from a.id or b.group_id is distinct from a.group_id or b.type is distinct from a.type
      or b.purchase_type is distinct from a.purchase_type or b.amount is null or b.amount<=0
      or b.date is null or b.status is null or b.status not in ('pending','confirmed') or public.gf_tx_view(b) is distinct from (e->'after')
   then raise exception 'Invalid change'; end if;
   if kind='invoice' then
     paid:=coalesce(paid,b.date);
     due:=coalesce(due,a.due_date);
     card:=coalesce(card,split_part(a.notes,E'\n',1));
     if a.type is distinct from 'expense' or a.status is distinct from 'pending' or b.status<>'confirmed'
        or due is null or a.due_date is distinct from due or paid is null or paid<>b.date
        or card is null or card not like 'Cartão · _%' or split_part(a.notes,E'\n',1) is distinct from card
        or split_part(a.notes,E'\n',2) !~ '^Compra [0-9]{4}-[0-9]{2}-[0-9]{2} · Fecha '
        or paid<substring(split_part(a.notes,E'\n',2) from 8 for 10)::date
        or (public.gf_tx_view(a)-'status'-'date')<>(public.gf_tx_view(b)-'status'-'date')
     then raise exception 'GF_CONFLICT'; end if;
     total_amount:=total_amount+a.amount;
     update public.transactions set date=paid,status='confirmed' where user_id=u and id=a.id;
   else
     update public.transactions set date=b.date,due_date=b.due_date,amount=b.amount,category=b.category,
       description=nullif(b.description,''),beneficiary=nullif(b.beneficiary,''),notes=nullif(b.notes,''),
       status=b.status,installment_num=b.installment_num,total_installments=b.total_installments
       where user_id=u and id=a.id;
   end if;
 end loop;
 if kind='invoice' and exists(select 1 from public.transactions t where t.user_id=u and t.type='expense'
    and t.status='pending' and t.due_date=due and split_part(t.notes,E'\n',1)=card
    and t.notes ~ E'\\nCompra [0-9]{4}-[0-9]{2}-[0-9]{2} · Fecha ')
 then raise exception 'GF_CONFLICT'; end if;
 insert into public.gf_commits(user_id,request_id,kind,item_ids,paid_on,total,payload_hash)
 values(u,$1,$2,ids,paid,case when kind='invoice' then total_amount end,sha256(convert_to(items::text,'UTF8')));
 return request_id;
end $f$;
revoke all on function public.gf_commit(uuid,text,jsonb) from public,anon;
grant execute on function public.gf_commit(uuid,text,jsonb) to authenticated;
commit;
