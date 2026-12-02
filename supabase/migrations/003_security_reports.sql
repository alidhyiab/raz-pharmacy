-- RAZ — row-level security, privileges, alerts and reports

-- ================================================================ RLS
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- staff read everything except the few owner-only tables
do $$ declare t text; begin
  foreach t in array array['profiles','settings','warehouses','locations','drug_reference','drug_ref_barcodes','products',
    'product_units','product_barcodes','suppliers','customers','batches','movements','purchases','purchase_items','treasuries',
    'shifts','sales','sale_items','returns','return_items','payments','allocations','expense_types','income_types','expenses',
    'incomes','partners','transfers','transfer_items','vouchers','voucher_items','counts','count_items'] loop
    execute format('create policy staff_read on public.%I for select to authenticated using (public.is_staff())', t);
  end loop;
end $$;
create policy treasury_read on public.treasury_entries for select to authenticated using (public.has_cap('treasury'));
create policy audit_read on public.audit_log for select to authenticated using (public.has_cap('audit'));

-- direct writes: master data and drafts only (ledgers are written by the functions)
create or replace function public.rls_write(t text, cap_expr text) returns void language plpgsql as $$
begin
  execute format('create policy w_ins on public.%I for insert to authenticated with check (%s)', t, cap_expr);
  execute format('create policy w_upd on public.%I for update to authenticated using (%s) with check (%s)', t, cap_expr, cap_expr);
  execute format('create policy w_del on public.%I for delete to authenticated using (%s)', t, cap_expr);
end $$;
select from public.rls_write('settings', 'public.has_cap(''settings'')');
select from public.rls_write('warehouses', 'public.has_cap(''settings'') or public.has_cap(''stock_ops'')');
select from public.rls_write('locations', 'public.has_cap(''settings'') or public.has_cap(''stock_ops'')');
select from public.rls_write('products', 'public.has_cap(''manage_products'')');
select from public.rls_write('product_units', 'public.has_cap(''manage_products'')');
select from public.rls_write('product_barcodes', 'public.has_cap(''manage_products'')');
select from public.rls_write('drug_reference', 'public.has_cap(''manage_guide'') or public.has_cap(''manage_products'')');
select from public.rls_write('drug_ref_barcodes', 'public.has_cap(''manage_guide'') or public.has_cap(''manage_products'')');
select from public.rls_write('suppliers', 'public.has_cap(''manage_suppliers'')');
select from public.rls_write('customers', 'public.has_cap(''manage_customers'') or public.has_cap(''sell'')');
select from public.rls_write('expense_types', 'public.has_cap(''settings'')');
select from public.rls_write('income_types', 'public.has_cap(''settings'')');
select from public.rls_write('partners', 'public.has_cap(''settings'')');
select from public.rls_write('treasuries', 'public.has_cap(''treasury'')');
-- drafts: only while still drafts
create policy d_all on public.purchases for all to authenticated
  using (status = 'draft' and public.has_cap('purchase')) with check (status = 'draft' and public.has_cap('purchase'));
create policy d_all on public.purchase_items for all to authenticated
  using (public.has_cap('purchase') and exists (select 1 from public.purchases p where p.id = purchase_id and p.status = 'draft'))
  with check (public.has_cap('purchase') and exists (select 1 from public.purchases p where p.id = purchase_id and p.status = 'draft'));
create policy d_all on public.transfers for all to authenticated
  using (status = 'draft' and public.has_cap('stock_ops')) with check (status = 'draft' and public.has_cap('stock_ops'));
create policy d_all on public.transfer_items for all to authenticated
  using (public.has_cap('stock_ops') and exists (select 1 from public.transfers t where t.id = transfer_id and t.status = 'draft'))
  with check (public.has_cap('stock_ops') and exists (select 1 from public.transfers t where t.id = transfer_id and t.status = 'draft'));
create policy d_all on public.vouchers for all to authenticated
  using (status = 'draft' and (public.has_cap('stock_ops') or public.has_cap('write_off')))
  with check (status = 'draft' and (public.has_cap('stock_ops') or public.has_cap('write_off')));
create policy d_all on public.voucher_items for all to authenticated
  using ((public.has_cap('stock_ops') or public.has_cap('write_off')) and exists (select 1 from public.vouchers v where v.id = voucher_id and v.status = 'draft'))
  with check ((public.has_cap('stock_ops') or public.has_cap('write_off')) and exists (select 1 from public.vouchers v where v.id = voucher_id and v.status = 'draft'));
