-- Açılan başarıma kısa not; oyuna yıldız (yarım yıldızlar: 1-10) ve yorum. Yalnızca aşağıdaki işlevler yazar, eşitleme dokunmaz.
alter table public.user_achievements add column note text check (char_length(note) between 1 and 140);
alter table public.user_games
  add column rating smallint check (rating between 1 and 10),
  add column review text check (char_length(review) between 1 and 500),
  add column reviewed_at timestamptz;

-- Görünüm sütunları kurulduğu anda sabitler: not da gelsin diye yeniden kurulur.
create or replace view public.shown_achievements with (security_invoker = true) as
  select ua.* from public.user_achievements ua
  where not exists (
    select 1 from public.user_games g
    where g.user_id = ua.user_id and g.game_id = ua.game_id and g.hidden);

-- Boş not siler.
create function public.set_achievement_note(p_game text, p_api text, p_note text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v text := nullif(btrim(coalesce(p_note, ''), E' \t\r\n'), '');
begin
  if auth.uid() is null or char_length(v) > 140 then
    raise exception 'NOTE_INVALID';
  end if;
  update public.user_achievements set note = v where user_id = auth.uid() and game_id = p_game and api_name = p_api;
  if not found then
    raise exception 'NOTE_INVALID';
  end if;
  return true;
end $$;
revoke execute on function public.set_achievement_note(text, text, text) from public, anon;
grant execute on function public.set_achievement_note(text, text, text) to authenticated;

-- Yıldızsız yorum ya da yorumsuz yıldız olabilir; ikisi de boşsa silinir. İlk yazıldığı tarih durur.
create function public.set_game_review(p_game text, p_rating int, p_review text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v text := nullif(btrim(coalesce(p_review, ''), E' \t\r\n'), '');
begin
  if auth.uid() is null or p_rating not between 1 and 10 or char_length(v) > 500 then
    raise exception 'REVIEW_INVALID';
  end if;
  update public.user_games
  set rating = p_rating, review = v,
      reviewed_at = case when p_rating is null and v is null then null else coalesce(reviewed_at, now()) end
  where user_id = auth.uid() and game_id = p_game;
  if not found then
    raise exception 'REVIEW_INVALID';
  end if;
  return true;
end $$;
revoke execute on function public.set_game_review(text, int, text) from public, anon;
grant execute on function public.set_game_review(text, int, text) to authenticated;
