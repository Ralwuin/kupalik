-- Faz 2a: aile paylaşımı kaynağı, "şu an oyunda", oyun oturumları.
alter table public.user_games add column source text not null default 'owned' check (source in ('owned', 'shared'));

alter table public.profiles add column now_playing_game_id text, add column now_playing_since timestamptz;
grant update (now_playing_game_id, now_playing_since) on public.profiles to authenticated;
create policy "update own presence" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create table public.play_sessions (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  game_id text not null references public.games on delete cascade,
  started_at timestamptz not null,
  ended_at timestamptz
);
create index play_sessions_user on public.play_sessions (user_id, started_at desc);
alter table public.play_sessions enable row level security;
revoke all on public.play_sessions from anon, authenticated;
grant select on public.play_sessions to anon, authenticated;
grant insert (game_id, started_at, ended_at), update (ended_at) on public.play_sessions to authenticated;
grant all on public.play_sessions to service_role;
create policy "read play sessions" on public.play_sessions for select to anon, authenticated using (true);
create policy "insert own play sessions" on public.play_sessions for insert to authenticated with check (user_id = (select auth.uid()));
create policy "update own play sessions" on public.play_sessions for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
