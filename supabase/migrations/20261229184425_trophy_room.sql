-- Kupa odası: şöminenin üstündeki baş köşe ve platin kitaplarının içindeki notlar.
-- Şimdilik yalnızca sahibi okur; site gelince odaya giren görecek. Eşitleme bu sütunları yazmaz.
alter table public.user_games add column room_note text check (char_length(room_note) between 1 and 240);
alter table public.profiles add column room_hero text references public.games (id) on delete set null;

-- Odanın kullanıcıya özel bilgisi. Gizlenen ya da artık platin olmayan oyun gelmez.
create function public.profile_room(p_user uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'hero', (select p.room_hero from public.profiles p
             join public.user_games g on g.user_id = p.id and g.game_id = p.room_hero and g.is_platinum and not g.hidden
             where p.id = p_user),
    'notes', coalesce((select jsonb_object_agg(g.game_id, g.room_note) from public.user_games g
                       where g.user_id = p_user and g.is_platinum and not g.hidden and g.room_note is not null), '{}'::jsonb));
$$;
revoke execute on function public.profile_room(uuid) from public, anon;
grant execute on function public.profile_room(uuid) to authenticated, service_role;

-- Boş not siler.
create function public.set_room_note(p_game text, p_note text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v text := nullif(btrim(coalesce(p_note, ''), E' \t\r\n'), '');
begin
  if auth.uid() is null or char_length(v) > 240 then
    raise exception 'ROOM_INVALID';
  end if;
  update public.user_games set room_note = v where user_id = auth.uid() and game_id = p_game and is_platinum and not hidden;
  if not found then
    raise exception 'ROOM_INVALID';
  end if;
  return true;
end $$;
revoke execute on function public.set_room_note(text, text) from public, anon;
grant execute on function public.set_room_note(text, text) to authenticated;

-- Baş köşedeki oyun; null: en yeni platin durur.
create function public.set_room_hero(p_game text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or (p_game is not null and not exists (
    select 1 from public.user_games g where g.user_id = auth.uid() and g.game_id = p_game and g.is_platinum and not g.hidden)) then
    raise exception 'ROOM_INVALID';
  end if;
  update public.profiles set room_hero = p_game where id = auth.uid();
  return found;
end $$;
revoke execute on function public.set_room_hero(text) from public, anon;
grant execute on function public.set_room_hero(text) to authenticated;
