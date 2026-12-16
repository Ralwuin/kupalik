-- İnceleme düzeltmeleri: kullanıcı başına istek sınırı, doğrulanamayan oyun önbelleği, son senkron zamanı,
-- "şu an oyunda" canlılık zamanı.
create table public.rate_limits (
  user_id uuid not null references public.profiles on delete cascade,
  bucket text not null,
  window_start timestamptz not null,
  count int not null,
  primary key (user_id, bucket)
);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;
grant all on public.rate_limits to service_role;

create function public.take_rate_token(p_user uuid, p_bucket text, p_limit int, p_window_secs int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare c int;
begin
  insert into public.rate_limits as rl (user_id, bucket, window_start, count)
  values (p_user, p_bucket, now(), 1)
  on conflict (user_id, bucket) do update set
    count = case when rl.window_start < now() - make_interval(secs => p_window_secs) then 1 else rl.count + 1 end,
    window_start = case when rl.window_start < now() - make_interval(secs => p_window_secs) then now() else rl.window_start end
  returning count into c;
  return c <= p_limit;
end $$;
revoke execute on function public.take_rate_token(uuid, text, int, int) from public, anon, authenticated;
grant execute on function public.take_rate_token(uuid, text, int, int) to service_role;

create table public.unverified_games (
  user_id uuid not null references public.profiles on delete cascade,
  game_id text not null,
  checked_at timestamptz not null default now(),
  primary key (user_id, game_id)
);
alter table public.unverified_games enable row level security;
revoke all on public.unverified_games from anon, authenticated;
grant all on public.unverified_games to service_role;

alter table public.user_games add column last_synced_at timestamptz;

alter table public.profiles add column now_playing_seen_at timestamptz;
grant update (now_playing_seen_at) on public.profiles to authenticated;
