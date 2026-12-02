-- RAZ Pharmacy Management — Supabase schema
-- Tables are readable by active staff. Master data (items, guide, partners, drafts) is written directly
-- under row-level security; everything that moves stock or money goes through the functions in 002_logic.sql.

create extension if not exists pgcrypto schema extensions;

-- ---------------------------------------------------------------- people & settings
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null,
  display_name text not null default '',
  role text not null default 'cashier' check (role in ('owner','pharmacist','storekeeper','cashier')),
  extra_caps text[] not null default '{}',
  denied_caps text[] not null default '{}',
  approve_pin text,                       -- bcrypt hash: owner approval at the till
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.settings (
  id int primary key default 1 check (id = 1),
  name text not null default 'صيدلية',
  address text not null default '',
  phone text not null default '',
  margin_pct numeric(6,2) not null default 25,
  rounding_step int not null default 250,
  max_disc_cashier numeric(5,2) not null default 0,
  max_disc_pharmacist numeric(5,2) not null default 10,
  alert_days int[] not null default '{30,60,90}',
  stagnant_days int not null default 90,
  short_expiry_days int not null default 180,
  receipt_footer text not null default 'شكراً لزيارتكم — نتمنى لكم الشفاء',
  receipt_width_mm int not null default 80,
  label_width_mm int not null default 38,
  label_height_mm int not null default 25,
  sales_warehouse_id uuid,
  usd_rate numeric(12,2) not null default 1310
);
insert into public.settings (id) values (1);

-- ---------------------------------------------------------------- places
create table public.warehouses (
  id uuid primary key default gen_random_uuid(),
  name text unique not null,
  is_sales_point boolean not null default false,
  is_active boolean not null default true
);
create table public.locations (
  id uuid primary key default gen_random_uuid(),
  warehouse_id uuid not null references public.warehouses(id) on delete cascade,
  name text not null,
  unique (warehouse_id, name)
);
insert into public.warehouses (name, is_sales_point) values ('الصيدلية', true);

-- ---------------------------------------------------------------- Iraqi drug guide
create table public.drug_reference (
  id uuid primary key default gen_random_uuid(),
  generic_name text not null default '',
  strength text not null default '',
  dosage_form text not null default '',
  trade_name text not null default '',
  company text not null default '',
  country text not null default '',
  section text not null default '',
  grp text not null default '',
  pack text not null default '',
  kimadia_price numeric(14,2),
  currency text not null default '',
  national_code text not null default '',
  nml_number text not null default '',
  source text not null default 'manual',
  source_text text not null default '',
  notes text not null default '',
  needs_review boolean not null default false
);
create index drug_ref_generic on public.drug_reference (lower(generic_name));
create index drug_ref_trade on public.drug_reference (lower(trade_name));
create table public.drug_ref_barcodes (
  barcode text primary key,
  ref_id uuid not null references public.drug_reference(id) on delete cascade
);

-- ---------------------------------------------------------------- items
create table public.products (
  id uuid primary key default gen_random_uuid(),
  trade_name text not null,
  strength text not null default '',
  generic_name text not null default '',
  dosage_form text not null default '',
  category text not null default 'أدوية',
  manufacturer text not null default '',
  base_unit text not null default 'حبة',
  min_stock int not null default 0,
  reorder_qty int not null default 0,
  location_id uuid references public.locations(id) on delete set null,
  rx boolean not null default false,
  is_active boolean not null default true,
  notes text not null default '',
  reference_id uuid references public.drug_reference(id) on delete set null,
  created_at timestamptz not null default now()
);
create index products_name on public.products (lower(trade_name));
create index products_generic on public.products (lower(generic_name));

create table public.product_units (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  name text not null,
  factor int not null check (factor >= 1),
  price numeric(14,2) not null default 0,
  is_default boolean not null default false,
  unique (product_id, name)
);
create table public.product_barcodes (
  barcode text primary key,
  product_id uuid not null references public.products(id) on delete cascade,
  unit_id uuid references public.product_units(id) on delete set null
);

