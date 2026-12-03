-- Friends see who is online (D399). A signed-in app touches its row about once a minute; a friend counts as
-- online while the row is under two minutes old. Seen by accepted friends only, and only with share_presence
-- on (the default; Friends → "Show friends when I'm online" turns it off). No delete on turning it off:
-- Realtime sends DELETE events to every user (SYNC-15); the read policy hides the row instead.

alter table public.profiles add column share_presence boolean not null default true;

create table public.presence (
  account_id uuid primary key references auth.users on delete cascade,
  seen_at    timestamptz not null default now()
);

create function public.touch_presence() returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.me();
begin
  if not coalesce((select p.share_presence from public.profiles p where p.id = me), true) then return; end if;
  insert into public.presence as x (account_id, seen_at) values (me, now())
  on conflict (account_id) do update set seen_at = now();
end $$;

create function public.presence_visible(p_account uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_account = auth.uid() or (public.is_friend(p_account, auth.uid())
    and coalesce((select p.share_presence from public.profiles p where p.id = p_account), true));
$$;

alter table public.presence enable row level security;
revoke all on public.presence from anon, authenticated;
grant select on public.presence to authenticated;
create policy presence_read on public.presence for select to authenticated using (public.presence_visible(account_id));
revoke all on function public.touch_presence(), public.presence_visible(uuid) from public, anon, authenticated;
grant execute on function public.touch_presence(), public.presence_visible(uuid) to authenticated;

alter publication supabase_realtime add table public.presence;
