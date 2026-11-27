-- The hosted MCP server (spec remote-mcp, ADR 0009, PLAN D372). The `mcp` Edge Function is an OAuth 2.1
-- authorization server and an MCP resource in one. Its tables: registered clients, one grant per (account, client),
-- 60-second authorization codes, access and refresh tokens (only their SHA-256 hashes), and the one-time CSRF values
-- the approval page will post back. Only the function (service role) reaches the tables; owners list, rename,
-- narrow and revoke their grants through the security-definer functions below. Deleting the account deletes all of it.
-- min_client_schema stays: nothing an older app sends or reads changes.

create table public.agent_clients (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(name) between 1 and 100),
  redirect_uris text[] not null check (cardinality(redirect_uris) between 1 and 5),
  created_at    timestamptz not null default now(),
  -- Set when a grant is made with it. A client never used expires after a day (agent_clients_expire).
  used_at       timestamptz
);

create table public.agent_grants (
  id             uuid primary key default gen_random_uuid(),
  account_id     uuid not null references auth.users on delete cascade,
  client_id      uuid not null references public.agent_clients on delete cascade,
  name           text not null check (char_length(name) between 1 and 100),
  -- Stored closed under implication (src/domain/agentPermissions.ts): delete ⇒ write ⇒ add and read.
  scopes         text[] not null check (scopes <@ array['read', 'add', 'write', 'calendar', 'delete']
                   and (not 'delete' = any(scopes) or 'write' = any(scopes))
                   and (not 'write' = any(scopes) or (scopes @> array['add', 'read']))),
  confirm_delete boolean not null default true,
  created_at     timestamptz not null default now(),
  last_used_at   timestamptz,
  unique (account_id, client_id)
);

create table public.agent_codes (
  hash         text primary key,
  grant_id     uuid not null references public.agent_grants on delete cascade,
  redirect_uri text not null,
  challenge    text not null,
  resource     text not null,
  expires_at   timestamptz not null
);

create table public.agent_tokens (
  hash       text primary key,
  grant_id   uuid not null references public.agent_grants on delete cascade,
  kind       text not null check (kind in ('access', 'refresh')),
  resource   text not null,
  expires_at timestamptz not null,
  -- A refresh token is used once; presented again, the grant is revoked.
  used_at    timestamptz
);
create index agent_tokens_grant on public.agent_tokens (grant_id);

create table public.agent_csrf (
  hash       text primary key,
  account_id uuid not null references auth.users on delete cascade,
  expires_at timestamptz not null
);

alter table public.agent_clients enable row level security;
alter table public.agent_grants enable row level security;
alter table public.agent_codes enable row level security;
alter table public.agent_tokens enable row level security;
alter table public.agent_csrf enable row level security;
revoke all on public.agent_clients, public.agent_grants, public.agent_codes, public.agent_tokens, public.agent_csrf from public, anon, authenticated;

/* Drops clients never used within a day, and clients without grants unused for 30 days, with expired codes, tokens and CSRF values. */
create function public.agent_clients_expire() returns void
language sql security definer set search_path = '' as $$
  delete from public.agent_clients c where (c.used_at is null and c.created_at < now() - interval '1 day')
    or (c.used_at < now() - interval '30 days' and not exists (select 1 from public.agent_grants g where g.client_id = c.id));
  delete from public.agent_codes where expires_at < now();
  -- A used refresh token is kept until it would have expired, so a replay is still caught.
  delete from public.agent_tokens where expires_at < now();
  delete from public.agent_csrf where expires_at < now();
$$;

/*
 * The records an agent of `p_account` works on: the account's own rows of `p_tbl`, and for the shared tables the rows
 * of lists shared with it, as the account sees them (view_row), with the account's role ('owner', 'editor', 'viewer').
 * Activity is only the `created` entries, which say who made a task.
 */
create function public.agent_rows(p_account uuid, p_tbl text) returns table (id text, data jsonb, role text)
language sql stable security definer set search_path = '' as $$
  with owners as (
    select distinct s.owner_id from public.shares s join public.share_members m on m.share_id = s.id
    where m.account_id = p_account and m.status = 'active' and s.owner_id <> p_account),
  rows as (
    select r.id, r.data, 'owner'::text as role from public.sync_rows r where r.owner_id = p_account and r.tbl = p_tbl
    union all
    select r.id, public.view_row(r.owner_id, r.tbl, r.id, r.data, p_account),
      public.row_role(r.owner_id, r.tbl, r.id, r.data, p_account)
    from public.sync_rows r
    where r.owner_id in (select owner_id from owners) and r.tbl = p_tbl and p_tbl in ('lists', 'tasks', 'task_activity'))
  select x.id, x.data, x.role from rows x
  where x.data is not null and (p_tbl <> 'task_activity' or x.data->>'kind' = 'created')
  order by x.id;
$$;

-- ---------- the owner's own grants ----------

create function public.my_agents()
returns table (id uuid, name text, client_name text, scopes text[], confirm_delete boolean, created_at timestamptz, last_used_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select g.id, g.name, c.name, g.scopes, g.confirm_delete, g.created_at, g.last_used_at
  from public.agent_grants g join public.agent_clients c on c.id = g.client_id
  where g.account_id = auth.uid() order by g.created_at;
$$;

create function public.rename_agent(p_id uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.agent_grants set name = left(btrim(p_name), 100) where id = p_id and account_id = auth.uid();
  if not found then raise exception 'no_such_agent' using errcode = 'P0002'; end if;
end $$;

/* Narrowing only: widening needs the agent to ask again, through the approval page. */
create function public.narrow_agent(p_id uuid, p_scopes text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.agent_grants set scopes = p_scopes where id = p_id and account_id = auth.uid() and p_scopes <@ scopes;
  if not found then raise exception 'not_narrower' using errcode = '22023'; end if;
end $$;

create function public.revoke_agent(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.agent_grants where id = p_id and account_id = auth.uid();
$$;

revoke all on function public.agent_clients_expire(), public.agent_rows(uuid, text) from public, anon, authenticated;
revoke all on function public.my_agents(), public.rename_agent(uuid, text), public.narrow_agent(uuid, text[]), public.revoke_agent(uuid) from public, anon;
grant execute on function public.my_agents(), public.rename_agent(uuid, text), public.narrow_agent(uuid, text[]), public.revoke_agent(uuid) to authenticated;

-- D289: every migration bumps the schema version by one.
update public.server_meta set schema_version = 29;
