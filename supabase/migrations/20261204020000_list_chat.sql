-- Chat for shared lists (D403). Online only, like task comments: no local table, no sync. The owner turns chat on
-- per list; then everyone on a share covering it reads and talks (viewers too), and editors may post command
-- results (the sender's app ran the command through its own store, under the usual share rules). Reached only
-- through the functions below; members learn of new messages through a broadcast on the list's channel (D401).

create table public.list_chats (
  owner_id   uuid not null references auth.users on delete cascade,
  list_id    text not null,
  created_at timestamptz not null default now(),
  primary key (owner_id, list_id)
);

create table public.list_messages (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references auth.users on delete cascade,
  list_id    text not null,
  author_id  uuid not null references auth.users on delete cascade,
  body       text not null check (char_length(body) between 1 and 2000),
  kind       text not null default 'text' check (kind in ('text', 'command')),
  created_at timestamptz not null default now()
);
create index list_messages_list on public.list_messages (owner_id, list_id, created_at desc);

alter table public.list_chats enable row level security;
alter table public.list_messages enable row level security;
revoke all on public.list_chats, public.list_messages from public, anon, authenticated;
grant all on public.list_chats, public.list_messages to service_role;

/* The namespace of a shared list the caller holds at least p_min on (null: none, or not shared). */
create function public.chat_owner(p_list text, p_min text) returns uuid
language sql stable security definer set search_path = '' as $$
  select x.o from (select public.container_owner(public.me(), 'list', p_list) as o) x
  where x.o is not null and public.is_shared(x.o, 'list', p_list) and public.can_access(x.o, p_list, p_min);
$$;

/* The list's owner turns chat on or off. Off keeps the messages, so turning it back on shows them again. */
create function public.set_list_chat(p_list text, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare o uuid := public.chat_owner(p_list, 'viewer');
begin
  if o is null or o <> public.me() then raise exception 'no_such_list' using errcode = 'P0002'; end if;
  if p_on then insert into public.list_chats (owner_id, list_id) values (o, p_list) on conflict do nothing;
  else delete from public.list_chats c where c.owner_id = o and c.list_id = p_list; end if;
end $$;

/* Whether chat is on, and the latest 200 messages, oldest first; null when the caller can't see the list. */
create function public.list_chat(p_list text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := public.me();
  o uuid := public.chat_owner(p_list, 'viewer');
  is_on boolean;
begin
  if o is null then return null; end if;
  is_on := exists (select 1 from public.list_chats c where c.owner_id = o and c.list_id = p_list);
  return jsonb_build_object('on', is_on, 'owner', o = me, 'messages', case when not is_on then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('id', m.id, 'author_id', m.author_id, 'handle', p.handle, 'display_name', p.display_name, 'avatar', p.avatar,
      'body', m.body, 'kind', m.kind, 'created_at', m.created_at, 'mine', m.author_id = me) order by m.created_at, m.id)
    from (select * from public.list_messages x where x.owner_id = o and x.list_id = p_list
          and (x.author_id = me or not public.is_blocked(x.author_id, me))
          order by x.created_at desc, x.id desc limit 200) m
    left join public.profiles p on p.id = m.author_id), '[]'::jsonb) end);
end $$;

create function public.post_list_message(p_list text, p_body text, p_kind text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.me();
  o uuid := public.chat_owner(p_list, case when p_kind = 'command' then 'editor' else 'viewer' end);
  m uuid;
begin
  if p_kind is null or p_kind not in ('text', 'command') then raise exception 'bad_value' using errcode = '23514'; end if;
  if o is null then raise exception 'no_such_list' using errcode = 'P0002'; end if;
  if not exists (select 1 from public.list_chats c where c.owner_id = o and c.list_id = p_list) then raise exception 'chat_off' using errcode = '23514'; end if;
  if p_body is null or char_length(btrim(p_body)) not between 1 and 2000 then raise exception 'bad_value' using errcode = '23514'; end if;
  if not public.hit_rate('chat:' || me, 300, interval '1 hour') then raise exception 'too_many_messages' using errcode = '23514'; end if;
  insert into public.list_messages (owner_id, list_id, author_id, body, kind) values (o, p_list, me, btrim(p_body), p_kind) returning id into m;
  return m;
end $$;

/* Messages go after 180 days, and with their list once it no longer exists or was deleted 30 days ago. */
create function public.purge_list_messages() returns void
language sql security definer set search_path = '' as $$
  delete from public.list_messages m
  where m.created_at < now() - interval '180 days'
    or not exists (select 1 from public.sync_rows r where r.owner_id = m.owner_id and r.tbl = 'lists' and r.id = m.list_id
                   and coalesce(public.try_instant(r.data->>'deleted_at') > now() - interval '30 days', true));
  delete from public.list_chats c
  where not exists (select 1 from public.sync_rows r where r.owner_id = c.owner_id and r.tbl = 'lists' and r.id = c.list_id
                    and coalesce(public.try_instant(r.data->>'deleted_at') > now() - interval '30 days', true));
$$;
revoke all on function public.chat_owner(text, text), public.purge_list_messages() from public, anon, authenticated;
grant execute on function public.purge_list_messages() to service_role;
select cron.schedule('purge-list-messages', '33 3 * * *', 'select public.purge_list_messages()');

revoke all on function public.set_list_chat(text, boolean), public.list_chat(text), public.post_list_message(text, text, text) from public, anon;
grant execute on function public.set_list_chat(text, boolean), public.list_chat(text), public.post_list_message(text, text, text) to authenticated;
