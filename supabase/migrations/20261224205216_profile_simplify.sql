-- Kilometre taşları ve "bütün başarımlar" ekranı kaldırıldı: sunucudaki karşılıkları da gider.

-- Sayılar ve sıradaki başarımlar her profilde sabit durduğu için vitrin türleri yeniden dört.
create or replace function public.sections_valid(s jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(s) = 'array'
    and jsonb_array_length(s) <= 4
    and s <@ '["featured", "rarest", "platinums", "recent"]'::jsonb
    and (select count(distinct v) from jsonb_array_elements_text(s) v) = jsonb_array_length(s);
$$;

-- Steam başarımları 2007'de başladı; daha eski tarihler (boş tarihin okunduğu 1970) tarih gerektiren yerlerde sayılmaz.
create or replace function public.profile_extras(p_user uuid, p_tz text) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with dated as materialized (
    select unlocked_at from public.user_achievements where user_id = p_user and unlocked_at >= '2007-01-01'
  ), started as (
    select g.unlocked_count, x.achievement_count as total
    from public.user_games g join public.games x on x.id = g.game_id
    where g.user_id = p_user and g.unlocked_count > 0 and x.achievement_count > 0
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

drop function public.profile_locked(uuid, boolean, int, int);

-- Son oynanan dört oyundan, açması en kolay ve gizli olmayan birer başarım.
create function public.profile_next(p_user uuid)
returns table (game_id text, api_name text, name text, icon_url text, percent numeric, game_name text)
language sql stable security invoker set search_path = '' as $$
  select o.game_id, o.api_name, o.name, o.icon_url, o.global_percent, o.game_name
  from (
    select a.*, x.name as game_name, g.last_played,
           row_number() over (partition by a.game_id order by a.global_percent desc nulls last, a.api_name) as rn
    from public.user_games g
    join public.games x on x.id = g.game_id
    join public.achievements a on a.game_id = g.game_id
    where g.user_id = p_user and g.unlocked_count > 0 and not a.hidden
      and not exists (select 1 from public.user_achievements u where u.user_id = p_user and u.game_id = a.game_id and u.api_name = a.api_name)
  ) o
  where o.rn = 1
  order by o.last_played desc nulls last, o.game_id
  limit 4;
$$;
revoke execute on function public.profile_next(uuid) from public;
grant execute on function public.profile_next(uuid) to anon, authenticated, service_role;
