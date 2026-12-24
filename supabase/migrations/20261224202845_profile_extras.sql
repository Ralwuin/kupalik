-- PSNProfiles'tan esinlenen profil ekleri: kilometre taşları, özet sayılar, gün/saat dağılımı ve açılmamış başarımlar.
-- Hepsi yalnızca okur ve çağıranın yetkisiyle çalışır (security invoker).

-- Üç yeni vitrin türü.
create or replace function public.sections_valid(s jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(s) = 'array'
    and jsonb_array_length(s) <= 7
    and s <@ '["featured", "rarest", "platinums", "recent", "milestones", "next", "stats"]'::jsonb
    and (select count(distinct v) from jsonb_array_elements_text(s) v) = jsonb_array_length(s);
$$;

-- Steam başarımları 2007'de başladı; daha eski tarihler (boş tarihin okunduğu 1970) tarih gerektiren yerlerde sayılmaz.
create function public.profile_extras(p_user uuid, p_tz text) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with ua as materialized (
    select game_id, api_name, unlocked_at, row_number() over (order by unlocked_at, game_id, api_name)::int as n
    from public.user_achievements where user_id = p_user
  ), dated as materialized (
    select * from ua where unlocked_at >= '2007-01-01'
  ), plat as materialized (
    select g.game_id, g.platinum_at, x.achievement_count as total,
           (select min(d.unlocked_at) from dated d where d.game_id = g.game_id) as started
    from public.user_games g join public.games x on x.id = g.game_id
    where g.user_id = p_user and g.is_platinum and g.platinum_at >= '2007-01-01'
  ), marks as (
    (select 'first' as kind, null::int as n, game_id, api_name, unlocked_at as at, null::int as minutes from dated order by dated.n limit 1)
    union all
    select 'nth', n, game_id, api_name, unlocked_at, null from dated where n in (100, 500, 1000, 2500, 5000, 10000, 25000, 50000)
    union all
    (select 'first_platinum', null, game_id, null, platinum_at, null from plat order by platinum_at, game_id limit 1)
    union all
    (select 'latest_platinum', null, game_id, null, platinum_at, null from plat
      where (select count(*) from plat) > 1 order by platinum_at desc, game_id desc limit 1)
    union all
    -- Bütün başarımları bir anda açan küçük oyunlar "en hızlı" sayılmaz.
    (select 'fastest_platinum', null, game_id, null, platinum_at, (extract(epoch from platinum_at - started) / 60)::int from plat
      where total >= 10 and platinum_at - started >= interval '1 hour' order by platinum_at - started, game_id limit 1)
  ), started as (
    select g.unlocked_count, x.achievement_count as total
    from public.user_games g join public.games x on x.id = g.game_id
    where g.user_id = p_user and g.unlocked_count > 0 and x.achievement_count > 0
  )
  select jsonb_build_object(
    'milestones', coalesce((
      select jsonb_agg(jsonb_build_object('kind', m.kind, 'n', m.n, 'game_id', m.game_id, 'game_name', x.name, 'name', a.name,
                                          'icon_url', a.icon_url, 'at', m.at, 'minutes', m.minutes) order by m.at desc, m.n desc nulls last, m.kind)
      from marks m join public.games x on x.id = m.game_id
      left join public.achievements a on a.game_id = m.game_id and a.api_name = m.api_name), '[]'::jsonb),
    'stats', jsonb_build_object(
      'games', (select count(*) from started),
      'completion', coalesce((select round(avg(least(100, 100.0 * unlocked_count / total)), 1) from started), 0),
      'remaining', coalesce((select sum(greatest(0, total - unlocked_count)) from started), 0),
      'per_day', coalesce((select round((count(*) / greatest(1, extract(epoch from now() - min(unlocked_at)) / 86400))::numeric, 2) from dated), 0)),
    'hours', (select jsonb_agg((select count(*) from dated where extract(hour from unlocked_at at time zone p_tz) = h) order by h) from generate_series(0, 23) h),
    'weekdays', (select jsonb_agg((select count(*) from dated where extract(isodow from unlocked_at at time zone p_tz) = d) order by d) from generate_series(1, 7) d)
  );
$$;
revoke execute on function public.profile_extras(uuid, text) from public;
grant execute on function public.profile_extras(uuid, text) to anon, authenticated, service_role;

-- Başlanmış oyunlardaki açılmamış başarımlar. p_pick: son oynanan her oyundan açması en kolay, gizli olmayan bir başarım;
-- değilse hepsi, kolaydan zora.
create function public.profile_locked(p_user uuid, p_pick boolean, p_limit int, p_offset int)
returns table (game_id text, api_name text, name text, description text, hidden boolean, icon_url text, icon_gray_url text, percent numeric, game_name text)
language sql stable security invoker set search_path = '' as $$
  select o.game_id, o.api_name, o.name, o.description, o.hidden, o.icon_url, o.icon_gray_url, o.global_percent, o.game_name
  from (
    select a.*, x.name as game_name, g.last_played,
           row_number() over (partition by a.game_id order by a.hidden, a.global_percent desc nulls last, a.api_name) as rn
    from public.user_games g
    join public.games x on x.id = g.game_id
    join public.achievements a on a.game_id = g.game_id
    where g.user_id = p_user and g.unlocked_count > 0
      and not exists (select 1 from public.user_achievements u where u.user_id = p_user and u.game_id = a.game_id and u.api_name = a.api_name)
  ) o
  where not p_pick or (o.rn = 1 and not o.hidden)
  order by case when p_pick then o.last_played end desc nulls last, o.global_percent desc nulls last, o.game_id, o.api_name
  limit least(greatest(p_limit, 0), 100) offset greatest(p_offset, 0);
$$;
revoke execute on function public.profile_locked(uuid, boolean, int, int) from public;
grant execute on function public.profile_locked(uuid, boolean, int, int) to anon, authenticated, service_role;
