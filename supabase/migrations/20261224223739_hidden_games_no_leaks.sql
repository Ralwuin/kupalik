-- Gizli oyun herkese açık profil satırından da sızmasın: vitrine konamaz, "şu an oynuyor" olarak yazılamaz.
create or replace function public.validate_showcase() returns trigger
language plpgsql security definer set search_path = '' as $$
declare item jsonb;
begin
  for item in select * from jsonb_array_elements(new.showcase) loop
    if jsonb_typeof(item) <> 'object'
       or jsonb_typeof(item -> 'game_id') <> 'string'
       or jsonb_typeof(item -> 'api_name') <> 'string'
       or not exists (
         select 1 from public.shown_achievements ua
         where ua.user_id = new.id and ua.game_id = item ->> 'game_id' and ua.api_name = item ->> 'api_name')
    then
      raise exception 'SHOWCASE_INVALID';
    end if;
  end loop;
  return new;
end $$;

create function public.hide_now_playing() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.user_games g where g.user_id = new.id and g.game_id = new.now_playing_game_id and g.hidden) then
    new.now_playing_game_id := null;
    new.now_playing_since := null;
  end if;
  return new;
end $$;
revoke execute on function public.hide_now_playing() from public, anon, authenticated;
create trigger profiles_hide_now_playing before insert or update of now_playing_game_id on public.profiles
  for each row execute function public.hide_now_playing();

-- Gizli oyunun oturumu (yalnızca sahibi okur) sürüyor sinyaliyle uzamaya devam eder.
create or replace function public.touch_play_session() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.play_sessions s set last_seen_at = now()
  where s.user_id = new.id and s.ended_at is null
    and (s.game_id = new.now_playing_game_id
         or (new.now_playing_game_id is null and exists (
           select 1 from public.user_games g where g.user_id = s.user_id and g.game_id = s.game_id and g.hidden)));
  return null;
end $$;
drop trigger touch_play_session on public.profiles;
create trigger touch_play_session after update of now_playing_seen_at on public.profiles
  for each row when (new.now_playing_game_id is not distinct from old.now_playing_game_id)
  execute function public.touch_play_session();

-- Önce profil satırı kilitlenir: aynı anda kaydedilen vitrin ya da "şu an oynuyor" gizlemenin arasından geçemez.
create or replace function public.set_game_hidden(p_game text, p_hidden boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  was boolean;
begin
  if me is null or p_hidden is null then
    raise exception 'HIDE_INVALID';
  end if;
  perform 1 from public.profiles where id = me for update;
  select g.hidden into was from public.user_games g where g.user_id = me and g.game_id = p_game for update;
  if not found then
    raise exception 'GAME_NOT_FOUND';
  end if;
  if was <> p_hidden then
    update public.user_games set hidden = p_hidden where user_id = me and game_id = p_game;
    if p_hidden then
      update public.profiles p set showcase = coalesce((
        select jsonb_agg(t.item order by t.ord) from jsonb_array_elements(p.showcase) with ordinality t(item, ord)
        where t.item ->> 'game_id' <> p_game), '[]'::jsonb)
      where p.id = me and p.showcase @> jsonb_build_array(jsonb_build_object('game_id', p_game));
      update public.profiles set now_playing_game_id = null, now_playing_since = null
      where id = me and now_playing_game_id = p_game;
    end if;
    perform public.refresh_profile_stats(me);
  end if;
  return (select jsonb_build_object('total_points', total_points, 'achievement_count', achievement_count, 'platinum_count', platinum_count)
          from public.profiles where id = me);
end $$;
