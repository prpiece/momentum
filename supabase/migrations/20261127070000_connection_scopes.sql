-- Connection scopes (agent-permissions spec, PLAN D370; amends D288). Chat links and the webhook gain `scopes`
-- (read, add, write, calendar, delete, stored closed under implication) and `confirm_delete`. The `inbound`
-- function decides with them on every command through the shared decision module.
-- Older apps still read and write `permission` (my_connections, set_connection_permission, webhook_permission,
-- set_webhook_permission) and link_chat still sets it, so a trigger keeps `scopes` following `permission`:
-- add becomes {add}; full becomes {read, add, write, delete} with the delete confirmation on, as D287 allowed.
-- min_client_schema stays: nothing an older app sends or reads changes.

alter table public.chat_links
  add column scopes text[] check (scopes <@ array['read', 'add', 'write', 'calendar', 'delete']),
  add column confirm_delete boolean not null default true;
alter table public.webhooks
  add column scopes text[] check (scopes <@ array['read', 'add', 'write', 'calendar', 'delete']),
  add column confirm_delete boolean not null default true;

/* A row without scopes, or a permission change that didn't set scopes too, takes the permission's scopes. */
create function public.connection_scopes() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.scopes is null
    or (tg_op = 'UPDATE' and new.permission is distinct from old.permission and new.scopes is not distinct from old.scopes) then
    new.scopes := case new.permission when 'full' then array['read', 'add', 'write', 'delete'] else array['add'] end;
  end if;
  return new;
end $$;

create trigger chat_links_scopes before insert or update on public.chat_links
  for each row execute function public.connection_scopes();
create trigger webhooks_scopes before insert or update on public.webhooks
  for each row execute function public.connection_scopes();

-- The trigger fills in the existing rows.
update public.chat_links set scopes = null;
update public.webhooks set scopes = null;
alter table public.chat_links alter column scopes set not null;
alter table public.webhooks alter column scopes set not null;

revoke all on function public.connection_scopes() from public, anon, authenticated;

-- D289: every migration bumps the schema version by one.
update public.server_meta set schema_version = 27;
