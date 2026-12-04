# Built-in AI: study plans from course material, and a weekly summary

Momentum task: "Built-in AI for Pro + AI" (launch). Decisions: D374, D404, D408. Amends `docs/specs/2026-11-27-roadmap/study-mode.md` (its Out of Scope listed "AI deciding topics from a syllabus").

## Problem Statement

Study mode (D374) turns an exam or assignment task into study sessions, but the student has to guess the total time, and every session is just called a study session. Students already have what's needed to do better: the course outline, the topic list, past papers. Students without their own AI subscription have no way to turn that into a plan. There's no AI code in the app today; the only AI is the user's own agent through MCP.

## Solution

Pro + AI adds two things, both run only when the user presses a button:

1. **Build a study plan from material.** The student creates the deadline task first ("Bio exam", 12 Mar) and turns on Plan studying. Then they add material: a PDF, pasted text, or photos of the outline. AI returns a list of topics, each with minutes and a weight. The student reviews and edits it, then accepts. The topics become the exam task's checklist, the total becomes the study target, and the study sessions are named after the topics. Auto-plan schedules them as it already does.
2. **Summarise my week.** In Review your week, one button sends the week's counts and task titles and shows a short summary with one suggestion.

AI never creates, moves or deletes anything by itself. It returns data; the app shows it; the user accepts.

## User Stories

1. As a Pro + AI student, I want a "Build from material" button in Plan studying on an exam or assignment, so that the plan comes from what's actually on the exam.
2. As a student, I want to add a PDF, pasted text, or photos of an outline, so that I can use whatever I have.
3. As a student, I want to see the topics, each with minutes, before anything changes, and edit, remove or add topics, so that I stay in control.
4. As a student, I want Accept to set the study target to the topics' total and put the topics on the task's checklist, so that I can tick topics off.
5. As a student, I want study sessions named after topics ("Study: Cell respiration"), in order, with bigger topics getting more sessions, so that each session says what to do.
6. As a student, I want sessions I already finished, skipped or moved by hand left alone, as study mode does today.
7. As a student, I want to run it again with new material and see the difference before accepting.
8. As a student, I want undo to restore the task and sessions to how they were before Accept.
9. As a Pro + AI user, I want "Summarise my week" in Review your week to give a few sentences on what I finished, what slipped and what's coming, plus one suggestion.
10. As a user, I want each AI action to show how many requests I have left this month.
11. As a user who used the month's allowance, I want a clear message with the reset date, while everything else keeps working.
12. As a Free or Pro user, I want the AI buttons to explain they're part of Pro + AI, with Upgrade, rather than being hidden.
13. As a user, I want a failure, timeout or offline state to show one line and change nothing.
14. As a user, I want only what I chose to send to leave my device, and Momentum to keep none of it after the answer.
15. As a phone user, I want tasks and sessions made on the desktop to sync to my phone as usual.
16. As the owner, I want the model and the allowance set on the server, so that I can change them without a release.

## Implementation Decisions

**Domain (pure, with tests):**
- `src/domain/studyTopics.ts`: `type StudyTopic = { title: string; minutes: number; weight: 1 | 2 | 3 }`. `parseStudyTopics(json)` validates the AI's answer at the boundary: 1–40 topics, title trimmed to 1–120 characters, minutes clamped to 10–600, weight clamped, unknown keys dropped, duplicates merged. `topicsTotal(topics)`.
- `assignTopics(sessions, topics)` (in `src/domain/study.ts`): given the sessions `planStudy` wants, in date order, give each a topic title in topic order, in proportion to each topic's minutes. Review sessions (the last two days' share) keep their review title. Pure and deterministic, so `reconcile` stays idempotent.
- `weekSummaryInput(review: WeeklyReview)`: from `weeklyReview()` in `src/domain/review.ts`, counts plus at most 30 titles each of done, overdue and next week. Nothing else is sent: no notes, descriptions, attachments or other people's tasks.

**Task data:** the topics go on the exam task's existing checklist (D11 JSON column). The study target is `study.targetMin`. No new column or table on the client, so no migration there. Accept and its undo run inside the existing `undoable` wrapper (D15), together with the session reconcile.

