-- RAZ — business rules. Every function that moves stock or money runs as SECURITY DEFINER,
-- checks the caller's capability, and does all of its work in one transaction.

-- ================================================================ who can do what
create or replace function public.role_caps(r text) returns text[] language sql immutable as $$
  select case r
    when 'owner' then array['sell','sell_credit','edit_price','view_cost','returns','cancel_sales','shift','expenses',
      'manage_products','manage_guide','purchase','purchase_return','manage_suppliers','pay_supplier','manage_customers',
      'receive_payment','stock_ops','write_off','stock_count','labels','reports_stock','reports_finance','treasury',
      'settings','users','audit']
    when 'pharmacist' then array['sell','sell_credit','edit_price','view_cost','returns','shift','expenses',
      'manage_products','manage_guide','purchase','purchase_return','manage_suppliers','manage_customers',
      'receive_payment','stock_ops','write_off','stock_count','labels','reports_stock']
    when 'storekeeper' then array['manage_products','manage_guide','purchase','stock_ops','stock_count','labels','reports_stock']
    when 'cashier' then array['sell','shift','receive_payment']
    else array[]::text[] end
$$;

create or replace function public.my_caps() returns text[] language sql stable security definer set search_path = public as $$
  select coalesce((
    select array(select unnest(role_caps(p.role) || p.extra_caps) except select unnest(p.denied_caps))
    from profiles p where p.id = auth.uid() and p.is_active), array[]::text[])
$$;
create or replace function public.has_cap(c text) returns boolean language sql stable security definer set search_path = public as $$
  select c = any(my_caps())
$$;
create or replace function public.is_staff() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and is_active)
$$;
create or replace function public.need(c text) returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not has_cap(c) then raise exception 'ليست لديك صلاحية لهذا الإجراء (%)', c using errcode = '42501'; end if;
end $$;

create or replace function public.whoami() returns json language sql stable security definer set search_path = public as $$
  select json_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'role', p.role,
                           'caps', my_caps(), 'has_pin', p.approve_pin is not null)
  from profiles p where p.id = auth.uid() and p.is_active
$$;
create or replace function public.has_owner() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where role = 'owner')
$$;
create or replace function public.set_my_pin(pin text) returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if pin !~ '^[0-9]{4,6}$' then raise exception 'الرمز من 4 إلى 6 أرقام'; end if;
  update profiles set approve_pin = crypt(pin, gen_salt('bf')) where id = auth.uid();
