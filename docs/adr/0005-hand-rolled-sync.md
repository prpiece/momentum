# Sync is hand-rolled: field patches ordered by the server

Clients keep a queue of field-level patches (only the fields that changed), push them to Supabase, and pull every change since their last server cursor. The server stamps versions in the order patches arrive, and keeps the newest edit of each field by its edit time. That time comes from the device, corrected by the device's clock error as measured against the server (D365) and clamped to at most five minutes ahead of the server, so a wrong clock can't decide a clash. So two people editing different fields of the same task both keep their edits, and only a true same-field clash loses one. Exceptions: count-goal habit check-ins are summed increments, and detached occurrences have deterministic ids. We rejected PowerSync and ElectricSQL (no client for Tauri's SQLite plugin, plus extra infrastructure) and CRDTs (far more machinery than a planner's conflicts need). Correctness rests on the multi-client simulation test (D162), not on the library.

## Amended by D342 (2026-11-16)

Same-field conflicts are no longer decided by arrival order. The server keeps a per-field edit time and drops a patch's field when its stored stamp is newer, so the last edit wins. Device clocks are used only for that stamp, clamped to server time plus 5 minutes, so a clock set far ahead cannot win for good. Patches from apps that send no time (v1.2.3 and older) still apply and are stamped with server time.

## Amended by D365 (2026-11-27)

Each push reply carries the server's time. The device keeps its clock offset (server minus device, measured at the request's midpoint) and adds it to every edit time it sends, including edits queued before it knew the offset. A device that has never reached the server sends its own times and relies on the clamp. A task's soft delete applies only when it is stamped after every other field edit on the task; an edit stamped after the delete brings the task out of the Trash. A purge stays final.
