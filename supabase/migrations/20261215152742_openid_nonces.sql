-- Steam OpenID yanıtlarını tek kullanımlık yapar (eski bir giriş bağlantısının tekrar kullanılmasına karşı).
create table public.used_openid_nonces (
  nonce text primary key,
  used_at timestamptz not null default now()
);
alter table public.used_openid_nonces enable row level security;
revoke all on public.used_openid_nonces from anon, authenticated;
grant all on public.used_openid_nonces to service_role;