-- ---------------------------------------------------------------- partners
create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text unique not null,
  phone text not null default '',
  address text not null default '',
  terms_days int not null default 30,
  opening_balance numeric(14,2) not null default 0,
  is_active boolean not null default true,
  notes text not null default ''
);
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text not null default '',
  credit_limit numeric(14,2),            -- null = no limit, 0 = cash only
  terms_days int not null default 30,
  opening_balance numeric(14,2) not null default 0,
  is_active boolean not null default true,
  notes text not null default ''
);

-- ---------------------------------------------------------------- stock ledger
create table public.batches (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete restrict,
  batch_no text not null,
  expiry date not null,
  unit_cost numeric(14,4) not null default 0,      -- per base unit, after bonus and discount
  supplier_id uuid references public.suppliers(id),
  is_consignment boolean not null default false,
  status text not null default 'active' check (status in ('active','quarantine','expired')),
  label_code text unique,
  received_at timestamptz not null default now(),
  unique (product_id, batch_no, expiry)
);
create table public.movements (
  id bigserial primary key,
  at timestamptz not null default now(),
  batch_id uuid not null references public.batches(id),
  product_id uuid not null references public.products(id),
  warehouse_id uuid not null references public.warehouses(id),
  qty int not null check (qty <> 0),                -- base units, + in / − out
  kind text not null,
  unit_cost numeric(14,4) not null default 0,
  ref_type text not null default '',
  ref_id uuid,
  note text not null default '',
  user_id uuid default auth.uid()
);
create index movements_batch on public.movements (batch_id, warehouse_id);
create index movements_product on public.movements (product_id, at);

create table public.doc_seq (prefix text, year int, last int not null default 0, primary key (prefix, year));

-- ---------------------------------------------------------------- purchases
create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  number text unique,
  supplier_id uuid not null references public.suppliers(id),
  supplier_invoice_no text not null default '',
  invoice_date date not null default current_date,
  currency text not null default 'IQD' check (currency in ('IQD','USD')),
  usd_rate numeric(12,2),
  discount numeric(14,2) not null default 0,
  payment_type text not null default 'credit' check (payment_type in ('cash','credit')),
  status text not null default 'draft' check (status in ('draft','posted','cancelled')),
  subtotal numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  consignment_value numeric(14,2) not null default 0,
  notes text not null default '',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create table public.purchase_items (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases(id) on delete cascade,
  product_id uuid not null references public.products(id),
  unit_id uuid not null references public.product_units(id),
  qty int not null default 1 check (qty >= 0),
  bonus int not null default 0 check (bonus >= 0),
  unit_price numeric(14,4) not null default 0,
  batch_no text not null default '',
  expiry date not null default (current_date + 730),
  warehouse_id uuid references public.warehouses(id),
  is_consignment boolean not null default false,
  new_price numeric(14,2),                          -- set = apply as the unit's new sale price
  batch_id uuid references public.batches(id),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- money
create table public.treasuries (
  id uuid primary key default gen_random_uuid(),
  name text unique not null,
  kind text not null default 'cash' check (kind in ('cash','bank','wallet')),
  opening_balance numeric(14,2) not null default 0,
  is_active boolean not null default true
);
insert into public.treasuries (name, kind) values ('الصندوق الرئيسي','cash'),('المحفظة الإلكترونية','wallet'),('البنك','bank');
create table public.treasury_entries (
  id bigserial primary key,
  treasury_id uuid not null references public.treasuries(id),
  at timestamptz not null default now(),
  amount numeric(14,2) not null,
  kind text not null,
  note text not null default '',
  ref_id uuid,
  user_id uuid default auth.uid()
);

create table public.shifts (
  id uuid primary key default gen_random_uuid(),
  cashier_id uuid not null references public.profiles(id),
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  opening_cash numeric(14,2) not null default 0,
  expected numeric(14,2),
  counted numeric(14,2),
  difference numeric(14,2),
  status text not null default 'open' check (status in ('open','closed')),
  notes text not null default ''
);
create unique index one_open_shift on public.shifts (cashier_id) where status = 'open';

-- ---------------------------------------------------------------- sales
create table public.sales (
  id uuid primary key default gen_random_uuid(),
  number text unique,
  sold_at timestamptz not null default now(),
  cashier_id uuid not null references public.profiles(id),
  shift_id uuid references public.shifts(id),
  customer_id uuid references public.customers(id),
  warehouse_id uuid not null references public.warehouses(id),
  payment_method text not null check (payment_method in ('cash','credit','wallet')),
  status text not null default 'posted' check (status in ('posted','cancelled')),
  subtotal numeric(14,2) not null,
  discount numeric(14,2) not null default 0,
  rounding numeric(14,2) not null default 0,
  total numeric(14,2) not null,
  paid numeric(14,2),
  due_date date,
  approved_by uuid references public.profiles(id),
  cancel_reason text not null default ''
);
create index sales_date on public.sales (sold_at);
create table public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete cascade,
  product_id uuid not null references public.products(id),
  unit_id uuid not null references public.product_units(id),
  qty int not null,
  unit_price numeric(14,2) not null,
  base_qty int not null,
  net_value numeric(14,2) not null,                 -- after the share of the invoice discount
  cost_total numeric(14,2) not null
);

