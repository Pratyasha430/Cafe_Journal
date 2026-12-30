-- Cafe Journal schema for Supabase (with Clerk authentication via third-party JWT)
-- Run this script in your Supabase Dashboard -> SQL Editor.
-- Note: Clerk user IDs (sub claim) are TEXT strings (e.g. "user_2abc..."), not UUIDs.

create table if not exists public.cafes (
  place_id text primary key,
  owner_id text not null,
  display_name text not null,
  cover_photo_url text not null default '',
  cover_photo_id text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.cafe_photos (
  photo_id text primary key,
  place_id text not null references public.cafes(place_id) on delete cascade,
  owner_id text not null,
  uploader_id text not null,
  category text not null check (category in ('cover', 'interior', 'exterior', 'food', 'menu')),
  url text not null,
  storage_path text not null default '',
  caption text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_cafe_photos_place_id on public.cafe_photos(place_id);

create table if not exists public.cafe_menu_items (
  item_id text primary key,
  place_id text not null references public.cafes(place_id) on delete cascade,
  owner_id text not null,
  uploader_id text not null,
  category text not null,
  name text not null,
  price text not null,
  description text not null default '',
  photo_url text not null default '',
  storage_path text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_cafe_menu_items_place_id on public.cafe_menu_items(place_id);

create table if not exists public.user_food_profiles (
  user_id text primary key,
  cravings jsonb not null default '[]'::jsonb,
  dietary_tags jsonb not null default '[]'::jsonb,
  active_craving text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_favourites (
  user_id text not null,
  place_id text not null,
  note text not null default '',
  tags jsonb not null default '[]'::jsonb,
  ambience_tags jsonb not null default '[]'::jsonb,
  noise text not null default '' check (noise in ('', 'quiet', 'moderate', 'lively')),
  visited boolean not null default false,
  ordered_dish text not null default '',
  cup_rating integer check (cup_rating is null or (cup_rating between 1 and 5)),
  visit_date text not null default '',
  visit_status text not null default '' check (visit_status in ('', 'want_to_go', 'visited')),
  personal_rating integer check (personal_rating is null or (personal_rating between 1 and 5)),
  visited_date text not null default '',
  visit_memory text not null default '',
  collections jsonb not null default '[]'::jsonb,
  must_try_items jsonb not null default '[]'::jsonb,
  top_rank integer check (top_rank is null or top_rank in (1, 2, 3)),
  saved_on text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, place_id)
);
create index if not exists idx_user_favourites_user_id on public.user_favourites(user_id);

create table if not exists public.dish_price_logs (
  log_id text primary key,
  place_id text not null,
  user_id text not null,
  dish_name text not null,
  platform text not null check (platform in ('dine_in', 'swiggy', 'zomato')),
  price_inr integer not null check (price_inr between 10 and 50000),
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_dish_price_logs_place_id on public.dish_price_logs(place_id);

create table if not exists public.menu_cache (
  place_id text primary key,
  created_by_uid text not null,
  updated_by_uid text not null,
  found boolean not null default false,
  currency text not null default '',
  summary text not null default '',
  items jsonb not null default '[]'::jsonb,
  sources jsonb not null default '[]'::jsonb,
  menu_board_photos jsonb not null default '[]'::jsonb,
  food_photos jsonb not null default '[]'::jsonb,
  expires_at_ms bigint not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Enable Row Level Security (RLS) on all tables
alter table public.cafes enable row level security;
alter table public.cafe_photos enable row level security;
alter table public.cafe_menu_items enable row level security;
alter table public.user_food_profiles enable row level security;
alter table public.user_favourites enable row level security;
alter table public.dish_price_logs enable row level security;
alter table public.menu_cache enable row level security;

-- Helper: returns Clerk user ID from JWT `sub` claim
create or replace function public.requesting_user_id()
returns text language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '');
$$;

-- cafes: public read, owner write
drop policy if exists "cafes_select_public" on public.cafes;
create policy "cafes_select_public" on public.cafes for select using (true);
drop policy if exists "cafes_insert_owner" on public.cafes;
create policy "cafes_insert_owner" on public.cafes for insert
  with check (public.requesting_user_id() is not null and owner_id = public.requesting_user_id());
drop policy if exists "cafes_update_owner" on public.cafes;
create policy "cafes_update_owner" on public.cafes for update
  using (owner_id = public.requesting_user_id())
  with check (owner_id = public.requesting_user_id());

-- cafe_photos: public read, owner write
drop policy if exists "cafe_photos_select_public" on public.cafe_photos;
create policy "cafe_photos_select_public" on public.cafe_photos for select using (true);
drop policy if exists "cafe_photos_insert_owner" on public.cafe_photos;
create policy "cafe_photos_insert_owner" on public.cafe_photos for insert
  with check (public.requesting_user_id() is not null and owner_id = public.requesting_user_id());
drop policy if exists "cafe_photos_update_owner" on public.cafe_photos;
create policy "cafe_photos_update_owner" on public.cafe_photos for update
  using (owner_id = public.requesting_user_id())
  with check (owner_id = public.requesting_user_id());
drop policy if exists "cafe_photos_delete_owner" on public.cafe_photos;
create policy "cafe_photos_delete_owner" on public.cafe_photos for delete
  using (owner_id = public.requesting_user_id());

-- cafe_menu_items: public read, owner write
drop policy if exists "cafe_menu_items_select_public" on public.cafe_menu_items;
create policy "cafe_menu_items_select_public" on public.cafe_menu_items for select using (true);
drop policy if exists "cafe_menu_items_insert_owner" on public.cafe_menu_items;
create policy "cafe_menu_items_insert_owner" on public.cafe_menu_items for insert
  with check (public.requesting_user_id() is not null and owner_id = public.requesting_user_id());
drop policy if exists "cafe_menu_items_update_owner" on public.cafe_menu_items;
create policy "cafe_menu_items_update_owner" on public.cafe_menu_items for update
  using (owner_id = public.requesting_user_id())
  with check (owner_id = public.requesting_user_id());
drop policy if exists "cafe_menu_items_delete_owner" on public.cafe_menu_items;
create policy "cafe_menu_items_delete_owner" on public.cafe_menu_items for delete
  using (owner_id = public.requesting_user_id());

-- user_food_profiles: private to owner
drop policy if exists "user_food_profiles_all_owner" on public.user_food_profiles;
create policy "user_food_profiles_all_owner" on public.user_food_profiles for all
  using (user_id = public.requesting_user_id())
  with check (user_id = public.requesting_user_id());

-- user_favourites: private to owner
drop policy if exists "user_favourites_all_owner" on public.user_favourites;
create policy "user_favourites_all_owner" on public.user_favourites for all
  using (user_id = public.requesting_user_id())
  with check (user_id = public.requesting_user_id());

-- dish_price_logs: public read, owner create/delete
drop policy if exists "dish_price_logs_select_public" on public.dish_price_logs;
create policy "dish_price_logs_select_public" on public.dish_price_logs for select using (true);
drop policy if exists "dish_price_logs_insert_owner" on public.dish_price_logs;
create policy "dish_price_logs_insert_owner" on public.dish_price_logs for insert
  with check (public.requesting_user_id() is not null and user_id = public.requesting_user_id());
drop policy if exists "dish_price_logs_delete_owner" on public.dish_price_logs;
create policy "dish_price_logs_delete_owner" on public.dish_price_logs for delete
  using (user_id = public.requesting_user_id());

-- menu_cache: public read, authenticated insert/update
drop policy if exists "menu_cache_select_public" on public.menu_cache;
create policy "menu_cache_select_public" on public.menu_cache for select using (true);
drop policy if exists "menu_cache_insert_auth" on public.menu_cache;
create policy "menu_cache_insert_auth" on public.menu_cache for insert
  with check (public.requesting_user_id() is not null and created_by_uid = public.requesting_user_id());
drop policy if exists "menu_cache_update_auth" on public.menu_cache;
create policy "menu_cache_update_auth" on public.menu_cache for update
  using (public.requesting_user_id() is not null)
  with check (updated_by_uid = public.requesting_user_id());

-- Enable Realtime on user_favourites (idempotent)
do $$
begin
  alter publication supabase_realtime add table public.user_favourites;
exception
  when duplicate_object then null;
end $$;

-- Storage bucket for owner-uploaded cafe & menu images
insert into storage.buckets (id, name, public)
values ('cafe-media', 'cafe-media', true)
on conflict (id) do nothing;

drop policy if exists "cafe_media_public_read" on storage.objects;
create policy "cafe_media_public_read" on storage.objects for select
  using (bucket_id = 'cafe-media');

drop policy if exists "cafe_media_auth_upload" on storage.objects;
create policy "cafe_media_auth_upload" on storage.objects for insert
  with check (
    bucket_id = 'cafe-media'
    and public.requesting_user_id() is not null
    and (storage.foldername(name))[1] = 'cafes'
    and (storage.foldername(name))[2] = public.requesting_user_id()
  );

drop policy if exists "cafe_media_auth_delete" on storage.objects;
create policy "cafe_media_auth_delete" on storage.objects for delete
  using (
    bucket_id = 'cafe-media'
    and public.requesting_user_id() is not null
    and (storage.foldername(name))[1] = 'cafes'
    and (storage.foldername(name))[2] = public.requesting_user_id()
  );

-- Cached cafe opening hours, ratings, and real reviews synced from local Zomato/Swiggy/OSM runs & user edits
create table if not exists public.cafe_intel_cache (
  place_id text primary key,
  cafe_name text not null default '',
  weekday_descriptions jsonb not null default '[]'::jsonb,
  rating numeric(2,1) check (rating is null or (rating >= 0 and rating <= 5)),
  user_rating_count integer not null default 0 check (user_rating_count >= 0),
  reviews jsonb not null default '[]'::jsonb,
  source_label text not null default '',
  updated_by_uid text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Real customer reviews written directly by Cafe Journal users
create table if not exists public.cafe_user_reviews (
  review_id text primary key,
  place_id text not null,
  user_id text not null,
  author_name text not null check (char_length(author_name) between 1 and 80),
  rating integer not null check (rating between 1 and 5),
  text text not null check (char_length(text) between 2 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_cafe_user_reviews_place_id
  on public.cafe_user_reviews (place_id, created_at desc);

alter table public.cafe_intel_cache enable row level security;
alter table public.cafe_user_reviews enable row level security;

drop policy if exists "cafe_intel_cache_select_public" on public.cafe_intel_cache;
create policy "cafe_intel_cache_select_public"
  on public.cafe_intel_cache for select using (true);
drop policy if exists "cafe_intel_cache_insert_auth" on public.cafe_intel_cache;
create policy "cafe_intel_cache_insert_auth"
  on public.cafe_intel_cache for insert
  with check (
    public.requesting_user_id() is not null
    and updated_by_uid = public.requesting_user_id()
  );
drop policy if exists "cafe_intel_cache_update_auth" on public.cafe_intel_cache;
create policy "cafe_intel_cache_update_auth"
  on public.cafe_intel_cache for update
  using (public.requesting_user_id() is not null)
  with check (updated_by_uid = public.requesting_user_id());

drop policy if exists "cafe_user_reviews_select_public" on public.cafe_user_reviews;
create policy "cafe_user_reviews_select_public"
  on public.cafe_user_reviews for select using (true);
drop policy if exists "cafe_user_reviews_insert_owner" on public.cafe_user_reviews;
create policy "cafe_user_reviews_insert_owner"
  on public.cafe_user_reviews for insert
  with check (
    public.requesting_user_id() is not null
    and user_id = public.requesting_user_id()
  );
drop policy if exists "cafe_user_reviews_update_owner" on public.cafe_user_reviews;
create policy "cafe_user_reviews_update_owner"
  on public.cafe_user_reviews for update
  using (user_id = public.requesting_user_id())
  with check (user_id = public.requesting_user_id());
drop policy if exists "cafe_user_reviews_delete_owner" on public.cafe_user_reviews;
create policy "cafe_user_reviews_delete_owner"
  on public.cafe_user_reviews for delete
  using (user_id = public.requesting_user_id());
