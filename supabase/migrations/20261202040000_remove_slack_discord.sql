-- Slack and Discord connectors removed: their links (and listings, which cascade), the Slack installs, and the source values.
delete from public.agent_approvals where source = 'chat' and grant_id in (select id::text from public.chat_links where source in ('slack', 'discord'));
delete from public.chat_links where source in ('slack', 'discord');
drop table if exists public.slack_installs;
alter table public.chat_links drop constraint chat_links_source_check;
alter table public.chat_links add constraint chat_links_source_check check (source in ('telegram'));
