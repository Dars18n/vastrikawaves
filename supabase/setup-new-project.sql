-- Vastrika Weaves: COMPLETE setup for a NEW Supabase project (= migrations 001 + 002 + 003, without demo rows).
-- Supabase dashboard -> SQL Editor -> New query -> paste ALL of this -> Run. Safe to run again.

-- ===================== 001: orders, coupons, catalog =====================
-- Vastrika Weaves: Razorpay orders + server-side price source.
-- Run once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.

create table if not exists public.catalog (
  id        text primary key,            -- same ids as assets/js/data/products.js
  price     integer not null check (price > 0),   -- MRP in rupees
  discount  integer not null default 0 check (discount between 0 and 90),  -- percent
  active    boolean not null default true,
  stock     integer                      -- null = untracked
);

create table if not exists public.coupons (
  code   text primary key,               -- stored UPPERCASE
  type   text not null check (type in ('percent','flat')),
  value  integer not null check (value > 0),
  min    integer not null default 0,     -- minimum subtotal in rupees
  active boolean not null default true
);

create table if not exists public.orders (
  id                   text primary key,           -- e.g. VW48213907
  razorpay_order_id    text unique,
  razorpay_payment_id  text,
  status               text not null default 'created' check (status in ('created','paid','failed')),
  subtotal             integer not null,
  discount             integer not null default 0,
  coupon_code          text,
  amount               integer not null,           -- rupees actually charged
  customer             jsonb not null,
  items                jsonb not null,
  created_at           timestamptz not null default now(),
  paid_at              timestamptz
);

-- Only the Edge Functions (service role) touch these tables. No public policies on purpose.
alter table public.catalog enable row level security;
alter table public.coupons enable row level security;
alter table public.orders  enable row level security;

-- (mark_order_paid is defined in the 002 part below)


-- ===================== 002: payment safety =====================
-- Payment safety (fixes double / lost / oversold payments). Run AFTER 001_razorpay_orders.sql.

-- 1) Order fingerprint (same cart + same customer + same price = same fingerprint) so retries reuse one Razorpay order.
alter table public.orders add column if not exists fingerprint text;
create index if not exists orders_fingerprint_idx on public.orders (fingerprint, created_at desc);
alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check check (status in ('created','paid','failed','refunded'));

-- 2) Anything that needs a human (failed refund, amount mismatch, duplicate payment found) is logged here.
create table if not exists public.payment_issues (
  id         bigint generated always as identity primary key,
  order_id   text,
  payment_id text,
  kind       text not null,
  detail     text,
  created_at timestamptz not null default now()
);
alter table public.payment_issues enable row level security;

-- 3) Atomic stock hold: an unpaid order created in the last 20 minutes reserves its quantities.
--    Locks the catalog rows so two simultaneous buyers cannot both take the last piece.
create or replace function public.reserve_order(p_order jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare it jsonb; cur int; held int;
begin
  for it in select value from jsonb_array_elements(p_order->'items') loop
    select stock into cur from public.catalog where id = it->>'id' for update;
    if cur is not null then
      select coalesce(sum((i->>'qty')::int), 0) into held
        from public.orders o, jsonb_array_elements(o.items) as i
       where o.status = 'created' and o.created_at > now() - interval '20 minutes' and i->>'id' = it->>'id';
      if cur - held < (it->>'qty')::int then return 'out_of_stock'; end if;
    end if;
  end loop;
  insert into public.orders (id, status, subtotal, discount, coupon_code, amount, customer, items, fingerprint)
  values (p_order->>'id', 'created', (p_order->>'subtotal')::int, (p_order->>'discount')::int,
          nullif(p_order->>'coupon_code', ''), (p_order->>'amount')::int, p_order->'customer', p_order->'items', p_order->>'fingerprint');
  return 'ok';
exception when unique_violation then return 'id_taken';
end $$;
revoke all on function public.reserve_order(jsonb) from public, anon, authenticated;

-- 4) mark_order_paid now returns a status and refuses to sell stock that is gone:
--    'paid' | 'already' | 'refunded' | 'oos' (paid for something that sold out -> caller refunds) | 'missing'
drop function if exists public.mark_order_paid(text, text);
create or replace function public.mark_order_paid(p_order_id text, p_payment_id text)
returns text language plpgsql security definer set search_path = public as $$
declare o public.orders; it jsonb; cur int;
begin
  select * into o from public.orders where id = p_order_id for update;
  if not found then return 'missing'; end if;
  if o.status = 'paid' then return 'already'; end if;
  if o.status = 'refunded' then return 'refunded'; end if;

  for it in select value from jsonb_array_elements(o.items) loop
    select stock into cur from public.catalog where id = it->>'id' for update;
    if cur is not null and cur < (it->>'qty')::int then
      update public.orders set razorpay_payment_id = p_payment_id where id = p_order_id;
      return 'oos';
    end if;
  end loop;

  for it in select value from jsonb_array_elements(o.items) loop
    update public.catalog set stock = stock - (it->>'qty')::int where id = it->>'id' and stock is not null;
  end loop;
  update public.orders set status = 'paid', razorpay_payment_id = p_payment_id, paid_at = now() where id = p_order_id;
  return 'paid';
