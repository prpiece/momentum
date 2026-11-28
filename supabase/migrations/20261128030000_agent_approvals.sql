-- Agent approvals and connection access (agent-permissions spec "Approvals", PLAN D379; amends D370's ask-as-allow).
-- A remote agent's or a chat's request that asks first files a row here through `agent_ask` (the `mcp` and
-- `inbound` functions, service role). The account's devices hear about it through social_pings, list it with
-- `my_approvals` and answer with `answer_approval`. An approval is single-use, bound to the grant and the exact
-- request (`request_key` is the SHA-256 of what the function sends), and lasts ten minutes, as does the run it
-- allows. A decline is remembered for a day, so a retry loop doesn't ask again. Same steps as
-- src/domain/agentApprovals.ts `askStep`.
-- Chat links and the webhook get their scopes set directly (the Settings access picker); `permission` follows for
-- older apps. min_client_schema stays: nothing an older app sends or reads changes.

create table public.agent_approvals (
  id          uuid primary key default gen_random_uuid(),
  account_id  uuid not null references auth.users on delete cascade,
  source      text not null check (source in ('remote', 'chat', 'webhook')),
  -- agent_grants.id, chat_links.id or 'webhook'.
  grant_id    text not null check (char_length(grant_id) between 1 and 100),
  name        text not null check (char_length(name) between 1 and 100),
  request_key text not null check (char_length(request_key) = 64),
  summary     text not null check (char_length(summary) between 1 and 300),
  status      text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  unique (account_id, grant_id, request_key)
);
alter table public.agent_approvals enable row level security;
revoke all on public.agent_approvals from public, anon, authenticated;

/*
 * One asking request. Returns 'approved' (the caller runs it; the approval is used up), 'pending' (filed now or
 * earlier; the devices are pinged when it is new) or 'declined', with the approval's id.
 */
create function public.agent_ask(p_account uuid, p_source text, p_grant text, p_name text, p_key text, p_summary text)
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
  insert into public.agent_approvals as a (account_id, source, grant_id, name, request_key, summary, expires_at)
    values (p_account, p_source, p_grant, left(coalesce(nullif(btrim(p_name), ''), 'Agent'), 100), v_key, left(p_summary, 300), now() + interval '10 minutes')
    on conflict (account_id, grant_id, request_key) do update set name = a.name
    returning a.id, a.status into r.id, r.status;
  perform public.social_ping(array[p_account]);
  return query select r.id, r.status;
end $$;

/* The account's unanswered approvals, oldest first. */
create function public.my_approvals()
returns table (id uuid, source text, name text, summary text, created_at timestamptz, expires_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select a.id, a.source, a.name, a.summary, a.created_at, a.expires_at from public.agent_approvals a
  where a.account_id = public.me() and a.status = 'pending' and a.expires_at > now() order by a.created_at;
$$;

/* Approve (the agent then has ten minutes to retry) or decline. The other devices drop the prompt. */
create function public.answer_approval(p_id uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.agent_approvals set status = case when p_approve then 'approved' else 'declined' end,
    expires_at = case when p_approve then now() + interval '10 minutes' else expires_at end
  where id = p_id and account_id = public.me() and status = 'pending' and expires_at > now();
  if not found then raise exception 'no_such_approval' using errcode = 'P0002'; end if;
  perform public.social_ping(array[public.me()]);
end $$;

-- ---------- chat and webhook access (the Settings access picker) ----------

/* Scopes as the decision module stores them: known, and closed under delete ⇒ write ⇒ add and read. */
create function public.scopes_closed(p text[]) returns boolean
language sql immutable set search_path = '' as $$
  select p is not null and p <@ array['read', 'add', 'write', 'calendar', 'delete']
    and (not 'delete' = any(p) or 'write' = any(p)) and (not 'write' = any(p) or p @> array['add', 'read']);
$$;

drop function public.my_connections();
create function public.my_connections()
returns table (id uuid, source text, label text, digest_time time, created_at timestamptz, permission text, scopes text[], confirm_delete boolean)
language sql stable security definer set search_path = '' as $$
  select l.id, l.source, l.label, l.digest_time, l.created_at, l.permission, l.scopes, l.confirm_delete from public.chat_links l
  where l.account_id = public.me() order by l.created_at;
$$;

/* `permission` follows for older apps: editing is "full". A chat that can't read sends no Digest. */
create function public.set_connection_scopes(p_id uuid, p_scopes text[], p_confirm_delete boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.scopes_closed(p_scopes) then raise exception 'bad_value' using errcode = '22023'; end if;
  update public.chat_links set scopes = p_scopes, confirm_delete = coalesce(p_confirm_delete, true),
    permission = case when 'write' = any(p_scopes) then 'full' else 'add' end,
    digest_time = case when 'read' = any(p_scopes) then digest_time end
  where id = p_id and account_id = public.me();
end $$;

/* The webhook's access, or null when there's no webhook. */
create function public.webhook_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('scopes', w.scopes, 'confirm_delete', w.confirm_delete) from public.webhooks w where w.account_id = public.me();
$$;

create function public.set_webhook_scopes(p_scopes text[], p_confirm_delete boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.scopes_closed(p_scopes) then raise exception 'bad_value' using errcode = '22023'; end if;
  update public.webhooks set scopes = p_scopes, confirm_delete = coalesce(p_confirm_delete, true),
    permission = case when 'write' = any(p_scopes) then 'full' else 'add' end
  where account_id = public.me();
end $$;

revoke all on function public.agent_ask(uuid, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.my_approvals(), public.answer_approval(uuid, boolean), public.scopes_closed(text[]), public.my_connections(),
  public.set_connection_scopes(uuid, text[], boolean), public.webhook_access(), public.set_webhook_scopes(text[], boolean) from public, anon;
grant execute on function public.my_approvals(), public.answer_approval(uuid, boolean), public.my_connections(),
  public.set_connection_scopes(uuid, text[], boolean), public.webhook_access(), public.set_webhook_scopes(text[], boolean) to authenticated;
grant execute on function public.agent_ask(uuid, text, text, text, text, text) to service_role;

-- D289: every migration bumps the schema version by one.
update public.server_meta set schema_version = 32;
