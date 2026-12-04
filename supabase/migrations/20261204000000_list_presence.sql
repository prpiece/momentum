-- Live presence in shared lists (D401). Members with the same shared list open join the private Realtime
-- channel `list:<list id>` and track which task they have open; nothing is written to tables. Only members of a
-- share covering the list (viewers included) may join, send or receive on it.

create function public.list_channel_ok(p_list text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select public.is_shared(x.o, 'list', p_list) and public.can_access(x.o, p_list, 'viewer')
    from (select public.container_owner(auth.uid(), 'list', p_list) as o) x
    where x.o is not null), false);
$$;
revoke all on function public.list_channel_ok(text) from public, anon, authenticated;
grant execute on function public.list_channel_ok(text) to authenticated;

create policy list_channel_read on realtime.messages for select to authenticated using (
  realtime.messages.extension in ('presence', 'broadcast')
  and split_part((select realtime.topic()), ':', 1) = 'list'
  and public.list_channel_ok(split_part((select realtime.topic()), ':', 2))
);
create policy list_channel_write on realtime.messages for insert to authenticated with check (
  realtime.messages.extension in ('presence', 'broadcast')
  and split_part((select realtime.topic()), ':', 1) = 'list'
  and public.list_channel_ok(split_part((select realtime.topic()), ':', 2))
);
