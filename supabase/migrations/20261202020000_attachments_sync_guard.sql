-- Hardening: (1) a note image can only be uploaded by the account that owns the object, and only while
-- that account can see a task referencing the name (so the object owner, which the read policy checks, is
-- the uploader). (2) sync_rows shape guard for tasks, on every write path (sync_push and push_shared).

drop policy attachments_write on storage.objects;
create policy attachments_write on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments'
              and (public.attachment_access(name, 'editor')
                   or (owner_id = (select auth.uid())::text
                       and public.note_attachment_access(name, 'editor', (select auth.uid())::text)))
              and public.storage_used() < (public.plan_limits((select auth.uid()))->>'storage_bytes')::bigint);

-- Table name and object-shaped data are already CHECKs; this adds the task title type and length.
create function public.sync_rows_shape() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.tbl = 'tasks' and new.data ? 'title'
     and (jsonb_typeof(new.data->'title') not in ('string', 'null') or char_length(coalesce(new.data->>'title', '')) > 10000) then
    raise exception 'bad_title' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.sync_rows_shape() from public, anon, authenticated;
create trigger sync_rows_shape before insert or update on public.sync_rows
  for each row execute function public.sync_rows_shape();
