-- Eşzamanlı isteklerde sayaçlar geriye düşmesin; yarım kalan oyun oturumu en son görüldüğü anda bitsin.

-- Toplamlar: önce profil satırı kilitlenir, sonra ayrı bir komutta (güncel veriyle) hesaplanır.
create or replace function public.refresh_profile_stats(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.profiles where id = p_user for update;
  update public.profiles p set
    total_points = coalesce((select sum(points) from public.user_achievements where user_id = p_user), 0)
                 + coalesce((select sum(platinum_points) from public.user_games where user_id = p_user and is_platinum), 0),
    achievement_count = (select count(*) from public.user_achievements where user_id = p_user),
    platinum_count = (select count(*) from public.user_games where user_id = p_user and is_platinum)
  where p.id = p_user;
end $$;

-- Oyundaki açık başarım sayısını gerçek kayıtlardan yazar ve döner. Yalnızca sunucu fonksiyonları çağırır.
create function public.refresh_unlocked_count(p_user uuid, p_game text) returns int
language plpgsql security definer set search_path = '' as $$
declare c int;
begin
  perform 1 from public.user_games where user_id = p_user and game_id = p_game for update;
  select count(*) into c from public.user_achievements where user_id = p_user and game_id = p_game;
  update public.user_games set unlocked_count = c where user_id = p_user and game_id = p_game;
  return c;
end $$;
revoke execute on function public.refresh_unlocked_count(uuid, text) from public, anon, authenticated;
grant execute on function public.refresh_unlocked_count(uuid, text) to service_role;

-- Oturumun en son "hâlâ oyunda" görüldüğü an (istemci yazamaz: sütun yetkisi verilmez).
alter table public.play_sessions add column last_seen_at timestamptz not null default now();
update public.play_sessions set last_seen_at = coalesce(ended_at, started_at);

create or replace function public.play_sessions_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    -- Aynı kullanıcının eşzamanlı istekleri sıraya girer: sınır ve tek açık oturum kuralı aşılamaz.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('play_sessions:' || new.user_id::text, 0));
    new.started_at := now();
    new.ended_at := null;
    if (select count(*) from public.play_sessions s
        where s.user_id = new.user_id and s.started_at > now() - interval '10 minutes') >= 20 then
      raise exception 'PLAY_SESSION_RATE' using errcode = 'P0001';
    end if;
    update public.play_sessions set ended_at = now() where user_id = new.user_id and ended_at is null;
  else
    -- 3 dakikadır sinyal yoksa (bağlantı koptu, bilgisayar kapandı) oturum son sinyalde bitmiş sayılır.
    new.ended_at := coalesce(old.ended_at,
      case when old.last_seen_at > now() - interval '3 minutes' then now() else old.last_seen_at end);
  end if;
  return new;
end $$;

create function public.touch_play_session() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.play_sessions set last_seen_at = now()
  where user_id = new.id and game_id = new.now_playing_game_id and ended_at is null;
  return null;
end $$;
revoke execute on function public.touch_play_session() from public, anon, authenticated;
create trigger touch_play_session after update of now_playing_seen_at on public.profiles
  for each row when (new.now_playing_game_id is not null and new.now_playing_game_id = old.now_playing_game_id)
  execute function public.touch_play_session();
