/* Audit hardening: shorter MCP client expiry, no device deletes, atomic backup cap, per-caller report uploads. */

-- Unused MCP clients expire after an hour (was a day).
create or replace function public.agent_clients_expire() returns void
language sql security definer set search_path = '' as $$
  delete from public.agent_clients c where (c.used_at is null and c.created_at < now() - interval '1 hour')
    or (c.used_at < now() - interval '30 days' and not exists (select 1 from public.agent_grants g where g.client_id = c.id));
  delete from public.agent_codes where expires_at < now();
  delete from public.agent_tokens where expires_at < now();
  delete from public.agent_csrf where expires_at < now();
$$;

-- Deleting your own device row reset last_seq and replayed an old outbox. No client code deletes devices.
revoke delete on public.devices from authenticated;

-- backups_room() reads, the insert follows: parallel uploads could pass together. Serialize per owner and recount.
create or replace function public.backups_cap() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.bucket_id = 'backups' then
    perform pg_advisory_xact_lock(hashtext('backups:' || (storage.foldername(new.name))[1]));
    if (select count(*) from storage.objects o where o.bucket_id = 'backups' and (storage.foldername(o.name))[1] = (storage.foldername(new.name))[1]) >= 70 then
      raise exception 'backup_limit' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.backups_cap() from public, anon, authenticated;
drop trigger if exists backups_cap on storage.objects;
create trigger backups_cap before insert on storage.objects for each row execute function public.backups_cap();

-- Report uploads: 10 an hour per caller (account or IP), 400 an hour across everyone as the backstop.
create or replace function public.report_upload_ok() returns boolean
language sql security definer set search_path = '' as $$
  select public.hit_rate('report:upload', 400, interval '1 hour')
    and public.hit_rate('report:upload:' || coalesce(auth.uid()::text,
      current_setting('request.headers', true)::json->>'cf-connecting-ip',
      current_setting('request.headers', true)::json->>'x-forwarded-for', 'anon'), 10, interval '1 hour');
$$;
