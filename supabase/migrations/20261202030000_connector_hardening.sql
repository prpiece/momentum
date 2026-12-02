/* Chat-connector hardening: longer link codes, per-sender code guessing budget, replay dedupe,
   and pending approvals that can't pile up or outlive their grant. */

-- ---------- link codes: 10 characters from an unambiguous 32-letter alphabet; old 8-digit codes still work until they expire ----------
alter table public.link_codes drop constraint link_codes_code_check;
alter table public.link_codes add constraint link_codes_code_check check (code ~ '^(\d{8}|[A-HJ-NP-Z2-9]{10})$');

create or replace function public.create_link_code() returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.me();
  c text;
begin
  delete from public.link_codes where account_id = me or expires_at < now();
  loop
    select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', (get_byte(b, i) & 31) + 1, 1), '' order by i) into c
    from extensions.gen_random_bytes(10) as b, generate_series(0, 9) as i;
    begin
      insert into public.link_codes (code, account_id, expires_at) values (c, me, now() + interval '10 minutes');
      return c;
    exception when unique_violation then
      -- another account holds this code right now: draw again
    end;
  end loop;
end $$;

/* As in 20261118090000: the sender's own budget is counted first (now 10 an hour), the global ceiling only for senders under it (now 2000 a minute). */
create or replace function public.link_chat(p_code text, p_source text, p_external text, p_label text, p_reply jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  acct uuid;
begin
  if not public.hit_rate('link:' || left(p_source || ':' || p_external, 100), 10, interval '1 hour') then return null; end if;
  if not public.hit_rate('link:all', 2000, interval '1 minute') then return null; end if;
  delete from public.link_codes where code = upper(p_code) and expires_at > now() returning account_id into acct;
  if acct is null then return null; end if;
  insert into public.chat_links (account_id, source, external_id, label, reply) values (acct, p_source, p_external, p_label, p_reply)
  on conflict (source, external_id) do update set account_id = excluded.account_id, label = excluded.label,
    reply = excluded.reply, digest_time = null, digest_sent = null, permission = 'add';
  return acct;
end $$;

-- ---------- replay dedupe: true the first time a key is seen within an hour ----------
create table public.inbound_seen (key text primary key, seen_at timestamptz not null default now());
create index inbound_seen_at on public.inbound_seen (seen_at);
alter table public.inbound_seen enable row level security;
revoke all on public.inbound_seen from public, anon, authenticated;

create function public.first_seen(p_key text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  delete from public.inbound_seen where seen_at < now() - interval '1 hour';
  insert into public.inbound_seen (key) values (left(p_key, 100)) on conflict do nothing;
  get diagnostics n = row_count;
  return n = 1;
end $$;
revoke all on function public.first_seen(text) from public, anon, authenticated;
grant execute on function public.first_seen(text) to service_role;

-- ---------- approvals: 5 pending per grant, and gone with the grant ----------
create or replace function public.agent_ask(p_account uuid, p_source text, p_grant text, p_name text, p_key text, p_summary text)
returns table (id uuid, status text)
language plpgsql security definer set search_path = '' as $$
declare
  v_key text := encode(sha256(convert_to(p_key, 'UTF8')), 'hex');
  r public.agent_approvals;
begin
  delete from public.agent_approvals a where a.account_id = p_account
    and ((a.status = 'declined' and a.created_at < now() - interval '1 day') or (a.status <> 'declined' and a.expires_at <= now()));
  select * into r from public.agent_approvals a where a.account_id = p_account and a.grant_id = p_grant and a.request_key = v_key for update;
  if found then
    if r.status = 'approved' then delete from public.agent_approvals a where a.id = r.id; end if;
    return query select r.id, r.status;
    return;
  end if;
  if (select count(*) from public.agent_approvals a where a.account_id = p_account and a.grant_id = p_grant and a.status = 'pending') >= 5 then
    raise exception 'too_many_pending' using errcode = '54000';
  end if;
  insert into public.agent_approvals as a (account_id, source, grant_id, name, request_key, summary, expires_at)
    values (p_account, p_source, p_grant, left(coalesce(nullif(btrim(p_name), ''), 'Agent'), 100), v_key, left(p_summary, 300), now() + interval '10 minutes')
    on conflict (account_id, grant_id, request_key) do update set name = a.name
    returning a.id, a.status into r.id, r.status;
  perform public.social_ping(array[p_account]);
  return query select r.id, r.status;
end $$;

create or replace function public.create_webhook() returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.me();
  s text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  delete from public.agent_approvals where account_id = me and grant_id = 'webhook';
  insert into public.webhooks (account_id, secret_hash) values (me, encode(extensions.digest(s, 'sha256'), 'hex'))
  on conflict (account_id) do update set secret_hash = excluded.secret_hash, created_at = now();
  return s;
end $$;

create or replace function public.delete_webhook() returns void
language sql security definer set search_path = '' as $$
  delete from public.agent_approvals where account_id = public.me() and grant_id = 'webhook';
  delete from public.webhooks where account_id = public.me();
$$;

create or replace function public.remove_connection(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.agent_approvals where account_id = public.me() and grant_id = p_id::text;
  delete from public.chat_links where id = p_id and account_id = public.me();
$$;