create policy d_all on public.counts for all to authenticated
  using (status = 'draft' and public.has_cap('stock_count')) with check (status = 'draft' and public.has_cap('stock_count'));
create policy d_all on public.count_items for all to authenticated
  using (public.has_cap('stock_count') and exists (select 1 from public.counts c where c.id = count_id and c.status = 'draft'))
  with check (public.has_cap('stock_count') and exists (select 1 from public.counts c where c.id = count_id and c.status = 'draft'));

-- ================================================================ function privileges
do $$ declare f record; begin
  for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
grant execute on function public.has_owner() to anon;
-- internal helpers are not for the client
revoke execute on function public.mv(uuid, uuid, int, text, numeric, text, uuid, text) from authenticated;
revoke execute on function public.tentry(uuid, numeric, text, text, uuid) from authenticated;
revoke execute on function public.next_number(text) from authenticated;
revoke execute on function public.rls_write(text, text) from authenticated;
revoke execute on function public.audit() from authenticated;

-- ================================================================ alerts (the ten types)
create or replace function public.alerts() returns json language plpgsql stable security definer set search_path = public as $$
declare st settings; r json;
begin
  if not is_staff() then raise exception 'غير مسموح'; end if;
  select * into st from settings where id = 1;
  select json_build_object(
    'expired', coalesce((select json_agg(x order by x.expiry) from (
        select v.batch_id, v.product_id, p.trade_name || ' ' || p.strength as name, v.batch_no, v.expiry, sum(v.qty) qty
        from v_batch_stock v join products p on p.id = v.product_id
        where v.qty > 0 and (v.expiry <= current_date or v.status = 'expired')
        group by v.batch_id, v.product_id, p.trade_name, p.strength, v.batch_no, v.expiry) x), '[]'),
    'near', coalesce((select json_agg(x order by x.expiry) from (
        select v.batch_id, v.product_id, p.trade_name || ' ' || p.strength as name, v.batch_no, v.expiry, sum(v.qty) qty
        from v_batch_stock v join products p on p.id = v.product_id
        where v.qty > 0 and v.status = 'active' and v.expiry > current_date
          and v.expiry <= current_date + (select max(d) from unnest(st.alert_days) d)
        group by v.batch_id, v.product_id, p.trade_name, p.strength, v.batch_no, v.expiry) x), '[]'),
    'low', coalesce((select json_agg(x) from (
        select p.id product_id, p.trade_name || ' ' || p.strength as name, s.qty, p.min_stock, p.base_unit
        from products p join v_product_stock s on s.product_id = p.id
        where p.is_active and p.min_stock > 0 and s.qty > 0 and s.qty < p.min_stock order by p.trade_name) x), '[]'),
    'out', coalesce((select json_agg(x) from (
        select p.id product_id, p.trade_name || ' ' || p.strength as name, s.qty, p.min_stock, p.base_unit
        from products p join v_product_stock s on s.product_id = p.id
        where p.is_active and p.min_stock > 0 and s.qty <= 0 order by p.trade_name) x), '[]'),
    'stagnant', coalesce((select json_agg(x) from (
        select p.id product_id, p.trade_name || ' ' || p.strength as name, s.qty,
               (select max(at) from movements m where m.product_id = p.id and m.kind = 'sale') last_sale
        from products p join v_product_stock s on s.product_id = p.id
        where p.is_active and s.qty > 0
          and coalesce((select max(at) from movements m where m.product_id = p.id and m.kind = 'sale'),
                       (select min(at) from movements m where m.product_id = p.id and m.qty > 0)) < now() - make_interval(days => st.stagnant_days)
        order by 4 nulls first) x), '[]'),
    'overdue', coalesce((select json_agg(x order by x.oldest) from (
        select c.id customer_id, c.name, c.phone, sum(sale_left(s.id)) amount, min(s.due_date) oldest, count(*) invoices
        from sales s join customers c on c.id = s.customer_id
        where s.status = 'posted' and s.payment_method = 'credit' and s.due_date < current_date and sale_left(s.id) > 0
        group by c.id, c.name, c.phone) x), '[]'),
    'limit', coalesce((select json_agg(x) from (
        select c.id customer_id, c.name, customer_balance(c.id) balance, c.credit_limit
        from customers c where c.is_active and c.credit_limit > 0 and customer_balance(c.id) > c.credit_limit) x), '[]'),
    'supplier', coalesce((select json_agg(x order by x.due) from (
        select p.id purchase_id, p.number, s.id supplier_id, s.name, p.invoice_date + s.terms_days due, purchase_left(p.id) amount,
               (p.invoice_date + s.terms_days) < current_date overdue
        from purchases p join suppliers s on s.id = p.supplier_id
        where p.status = 'posted' and p.payment_type = 'credit' and purchase_left(p.id) > 0
          and p.invoice_date + s.terms_days <= current_date + 7) x), '[]'),
    'loss', coalesce((select json_agg(x order by x.sold_at desc) from (
        select si.sale_id, sa.number, sa.sold_at, p.trade_name || ' ' || p.strength as name, si.net_value, si.cost_total
        from sale_items si join sales sa on sa.id = si.sale_id join products p on p.id = si.product_id
        where sa.status = 'posted' and sa.sold_at > now() - interval '30 days' and si.net_value < si.cost_total limit 200) x), '[]'),
    'short', coalesce((select json_agg(x order by x.received_at desc) from (
        select b.id batch_id, b.product_id, p.trade_name || ' ' || p.strength as name, b.batch_no, b.expiry, b.received_at
        from batches b join products p on p.id = b.product_id
        where b.received_at > now() - interval '30 days' and b.expiry - b.received_at::date < st.short_expiry_days) x), '[]')
  ) into r;
  return r;
