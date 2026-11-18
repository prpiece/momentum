-- AUTH: a password set while the email is unconfirmed must never survive confirmation.
-- The app signs in by email code only. Without this, password /signup(victim@x.com) leaves an unconfirmed user holding
-- the attacker's password; when the victim later confirms by code, GoTrue may keep that password (depends on version).
-- So confirming a signed-up account without setting a password clears any that is there.
-- Admin-created confirmed users (tests) and admin confirm+password in one update are untouched.
-- Only a self-service sign-up is cleared: GoTrue sent it a confirmation (confirmation_sent_at), so whoever signed
-- up chose the password, not necessarily the owner of the address. An admin-created user (service role, no
-- confirmation sent) keeps its password; GoTrue inserts even a pre-confirmed one unconfirmed and confirms it after.
-- While unconfirmed, a password can't sign in (enable_confirmations), so nothing needs clearing on insert.
create or replace function public.clear_unconfirmed_password() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.email_confirmed_at is null and new.email_confirmed_at is not null
     and old.confirmation_sent_at is not null
     and new.encrypted_password is not distinct from old.encrypted_password then
    new.encrypted_password := '';
  end if;
  return new;
end $$;

drop trigger if exists clear_unconfirmed_password on auth.users;
create trigger clear_unconfirmed_password before update of email_confirmed_at on auth.users
  for each row execute function public.clear_unconfirmed_password();

update public.server_meta set schema_version = 16;
