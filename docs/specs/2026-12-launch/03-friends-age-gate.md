# Friends are 16+

Momentum task: "Friends features for 16 and over only" (launch). Decisions: D227, D407.

## Problem Statement

Accounts are open from 13 (`site/terms.html:29`, the sign-in checkbox "I'm 13 or older…" in `src/features/settings/AccountSection.tsx:80` and `mobile/src/app/account.tsx:85`). Friends now include online status, profile pictures, shared progress, focus together and check-in buddies, which makes them a social feature. The owner decided friends are for people 16 and over. Everything else, sync included, stays open to anyone with an account.

## Solution

The first time someone opens Friends, they confirm they're 16 or older. The server records that once per account. Until it's recorded, the server refuses every friends action and treats the account as having no friends, so no client can get around it.

## User Stories

1. As a new user aged 13–15, I want to sign up, sync and share lists as before, so that the age rule only touches friends.
2. As a user opening Friends for the first time, I want a short screen, "Friends is for people 16 and over", with "I'm 16 or older" and "Not now", so that I can choose.
3. As a user who picks "Not now", I want Friends to keep showing that screen and nothing else, so that there's no half-working state.
4. As a user who confirms, I want Friends to open straight away and never ask again on any device, so that I'm asked once.
5. As an existing user with friends from before this change, I want the same screen once, and my friends back as soon as I confirm, so that nothing is lost.
6. As a user whose friend hasn't confirmed yet, I want that friend hidden from my list, presence, progress and buddies until they do, so that no data reaches an unconfirmed account.
7. As an unconfirmed user, I want invite links to friends to open the same screen instead of failing, so that I understand why.
8. As a user, I want sending a task to a friend, focus together and buddies to follow the same rule, since they're friends features.
9. As a user, I want list sharing (by invite to a list) to work without the friends confirmation, so that study groups under 16 can still share a list.
10. As a reader of the terms and privacy pages, I want them to say accounts are 13+ and friends features 16+, so that the rule is written down.

## Implementation Decisions

**Server** (new migration):
- `profiles.friends_ok_at timestamptz null`. Clients can't write it: extend `profiles_guard` / `profiles_guard_insert` so a client update or insert that changes it is refused.
- `confirm_friends_age()`: `security definer`, starts with `public.me()`, sets `friends_ok_at = now()` when null, returns it. Idempotent.
- A helper `friends_ok(uuid) returns boolean` (not callable by clients, like `is_friend`).
- `is_friend(x, y)` (defined in `supabase/migrations/20261114010000_friends.sql`, check for later versions) returns false unless both `friends_ok(x)` and `friends_ok(y)`. `presence_visible`, `focus_visible`, send-task, buddies and stats go through it, so that one change hides most of it both ways. `profile_visible` (latest in `20261114020000_shares.sql`) and `my_friends` read `friendships` directly: give each the same rule, and grep the migrations for any other direct read of `friendships`. Keep `profile_visible` true for share members, so shared lists still show who's in them.
- `request_friend`, `respond_friend` (accepting), `befriend`, `redeem_invite`, `create_friend_invite`, `find_profile` (latest versions mostly in `20261116040000_social_links_blocks.sql`; `profiles_guard` in `20261116010000_social_hardening.sql`): raise `friends_age` when the caller hasn't confirmed. A request to someone who hasn't confirmed fails the same way as to someone who doesn't allow requests, so it reveals nothing about their age.
- Shares (`createShare`, `inviteToShare`) are not changed.

**Shared client code:** `src/lib/sync/social.ts` gains `confirmFriendsAge()` and `friendsAgeStatus()` (reads the caller's own `profiles.friends_ok_at`). The social store (`src/stores/social.ts`) has no profile loading today: call `friendsAgeStatus()` when the store loads after sign-in and expose `friendsOk: boolean | null` (null while loading). Errors with code `friends_age` show the gate screen, not a toast.

**Desktop:** `src/features/friends/FriendsView.tsx` renders a `FriendsAgeGate` component (one file in `src/features/friends/`) while `friendsOk === false`: heading, one sentence, the blue "I'm 16 or older" button and a plain "Not now" that goes back. Invite-link handling (`InviteLinks`) shows the gate first when unconfirmed. Friend pickers elsewhere (send to friend, buddies, share to friend) list nobody and link to Friends while unconfirmed.

**Phone:** `mobile/src/app/friends.tsx` and `mobile/src/app/focus.tsx` (focus together) show the same gate.

**Text:**
- Sign-in checkboxes keep "I'm 13 or older".
- `site/terms.html`: "You must be at least 13 to create an account, and at least 16 to use friends features (adding friends, online status, shared progress, focus together and buddies)."
- `site/privacy.html` (the age line near line 100): add that the confirmation date is stored with the profile.
- The `FEATURES` entry "Add friends" (`src/domain/features.ts`): howTo mentions 16+.

## Testing Decisions

- **Server seam:** `supabase/tests/friends_age.test.ts`, using the helpers in `supabase/tests/friends.test.ts`. Two accounts already friends; one unconfirmed: each RPC (`my_friends`, presence, stats, send task, set buddies, request, redeem invite) behaves as if they aren't friends, both ways. After `confirm_friends_age()` on both, everything is back. A client `update profiles set friends_ok_at` is refused. Sharing a list works unconfirmed.
- **Client:** a store test that a `friends_age` error sets `friendsOk = false`.
- **Real app:** a fresh account sees the gate, confirms, adds a friend; on a second device the gate never shows.

## Out of Scope

- Verifying age (ID, date of birth). It's self-declared, like the 13+ checkbox.
- Leaderboards or public profiles.
- Changing the account age (13+).

## Further Notes

- **Legal question for the owner (not code):** Australia's social media minimum age law asks age-restricted platforms to take "reasonable steps", which may mean more than self-declaration. Whether Momentum's friends features fall under it needs a check before launch. This spec does the self-declared gate either way.
- Open questions, with defaults:
  1. Show the gate in the sidebar's Friends item, or only inside the view? Default: only inside the view.
  2. Can a user undo the confirmation? Default: no; contact support.