end $$;

-- ================================================================ reports
create or replace function public.report(rname text, d1 date, d2 date, opts jsonb default '{}') returns json
language plpgsql stable security definer set search_path = public as $$
declare t0 timestamptz := d1::timestamptz; t1 timestamptz := (d2 + 1)::timestamptz; r json; days int := d2 - d1 + 1;
  wh uuid := nullif(opts->>'wh','')::uuid;
begin
  if rname in ('stock','expiry','item','consignment') then perform need('reports_stock'); else perform need('reports_finance'); end if;
  if rname = 'daily' then
    select json_agg(x order by x.day) into r from (
      select d.day, coalesce(a.invoices,0) invoices, coalesce(a.cash,0) cash, coalesce(a.credit,0) credit,
             coalesce(a.wallet,0) wallet, coalesce(a.discount,0) discount, coalesce(rt.v,0) returns,
             coalesce(a.cash,0) + coalesce(a.credit,0) + coalesce(a.wallet,0) - coalesce(rt.v,0) net
      from (select distinct sold_at::date as day from sales where sold_at >= t0 and sold_at < t1
            union select distinct returned_at::date from returns where kind='sale' and returned_at >= t0 and returned_at < t1) d
      left join (select sold_at::date as day, count(*) invoices,
                   sum(total) filter (where payment_method='cash') cash, sum(total) filter (where payment_method='credit') credit,
                   sum(total) filter (where payment_method='wallet') wallet, sum(discount) discount
                 from sales where status='posted' and sold_at >= t0 and sold_at < t1 group by 1) a on a.day = d.day
      left join (select returned_at::date as day, sum(total) v from returns where kind='sale' group by 1) rt on rt.day = d.day) x;
  elsif rname in ('profit_product','profit_category','profit_customer','profit_warehouse') then
    select json_agg(x order by x.sales desc) into r from (
      select case rname when 'profit_product' then p.trade_name || ' ' || p.strength when 'profit_category' then p.category
                       when 'profit_customer' then coalesce(c.name, 'زبون نقدي') else w.name end label,
             sum(si.base_qty) qty, sum(si.net_value) sales, sum(si.cost_total) cost, sum(si.net_value - si.cost_total) profit,
             round(sum(si.net_value - si.cost_total) / nullif(sum(si.net_value),0) * 100, 1) margin
      from sale_items si join sales s on s.id = si.sale_id join products p on p.id = si.product_id
      left join customers c on c.id = s.customer_id join warehouses w on w.id = s.warehouse_id
      where s.status = 'posted' and s.sold_at >= t0 and s.sold_at < t1 group by 1) x;
  elsif rname = 'profit_supplier' then
    select json_agg(x order by x.sales desc) into r from (
      select coalesce(su.name, 'رصيد افتتاحي / غير محدد') label, sum(-m.qty) qty,
             round(sum(si.net_value * (-m.qty) / si.base_qty), 2) sales, round(sum(-m.qty * m.unit_cost), 2) cost,
             round(sum(si.net_value * (-m.qty) / si.base_qty) - sum(-m.qty * m.unit_cost), 2) profit
      from movements m join sale_items si on si.id = m.ref_id join sales s on s.id = si.sale_id
      join batches b on b.id = m.batch_id left join suppliers su on su.id = b.supplier_id
      where m.kind = 'sale' and s.status = 'posted' and s.sold_at >= t0 and s.sold_at < t1 group by 1) x;
  elsif rname = 'top' then
    select json_agg(x order by x.qty desc) into r from (
      select p.trade_name || ' ' || p.strength label, p.base_unit unit, sum(si.base_qty) qty, count(distinct si.sale_id) invoices,
             sum(si.net_value) sales
      from sale_items si join sales s on s.id = si.sale_id join products p on p.id = si.product_id
      where s.status = 'posted' and s.sold_at >= t0 and s.sold_at < t1 group by 1, 2 limit 100) x;
  elsif rname = 'cashiers' then
    select json_agg(x order by x.sales desc) into r from (
      select coalesce(nullif(pr.display_name,''), pr.username) label, count(*) filter (where s.status='posted') invoices,
             coalesce(sum(s.total) filter (where s.status='posted'),0) sales,
             round(coalesce(avg(s.total) filter (where s.status='posted'),0)) average,
             coalesce(sum(s.discount) filter (where s.status='posted'),0) discounts,
             count(*) filter (where s.status='cancelled') cancelled
      from sales s join profiles pr on pr.id = s.cashier_id where s.sold_at >= t0 and s.sold_at < t1 group by 1) x;
  elsif rname = 'purchases_supplier' then
    select json_agg(x order by x.total desc) into r from (
      select su.name label, count(*) invoices, sum(p.total) total, sum(p.consignment_value) consignment
      from purchases p join suppliers su on su.id = p.supplier_id
      where p.status = 'posted' and p.invoice_date between d1 and d2 group by su.name) x;
  elsif rname = 'stock' then
    select json_agg(x order by x.label, x.expiry) into r from (
      select p.trade_name || ' ' || p.strength label, p.category, w.name warehouse, v.batch_no, v.expiry, v.expiry - current_date days_left,
             v.qty, p.base_unit unit, round(v.qty * v.unit_cost) value, v.is_consignment consignment
      from v_batch_stock v join products p on p.id = v.product_id join warehouses w on w.id = v.warehouse_id
      where v.qty > 0 and (wh is null or v.warehouse_id = wh)) x;
  elsif rname = 'expiry' then
    select json_agg(x order by x.expiry) into r from (
      select p.trade_name || ' ' || p.strength label, w.name warehouse, v.batch_no, v.expiry, v.expiry - current_date days_left,
             v.qty, round(v.qty * v.unit_cost) value
      from v_batch_stock v join products p on p.id = v.product_id join warehouses w on w.id = v.warehouse_id
      where v.qty > 0 and v.expiry <= current_date + coalesce((opts->>'days')::int, 180) and (wh is null or v.warehouse_id = wh)) x;
  elsif rname = 'item' then
    select json_agg(x order by x.at) into r from (
      select m.at, m.kind, b.batch_no, w.name warehouse, m.qty,
             sum(m.qty) over (order by m.at, m.id) + coalesce((select sum(qty) from movements where product_id = (opts->>'product')::uuid and at < t0), 0) balance
      from movements m join batches b on b.id = m.batch_id join warehouses w on w.id = m.warehouse_id
      where m.product_id = (opts->>'product')::uuid and m.at >= t0 and m.at < t1) x;
  elsif rname = 'consignment' then
    select json_agg(x order by x.supplier, x.label) into r from (
      select coalesce(su.name,'') supplier, p.trade_name || ' ' || p.strength label, b.batch_no, b.expiry,
             batch_qty(b.id) on_hand, round(batch_qty(b.id) * b.unit_cost) value,
             -coalesce((select sum(qty) from movements where batch_id = b.id and kind in ('sale','sale_return')),0) sold,
             round(-coalesce((select sum(qty * unit_cost) from movements where batch_id = b.id and kind in ('sale','sale_return')),0)) owed
      from batches b join products p on p.id = b.product_id left join suppliers su on su.id = b.supplier_id
      where b.is_consignment) x;
  elsif rname = 'losses' then
    select json_agg(x order by x.at desc) into r from (
      select m.at, m.kind, p.trade_name || ' ' || p.strength label, b.batch_no, m.qty, round(m.qty * m.unit_cost) value, m.note
      from movements m join products p on p.id = m.product_id join batches b on b.id = m.batch_id
      where m.kind in ('damage','donation','gift','count','adjust') and m.at >= t0 and m.at < t1) x;
  elsif rname = 'income' then
    with s as (select coalesce(sum(si.net_value),0) sales, coalesce(sum(si.cost_total),0) cost
               from sale_items si join sales sa on sa.id = si.sale_id where sa.status='posted' and sa.sold_at >= t0 and sa.sold_at < t1),
    rt as (select coalesce(sum(total),0) v from returns where kind='sale' and returned_at >= t0 and returned_at < t1),
    rc as (select coalesce(sum(m.qty * m.unit_cost),0) v from movements m where m.kind='sale_return' and m.ref_type='return' and m.at >= t0 and m.at < t1),
    l as (select kind, coalesce(-sum(qty * unit_cost),0) v from movements where at >= t0 and at < t1
           and kind in ('damage','donation','gift','count','adjust','sample_in') group by kind),
    ex as (select et.name, sum(e.amount_iqd) v from expenses e join expense_types et on et.id = e.type_id
           where e.status='posted' and e.spent_at >= t0 and e.spent_at < t1 group by et.name),
    oi as (select coalesce(sum(amount),0) v from incomes where received_at >= t0 and received_at < t1),
    calc as (select s.sales - rt.v - (s.cost - rc.v) gross from s, rt, rc),
    net as (select calc.gross - coalesce((select sum(v) from ex),0)
                   - coalesce((select sum(v) from l where kind in ('damage','donation','gift','count','adjust')),0)
                   + coalesce((select -v from l where kind = 'sample_in'),0) + oi.v as v from calc, oi)
    select json_build_object('rows', (
      select json_agg(json_build_object('label', label, 'value', round(value), 'bold', bold) order by o) from (
        select 1 o, 'المبيعات الصافية (بعد الخصم)' label, s.sales value, false bold from s
        union all select 2, 'ناقص: مرتجعات المبيعات', -rt.v, false from rt
        union all select 3, 'ناقص: كلفة البضاعة المباعة', -(s.cost - rc.v), false from s, rc
        union all select 4, '= مجمل الربح', calc.gross, true from calc
        union all select 5, 'ناقص: ' || ex.name, -ex.v, false from ex
        union all select 6, 'ناقص: تالف ومنتهي', -coalesce((select v from l where kind='damage'),0), false
        union all select 7, 'ناقص: تبرعات', -coalesce((select v from l where kind='donation'),0), false
        union all select 8, 'ناقص: هدايا وعينات صادرة', -coalesce((select v from l where kind='gift'),0), false
        union all select 9, 'فروقات الجرد والتسويات', -coalesce((select sum(v) from l where kind in ('count','adjust')),0), false
        union all select 10, 'زائد: عينات وهدايا واردة', coalesce((select -v from l where kind='sample_in'),0), false
        union all select 11, 'زائد: إيرادات متنوعة', oi.v, false from oi
        union all select 12, '= صافي الربح', net.v, true from net
        union all select 13, 'حصة ' || pa.name || ' (' || pa.share_pct || '%)', round(net.v * pa.share_pct / 100), false from net, partners pa
        ) q)) into r;
    return r;
  else
    raise exception 'تقرير غير معروف';
  end if;
  return coalesce(r, '[]'::json);
