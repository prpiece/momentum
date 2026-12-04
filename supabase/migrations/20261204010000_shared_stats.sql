-- Friends see your progress (D402): totals only, per group, each off until you turn it on in Friends.
-- `profiles.share_stats` holds the chosen groups. The app publishes its totals through `publish_stats`, which keeps
-- only those groups, and friends read them through `friend_stats`, which filters by the groups again (so turning one
-- off hides it at once) and answers accepted friends only. Nobody reads `shared_stats` directly.

alter table public.profiles add column share_stats text[] not null default '{}'
  check (share_stats <@ array['tasks', 'focus', 'streak']::text[]);

create table public.shared_stats (
  account_id uuid primary key references auth.users on delete cascade,
  data       jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.shared_stats enable row level security;
revoke all on public.shared_stats from public, anon, authenticated;
grant all on public.shared_stats to service_role;

/* A whole number in 0..1e6 from a JSON value, or null. */
create function public.stat_count(v jsonb) returns int
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(v) = 'number' and (v #>> '{}')::numeric between 0 and 1000000
    and (v #>> '{}')::numeric = floor((v #>> '{}')::numeric) then (v #>> '{}')::int end;
$$;

create function public.publish_stats(p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := public.me();
  groups text[] := coalesce((select p.share_stats from public.profiles p where p.id = me), '{}');
  clean jsonb := '{}';
begin
  if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'bad_value' using errcode = '23514'; end if;
  if 'tasks' = any(groups) and public.stat_count(p_data #> '{tasks,week}') is not null then
    clean := clean || jsonb_build_object('tasks', jsonb_build_object('week', public.stat_count(p_data #> '{tasks,week}')));
  end if;
  if 'focus' = any(groups) and public.stat_count(p_data #> '{focus,weekMin}') is not null then
    clean := clean || jsonb_build_object('focus', jsonb_build_object('weekMin', public.stat_count(p_data #> '{focus,weekMin}')));
  end if;
  if 'streak' = any(groups) and public.stat_count(p_data #> '{streak,current}') is not null and public.stat_count(p_data #> '{streak,best}') is not null then
    clean := clean || jsonb_build_object('streak', jsonb_build_object('current', public.stat_count(p_data #> '{streak,current}'), 'best', public.stat_count(p_data #> '{streak,best}')));
  end if;
  if not public.hit_rate('stats:' || me, 120, interval '1 hour') then raise exception 'too_many_requests' using errcode = '23514'; end if;
  insert into public.shared_stats as s (account_id, data, updated_at) values (me, clean, now())
  on conflict (account_id) do update set data = excluded.data, updated_at = now();
end $$;

/* A friend's shared groups and numbers; null unless you are friends. */
create function public.friend_stats(p_friend uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'groups', to_jsonb(p.share_stats),
    'data', coalesce((select jsonb_object_agg(e.key, e.value) from jsonb_each(s.data) e where e.key = any(p.share_stats)), '{}'),
    'updatedAt', s.updated_at)
  from public.profiles p
  left join public.shared_stats s on s.account_id = p.id
  where p.id = p_friend and public.is_friend(p_friend, public.me());
$$;

revoke all on function public.stat_count(jsonb), public.publish_stats(jsonb), public.friend_stats(uuid) from public, anon, authenticated;
grant execute on function public.publish_stats(jsonb), public.friend_stats(uuid) to authenticated;
