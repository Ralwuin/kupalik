-- Site gelene kadar her kullanıcı yalnızca kendi verisini okur; giriş yapmayan hiçbir şey okuyamaz.
-- (Site açılırken neyin herkese görüneceği ayrıca seçilip yalnızca o sütunlar açılacak.)
revoke all on all tables in schema public from anon;
alter default privileges for role postgres in schema public revoke all on tables from anon;

revoke execute on function public.profile_tiers(uuid), public.profile_timeline(uuid, text),
  public.profile_extras(uuid, text), public.profile_next(uuid) from public, anon;
grant execute on function public.profile_tiers(uuid), public.profile_timeline(uuid, text),
  public.profile_extras(uuid, text), public.profile_next(uuid) to authenticated, service_role;

alter policy "read profiles" on public.profiles to authenticated
  using (id = (select auth.uid()));
alter policy "read user_games" on public.user_games to authenticated
  using (user_id = (select auth.uid()));
alter policy "read user_achievements" on public.user_achievements to authenticated
  using (user_id = (select auth.uid()));

-- Oyun listesi de kimin hangi oyunlara sahip olduğunu ele verir: herkes yalnızca kendi kütüphanesindekileri görür.
alter policy "read games" on public.games to authenticated
  using (id in (select g.game_id from public.user_games g where g.user_id = (select auth.uid())));
alter policy "read achievements" on public.achievements to authenticated
  using (game_id in (select g.game_id from public.user_games g where g.user_id = (select auth.uid())));