end $$;

create or replace function public.dashboard() returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'today_sales', coalesce((select sum(total) from sales where status='posted' and sold_at::date = current_date),0),
    'today_count', (select count(*) from sales where status='posted' and sold_at::date = current_date),
    'yesterday', coalesce((select sum(total) from sales where status='posted' and sold_at::date = current_date - 1),0),
    'today_profit', case when has_cap('view_cost') then coalesce((select sum(si.net_value - si.cost_total) from sale_items si
        join sales s on s.id = si.sale_id where s.status='posted' and s.sold_at::date = current_date),0) end,
    'series', (select json_agg(json_build_object('d', d::date, 'v', coalesce((select sum(total) from sales
        where status='posted' and sold_at::date = d::date),0)) order by d)
        from generate_series(current_date - 29, current_date, interval '1 day') d),
    'top', (select json_agg(x) from (select p.trade_name || ' ' || p.strength label, sum(si.net_value) v
        from sale_items si join sales s on s.id = si.sale_id join products p on p.id = si.product_id
        where s.status='posted' and s.sold_at > now() - interval '30 days' group by 1 order by 2 desc limit 8) x),
    'shift', (select shift_summary(my_shift())))
  where is_staff()
$$;
grant execute on function public.alerts() to authenticated;
grant execute on function public.report(text, date, date, jsonb) to authenticated;
grant execute on function public.dashboard() to authenticated;
revoke execute on function public.alerts() from anon, public;
revoke execute on function public.report(text, date, date, jsonb) from anon, public;
revoke execute on function public.dashboard() from anon, public;
