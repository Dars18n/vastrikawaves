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
