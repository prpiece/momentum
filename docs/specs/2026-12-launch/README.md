# Launch build brief: paid plans and the features they sell

This brief tells you what to build, in what order, and how to know it's done. Read it before any spec file in this folder.

## Who this is for

You are an AI coding agent working in this repo (`C:\dev\momentum`). The owner wrote these specs with another agent on 2026-12-04. They're grounded in the code as it stood that day: file paths and names were checked, but re-check them before you edit, because other work lands in parallel.

## Read first, in this order

1. `CLAUDE.md`: commands, architecture rules, design tokens, conventions. Every rule there applies.
2. `AGENTS.md`: reading pointers.
3. `PLAN.md` decisions (search for the D-number) D225–D226 (sync), D266 (Pro), D345 (calendar sync), D369–D374 (auto-plan, study mode), D372 (hosted MCP), and D404–D410 (this launch, at the end of the log).
4. `docs/specs/v1.5-pro.md` and `docs/specs/2026-11-27-roadmap/payments-lemon-squeezy.md`. Spec 02 replaces Lemon Squeezy with Paddle but keeps their rules (state machine, nothing is ever deleted, idempotent webhooks).
5. The spec you're about to build.

## What we sell

| | Free | Pro | Pro + AI |
|---|---|---|---|
| Every local feature, CLI and local MCP | Yes | Yes | Yes |
| Friends features (16+ only) | Yes | Yes | Yes |
| Synced devices | 2 | Unlimited | Unlimited |
| Members per shared list | 3 | 25 | 25 |
| Attachment storage | 100 MB | 10 GB | 10 GB |
| Cloud backups kept | up to 7 | up to 90 | up to 90 |
| Change history kept | 90 days | 1 year | 1 year |
| Two-way Google/Outlook calendar sync | No | Yes | Yes |
| School sync (Canvas, Google Classroom) | No | Yes | Yes |
| Hosted MCP | No | Yes | Yes |
| Web app | No | Yes | Yes |
| Built-in AI (study plans, weekly review) | No | No | Monthly allowance |

Prices are not final (about $3.99 and $7.99 a month). They live in Paddle, never in code.

## The specs, in build order

| # | Spec | Depends on | Size |
|---|---|---|---|
| 01 | [Plans and limits](01-plans-and-limits.md): real `plan_limits`, device limit, per-plan gates | nothing | L |
| 02 | [Paddle payments](02-paddle-payments.md): checkout, webhook, billing portal, plan changes | 01 | L |
| 03 | [Friends are 16+](03-friends-age-gate.md) | nothing | M |
| 04 | [Built-in AI](04-built-in-ai.md): study plans from course material, AI weekly review | 01 | L |
| 05 | [School sync](05-school-sync.md): Canvas and Google Classroom | 01 | L |
| 06 | Web app: build `docs/specs/2026-11-27-roadmap/web-app.md` as written, plus the Pro gate defined in spec 01 | 01 | L |

03 can run in parallel with 01. 04 and 05 can run in parallel once 01 is merged. Build 02 before launch, but 04 and 05 don't need it: spec 01's development override gives every account Pro + AI.

Not in scope here: email capture (dropped, D404), extra themes and icons (undecided), Moodle and Blackboard (later or never, spec 05).

## How to work

- **One branch per spec**, cut from `main`, named `launch/<nn>-<slug>`. One commit per finished spec, or per phase inside a large one. Stage files by explicit path, never `git add -A`.
- **Test first for logic.** Pure logic goes in `src/domain/` with a `*.test.ts` beside it. Server rules are tested in `supabase/tests/*.test.ts` (`npm run test:server`, needs `supabase start`) and Edge Functions in Deno `app_test.ts` files, as `calendar` does.
- **Schema changes:**
  - Local: a new `src-tauri/migrations/NNNN_name.sql`, registered in `migrations()` in `src-tauri/src/lib.rs`, then `node scripts/mobile-migrations.mjs`.
  - Synced table columns: `node scripts/sync-triggers.mjs`, and map the column in shared row code (`src/shared.test.ts` fails otherwise).
  - Server: a new `supabase/migrations/<timestamp>_name.sql`. Never edit an applied migration, local or server.
- **Every new network call** gets a line on `site/privacy.html` and in CLAUDE.md's network list. Every new user-facing feature gets a `FEATURES` entry in `src/domain/features.ts`.
- **Words:** screens say "plan" and "Pro", never "subscription" or "premium". Shortcuts go through `<Keys>`/`keyLabel()`. Follow the design tokens: one blue main action per view, no gradients, no emoji in the chrome.
- **Record decisions.** Anything you decide that a spec left open goes at the end of `PLAN.md` as the next free `D<n>`, with the spec named.
- **Don't block on the owner.** Accounts, keys and app reviews (Paddle, Google, Anthropic) are the owner's job. Build against test mode, stubs and env vars; list exactly what the owner must create in a setup doc (`docs/<feature>-setup.md`, like `docs/calendar-sync-setup.md`); keep going.
- **Library docs:** check Paddle Billing, Canvas, Google Classroom and Anthropic API details against current docs (Context7 or the vendor's site) before you code against them. Where this brief and the docs disagree, the docs win; note the difference in the PR.
- **Don't release.** No version bumps, tags or CHANGELOG sections unless the owner asks.

## Done means

For every spec:
1. `npm test`, `npm run build` and `npm run test:server` pass, and Deno tests pass for any Edge Function you touched.
2. Every user story in the spec is covered by a test or by a real-app check you describe in the PR.
3. You ran the real app (`npm run tauri dev`, and the phone app for phone stories) and saw the feature work. A typecheck is not a check.
4. `site/privacy.html`, `site/terms.html`, `FEATURES` and the setup doc are updated where the spec says.
5. After visible UI changes, `npm run screenshots` and commit the images (D61).
6. The PR lists what the owner must do (accounts, secrets, dashboard settings) and any place you departed from the spec.
