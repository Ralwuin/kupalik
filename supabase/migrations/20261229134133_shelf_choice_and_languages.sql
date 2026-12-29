-- Platin rafı: kullanıcının seçtiği oyunlar ve sırası (boş = seçilmedi). Hiç seçim yoksa raf en son platinleri gösterir.
alter table public.user_games add column shelf_pos smallint check (shelf_pos between 0 and 4);

-- Rafı baştan yazar; boş dizi seçimi kaldırır.
create function public.set_platinum_shelf(p_games text[]) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  n int := coalesce(cardinality(p_games), 0);
begin
  if me is null or p_games is null or n > 5 or n <> (select count(distinct g) from unnest(p_games) g) then
    raise exception 'SHELF_INVALID';
  end if;
  perform 1 from public.profiles where id = me for update;
  if n <> (select count(*) from public.user_games g where g.user_id = me and g.game_id = any(p_games) and g.is_platinum and not g.hidden) then
    raise exception 'SHELF_INVALID';
  end if;
  update public.user_games set shelf_pos = null where user_id = me and shelf_pos is not null and not (game_id = any(p_games));
  update public.user_games g set shelf_pos = (t.ord - 1)::smallint
  from unnest(p_games) with ordinality t(id, ord) where g.user_id = me and g.game_id = t.id;
  return true;
end $$;
revoke execute on function public.set_platinum_shelf(text[]) from public, anon;
grant execute on function public.set_platinum_shelf(text[]) to authenticated;

-- Başarım metinlerinin Steam'deki İngilizce ve İspanyolca asılları (`name`, `description`: Türkçe). Boşsa uygulama Türkçesini gösterir.
alter table public.achievements
  add column name_en text,
  add column description_en text,
  add column name_es text,
  add column description_es text;
