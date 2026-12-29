-- v0.2.0 tanımadığı vitrin türünde çöküyor: kart vitrininin yeri `sections` yerine ayrı sütunda durur (boş = profilde yok).
alter table public.profiles add column cards_pos smallint check (cards_pos between 0 and 20);
grant update (cards_pos) on public.profiles to authenticated;

update public.profiles set cards_pos = 0, sections = sections - 'cards' where sections @> '["cards"]'::jsonb;

create or replace function public.sections_valid(s jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(s) = 'array'
    and jsonb_array_length(s) <= 4
    and s <@ '["featured", "rarest", "platinums", "recent"]'::jsonb
    and (select count(distinct v) from jsonb_array_elements_text(s) v) = jsonb_array_length(s);
$$;

-- Sınır yalnızca yeni kart eklerken sorulur: gizlenip geri açılan oyun yüzünden var olan kartın notu kilitlenmesin.
create or replace function public.set_platinum_card(p_game text, p_note text) returns boolean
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
  if not exists (select 1 from public.user_games g where g.user_id = me and g.game_id = p_game and g.card_at is not null)
     and (select count(*) from public.user_games g
          where g.user_id = me and g.card_at is not null and g.is_platinum and not g.hidden) >= 6 then
    raise exception 'CARD_LIMIT';
  end if;
  update public.user_games set card_at = coalesce(card_at, now()), card_note = btrim(p_note)
  where user_id = me and game_id = p_game and is_platinum and not hidden;
  if not found then
    raise exception 'CARD_INVALID';
  end if;
  update public.profiles set cards_pos = jsonb_array_length(sections) where id = me and cards_pos is null;
  return true;
end $$;
