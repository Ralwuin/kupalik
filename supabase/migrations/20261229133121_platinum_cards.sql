-- Platin kartı vitrini: kullanıcı biten oyununun kartını, istersen notuyla, profiline koyar.
-- Kart vitrindeyken card_at doludur. Eşitleme bu sütunları yazmaz.
alter table public.user_games
  add column card_note text check (char_length(card_note) <= 90),
  add column card_at timestamptz;

create or replace function public.sections_valid(s jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(s) = 'array'
    and jsonb_array_length(s) <= 5
    and s <@ '["featured", "rarest", "platinums", "recent", "cards"]'::jsonb
    and (select count(distinct v) from jsonb_array_elements_text(s) v) = jsonb_array_length(s);
$$;

-- Vitrindeki kartlar, son eklenen önce. Gizli oyun gelmez. `no`: kaçıncı platin; tarihi bilinmeyen platin varsa boş.
create function public.profile_cards(p_user uuid)
returns table (game_id text, name text, header_url text, platinum_at timestamptz, started_at timestamptz, playtime_minutes integer, no integer, note text)
language sql stable security invoker set search_path = '' as $$
  with plat as (
    select g.*, rank() over (order by g.platinum_at) as pos,
           bool_and(coalesce(g.platinum_at >= '2007-01-01', false)) over () as known
    from public.user_games g where g.user_id = p_user and g.is_platinum and not g.hidden
  )
  select p.game_id, x.name, x.header_url, p.platinum_at,
         (select min(u.unlocked_at) from public.user_achievements u
          where u.user_id = p_user and u.game_id = p.game_id and u.unlocked_at >= '2007-01-01'),
         p.playtime_minutes, case when p.known then p.pos::int end, coalesce(p.card_note, '')
  from plat p join public.games x on x.id = p.game_id
  where p.card_at is not null
  order by p.card_at desc, p.game_id;
$$;
revoke execute on function public.profile_cards(uuid) from public, anon;
grant execute on function public.profile_cards(uuid) to authenticated, service_role;

-- Kartı vitrine koyar ya da notunu yeniler; `p_note` boş (null) ise kaldırır. İlk kartta vitrin profile kendiliğinden eklenir.
create function public.set_platinum_card(p_game text, p_note text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then
    raise exception 'CARD_INVALID';
  end if;
  perform 1 from public.profiles where id = me for update;
  if p_note is null then
    update public.user_games set card_at = null, card_note = null where user_id = me and game_id = p_game;
    return true;
  end if;
  if (select count(*) from public.user_games g
      where g.user_id = me and g.card_at is not null and g.is_platinum and not g.hidden and g.game_id <> p_game) >= 6 then
    raise exception 'CARD_LIMIT';
  end if;
  update public.user_games set card_at = coalesce(card_at, now()), card_note = btrim(p_note)
  where user_id = me and game_id = p_game and is_platinum and not hidden;
  if not found then
    raise exception 'CARD_INVALID';
  end if;
  update public.profiles set sections = sections || '["cards"]'::jsonb where id = me and not sections @> '["cards"]'::jsonb;
  return true;
end $$;
revoke execute on function public.set_platinum_card(text, text) from public, anon;
grant execute on function public.set_platinum_card(text, text) to authenticated;
