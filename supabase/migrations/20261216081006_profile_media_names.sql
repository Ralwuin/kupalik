-- Profil görselleri: kullanıcı kendi klasörüne yalnızca iki dosya yazabilir (kapak ve profil fotoğrafı);
-- herkese açık kovaya sınırsız dosya yüklenip depolama kotası tüketilemesin.
drop policy "profile media insert own" on storage.objects;
drop policy "profile media update own" on storage.objects;

create policy "profile media insert own" on storage.objects for insert to authenticated
  with check (bucket_id = 'profile-media'
    and name in ((select auth.uid())::text || '/cover.webp', (select auth.uid())::text || '/avatar.webp'));
create policy "profile media update own" on storage.objects for update to authenticated
  using (bucket_id = 'profile-media'
    and name in ((select auth.uid())::text || '/cover.webp', (select auth.uid())::text || '/avatar.webp'))
  with check (bucket_id = 'profile-media'
    and name in ((select auth.uid())::text || '/cover.webp', (select auth.uid())::text || '/avatar.webp'));