end $$;
create or replace function public.admin_set_user(uid uuid, p_display text, p_role text, p_extra text[], p_denied text[], p_active boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform need('users');
  if uid = auth.uid() and (p_role <> 'owner' or not p_active) then raise exception 'لا يمكنك إنزال صلاحية حسابك أو إيقافه'; end if;
  update profiles set display_name = p_display, role = p_role, extra_caps = coalesce(p_extra,'{}'),
         denied_caps = coalesce(p_denied,'{}'), is_active = p_active where id = uid;
end $$;

-- ================================================================ small helpers
create or replace function public.next_number(p text) returns text language plpgsql security definer set search_path = public as $$
declare y int := extract(year from now())::int; n int;
begin
  insert into doc_seq (prefix, year, last) values (p, y, 1)
  on conflict (prefix, year) do update set last = doc_seq.last + 1 returning last into n;
  return p || '-' || y || '-' || lpad(n::text, 6, '0');
end $$;

create or replace function public.round_step(v numeric, step int) returns numeric language sql immutable as $$
  select case when step is null or step <= 1 then round(v) else round(v / step) * step end
$$;

create or replace function public.batch_qty(b uuid, wh uuid default null) returns int language sql stable security definer set search_path = public as $$
  select coalesce(sum(qty), 0)::int from movements where batch_id = b and (wh is null or warehouse_id = wh)
$$;
create or replace function public.product_qty(p uuid, wh uuid default null) returns int language sql stable security definer set search_path = public as $$
  select coalesce(sum(qty), 0)::int from movements where product_id = p and (wh is null or warehouse_id = wh)
$$;
create or replace function public.sellable_qty(p uuid, wh uuid) returns int language sql stable security definer set search_path = public as $$
  select coalesce(sum(m.qty), 0)::int from movements m join batches b on b.id = m.batch_id
  where m.product_id = p and m.warehouse_id = wh and b.status = 'active' and b.expiry > current_date
$$;

create or replace function public.sales_wh() returns uuid language sql stable security definer set search_path = public as $$
  select coalesce((select s.sales_warehouse_id from settings s join warehouses w on w.id = s.sales_warehouse_id and w.is_active),
                  (select id from warehouses where is_active order by is_sales_point desc, name limit 1))
$$;
create or replace function public.main_treasury(k text) returns uuid language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  select id into t from treasuries where kind = k and is_active order by name limit 1;
  if t is null then
    insert into treasuries (name, kind) values (case k when 'cash' then 'الصندوق الرئيسي' when 'bank' then 'البنك'
      else 'المحفظة الإلكترونية' end || case when exists (select 1 from treasuries where name in ('الصندوق الرئيسي','البنك','المحفظة الإلكترونية') and kind <> k) then ' ' || k else '' end, k)
    returning id into t;
  end if;
  return t;
end $$;
create or replace function public.tentry(t uuid, amt numeric, k text, n text, r uuid default null) returns void language sql security definer set search_path = public as $$
  insert into treasury_entries (treasury_id, amount, kind, note, ref_id) select t, amt, k, n, r where amt <> 0
$$;
create or replace function public.treasury_balance(t uuid) returns numeric language sql stable security definer set search_path = public as $$
  select tr.opening_balance + coalesce((select sum(amount) from treasury_entries where treasury_id = t), 0) from treasuries tr where tr.id = t
$$;
create or replace function public.my_shift() returns uuid language sql stable security definer set search_path = public as $$
  select id from shifts where cashier_id = auth.uid() and status = 'open'
$$;
create or replace function public.mv(b uuid, wh uuid, q int, k text, cost numeric, rt text, r uuid, n text default '')
returns void language sql security definer set search_path = public as $$
  insert into movements (batch_id, product_id, warehouse_id, qty, kind, unit_cost, ref_type, ref_id, note)
  select b, bt.product_id, wh, q, k, coalesce(cost, bt.unit_cost), rt, r, coalesce(n, '') from batches bt where bt.id = b
$$;
create or replace function public.lock_products(ids uuid[]) returns void language sql security definer set search_path = public as $$
  select null from (select id from products where id = any(ids) order by id for update) x
$$;

-- ================================================================ balances
create or replace function public.sale_left(s uuid) returns numeric language sql stable security definer set search_path = public as $$
  select sa.total - coalesce((select sum(a.amount) from allocations a join payments p on p.id = a.payment_id
                               where a.sale_id = s and p.status = 'posted'), 0)
         - coalesce((select sum(r.total) from returns r where r.sale_id = s and r.refund_method = 'balance'), 0)
  from sales sa where sa.id = s
$$;
create or replace function public.purchase_left(pu uuid) returns numeric language sql stable security definer set search_path = public as $$
  select p.total - coalesce((select sum(a.amount) from allocations a join payments x on x.id = a.payment_id
                              where a.purchase_id = pu and x.status = 'posted'), 0)
         - coalesce((select sum(r.total) from returns r where r.purchase_id = pu), 0)
  from purchases p where p.id = pu
$$;
create or replace function public.customer_balance(c uuid) returns numeric language sql stable security definer set search_path = public as $$
  select cu.opening_balance
       + coalesce((select sum(total) from sales where customer_id = c and status = 'posted' and payment_method = 'credit'), 0)
       - coalesce((select sum(r.total) from returns r join sales s on s.id = r.sale_id where s.customer_id = c and r.refund_method = 'balance'), 0)
       - coalesce((select sum(amount_iqd) from payments where customer_id = c and status = 'posted' and direction = 'in'), 0)
  from customers cu where cu.id = c
$$;
create or replace function public.consignment_sold(s uuid) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(-sum(m.qty * m.unit_cost), 0)::numeric(14,2) from movements m join batches b on b.id = m.batch_id
  where b.supplier_id = s and b.is_consignment and m.kind in ('sale','sale_return')
$$;
create or replace function public.supplier_balance(s uuid) returns numeric language sql stable security definer set search_path = public as $$
  select su.opening_balance
       + coalesce((select sum(total) from purchases where supplier_id = s and status = 'posted'), 0)
       + consignment_sold(s)
       - coalesce((select sum(r.total) from returns r join purchases p on p.id = r.purchase_id where p.supplier_id = s), 0)
       - coalesce((select sum(amount_iqd) from payments where supplier_id = s and status = 'posted' and direction = 'out'), 0)
  from suppliers su where su.id = s
$$;

-- ================================================================ sale
-- p: {items:[{product_id, unit_id, qty, price?, batch_id?}], customer_id?, method, discount?, paid?, warehouse_id?,
--     approver?:{username, pin}}
create or replace function public.post_sale(p jsonb) returns json language plpgsql security definer set search_path = public, extensions as $$
declare
  st settings; me profiles; sh uuid; wh uuid; method text := coalesce(p->>'method', 'cash');
  cust customers; appr uuid; it jsonb; u product_units; pr products; price numeric; gross numeric := 0; disc numeric;
  maxd numeric; total numeric; rounding numeric; s_id uuid; lines int; i int := 0; spread numeric; share numeric;
  remaining int; take int; b record; cost numeric; si uuid; base int; line_gross numeric; pref uuid; num text;
  ids uuid[];
begin
  perform need('sell');
  if method not in ('cash','credit','wallet') then raise exception 'طريقة دفع غير معروفة'; end if;
  if method = 'credit' then perform need('sell_credit'); end if;
  select * into st from settings where id = 1;
  select * into me from profiles where id = auth.uid();
  sh := my_shift();
  if sh is null then raise exception 'افتح وردية قبل البيع'; end if;
  wh := coalesce((p->>'warehouse_id')::uuid, sales_wh());
  if jsonb_array_length(coalesce(p->'items','[]')) = 0 then raise exception 'الفاتورة فارغة'; end if;

  -- approver (owner PIN at the till)
  if p ? 'approver' and coalesce(p->'approver'->>'username','') <> '' then
    select id into appr from profiles where username = p->'approver'->>'username' and is_active
       and approve_pin is not null and approve_pin = crypt(p->'approver'->>'pin', approve_pin)
       and ('cancel_sales' = any(role_caps(role) || extra_caps)) and not ('cancel_sales' = any(denied_caps));
    if appr is null then raise exception 'رمز الموافقة غير صحيح'; end if;
  end if;

  select array_agg(distinct (x->>'product_id')::uuid) into ids from jsonb_array_elements(p->'items') x;
  perform lock_products(ids);

  for it in select * from jsonb_array_elements(p->'items') loop
    select * into u from product_units where id = (it->>'unit_id')::uuid and product_id = (it->>'product_id')::uuid;
    if u.id is null then raise exception 'وحدة البيع لا تخص الصنف'; end if;
    if coalesce((it->>'qty')::int, 0) <= 0 then raise exception 'الكمية يجب أن تكون موجبة'; end if;
    price := case when it ? 'price' and has_cap('edit_price') then (it->>'price')::numeric else u.price end;
    gross := gross + price * (it->>'qty')::int;
  end loop;

  disc := least(greatest(coalesce((p->>'discount')::numeric, 0), 0), gross);
  maxd := case me.role when 'owner' then 100 when 'pharmacist' then st.max_disc_pharmacist
               when 'cashier' then st.max_disc_cashier else 0 end;
  if gross > 0 and disc / gross * 100 > maxd + 0.001 and appr is null then
    raise exception 'الخصم أعلى من حدّك (%%%) ويحتاج موافقة المالك', maxd using errcode = 'P0403';
  end if;
  total := greatest(round_step(gross - disc, st.rounding_step), 0);
  rounding := total - (gross - disc);

  if method = 'credit' then
    select * into cust from customers where id = (p->>'customer_id')::uuid;
    if cust.id is null then raise exception 'اختر العميل للبيع الآجل'; end if;
    if cust.credit_limit is not null and customer_balance(cust.id) + total > cust.credit_limit and appr is null then
      raise exception 'العميل تجاوز سقف الدين (%) ويحتاج موافقة المالك', cust.credit_limit using errcode = 'P0403';
    end if;
  elsif p ? 'customer_id' and coalesce(p->>'customer_id','') <> '' then
    select * into cust from customers where id = (p->>'customer_id')::uuid;
  end if;

  insert into sales (cashier_id, shift_id, customer_id, warehouse_id, payment_method, subtotal, discount, rounding, total,
                     paid, due_date, approved_by)
  values (auth.uid(), sh, cust.id, wh, method, gross, disc, rounding, total, coalesce((p->>'paid')::numeric, total),
          case when method = 'credit' then current_date + cust.terms_days end, appr)
  returning id into s_id;

  spread := disc - rounding;              -- what the lines give up so that their sum equals the total
  lines := jsonb_array_length(p->'items');
  for it in select * from jsonb_array_elements(p->'items') loop
    i := i + 1;
    select * into u from product_units where id = (it->>'unit_id')::uuid;
    select * into pr from products where id = u.product_id;
    price := case when it ? 'price' and has_cap('edit_price') then (it->>'price')::numeric else u.price end;
    base := (it->>'qty')::int * u.factor;
    line_gross := price * (it->>'qty')::int;
    share := case when i = lines then spread else case when gross > 0 then round(spread * line_gross / gross, 2) else 0 end end;
    spread := spread - share;
    gross := gross - line_gross;
    insert into sale_items (sale_id, product_id, unit_id, qty, unit_price, base_qty, net_value, cost_total)
    values (s_id, pr.id, u.id, (it->>'qty')::int, price, base, line_gross - share, 0) returning id into si;

    remaining := base; cost := 0; pref := nullif(it->>'batch_id','')::uuid;
    if pref is not null and not exists (select 1 from batches where id = pref and product_id = pr.id and status = 'active' and expiry > current_date) then
      raise exception 'الوجبة المختارة من % منتهية أو محجوزة', pr.trade_name;
    end if;
    for b in
      select bt.id, bt.unit_cost, batch_qty(bt.id, wh) q from batches bt
      where bt.product_id = pr.id and bt.status = 'active' and bt.expiry > current_date and batch_qty(bt.id, wh) > 0
      order by (bt.id = pref) desc nulls last, bt.expiry, bt.received_at
    loop
      exit when remaining = 0;
      take := least(remaining, b.q);
      perform mv(b.id, wh, -take, 'sale', b.unit_cost, 'sale_item', si, '');
      cost := cost + take * b.unit_cost;
      remaining := remaining - take;
    end loop;
    if remaining > 0 then
      raise exception 'الكمية غير متوفرة من %: المتوفر للبيع % %', trim(pr.trade_name || ' ' || pr.strength),
        base - remaining, pr.base_unit;
    end if;
    update sale_items set cost_total = round(cost, 2) where id = si;
  end loop;

  num := next_number('S');
  update sales set number = num where id = s_id;
  if method = 'wallet' then perform tentry(main_treasury('wallet'), total, 'sale', 'بيع بالمحفظة ' || num, s_id); end if;
  return json_build_object('id', s_id, 'number', num, 'total', total);
end $$;

create or replace function public.cancel_sale(s uuid, reason text) returns void language plpgsql security definer set search_path = public as $$
declare sa sales; m record;
begin
  perform need('cancel_sales');
  select * into sa from sales where id = s for update;
  if sa.status <> 'posted' then raise exception 'الفاتورة ليست معتمدة'; end if;
  if exists (select 1 from returns where sale_id = s) then raise exception 'للفاتورة مرتجع؛ لا تُلغى'; end if;
  if exists (select 1 from allocations a join payments p on p.id = a.payment_id where a.sale_id = s and p.status = 'posted') then
    raise exception 'على الفاتورة تسديدات؛ ألغِ التسديد أولاً'; end if;
  for m in select mo.* from movements mo join sale_items si on si.id = mo.ref_id where si.sale_id = s and mo.kind = 'sale' loop
    perform mv(m.batch_id, m.warehouse_id, -m.qty, 'sale_return', m.unit_cost, 'sale_cancel', s, 'إلغاء: ' || coalesce(reason,''));
  end loop;
  if sa.payment_method = 'wallet' then perform tentry(main_treasury('wallet'), -sa.total, 'sale_cancel', 'إلغاء ' || sa.number, s); end if;
  update sales set status = 'cancelled', cancel_reason = coalesce(reason,'') where id = s;
end $$;

-- items: [{sale_item_id, qty (base units), restock}]
create or replace function public.sale_return(s uuid, items jsonb, reason text, refund text default 'cash') returns json
language plpgsql security definer set search_path = public as $$
declare sa sales; r_id uuid; it jsonb; si sale_items; want int; can int; take int; tot numeric := 0; m record; v numeric;
  num text; sh uuid;
begin
  perform need('returns');
  select * into sa from sales where id = s for update;
  if sa.status <> 'posted' then raise exception 'الفاتورة ليست معتمدة'; end if;
  if refund = 'balance' and sa.payment_method <> 'credit' then raise exception 'الخصم من الرصيد للفواتير الآجلة فقط'; end if;
  sh := my_shift();
  if refund = 'cash' and sh is null then raise exception 'افتح وردية لرد المبلغ نقداً'; end if;
  insert into returns (kind, sale_id, reason, refund_method, shift_id) values ('sale', s, coalesce(reason,''), refund, sh)
  returning id into r_id;
  for it in select * from jsonb_array_elements(items) loop
    select * into si from sale_items where id = (it->>'sale_item_id')::uuid and sale_id = s;
    want := coalesce((it->>'qty')::int, 0);
    continue when si.id is null or want <= 0;
    can := si.base_qty - coalesce((select sum(base_qty) from return_items where sale_item_id = si.id), 0);
    if want > can then raise exception 'الكمية المرتجعة أكبر من المتبقي (%)', can; end if;
    for m in
      select mo.batch_id, mo.warehouse_id, mo.unit_cost, -sum(mo.qty) sold,
             coalesce((select sum(ri.base_qty) from return_items ri where ri.sale_item_id = si.id and ri.batch_id = mo.batch_id), 0) back
      from movements mo where mo.ref_id = si.id and mo.kind = 'sale'
      group by mo.batch_id, mo.warehouse_id, mo.unit_cost
    loop
      exit when want = 0;
      take := least(want, (m.sold - m.back)::int);
      continue when take <= 0;
      v := round(si.net_value * take / si.base_qty, 2);
      insert into return_items (return_id, sale_item_id, batch_id, base_qty, restock, value)
      values (r_id, si.id, m.batch_id, take, coalesce((it->>'restock')::boolean, true), v);
      if coalesce((it->>'restock')::boolean, true) then
        perform mv(m.batch_id, m.warehouse_id, take, 'sale_return', m.unit_cost, 'return', r_id, coalesce(reason,''));
      end if;
      tot := tot + v; want := want - take;
    end loop;
  end loop;
  if tot = 0 then raise exception 'حدد كمية مرتجعة'; end if;
  num := next_number('R');
  update returns set total = tot, number = num where id = r_id;
  return json_build_object('id', r_id, 'number', num, 'total', tot);
end $$;

-- ================================================================ shifts, expenses, income, treasury
create or replace function public.open_shift(opening numeric) returns uuid language plpgsql security definer set search_path = public as $$
declare s uuid;
begin
  perform need('shift');
  if my_shift() is not null then raise exception 'لديك وردية مفتوحة'; end if;
  insert into shifts (cashier_id, opening_cash) values (auth.uid(), coalesce(opening,0)) returning id into s;
  perform tentry(main_treasury('cash'), -coalesce(opening,0), 'shift_open', 'عهدة وردية', s);
  return s;
end $$;

create or replace function public.shift_summary(s uuid) returns json language sql stable security definer set search_path = public as $$
  with sh as (select * from shifts where id = s),
  x as (select
    coalesce((select sum(total) from sales where shift_id = s and status = 'posted' and payment_method = 'cash'), 0) cash_sales,
    coalesce((select sum(total) from sales where shift_id = s and status = 'posted' and payment_method = 'credit'), 0) credit_sales,
    coalesce((select sum(total) from sales where shift_id = s and status = 'posted' and payment_method = 'wallet'), 0) wallet_sales,
    (select count(*) from sales where shift_id = s and status = 'posted') invoices,
    coalesce((select sum(amount_iqd) from payments where shift_id = s and status = 'posted' and direction = 'in' and method = 'cash'), 0) receipts,
    coalesce((select sum(amount_iqd) from payments where shift_id = s and status = 'posted' and direction = 'out' and method = 'cash'), 0) supplier_out,
    coalesce((select sum(amount) from incomes where shift_id = s), 0) incomes,
    coalesce((select sum(total) from returns where shift_id = s and refund_method = 'cash'), 0) refunds,
    coalesce((select sum(amount_iqd) from expenses where shift_id = s and status = 'posted' and from_drawer), 0) expenses)
  select json_build_object('opening', sh.opening_cash, 'cash_sales', x.cash_sales, 'credit_sales', x.credit_sales,
    'wallet_sales', x.wallet_sales, 'invoices', x.invoices, 'receipts', x.receipts, 'supplier_out', x.supplier_out,
    'incomes', x.incomes, 'refunds', x.refunds, 'expenses', x.expenses,
    'expected', sh.opening_cash + x.cash_sales + x.receipts + x.incomes - x.refunds - x.expenses - x.supplier_out,
    'status', sh.status, 'opened_at', sh.opened_at, 'closed_at', sh.closed_at, 'counted', sh.counted, 'difference', sh.difference)
  from sh, x
$$;

create or replace function public.close_shift(counted numeric, notes text default '') returns json language plpgsql security definer set search_path = public as $$
declare s uuid := my_shift(); e numeric;
begin
  perform need('shift');
  if s is null then raise exception 'لا توجد وردية مفتوحة'; end if;
  if counted is null or counted < 0 then raise exception 'أدخل النقد المعدود'; end if;
  e := (shift_summary(s)->>'expected')::numeric;
  update shifts set status = 'closed', closed_at = now(), expected = e, counted = close_shift.counted,
         difference = close_shift.counted - e, notes = coalesce(close_shift.notes,'') where id = s;
  perform tentry(main_treasury('cash'), counted, 'shift_close', 'تسليم وردية', s);
  return shift_summary(s);
end $$;

create or replace function public.record_expense(type_id uuid, amount numeric, paid_to text, from_drawer boolean,
  treasury uuid default null, notes text default '') returns uuid language plpgsql security definer set search_path = public as $$
declare e uuid; sh uuid := my_shift(); t uuid;
begin
  perform need('expenses');
  if amount is null or amount <= 0 then raise exception 'المبلغ يجب أن يكون موجباً'; end if;
  if from_drawer and sh is null then raise exception 'افتح وردية للصرف من الصندوق'; end if;
  if not from_drawer then perform need('treasury'); t := coalesce(treasury, main_treasury('cash')); end if;
  insert into expenses (type_id, amount_iqd, paid_to, from_drawer, shift_id, treasury_id, notes)
  values (type_id, amount, coalesce(paid_to,''), from_drawer, case when from_drawer then sh end, t, coalesce(notes,'')) returning id into e;
  if t is not null then perform tentry(t, -amount, 'expense', coalesce(paid_to,''), e); end if;
  return e;
end $$;
create or replace function public.cancel_expense(e uuid) returns void language plpgsql security definer set search_path = public as $$
declare x expenses;
begin
  perform need('cancel_sales');
  select * into x from expenses where id = e for update;
  if x.status <> 'posted' then raise exception 'ملغى مسبقاً'; end if;
  update expenses set status = 'cancelled' where id = e;
  if x.treasury_id is not null then perform tentry(x.treasury_id, x.amount_iqd, 'expense_cancel', 'إلغاء مصروف', e); end if;
end $$;
create or replace function public.record_income(type_id uuid, amount numeric, to_drawer boolean, treasury uuid default null,
  notes text default '') returns uuid language plpgsql security definer set search_path = public as $$
declare i uuid; sh uuid := my_shift(); t uuid;
begin
  perform need('expenses');
  if amount is null or amount <= 0 then raise exception 'المبلغ يجب أن يكون موجباً'; end if;
  if to_drawer and sh is null then raise exception 'افتح وردية أو اختر خزينة'; end if;
  if not to_drawer then perform need('treasury'); t := coalesce(treasury, main_treasury('cash')); end if;
  insert into incomes (type_id, amount, shift_id, treasury_id, notes)
  values (type_id, amount, case when to_drawer then sh end, t, coalesce(notes,'')) returning id into i;
  if t is not null then perform tentry(t, amount, 'income', coalesce(notes,''), i); end if;
  return i;
end $$;
create or replace function public.treasury_transfer(src uuid, dst uuid, amount numeric, note text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  perform need('treasury');
  if src = dst or amount is null or amount <= 0 then raise exception 'اختر خزينتين مختلفتين ومبلغاً موجباً'; end if;
  if treasury_balance(src) < amount then raise exception 'الرصيد لا يكفي'; end if;
  perform tentry(src, -amount, 'transfer', coalesce(note,''));
  perform tentry(dst, amount, 'transfer', coalesce(note,''));
end $$;

-- ================================================================ payments (allocated to the oldest invoices first)
create or replace function public.record_payment(direction text, party uuid, amount numeric, currency text default 'IQD',
  usd_rate numeric default null, method text default 'cash', notes text default '') returns json
language plpgsql security definer set search_path = public as $$
declare iqd numeric; sh uuid := my_shift(); t uuid; pay uuid; left_ numeric; take numeric; r record; rest numeric;
begin
  if direction = 'in' then perform need('receive_payment'); else perform need('pay_supplier'); end if;
  if amount is null or amount <= 0 then raise exception 'المبلغ يجب أن يكون موجباً'; end if;
  iqd := case when currency = 'USD' then round(amount * coalesce(usd_rate, (select s.usd_rate from settings s)), 2) else amount end;
  if method <> 'cash' or sh is null then t := main_treasury(case method when 'transfer' then 'bank' when 'wallet' then 'wallet' else 'cash' end); end if;
  insert into payments (direction, customer_id, supplier_id, amount, currency, usd_rate, amount_iqd, method, shift_id, treasury_id, notes)
  values (direction, case when direction = 'in' then party end, case when direction = 'out' then party end, amount, currency,
          usd_rate, iqd, method, case when t is null then sh end, t, coalesce(notes,'')) returning id into pay;
  if t is not null then perform tentry(t, case when direction = 'in' then iqd else -iqd end, 'payment', coalesce(notes,''), pay); end if;
  rest := iqd;
  if direction = 'in' then
    for r in select id from sales where customer_id = party and status = 'posted' and payment_method = 'credit' order by sold_at loop
      exit when rest <= 0;
      left_ := sale_left(r.id);
      continue when left_ <= 0;
      take := least(rest, left_);
      insert into allocations (payment_id, sale_id, amount) values (pay, r.id, take);
      rest := rest - take;
    end loop;
  else
    for r in select id from purchases where supplier_id = party and status = 'posted' order by invoice_date, created_at loop
      exit when rest <= 0;
      left_ := purchase_left(r.id);
      continue when left_ <= 0;
      take := least(rest, left_);
      insert into allocations (payment_id, purchase_id, amount) values (pay, r.id, take);
      rest := rest - take;
    end loop;
  end if;
  return json_build_object('id', pay, 'amount_iqd', iqd, 'unallocated', rest);
end $$;
create or replace function public.cancel_payment(pay uuid) returns void language plpgsql security definer set search_path = public as $$
declare p payments;
begin
  perform need('cancel_sales');
  select * into p from payments where id = pay for update;
  if p.status <> 'posted' then raise exception 'ملغى مسبقاً'; end if;
  delete from allocations where payment_id = pay;
  update payments set status = 'cancelled' where id = pay;
  if p.treasury_id is not null then
    perform tentry(p.treasury_id, case when p.direction = 'in' then -p.amount_iqd else p.amount_iqd end, 'payment_cancel', 'إلغاء تسديد', pay);
  end if;
end $$;

-- ================================================================ purchases
create or replace function public.post_purchase(pid uuid) returns json language plpgsql security definer set search_path = public as $$
declare pu purchases; it record; rate numeric; gross numeric := 0; spread numeric; share numeric; n int; i int := 0;
  net numeric; net_iqd numeric; recv int; cost numeric; b batches; old_q int; tot numeric := 0; cons numeric := 0;
  sub numeric := 0; wh uuid := sales_wh(); num text; ids uuid[];
begin
  perform need('purchase');
  select * into pu from purchases where id = pid for update;
  if pu.status <> 'draft' then raise exception 'الفاتورة معتمدة مسبقاً'; end if;
  if pu.currency = 'USD' and coalesce(pu.usd_rate, 0) <= 0 then raise exception 'أدخل سعر الدولار'; end if;
  rate := case when pu.currency = 'USD' then pu.usd_rate else 1 end;
  select count(*), coalesce(sum(qty * unit_price), 0), array_agg(product_id) into n, gross, ids from purchase_items where purchase_id = pid;
  if n = 0 then raise exception 'الفاتورة بدون أصناف'; end if;
  if exists (select 1 from purchase_items where purchase_id = pid and (batch_no = '' or qty <= 0)) then
    raise exception 'أكمل رقم الوجبة والكمية في كل سطر'; end if;
  perform lock_products(ids);
  spread := least(pu.discount, gross);
  for it in select pi.*, u.factor from purchase_items pi join product_units u on u.id = pi.unit_id
            where pi.purchase_id = pid order by pi.created_at loop
    i := i + 1;
    share := case when i = n then spread else case when gross > 0 then round(spread * it.qty * it.unit_price / gross, 4) else 0 end end;
    spread := spread - share;
    net := it.qty * it.unit_price - share;
    net_iqd := round(net * rate, 2);
    sub := sub + round(it.qty * it.unit_price * rate, 2);
    recv := (it.qty + it.bonus) * it.factor;
    cost := case when recv > 0 then round(net_iqd / recv, 4) else 0 end;
    select * into b from batches where product_id = it.product_id and batch_no = trim(it.batch_no) and expiry = it.expiry;
    if b.id is null then
      insert into batches (product_id, batch_no, expiry, unit_cost, supplier_id, is_consignment)
      values (it.product_id, trim(it.batch_no), it.expiry, cost, pu.supplier_id, it.is_consignment) returning * into b;
    else
      old_q := greatest(batch_qty(b.id), 0);
      update batches set unit_cost = round((old_q * unit_cost + recv * cost) / nullif(old_q + recv, 0), 4),
                         supplier_id = coalesce(supplier_id, pu.supplier_id),
                         status = case when expiry > current_date then 'active' else status end
      where id = b.id returning * into b;
    end if;
    perform mv(b.id, coalesce(it.warehouse_id, wh), recv, 'purchase', cost, 'purchase', pid,
               'شراء ' || coalesce(nullif(pu.supplier_invoice_no,''), ''));
    update purchase_items set batch_id = b.id, warehouse_id = coalesce(it.warehouse_id, wh) where id = it.id;
    if it.new_price is not null and it.new_price > 0 then update product_units set price = it.new_price where id = it.unit_id; end if;
    if it.is_consignment then cons := cons + net_iqd; else tot := tot + net_iqd; end if;
  end loop;
  num := next_number('P');
  update purchases set status = 'posted', number = num, subtotal = sub, total = tot, consignment_value = cons where id = pid;
  if pu.payment_type = 'cash' and tot > 0 then
    perform record_payment('out', pu.supplier_id, tot, 'IQD', null, 'cash', 'دفع فاتورة ' || num);
  end if;
  return json_build_object('id', pid, 'number', num, 'total', tot, 'consignment', cons);
end $$;

-- items: [{item_id, qty (base units)}]
create or replace function public.purchase_return(pid uuid, items jsonb, reason text) returns json
language plpgsql security definer set search_path = public as $$
declare pu purchases; r_id uuid; it jsonb; pi purchase_items; q int; have int; tot numeric := 0; v numeric; num text; b batches;
begin
  perform need('purchase_return');
  select * into pu from purchases where id = pid for update;
  if pu.status <> 'posted' then raise exception 'الفاتورة ليست معتمدة'; end if;
  insert into returns (kind, purchase_id, reason, refund_method) values ('purchase', pid, coalesce(reason,''), 'supplier') returning id into r_id;
  for it in select * from jsonb_array_elements(items) loop
    select * into pi from purchase_items where id = (it->>'item_id')::uuid and purchase_id = pid;
    q := coalesce((it->>'qty')::int, 0);
    continue when pi.id is null or q <= 0;
    perform lock_products(array[pi.product_id]);
    have := batch_qty(pi.batch_id, pi.warehouse_id);
    if q > have then raise exception 'الكمية أكبر من الموجود في المخزن (%)', have; end if;
    select * into b from batches where id = pi.batch_id;
    v := round(b.unit_cost * q, 2);
    insert into return_items (return_id, purchase_item_id, batch_id, base_qty, value) values (r_id, pi.id, b.id, q, v);
    perform mv(b.id, pi.warehouse_id, -q, 'purchase_return', b.unit_cost, 'return', r_id, coalesce(reason,''));
    tot := tot + v;
  end loop;
  if tot = 0 then raise exception 'حدد كمية'; end if;
  num := next_number('PR');
  update returns set total = tot, number = num where id = r_id;
  return json_build_object('id', r_id, 'number', num, 'total', tot);
end $$;

-- ================================================================ stock documents
create or replace function public.post_voucher(vid uuid) returns json language plpgsql security definer set search_path = public as $$
declare v vouchers; it record; sign int; b batches; base int; have int; num text;
begin
  select * into v from vouchers where id = vid for update;
  if v.status <> 'draft' then raise exception 'الإذن معتمد مسبقاً'; end if;
  perform need(case when v.kind in ('damage','donation','gift') then 'write_off' else 'stock_ops' end);
  sign := case when v.kind in ('opening','sample_in','adjust_in') then 1 else -1 end;
  if not exists (select 1 from voucher_items where voucher_id = vid) then raise exception 'الإذن بدون أصناف'; end if;
  for it in select vi.*, u.factor, p.trade_name from voucher_items vi join product_units u on u.id = vi.unit_id
            join products p on p.id = vi.product_id where vi.voucher_id = vid loop
    perform lock_products(array[it.product_id]);
    base := it.qty * it.factor;
    if sign > 0 then
      if it.batch_id is null then
        if it.batch_no = '' or it.expiry is null then raise exception '%: أدخل رقم الوجبة وتاريخ الانتهاء', it.trade_name; end if;
        select * into b from batches where product_id = it.product_id and batch_no = trim(it.batch_no) and expiry = it.expiry;
        if b.id is null then
          insert into batches (product_id, batch_no, expiry, unit_cost) values (it.product_id, trim(it.batch_no), it.expiry,
            round(it.unit_cost / it.factor, 4)) returning * into b;
        end if;
        update voucher_items set batch_id = b.id where id = it.id;
      else select * into b from batches where id = it.batch_id; end if;
      perform mv(b.id, v.warehouse_id, base, case v.kind when 'adjust_in' then 'adjust' else v.kind end, null, 'voucher', vid,
                 coalesce(nullif(v.reason,''), v.party));
    else
      if it.batch_id is null then raise exception '%: اختر الوجبة', it.trade_name; end if;
      have := batch_qty(it.batch_id, v.warehouse_id);
      if base > have then raise exception '%: المطلوب % والموجود %', it.trade_name, base, have; end if;
      perform mv(it.batch_id, v.warehouse_id, -base, case v.kind when 'adjust_out' then 'adjust' else v.kind end, null, 'voucher', vid,
                 coalesce(nullif(v.reason,''), v.party));
    end if;
  end loop;
  num := next_number(case when v.kind = 'opening' then 'OB' else 'SV' end);
  update vouchers set status = 'posted', number = num where id = vid;
  return json_build_object('number', num);
end $$;

create or replace function public.post_transfer(tid uuid) returns json language plpgsql security definer set search_path = public as $$
declare t transfers; it record; have int; num text;
begin
  perform need('stock_ops');
  select * into t from transfers where id = tid for update;
  if t.status <> 'draft' then raise exception 'التحويل معتمد مسبقاً'; end if;
  if t.from_wh = t.to_wh then raise exception 'اختر مخزنين مختلفين'; end if;
  if not exists (select 1 from transfer_items where transfer_id = tid) then raise exception 'التحويل بدون أصناف'; end if;
  for it in select ti.*, b.product_id from transfer_items ti join batches b on b.id = ti.batch_id where ti.transfer_id = tid loop
    perform lock_products(array[it.product_id]);
    have := batch_qty(it.batch_id, t.from_wh);
    if it.base_qty > have then raise exception 'الكمية أكبر من الموجود في المخزن المصدر (%)', have; end if;
    perform mv(it.batch_id, t.from_wh, -it.base_qty, 'transfer_out', null, 'transfer', tid, '');
    perform mv(it.batch_id, t.to_wh, it.base_qty, 'transfer_in', null, 'transfer', tid, '');
  end loop;
  num := next_number('T');
  update transfers set status = 'posted', number = num where id = tid;
  return json_build_object('number', num);
end $$;

create or replace function public.start_count(wh uuid, loc uuid default null, mode text default 'fill', products_ uuid[] default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare c uuid;
begin
  perform need('stock_count');
  insert into counts (warehouse_id, location_id, scope) values (wh, loc,
    case when mode = 'suggest' then 'جرد مستمر' when loc is not null then (select name from locations where id = loc) else 'كامل المخزن' end)
  returning id into c;
  if mode <> 'empty' then
    insert into count_items (count_id, batch_id, system_qty, counted_qty)
    select c, b.id, batch_qty(b.id, wh), batch_qty(b.id, wh) from batches b join products p on p.id = b.product_id
    where batch_qty(b.id, wh) > 0 and (loc is null or p.location_id = loc) and (products_ is null or p.id = any(products_));
  end if;
  return c;
end $$;
create or replace function public.count_add_product(c uuid, prod uuid) returns int language plpgsql security definer set search_path = public as $$
declare wh uuid; n int;
begin
  perform need('stock_count');
  select warehouse_id into wh from counts where id = c and status = 'draft';
  if wh is null then raise exception 'الجرد معتمد'; end if;
  insert into count_items (count_id, batch_id, system_qty, counted_qty)
  select c, b.id, batch_qty(b.id, wh), 0 from batches b where b.product_id = prod on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
create or replace function public.post_count(c uuid) returns json language plpgsql security definer set search_path = public as $$
declare ct counts; it record; diff int; n int := 0; val numeric := 0;
begin
  perform need('stock_count');
  select * into ct from counts where id = c for update;
  if ct.status <> 'draft' then raise exception 'الجرد معتمد مسبقاً'; end if;
  for it in select ci.*, b.unit_cost, b.product_id from count_items ci join batches b on b.id = ci.batch_id where ci.count_id = c loop
    perform lock_products(array[it.product_id]);
    diff := it.counted_qty - batch_qty(it.batch_id, ct.warehouse_id);   -- against stock NOW, not at start
    if diff <> 0 then
      perform mv(it.batch_id, ct.warehouse_id, diff, 'count', null, 'count', c, 'جرد');
      n := n + 1; val := val + diff * it.unit_cost;
    end if;
  end loop;
  update counts set status = 'posted' where id = c;
  return json_build_object('differences', n, 'value', round(val, 2));
end $$;

create or replace function public.set_batch_status(b uuid, st text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform need('manage_products');
  if st not in ('active','quarantine') then raise exception 'حالة غير معروفة'; end if;
  update batches set status = st where id = b and not (st = 'active' and expiry <= current_date);
end $$;

create or replace function public.ensure_batch_label(b uuid) returns text language plpgsql security definer set search_path = public as $$
declare c text;
begin
  perform need('labels');
  select label_code into c from batches where id = b;
  if c is null then
    c := 'RB' || split_part(next_number('RB'), '-', 3);
    update batches set label_code = c where id = b;
  end if;
  return c;
end $$;
create or replace function public.ensure_product_barcode(p uuid) returns text language plpgsql security definer set search_path = public as $$
declare c text;
begin
  perform need('labels');
  select barcode into c from product_barcodes where product_id = p limit 1;
  if c is null then
    c := 'RP' || split_part(next_number('RP'), '-', 3);
    insert into product_barcodes (barcode, product_id, unit_id)
    values (c, p, (select id from product_units where product_id = p order by factor desc limit 1));
  end if;
  return c;
end $$;

-- ================================================================ stock views (respect RLS of the caller)
create or replace view public.v_batch_stock with (security_invoker = true) as
  select m.batch_id, m.warehouse_id, b.product_id, sum(m.qty)::int qty, b.batch_no, b.expiry, b.status, b.unit_cost,
         b.is_consignment, b.supplier_id, b.label_code
  from movements m join batches b on b.id = m.batch_id
  group by m.batch_id, m.warehouse_id, b.product_id, b.batch_no, b.expiry, b.status, b.unit_cost, b.is_consignment, b.supplier_id, b.label_code
  having sum(m.qty) <> 0;
create or replace view public.v_product_stock with (security_invoker = true) as
  select p.id product_id, coalesce(sum(m.qty), 0)::int qty,
         coalesce(sum(m.qty) filter (where b.status = 'active' and b.expiry > current_date), 0)::int sellable,
         (select min(v.expiry) from v_batch_stock v where v.product_id = p.id and v.qty > 0 and v.status = 'active'
            and v.expiry > current_date) nearest
  from products p left join movements m on m.product_id = p.id left join batches b on b.id = m.batch_id
  group by p.id;
