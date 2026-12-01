-- Skema awal Supabase untuk Website Masjid Sabilurrohman.
-- Jalankan di Supabase SQL Editor setelah meninjau kebijakan akses.

create type public.app_role as enum (
  'super_admin', 'admin_takmir', 'admin_dakwah', 'admin_irmasa',
  'admin_mtq', 'admin_keuangan', 'admin_galeri'
);
create type public.content_status as enum ('draft', 'published', 'archived');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  role public.app_role not null default 'admin_takmir',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  slug text not null unique,
  excerpt text,
  body text not null default '',
  cover_image text,
  category text,
  status public.content_status not null default 'draft',
  author_id uuid references public.profiles(id),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  slug text not null unique,
  description text,
  location text,
  starts_at timestamptz not null,
  ends_at timestamptz,
  cover_image text,
  status public.content_status not null default 'draft',
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.gallery_items (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  image_path text not null,
  event_date date,
  is_public boolean not null default false,
  uploaded_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create table public.donation_programs (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  target_amount numeric(14,2),
  is_active boolean not null default true,
  display_order integer not null default 0,
  created_at timestamptz not null default now()
);

-- Catatan transaksi internal. Jangan tampilkan data pribadi donatur ke publik.
create table public.finance_transactions (
  id uuid primary key default gen_random_uuid(),
  transaction_date date not null,
  direction text not null check (direction in ('income','expense')),
  category text not null,
  description text not null,
  amount numeric(14,2) not null check (amount > 0),
  donor_or_payee text,
  receipt_path text,
  is_public_summary boolean not null default false,
  recorded_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create table public.site_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);

create or replace function public.current_user_role()
returns public.app_role
language sql stable security definer
set search_path = public
as $$
  select role from public.profiles
  where id = auth.uid() and is_active = true
  limit 1;
$$;

create or replace function public.has_any_role(allowed public.app_role[])
returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce(public.current_user_role() = any(allowed), false);
$$;

alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.events enable row level security;
alter table public.gallery_items enable row level security;
alter table public.donation_programs enable row level security;
alter table public.finance_transactions enable row level security;
alter table public.site_settings enable row level security;

-- Profiles: pengguna dapat melihat profil sendiri; super admin mengelola semua profil.
create policy "profile self read" on public.profiles for select
using (id = auth.uid() or public.has_any_role(array['super_admin']::public.app_role[]));
create policy "super admin manage profiles" on public.profiles for all
using (public.has_any_role(array['super_admin']::public.app_role[]))
with check (public.has_any_role(array['super_admin']::public.app_role[]));

-- Konten publik hanya membaca yang published. Pengelolaan dibatasi per peran.
create policy "public read published posts" on public.posts for select
using (status = 'published' or public.has_any_role(array['super_admin','admin_takmir','admin_dakwah']::public.app_role[]));
create policy "authorized manage posts" on public.posts for all
using (public.has_any_role(array['super_admin','admin_takmir','admin_dakwah']::public.app_role[]))
with check (public.has_any_role(array['super_admin','admin_takmir','admin_dakwah']::public.app_role[]));

create policy "public read published events" on public.events for select
using (status = 'published' or public.has_any_role(array['super_admin','admin_takmir','admin_dakwah','admin_irmasa','admin_mtq']::public.app_role[]));
create policy "authorized manage events" on public.events for all
using (public.has_any_role(array['super_admin','admin_takmir','admin_dakwah','admin_irmasa','admin_mtq']::public.app_role[]))
with check (public.has_any_role(array['super_admin','admin_takmir','admin_dakwah','admin_irmasa','admin_mtq']::public.app_role[]));

create policy "public read public gallery" on public.gallery_items for select
using (is_public = true or public.has_any_role(array['super_admin','admin_takmir','admin_galeri']::public.app_role[]));
create policy "authorized manage gallery" on public.gallery_items for all
using (public.has_any_role(array['super_admin','admin_takmir','admin_galeri']::public.app_role[]))
with check (public.has_any_role(array['super_admin','admin_takmir','admin_galeri']::public.app_role[]));

create policy "public read active donation programs" on public.donation_programs for select
using (is_active = true or public.has_any_role(array['super_admin','admin_takmir','admin_keuangan']::public.app_role[]));
create policy "authorized manage donation programs" on public.donation_programs for all
using (public.has_any_role(array['super_admin','admin_takmir','admin_keuangan']::public.app_role[]))
with check (public.has_any_role(array['super_admin','admin_takmir','admin_keuangan']::public.app_role[]));

create policy "finance staff read transactions" on public.finance_transactions for select
using (public.has_any_role(array['super_admin','admin_keuangan']::public.app_role[]));
create policy "finance staff manage transactions" on public.finance_transactions for all
using (public.has_any_role(array['super_admin','admin_keuangan']::public.app_role[]))
with check (public.has_any_role(array['super_admin','admin_keuangan']::public.app_role[]));

create policy "public read site settings" on public.site_settings for select
using (key in ('public_contact','public_social','public_address'));
create policy "super admin manage settings" on public.site_settings for all
using (public.has_any_role(array['super_admin']::public.app_role[]))
with check (public.has_any_role(array['super_admin']::public.app_role[]));

-- Storage buckets dibuat melalui Dashboard Supabase:
-- 1) public-media (public read; upload/update hanya role berwenang)
-- 2) finance-private (private; hanya super_admin dan admin_keuangan)
-- Jangan pernah menaruh service_role key di frontend atau Netlify public variables.
