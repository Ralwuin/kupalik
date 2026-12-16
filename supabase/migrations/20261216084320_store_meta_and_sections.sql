-- Steam mağazasının verdiği başlık görseli (yeni oyunlarda standart adres açılmıyor).
alter table public.games add column header_url text;

-- Profilde görünen vitrinler: kullanıcının seçtiği türler, seçtiği sırayla; her tür en fazla bir kez.
create function public.sections_valid(s jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(s) = 'array'
    and jsonb_array_length(s) <= 4
    and s <@ '["featured", "rarest", "platinums", "recent"]'::jsonb
    and (select count(distinct v) from jsonb_array_elements_text(s) v) = jsonb_array_length(s);
$$;

alter table public.profiles add column sections jsonb not null default '[]'::jsonb
  check (public.sections_valid(sections));
grant update (sections) on public.profiles to authenticated;
