-- Kupalık çekirdek şeması (spec bölüm 5, 6). Okuma herkese açık (yarı açık model), yazma yalnızca servis rolüyle.

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  steam_id text unique not null,
  persona_name text not null,
  avatar_url text,
  total_points int not null default 0,
  achievement_count int not null default 0,
  platinum_count int not null default 0,
  created_at timestamptz not null default now()
);

create table public.games (
  id text primary key, -- 'steam:<appid>'
  platform text not null default 'steam',
  external_id text not null,
  name text not null,
  icon_url text,
  has_achievements boolean,
  achievement_count int not null default 0,
  schema_fetched_at timestamptz,
  rarity_fetched_at timestamptz,
  unique (platform, external_id)
);

create table public.achievements (
  game_id text not null references public.games on delete cascade,
  api_name text not null,
  name text not null,
  description text not null default '',
  hidden boolean not null default false,
  icon_url text,
  icon_gray_url text,
  global_percent numeric,
  primary key (game_id, api_name)
);

create table public.user_games (
  user_id uuid not null references public.profiles on delete cascade,
  game_id text not null references public.games on delete cascade,
  playtime_minutes int not null default 0,
  last_played timestamptz,
  sync_state text not null default 'pending' check (sync_state in ('pending', 'done', 'no_stats', 'error')),
  unlocked_count int not null default 0,
  is_platinum boolean not null default false,
  platinum_at timestamptz,
  platinum_points int,
  primary key (user_id, game_id)
);
create index user_games_pending on public.user_games (user_id) where sync_state = 'pending';

create table public.user_achievements (
  user_id uuid not null references public.profiles on delete cascade,
  game_id text not null,
  api_name text not null,
  unlocked_at timestamptz not null,
  rarity_at_unlock numeric,
  tier text not null check (tier in ('bronze', 'silver', 'gold')),
  points int not null,
  formula_version int not null,
  primary key (user_id, game_id, api_name),
  foreign key (game_id, api_name) references public.achievements on delete cascade
);
create index user_achievements_recent on public.user_achievements (unlocked_at desc);

-- Erişim: herkes okur, istemciler hiçbir şey yazamaz (insert/update/delete politikası yok).
-- Yeni projelerde tablolar Data API'ye otomatik açılmayabilir: yetkiler açıkça verilir.
grant usage on schema public to anon, authenticated, service_role;
grant select on public.profiles, public.games, public.achievements, public.user_games, public.user_achievements to anon, authenticated;
revoke insert, update, delete, truncate on public.profiles, public.games, public.achievements, public.user_games, public.user_achievements from anon, authenticated;
grant all on public.profiles, public.games, public.achievements, public.user_games, public.user_achievements to service_role;
alter table public.profiles enable row level security;
alter table public.games enable row level security;
alter table public.achievements enable row level security;
alter table public.user_games enable row level security;
alter table public.user_achievements enable row level security;

create policy "read profiles" on public.profiles for select to anon, authenticated using (true);
create policy "read games" on public.games for select to anon, authenticated using (true);
create policy "read achievements" on public.achievements for select to anon, authenticated using (true);
create policy "read user_games" on public.user_games for select to anon, authenticated using (true);
create policy "read user_achievements" on public.user_achievements for select to anon, authenticated using (true);

-- Profil toplamlarını yeniden hesaplar. Yalnızca sunucu fonksiyonları çağırır.
create function public.refresh_profile_stats(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  update public.profiles p set
    total_points = coalesce((select sum(points) from public.user_achievements where user_id = p_user), 0)
                 + coalesce((select sum(platinum_points) from public.user_games where user_id = p_user and is_platinum), 0),
    achievement_count = (select count(*) from public.user_achievements where user_id = p_user),
    platinum_count = (select count(*) from public.user_games where user_id = p_user and is_platinum)
  where p.id = p_user;
$$;
revoke execute on function public.refresh_profile_stats(uuid) from public, anon, authenticated;
grant execute on function public.refresh_profile_stats(uuid) to service_role;