**Server:**
- Migration: `ai_usage(account_id, month date, requests int, input_tokens bigint, output_tokens bigint, primary key (account_id, month))`, no client policies. `my_plan()` (spec 01) reports this month's `requests`.
- Edge Function `supabase/functions/ai/` (`index.ts`, `app.ts`, `app_test.ts`, `verify_jwt = false` like `calendar`, user JWT checked with `db.auth.getUser`):
  - Before any model call: `plan_limits(account)->>'ai_requests'`. Zero → 403 `{error:"needs_plan", feature:"ai"}`. Reserve one request atomically (`insert … on conflict do update set requests = requests + 1 where requests < limit`). No row updated → 429 `{error:"limit", limit:"ai_requests", max, resets}`. On a model failure, give the request back.
  - `POST /study-topics`: `{task: {title, mode, deadline}, material: [{kind:"pdf", base64} | {kind:"image", mediaType, base64} | {kind:"text", text}]}`. Limits: total 15 MB, at most 10 images, a PDF of at most 50 pages, text at most 60 000 characters. Calls the model with the material as document, image and text blocks, and a tool whose input schema is the topics list, so the answer comes back as structured data. The answer is validated with the bundled `parseStudyTopics` before it's returned.
  - `POST /week-summary`: `weekSummaryInput` output. Returns `{text}` of at most 600 characters.
  - The material is treated as data. The system prompt says so, and nothing the model returns is executed: the only output is the validated topics or the summary text.
  - Nothing sent is stored. Usage tokens are added to `ai_usage`.
  - Env: `ANTHROPIC_API_KEY`, `AI_MODEL` (default `claude-haiku-5-5`). Document in `docs/ai-setup.md`.
  - Bundle the pure parsers through `scripts/bundle-inbound.mjs` (add `ai` to `FUNCTIONS`).

**Desktop:**
- `src/features/study/PlanStudying.tsx`: a "Build from material" section. Add a PDF (file picker, read from the app files dir or a new pick), paste text, or add images. Shows remaining requests. "Build" calls the function and shows the topics editor (`StudyTopicsEditor.tsx`: title, minutes, weight, remove, add, total). Accept applies; Cancel discards.
- `src/features/tasks/StudyControl.tsx`: when the task has topics, show "N topics · 6 h" under Plan studying.
- `src/features/review/ReviewView.tsx`: "Summarise my week" button, result in a card above the review lists, not stored.
- Gated states use spec 01's `PlanBlock` text and Upgrade.

**Phone:** nothing new. The phone app has no plan-studying or review screen yet, so both actions are desktop and web only. The topics, checklist and named sessions reach the phone through sync.

**Feature registry:** a `FEATURES` entry for each ("Build a study plan from your notes", "Summarise your week") with `requires: "ai"` (the field already exists in `Feature`).

**Privacy:** a `site/privacy.html` line: "to send the material or week summary you choose to our AI provider (Anthropic) when you press Build or Summarise; we don't store it". Add to CLAUDE.md's network list.

## Testing Decisions

- **Domain:** `studyTopics.test.ts` (bad and hostile answers: too many topics, negative minutes, huge titles, extra keys); `study.test.ts` gains `assignTopics` cases (more sessions than topics, fewer, review sessions untouched, idempotent with `reconcile`); `review.test.ts` gains `weekSummaryInput` (caps, no descriptions).
- **Function seam:** `ai/app_test.ts` with a stubbed model client: Free refused, Pro refused, Pro + AI allowed and counted, limit reached returns 429 with the reset date, model failure gives the request back, oversized material refused before any model call, an invalid model answer becomes a 502 and gives the request back.
- **Real app:** with a real key in a local `.env`, build a plan from a real course outline PDF, edit a topic, accept, see named sessions on the calendar, undo, and see everything restored.

## Out of Scope

- AI creating, moving or deleting tasks.
- The auto-scheduler's "change planning settings from a sentence" (its hosted-AI section can reuse this function later).
- Bring-your-own-key AI inside the app (the user's own AI through MCP already covers it).
- Chat with AI, AI in quick add, AI for non-study tasks.
- Phone screens for study planning and weekly review (they don't exist yet; add the AI actions when they do).
- Storing summaries.

## Further Notes

- Depends on spec 01 for `plan_limits`, `my_plan()` and the development override.
- Cost check before launch: measure the input and output tokens of 10 real study-topic runs and 10 summaries, and confirm 200 a month fits inside the Pro + AI price with room for Paddle's fee.
- Open questions, with defaults:
  1. Allowance. Default: 200 requests a month.
  2. Model. Default: `claude-haiku-5-5`; switch to Sonnet only if topics come out poor in the cost check.
  3. Should Pro (without AI) get a few free tries? Default: no.
