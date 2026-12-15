-- İstemcilere yalnızca okuma: REFERENCES/TRIGGER gibi gereksiz yetkiler de kaldırılır.
revoke all on public.profiles, public.games, public.achievements, public.user_games, public.user_achievements from anon, authenticated;
grant select on public.profiles, public.games, public.achievements, public.user_games, public.user_achievements to anon, authenticated;
