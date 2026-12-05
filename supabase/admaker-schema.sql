-- =====================================================================
-- Ad Maker ("Make my ad") — Supabase cloud store for "My ads"
-- ---------------------------------------------------------------------
-- Run this ONCE in the Supabase Dashboard → SQL Editor, on the SAME
-- project the Accounting & Payroll app uses. It creates ONLY Ad Maker
-- objects; every payroll table is untouched.
--
--   * table admaker_ads        — one row per saved ad (design JSON +
--                                 Storage path of its image, never a
--                                 data URL in the database)
--   * table admaker_sync_codes — short-lived codes that let a second
--                                 browser adopt the first browser's
--                                 device id (cross-device sync without
--                                 sign-in)
--   * Storage bucket admaker-images (PRIVATE) + storage policies
--
-- Identity: two tracks, both enforced by RLS.
--   * Signed in (Supabase Auth — email magic link, or Google if the
--     provider is enabled on this project): rows carry user_id =
--     auth.uid(). Those rows are account-only — only that user can
--     read/write them, on ANY device. Signing in adopts this browser's
--     unsigned rows: user_id is set and device_id cleared, so they
--     become account-only too.
--   * Not signed in: each browser keeps its random device id (stored
--     in its own localStorage + IndexedDB), sent as the `x-device-id`
--     header. Rows with user_id NULL and a matching device_id are
--     that browser's. Sync codes link two unsigned browsers by
--     adopting a device id.
-- The device id is a random unguessable UUID, but it is not real
-- auth — it only scopes unsigned browsers. Never put the service_role
-- key in the app — the publishable key + RLS is the whole access
-- model.
--
-- Env vars the Vercel deploy needs (already set on the ad-maker project):
--   NEXT_PUBLIC_SUPABASE_URL
--   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- saved ads ----------
create table if not exists public.admaker_ads (
  id uuid primary key default gen_random_uuid(),
  -- Nullable on purpose: signing in adopts a device row by setting
  -- user_id and clearing device_id (see the "adopt" policy below),
  -- so adopted rows carry no device id at all.
  device_id text,
  design jsonb not null,
  image_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists admaker_ads_device_idx
  on public.admaker_ads (device_id, created_at desc);

-- Account ownership (Supabase Auth). Unsigned rows keep user_id NULL
-- and are scoped by device_id; signing in adopts them (see the
-- "adopt" update policy below).
alter table public.admaker_ads
  add column if not exists user_id uuid references auth.users (id) on delete cascade;
-- Adoption clears device_id, so it must be nullable even if the table
-- was created by an earlier run of this file (when it was NOT NULL).
alter table public.admaker_ads alter column device_id drop not null;
create index if not exists admaker_ads_user_idx
  on public.admaker_ads (user_id, created_at desc);

-- ---------- sync codes (cross-device, no sign-in) ----------
-- A browser creates a code for its own device id; a second browser
-- redeems it once, adopts that device id, and from then on sees the
-- same ads. Codes are 8 chars from a 32-char alphabet (~1 trillion
-- combinations), single-use, and expire after 10 minutes.
create table if not exists public.admaker_sync_codes (
  code text primary key,
  device_id text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);
create index if not exists admaker_sync_codes_device_idx
  on public.admaker_sync_codes (device_id, created_at desc);

-- =====================================================================
-- Row-level security: a browser only ever sees its own rows, and an
-- account only ever sees its own rows.
-- PostgREST and the Storage API both expose the request headers as
-- JSON in `request.headers`, so the device policies compare the device
-- id the app sent (header `x-device-id`) with the row's device_id.
-- The account policies compare auth.uid() — the signed-in user's id
-- from their session token — with the row's user_id.
-- Two tracks, one table:
--   * account rows (user_id set): only that user, any device.
--   * device rows (user_id NULL): only the browser that sent the
--     matching device id. Signing in adopts them: the "adopt" update
--     policy below lets a signed-in browser stamp its user_id onto
--     its own device rows and clear device_id, making them
--     account-only. After adoption the device policies no longer
--     match those rows.
-- =====================================================================
alter table public.admaker_ads enable row level security;
alter table public.admaker_sync_codes enable row level security;

drop policy if exists "admaker_ads account select" on public.admaker_ads;
create policy "admaker_ads account select" on public.admaker_ads
  for select using (auth.uid() = user_id);
drop policy if exists "admaker_ads device select" on public.admaker_ads;
create policy "admaker_ads device select" on public.admaker_ads
  for select using (
    user_id is null
    and device_id = (current_setting('request.headers', true)::jsonb ->> 'x-device-id')
  );
drop policy if exists "admaker_ads account insert" on public.admaker_ads;
create policy "admaker_ads account insert" on public.admaker_ads
  for insert with check (user_id = auth.uid());
drop policy if exists "admaker_ads device insert" on public.admaker_ads;
create policy "admaker_ads device insert" on public.admaker_ads
  for insert with check (
    user_id is null
    and device_id = (current_setting('request.headers', true)::jsonb ->> 'x-device-id')
  );
drop policy if exists "admaker_ads account update" on public.admaker_ads;
create policy "admaker_ads account update" on public.admaker_ads
  for update
  using (auth.uid() = user_id)
  with check (user_id = auth.uid());
drop policy if exists "admaker_ads device update" on public.admaker_ads;
create policy "admaker_ads device update" on public.admaker_ads
  for update
  using (
    user_id is null
    and device_id = (current_setting('request.headers', true)::jsonb ->> 'x-device-id')
  )
  with check (
    user_id is null
    and device_id = (current_setting('request.headers', true)::jsonb ->> 'x-device-id')
  );
drop policy if exists "admaker_ads adopt device rows" on public.admaker_ads;
create policy "admaker_ads adopt device rows" on public.admaker_ads
  for update
  using (
    user_id is null
    and device_id = (current_setting('request.headers', true)::jsonb ->> 'x-device-id')
  )
  with check (user_id = auth.uid() and device_id is null);
drop policy if exists "admaker_ads account delete" on public.admaker_ads;
create policy "admaker_ads account delete" on public.admaker_ads
  for delete using (auth.uid() = user_id);
drop policy if exists "admaker_ads device delete" on public.admaker_ads;
create policy "admaker_ads device delete" on public.admaker_ads
  for delete using (
    user_id is null
    and device_id = (current_setting('request.headers', true)::jsonb ->> 'x-device-id')
  );

-- Sync codes: anyone may READ a code (that is how redemption works —
-- the code itself is the secret, 8 chars, 10-minute life, single use).
-- Only the owning browser may CREATE one; only an unused, unexpired
-- code may be marked used.
drop policy if exists "admaker_sync_codes read by code" on public.admaker_sync_codes;
create policy "admaker_sync_codes read by code" on public.admaker_sync_codes
  for select using (true);
drop policy if exists "admaker_sync_codes own insert" on public.admaker_sync_codes;
create policy "admaker_sync_codes own insert" on public.admaker_sync_codes
  for insert with check (
    device_id = (current_setting('request.headers', true)::jsonb ->> 'x-device-id')
  );
drop policy if exists "admaker_sync_codes mark used" on public.admaker_sync_codes;
create policy "admaker_sync_codes mark used" on public.admaker_sync_codes
  for update
  using (used_at is null and expires_at > now())
  with check (used_at is not null);

-- =====================================================================
-- Grants: RLS policies alone do NOT grant access (Postgres 42501).
-- =====================================================================
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete
  on public.admaker_ads, public.admaker_sync_codes
  to anon, authenticated;

-- =====================================================================
-- Storage: `admaker-images` bucket (PRIVATE).
-- Files live at <owner>/<ad-uuid>.jpg, where <owner> is the signed-in
-- user's id for account ads or the device id for unsigned ads. The
-- policies below allow the browser that sent that device id OR the
-- signed-in user whose id matches the first path segment. The app
-- reads images back through time-limited signed URLs (1 hour).
-- If the storage policies ever reject a valid request, the fallback is
-- to make this bucket public (paths are unguessable UUIDs) — do not
-- widen the table policies instead.
-- =====================================================================
insert into storage.buckets (id, name, public)
values ('admaker-images', 'admaker-images', false)
on conflict (id) do nothing;

drop policy if exists "admaker-images owner read" on storage.objects;
create policy "admaker-images owner read" on storage.objects
  for select using (
    bucket_id = 'admaker-images'
    and (
      (string_to_array(name, '/'))[1] =
        (current_setting('request.headers', true)::jsonb ->> 'x-device-id')
      or (string_to_array(name, '/'))[1] = auth.uid()::text
    )
  );

drop policy if exists "admaker-images owner write" on storage.objects;
create policy "admaker-images owner write" on storage.objects
  for insert with check (
    bucket_id = 'admaker-images'
    and (
      (string_to_array(name, '/'))[1] =
        (current_setting('request.headers', true)::jsonb ->> 'x-device-id')
      or (string_to_array(name, '/'))[1] = auth.uid()::text
    )
  );

drop policy if exists "admaker-images owner update" on storage.objects;
create policy "admaker-images owner update" on storage.objects
  for update using (
    bucket_id = 'admaker-images'
    and (
      (string_to_array(name, '/'))[1] =
        (current_setting('request.headers', true)::jsonb ->> 'x-device-id')
      or (string_to_array(name, '/'))[1] = auth.uid()::text
    )
  );

drop policy if exists "admaker-images owner delete" on storage.objects;
create policy "admaker-images owner delete" on storage.objects
  for delete using (
    bucket_id = 'admaker-images'
    and (
      (string_to_array(name, '/'))[1] =
        (current_setting('request.headers', true)::jsonb ->> 'x-device-id')
      or (string_to_array(name, '/'))[1] = auth.uid()::text
    )
  );