end $$;
revoke all on function public.mark_order_paid(text, text) from public, anon, authenticated;

-- ===================== 003: full saree catalogue + photos bucket =====================
-- Vastrika Weaves: store every saree (clothes catalogue) in the database.
-- Run in the Supabase dashboard: SQL Editor -> New query -> paste this whole file -> Run.
-- Safe to run more than once. Works whether or not 001/002 were run before.
--
-- The existing `catalog` table (used by the Razorpay functions for prices and stock) becomes the full
-- product table, so price, stock and the product details live in ONE place and payments keep working.

create table if not exists public.catalog (
  id        text primary key,
  price     integer check (price > 0),
  discount  integer not null default 0 check (discount between 0 and 90),
  active    boolean not null default true,
  stock     integer
);

-- Sarees without a selling price are shown as "Price on request", so price may be empty.
alter table public.catalog alter column price drop not null;

alter table public.catalog
  add column if not exists sku             text,
  add column if not exists name            text,
  add column if not exists subtitle        text,
  add column if not exists description     text,
  add column if not exists weave           text,                       -- e.g. Paithani, Kanjivaram
  add column if not exists fabric          text,                       -- as written, e.g. "Premium Soft Silk"
  add column if not exists fabric_master   text,                       -- filter group: Cotton, Silk, Chanderi ...
  add column if not exists fabric_sub      text,                       -- filter item: Soft Silk, Linen Cotton ...
  add column if not exists colour          text,                       -- filter colour: Red, Navy Blue ...
  add column if not exists colour_label    text,                       -- shown to shoppers
  add column if not exists occasion        text,                       -- main collection, e.g. Wedding
  add column if not exists occasions       text[] not null default '{}', -- every collection it appears in
  add column if not exists wear            text[] not null default '{}', -- "Wedding Wear|Paithani" style pairs
  add column if not exists state           text,                       -- Shop by State
  add column if not exists craft           text,
  add column if not exists badge           text,                       -- e.g. New, Bestseller
  add column if not exists features        text[] not null default '{}',
  add column if not exists image           text,                       -- main photo URL (or assets/img/... path)
  add column if not exists images          text[] not null default '{}', -- all photos, first = main
  add column if not exists length          text,
  add column if not exists care            text,
  add column if not exists made_by         text,
  add column if not exists contrast_border boolean,
  add column if not exists photo           boolean not null default false,
  add column if not exists gallery         integer not null default 0,
  add column if not exists sold_out        boolean not null default false,
  add column if not exists sort_order      integer not null default 1000, -- lower shows first
  add column if not exists from_sheet      boolean not null default false, -- true = managed by tools/sync-products.mjs
  add column if not exists created_at      timestamptz not null default now(),
  add column if not exists updated_at      timestamptz not null default now();

create unique index if not exists catalog_sku_key on public.catalog (sku) where sku is not null;
create index if not exists catalog_listing_idx on public.catalog (active, sort_order);

-- Keep updated_at current on every edit (Table Editor included).
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists catalog_touch on public.catalog;
create trigger catalog_touch before update on public.catalog
  for each row execute function public.touch_updated_at();

-- Old demo rows from 001 (vw-01 ... vw-08) have no details: hide them instead of deleting.
update public.catalog set active = false where id ~ '^vw-0[1-8]$' and name is null;

-- Security: anyone may READ sarees that are switched on; nobody can write from the website.
-- Writes happen only in the dashboard or with the service-role key (sync / upload scripts, Edge Functions).
alter table public.catalog enable row level security;
drop policy if exists "Public can read active sarees" on public.catalog;
create policy "Public can read active sarees" on public.catalog
  for select to anon, authenticated
  using (active and name is not null);
grant select on public.catalog to anon, authenticated;
revoke insert, update, delete on public.catalog from anon, authenticated;

-- Photos: bucket "sarees" (public read). Created here if it does not exist yet.
insert into storage.buckets (id, name, public)
values ('sarees', 'sarees', true)
on conflict (id) do update set public = true;
