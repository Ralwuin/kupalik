-- v0.2.0 öncesi inceleme: profil görseli yalnızca Steam profili olan hesaba; oyun oturumları yalnızca sahibine
-- görünür, zamanları sunucu yazar, aynı anda tek açık oturum, kısa sürede sınırlı oturum açma.
drop policy "profile media insert own" on storage.objects;
drop policy "profile media update own" on storage.objects;
create policy "profile media insert own" on storage.objects for insert to authenticated
  with check (bucket_id = 'profile-media'
    and name in ((select auth.uid())::text || '/cover.webp', (select auth.uid())::text || '/avatar.webp')
    and exists (select 1 from public.profiles p where p.id = (select auth.uid())));
create policy "profile media update own" on storage.objects for update to authenticated
  using (bucket_id = 'profile-media'
    and name in ((select auth.uid())::text || '/cover.webp', (select auth.uid())::text || '/avatar.webp'))
  with check (bucket_id = 'profile-media'
    and name in ((select auth.uid())::text || '/cover.webp', (select auth.uid())::text || '/avatar.webp')
    and exists (select 1 from public.profiles p where p.id = (select auth.uid())));

drop policy "read play sessions" on public.play_sessions;
revoke select on public.play_sessions from anon;
create policy "read own play sessions" on public.play_sessions for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.play_sessions_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.started_at := now();
    new.ended_at := null;
    if (select count(*) from public.play_sessions s
        where s.user_id = new.user_id and s.started_at > now() - interval '10 minutes') >= 20 then
      raise exception 'PLAY_SESSION_RATE' using errcode = 'P0001';
    end if;
    update public.play_sessions set ended_at = now() where user_id = new.user_id and ended_at is null;
  else
    new.ended_at := coalesce(old.ended_at, now());
  end if;
  return new;
end $$;
create trigger play_sessions_guard before insert or update on public.play_sessions
  for each row execute function public.play_sessions_guard();

create index if not exists play_sessions_game on public.play_sessions (game_id);
create index if not exists user_achievements_game_api on public.user_achievements (game_id, api_name);
create index if not exists user_games_game on public.user_games (game_id);