create table public.returns (
  id uuid primary key default gen_random_uuid(),
  number text unique,
  kind text not null check (kind in ('sale','purchase')),
  sale_id uuid references public.sales(id),
  purchase_id uuid references public.purchases(id),
  returned_at timestamptz not null default now(),
  reason text not null default '',
  refund_method text not null default 'cash' check (refund_method in ('cash','balance','supplier')),
  total numeric(14,2) not null default 0,
  shift_id uuid references public.shifts(id),
  user_id uuid default auth.uid()
);
create table public.return_items (
  id uuid primary key default gen_random_uuid(),
  return_id uuid not null references public.returns(id) on delete cascade,
  sale_item_id uuid references public.sale_items(id),
  purchase_item_id uuid references public.purchase_items(id),
  batch_id uuid not null references public.batches(id),
  base_qty int not null,
  restock boolean not null default true,
  value numeric(14,2) not null
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  direction text not null check (direction in ('in','out')),
  customer_id uuid references public.customers(id),
  supplier_id uuid references public.suppliers(id),
  paid_at timestamptz not null default now(),
  amount numeric(14,2) not null check (amount > 0),
  currency text not null default 'IQD',
  usd_rate numeric(12,2),
  amount_iqd numeric(14,2) not null,
  method text not null default 'cash' check (method in ('cash','transfer','wallet')),
  shift_id uuid references public.shifts(id),
  treasury_id uuid references public.treasuries(id),
  status text not null default 'posted' check (status in ('posted','cancelled')),
  notes text not null default '',
  user_id uuid default auth.uid()
);
create table public.allocations (
  id bigserial primary key,
  payment_id uuid not null references public.payments(id) on delete cascade,
  sale_id uuid references public.sales(id),
  purchase_id uuid references public.purchases(id),
  amount numeric(14,2) not null
);

create table public.expense_types (id uuid primary key default gen_random_uuid(), name text unique not null);
create table public.income_types (id uuid primary key default gen_random_uuid(), name text unique not null);
insert into public.expense_types (name) values ('إيجار'),('كهرباء ومولدة'),('رواتب'),('إنترنت واتصالات'),('نقل'),('صيانة'),('أخرى');
insert into public.income_types (name) values ('قياس ضغط وسكر'),('زرق إبر'),('أخرى');
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  type_id uuid not null references public.expense_types(id),
  spent_at timestamptz not null default now(),
  amount_iqd numeric(14,2) not null check (amount_iqd > 0),
  paid_to text not null default '',
  from_drawer boolean not null default true,
  shift_id uuid references public.shifts(id),
  treasury_id uuid references public.treasuries(id),
  status text not null default 'posted' check (status in ('posted','cancelled')),
  notes text not null default '',
  user_id uuid default auth.uid()
);
create table public.incomes (
  id uuid primary key default gen_random_uuid(),
  type_id uuid not null references public.income_types(id),
  received_at timestamptz not null default now(),
  amount numeric(14,2) not null check (amount > 0),
  shift_id uuid references public.shifts(id),
  treasury_id uuid references public.treasuries(id),
  notes text not null default '',
  user_id uuid default auth.uid()
);
create table public.partners (id uuid primary key default gen_random_uuid(), name text unique not null, share_pct numeric(5,2) not null);

