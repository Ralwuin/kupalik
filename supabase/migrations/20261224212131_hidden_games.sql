-- Profilden oyun gizleme: gizli oyun, başarımları, kupaları, puanı ve yüzdesi hiçbir sayıda yer almaz.
-- Eşitleme bu sütunu yazmaz; gizleme kullanıcı geri açana kadar kalır.
alter table public.user_games add column hidden boolean not null default false;

-- Gizli oyunu ve başarımlarını sahibinden başkası okuyamaz.
alter policy "read user_games" on public.user_games
  using (not hidden or user_id = (select auth.uid()));
alter policy "read user_achievements" on public.user_achievements
  using (user_id = (select auth.uid()) or exists (
    select 1 from public.user_games g
    where g.user_id = user_achievements.user_id and g.game_id = user_achievements.game_id and not g.hidden));

-- Profilde sayılan başarımlar. Sahibi gizli oyunlarını okuyabildiği için süzme ayrıca burada yapılır.
create view public.shown_achievements with (security_invoker = true) as
  select ua.* from public.user_achievements ua
  where not exists (
    select 1 from public.user_games g
    where g.user_id = ua.user_id and g.game_id = ua.game_id and g.hidden);
revoke all on public.shown_achievements from public, anon, authenticated;
grant select on public.shown_achievements to anon, authenticated, service_role;

create or replace function public.refresh_profile_stats(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.profiles where id = p_user for update;
  update public.profiles p set
    total_points = coalesce((select sum(points) from public.shown_achievements where user_id = p_user), 0)
                 + coalesce((select sum(platinum_points) from public.user_games where user_id = p_user and is_platinum and not hidden), 0),
    achievement_count = (select count(*) from public.shown_achievements where user_id = p_user),
    platinum_count = (select count(*) from public.user_games where user_id = p_user and is_platinum and not hidden)
  where p.id = p_user;
end $$;

create or replace function public.profile_tiers(p_user uuid)
returns table (bronze integer, silver integer, gold integer)
language sql stable security invoker set search_path = '' as $$
  select count(*) filter (where tier = 'bronze')::int,
         count(*) filter (where tier = 'silver')::int,
         count(*) filter (where tier = 'gold')::int
  from public.shown_achievements where user_id = p_user;
$$;

create or replace function public.profile_timeline(p_user uuid, p_tz text)
returns table (year integer, month integer, unlocks integer, platinums integer)
language sql stable security invoker set search_path = '' as $$
  with u as (
    select extract(year from unlocked_at at time zone p_tz)::int as y,
           extract(month from unlocked_at at time zone p_tz)::int as m, count(*)::int as n
    from public.shown_achievements where user_id = p_user group by 1, 2
  ), p as (
    select extract(year from platinum_at at time zone p_tz)::int as y,
           extract(month from platinum_at at time zone p_tz)::int as m, count(*)::int as n
    from public.user_games where user_id = p_user and is_platinum and platinum_at is not null and not hidden group by 1, 2
  )
  select coalesce(u.y, p.y), coalesce(u.m, p.m), coalesce(u.n, 0), coalesce(p.n, 0)
  from u full join p on u.y = p.y and u.m = p.m
  order by 1, 2;
$$;

create or replace function public.profile_extras(p_user uuid, p_tz text) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with dated as materialized (
    select unlocked_at from public.shown_achievements where user_id = p_user and unlocked_at >= '2007-01-01'
  ), started as (
    select g.unlocked_count, x.achievement_count as total
    from public.user_games g join public.games x on x.id = g.game_id
    where g.user_id = p_user and not g.hidden and g.unlocked_count > 0 and x.achievement_count > 0
  )
  select jsonb_build_object(
    'stats', jsonb_build_object(
      'games', (select count(*) from started),
      'completion', coalesce((select round(avg(least(100, 100.0 * unlocked_count / total)), 1) from started), 0),
      'remaining', coalesce((select sum(greatest(0, total - unlocked_count)) from started), 0),
      'per_day', coalesce((select round((count(*) / greatest(1, extract(epoch from now() - min(unlocked_at)) / 86400))::numeric, 2) from dated), 0)),
    'hours', (select jsonb_agg((select count(*) from dated where extract(hour from unlocked_at at time zone p_tz) = h) order by h) from generate_series(0, 23) h),
    'weekdays', (select jsonb_agg((select count(*) from dated where extract(isodow from unlocked_at at time zone p_tz) = d) order by d) from generate_series(1, 7) d)
  );
$$;

create or replace function public.profile_next(p_user uuid)
returns table (game_id text, api_name text, name text, icon_url text, percent numeric, game_name text)
language sql stable security invoker set search_path = '' as $$
  select o.game_id, o.api_name, o.name, o.icon_url, o.global_percent, o.game_name
  from (
    select a.*, x.name as game_name, g.last_played,
           row_number() over (partition by a.game_id order by a.global_percent desc nulls last, a.api_name) as rn
    from public.user_games g
    join public.games x on x.id = g.game_id
    join public.achievements a on a.game_id = g.game_id
    where g.user_id = p_user and not g.hidden and g.unlocked_count > 0 and not a.hidden
      and not exists (select 1 from public.user_achievements u where u.user_id = p_user and u.game_id = a.game_id and u.api_name = a.api_name)
  ) o
  where o.rn = 1
  order by o.last_played desc nulls last, o.game_id
  limit 4;
$$;

-- Giriş yapan kullanıcı yalnızca kendi oyununu gizler ya da gösterir. Gizlenen oyunun başarımları vitrinden de çıkar.
-- `moved`: başarım sayısının bu işlemle ne kadar değiştiği ("Sen yokken" bildirimi bunu yeni başarım saymasın).
create function public.set_game_hidden(p_game text, p_hidden boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  was boolean;
  n int := 0;
begin
  if me is null or p_hidden is null then
    raise exception 'HIDE_INVALID';
  end if;
  select g.hidden into was from public.user_games g where g.user_id = me and g.game_id = p_game for update;
  if not found then
    raise exception 'GAME_NOT_FOUND';
  end if;
  if was <> p_hidden then
    update public.user_games set hidden = p_hidden where user_id = me and game_id = p_game;
    select count(*) into n from public.user_achievements where user_id = me and game_id = p_game;
    if p_hidden then
      n := -n;
      update public.profiles p set showcase = coalesce((
        select jsonb_agg(t.item order by t.ord) from jsonb_array_elements(p.showcase) with ordinality t(item, ord)
        where t.item ->> 'game_id' <> p_game), '[]'::jsonb)
      where p.id = me and p.showcase @> jsonb_build_array(jsonb_build_object('game_id', p_game));
    end if;
    perform public.refresh_profile_stats(me);
  end if;
  return (select jsonb_build_object('total_points', total_points, 'achievement_count', achievement_count, 'platinum_count', platinum_count, 'moved', n)
          from public.profiles where id = me);
end $$;
revoke execute on function public.set_game_hidden(text, boolean) from public, anon;
grant execute on function public.set_game_hidden(text, boolean) to authenticated;
