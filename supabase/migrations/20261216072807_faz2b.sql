-- Faz 2b: profil kişiselleştirme, medya kovası, yetişkin içerik bilgisi, başarım geçmişi ve kupa toplamları.

alter table public.profiles
  add column bio text check (char_length(bio) <= 160),
  add column cover_url text,
  add column avatar_custom_url text,
  add column showcase jsonb not null default '[]'::jsonb
    check (jsonb_typeof(showcase) = 'array' and jsonb_array_length(showcase) <= 4),
  add column show_in_leaderboard boolean not null default true;

-- Görsel adresleri yalnızca kullanıcının kendi medya klasörünü gösterebilir.
alter table public.profiles
  add constraint profiles_cover_url_own check (cover_url is null or starts_with(cover_url,
    'https://fqxtrauisuevupydnbjv.supabase.co/storage/v1/object/public/profile-media/' || id::text || '/')),
  add constraint profiles_avatar_url_own check (avatar_custom_url is null or starts_with(avatar_custom_url,
    'https://fqxtrauisuevupydnbjv.supabase.co/storage/v1/object/public/profile-media/' || id::text || '/'));

grant update (bio, cover_url, avatar_custom_url, showcase, show_in_leaderboard) on public.profiles to authenticated;

-- Vitrin: her öğe {game_id, api_name} ve kullanıcının gerçekten açtığı bir başarım olmalı.
create function public.validate_showcase() returns trigger
language plpgsql security definer set search_path = '' as $$
declare item jsonb;
begin
  for item in select * from jsonb_array_elements(new.showcase) loop
    if jsonb_typeof(item) <> 'object'
       or jsonb_typeof(item -> 'game_id') <> 'string'
       or jsonb_typeof(item -> 'api_name') <> 'string'
       or not exists (
         select 1 from public.user_achievements ua
         where ua.user_id = new.id and ua.game_id = item ->> 'game_id' and ua.api_name = item ->> 'api_name')
    then
      raise exception 'SHOWCASE_INVALID';
    end if;
  end loop;
  return new;
end $$;
revoke execute on function public.validate_showcase() from public, anon, authenticated;
create trigger profiles_validate_showcase before insert or update of showcase on public.profiles
  for each row execute function public.validate_showcase();

-- Yetişkin içerik (Steam içerik etiketleri); null = bilinmiyor.
alter table public.games add column adult boolean;

-- Profil görselleri: herkes okur; kullanıcı yalnızca kendi klasörüne yazar.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profile-media', 'profile-media', true, 5242880, array['image/jpeg', 'image/png', 'image/webp']);

create policy "profile media insert own" on storage.objects for insert to authenticated
  with check (bucket_id = 'profile-media' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "profile media update own" on storage.objects for update to authenticated
  using (bucket_id = 'profile-media' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'profile-media' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "profile media delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'profile-media' and (storage.foldername(name))[1] = (select auth.uid())::text);
-- upsert için sahibinin kendi nesnesini görebilmesi gerekir (genel okuma public URL üzerinden).
create policy "profile media select own" on storage.objects for select to authenticated
  using (bucket_id = 'profile-media' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Başarım geçmişi: aya göre açılış ve platin sayıları (kullanıcının saat diliminde).
create function public.profile_timeline(p_user uuid, p_tz text)
returns table (year int, month int, unlocks int, platinums int)
language sql stable security invoker set search_path = '' as $$
  with u as (
    select extract(year from unlocked_at at time zone p_tz)::int as y,
           extract(month from unlocked_at at time zone p_tz)::int as m, count(*)::int as n
    from public.user_achievements where user_id = p_user group by 1, 2
  ), p as (
    select extract(year from platinum_at at time zone p_tz)::int as y,
           extract(month from platinum_at at time zone p_tz)::int as m, count(*)::int as n
    from public.user_games where user_id = p_user and is_platinum and platinum_at is not null group by 1, 2
  )
  select coalesce(u.y, p.y), coalesce(u.m, p.m), coalesce(u.n, 0), coalesce(p.n, 0)
  from u full join p on u.y = p.y and u.m = p.m
  order by 1, 2;
$$;
grant execute on function public.profile_timeline(uuid, text) to anon, authenticated;

create function public.profile_tiers(p_user uuid)
returns table (bronze int, silver int, gold int)
language sql stable security invoker set search_path = '' as $$
  select count(*) filter (where tier = 'bronze')::int,
         count(*) filter (where tier = 'silver')::int,
         count(*) filter (where tier = 'gold')::int
  from public.user_achievements where user_id = p_user;
$$;
grant execute on function public.profile_tiers(uuid) to anon, authenticated;