-- ---------------------------------------------------------------- stock documents
create table public.transfers (
  id uuid primary key default gen_random_uuid(),
  number text unique,
  from_wh uuid not null references public.warehouses(id),
  to_wh uuid not null references public.warehouses(id),
  status text not null default 'draft' check (status in ('draft','posted')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create table public.transfer_items (
  id uuid primary key default gen_random_uuid(),
  transfer_id uuid not null references public.transfers(id) on delete cascade,
  batch_id uuid not null references public.batches(id),
  base_qty int not null check (base_qty > 0)
);
create table public.vouchers (
  id uuid primary key default gen_random_uuid(),
  number text unique,
  kind text not null check (kind in ('opening','damage','donation','gift','sample_in','adjust_in','adjust_out')),
  warehouse_id uuid not null references public.warehouses(id),
  party text not null default '',
  reason text not null default '',
  status text not null default 'draft' check (status in ('draft','posted')),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create table public.voucher_items (
  id uuid primary key default gen_random_uuid(),
  voucher_id uuid not null references public.vouchers(id) on delete cascade,
  product_id uuid not null references public.products(id),
  unit_id uuid not null references public.product_units(id),
  qty int not null check (qty > 0),
  batch_id uuid references public.batches(id),      -- outgoing
  batch_no text not null default '',                 -- incoming
  expiry date,
  unit_cost numeric(14,4) not null default 0         -- incoming: cost of the chosen unit
);
create table public.counts (
  id uuid primary key default gen_random_uuid(),
  warehouse_id uuid not null references public.warehouses(id),
  location_id uuid references public.locations(id),
  scope text not null default '',
  status text not null default 'draft' check (status in ('draft','posted')),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create table public.count_items (
  id uuid primary key default gen_random_uuid(),
  count_id uuid not null references public.counts(id) on delete cascade,
  batch_id uuid not null references public.batches(id),
  system_qty int not null default 0,
  counted_qty int not null default 0,
  unique (count_id, batch_id)
);

create table public.audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  user_id uuid default auth.uid(),
  tbl text not null,
  action text not null,
  row_id text,
  data jsonb
);

-- ---------------------------------------------------------------- ledger rows are never edited
create or replace function public.forbid_change() returns trigger language plpgsql as $$
begin raise exception 'سجل لا يُعدَّل ولا يُحذف (%)', tg_table_name; end $$;
create trigger movements_append_only before update or delete on public.movements for each row execute function public.forbid_change();
create trigger treasury_append_only before update or delete on public.treasury_entries for each row execute function public.forbid_change();
create trigger audit_append_only before update or delete on public.audit_log for each row execute function public.forbid_change();

create or replace function public.audit() returns trigger language plpgsql security definer set search_path = public as $$
declare j jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  j := j - 'approve_pin';
  insert into audit_log (tbl, action, row_id, data)
  values (tg_table_name, lower(tg_op), coalesce(j->>'id', j->>'barcode', ''), j);
  return null;
end $$;
do $$ declare t text; begin
  foreach t in array array['products','product_units','product_barcodes','drug_reference','suppliers','customers',
    'settings','profiles','warehouses','locations','batches','partners','treasuries'] loop
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.audit()', t, t);
  end loop;
end $$;
