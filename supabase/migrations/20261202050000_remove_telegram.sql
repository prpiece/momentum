-- Telegram removed: no chats are left, so chat linking, listings and the daily digest go too. The webhook stays.
delete from public.agent_approvals where source = 'chat';
alter table public.agent_approvals drop constraint agent_approvals_source_check;
alter table public.agent_approvals add constraint agent_approvals_source_check check (source in ('remote', 'webhook'));

select cron.unschedule('digest');
delete from public.server_secrets where key in ('inbound_url', 'digest_secret');

drop function if exists public.run_digest(), public.due_digests(), public.create_link_code(), public.link_chat(text, text, text, text, jsonb),
  public.my_connections(), public.remove_connection(uuid), public.set_digest(uuid, time), public.set_connection_permission(uuid, text),
  public.set_connection_scopes(uuid, text[], boolean), public.first_seen(text);
drop table if exists public.chat_listings;
drop table if exists public.link_codes;
drop table if exists public.chat_links;
drop table if exists public.inbound_seen;
