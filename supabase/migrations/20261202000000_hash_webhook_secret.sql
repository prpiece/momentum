-- Store sha256(secret) for the personal webhook instead of the secret itself. The plaintext is shown once, at creation.
alter table public.webhooks add column secret_hash text;
update public.webhooks set secret_hash = encode(extensions.digest(secret, 'sha256'), 'hex');
alter table public.webhooks
  alter column secret_hash set not null,
  add constraint webhooks_secret_hash_key unique (secret_hash),
  drop column secret;

create or replace function public.create_webhook() returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.me();
  s text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  insert into public.webhooks (account_id, secret_hash) values (me, encode(extensions.digest(s, 'sha256'), 'hex'))
  on conflict (account_id) do update set secret_hash = excluded.secret_hash, created_at = now();
  return s;
end $$;
