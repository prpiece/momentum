# Changelog

Each release's section becomes the top of its GitHub release notes and the in-app "What's new" (PLAN D66, D67).
Each top-level bullet is one item. For a bigger release, give items a screenshot on an indented line under the bullet,
`  ![Alt text](whats-new/0.5.0/name.png)`, with the image in `public/whats-new/`. "What's new" then becomes a
step-by-step tour. Screenshot lines are left out of the GitHub notes.

## v1.7.1

- **Safer sign-in and sign-out.** Cancelling or closing the "add this device's data" prompt now cancels the sign-in instead of wiping your data. Removing a device's data on sign-out also clears undo history, the focus timer, reminders and settings, so nothing carries over to the next account.
- **Restoring a backup no longer touches your cloud copy.** Sync pauses while a backup is restored, so the restore can't be sent to your other devices as deletions.
- **Reminders you don't lose.** Reminders that were due while the app was starting now show up, and Snooze until tomorrow 9:00 works at any time of day.
- **Agents and the command line work again.** Every agent tool, including the ones that make lists, folders, habits and events, now works on desktop, and the hosted agent connection reads tasks correctly.
- **Shared lists are safer.** Chat history stays with a list when its owner changes, view-only members can't move or change things by accident, and moving tasks into a shared list asks first.
- **Calendar, repeat and habit fixes.** Evening tasks show on the right day in every time zone, repeating events survive the clocks going back, repeating tasks keep their time zone when edited on your phone, and quit and limit habits now remind you.
- **Phone fixes.** Alarms no longer crash Android 14, the focus timer keeps your time while the phone sleeps, the date picker opens after a menu on iPhone, and background sync works while the phone is locked.
- **Smoother and sturdier.** Big lists scroll more smoothly, popups and menus no longer close on you, the Board and Matrix views let you add the first task, and many smaller fixes to backups, imports, windows and the keyboard.

## v1.7.0

- **See who's in a shared list with you.** When friends have the same shared list open, their faces show next to the list's filter, and a ring with their name marks the task each one has open.
- **Chat in shared lists.** The list's owner turns on Chat for members in List settings. Talk with everyone on the list, and type commands to act on it: `/add essay fri`, `/done`, `/assign … @handle`. Type `/help` for the list.
- **Share your progress with friends.** On the Friends page, tick what friends can see under "Friends see my progress": tasks done this week, focus this week, or your streak. Everything is off until you turn it on.
- **Shared lists stay out of your day.** Tasks from a list someone shares with you now show in Today, Upcoming, Calendar, stats and reminders only when they're assigned to you. Want all of them, or none? Settings → General → Tasks from shared lists, or a list's menu → In my views. The list itself still shows everything.
- **Optional anonymous usage counts.** After your first task, Momentum asks once whether to share anonymous counts, such as which screens and features get used. They never include your tasks, lists or calendars. It's off unless you say yes, and you can change it any time in Settings → Help.

## v1.6.2

- **See when friends are online.** Each friend's card shows Online, Offline, or Focusing until a time. Rather not show it? Untick "Show friends when I'm online" on the Friends page.
- **Friends see your profile picture.** The picture you add in Settings → Account now shows on your friends' screens too.

## v1.6.1

- **Task details, all in view.** Every property is shown at once, in tidy boxes two to a row, with no More properties to open. The Comments tab now explains that comments are for tasks in a shared list.
- **The sidebar in small windows.** The full sidebar stays in smaller windows instead of shrinking to icons, and hiding it now slides it away smoothly.
- **Add a profile picture.** Settings → Account → Add picture. It shows next to your name in the sidebar.
- **Updates have their own page.** Settings → Updates has Check now, and the update message appears at the bottom centre of the window.
- **Simpler settings.** Advanced settings such as Agents are hidden until you turn on Developer mode in Settings → Help.
- **Tidier screens.** The filter is a small search button beside each view's controls, Today's tasks line up with the add bar, the Lists heading matches the rest of the sidebar, the Focus cycles row lines up, and the calendar panel no longer says "Everything fits".

## v1.6.0

- **Make the sidebar yours.** Choose which views sit at the top and in what order, and pin anything from More into the main group. Home now comes first. Rename the Courses or Lists group, fold it away, and hide the whole sidebar when you want more room.
- **A tidier calendar.** The mini calendar stays at the top of the side panel, with tasks that aren't planned yet below it. Blocks show the task name first. A small drag that doesn't move anything no longer pops up a message.
- **Drag on Today.** Items on Today's timeline can be dragged to a new time.
- **Sections stay put.** A section keeps its place after its last task is done or deleted, and you can rename or delete it from its menu in list view.
- **Task details, cleaned up.** Comments have their own tab, the extra properties sit in two columns, and large images fit in the viewer.
- **Calmer Focus.** Choosing a task no longer starts the timer. The timer settings are in one place, the mini window has a new look, and the timer no longer runs past 25:00.
- **Habits.** Click a habit to open its details, and fix a check-in on an earlier day (with undo).
- **Start over.** Settings → Data can move every task to the Trash, or delete all data on this computer. Type DELETE to confirm.
- **Agents can do more.** Claude and other connected agents, and your personal webhook, can now manage lists, folders, tags, habits and calendar events too, and the webhook runs the same actions as agents.
- **Slack, Discord and Telegram are gone.** Those chat connections have been removed. The personal webhook still works.
- **Safer by default.** Many security fixes across sync, sharing, agent access and imports. Links that aren't https ask before they open.
- **Fixes.** The window controls no longer cover page content, the voice button in the add bar works again, and your account name no longer shows as a code.

## v1.5.0

- **A calmer Momentum.** A new, quieter look on desktop and phone: grey and white, one blue button for the main thing on each screen, and red only when you're behind. Lists show their colour as a small dot. Your lists, tasks and settings are all still here.
- **Today is your day's plan.** Today now shows the day as a timeline: classes and meetings, the blocks Momentum planned, free gaps, and what's on now with a Start focus button. Your deadlines and habits sit beside it.
- **On track, or behind.** Every exam, assignment or deadline with planned time says whether you're on track. If you fall behind, one tap adds a catch-up session.
- **Plan studying, step by step.** Pick the total time, session length, which days to study and when to finish, and see where the sessions land before you place them. If it doesn't all fit, Momentum offers ways to make room: study on a free day, use two late evenings, or move other sessions later.
- **What fills your week?** Momentum now asks whether you're studying, working, both, or mostly living life, and sets up its words and planning hours around it. If you used Momentum before, it starts on Both and walks you through the new setup once; change it any time in Settings → General.
- **A clearer sidebar.** Today, Inbox, Upcoming and Calendar come first, then your Courses or Lists, with Habits, Focus, Progress, Friends and the rest under More. Your account and sync status sit at the bottom.
- **Upcoming warns about full days.** A day with more work than free time says so and offers to move something.
- **Opens faster.** Momentum shows its first screen sooner and no longer flashes an empty window at launch.
- **New shortcuts.** Ctrl Shift P opens Plan my day and Ctrl R re-plans.

## v1.4.1

- **Updates install with an AI agent connected.** On Windows, the update to 1.4.0 stopped with "Can't write momentum-cli.exe" if Claude or another agent was connected to Momentum. The installer now closes the agent's connection first, and the agent reconnects by itself.

## v1.4.0

- **A new look.** Momentum now has its own style: ink-dark surfaces, one marigold yellow, serif titles and a little ASCII rocket as the logo, on desktop and phone. The light theme gets the same treatment on lavender paper. New installs start in Marigold; if you'd like the new colour, pick it in Settings → Appearance → Accent. Indigo and the other accents are still there.
- **Auto-plan.** Give tasks a Duration and a Deadline, and Momentum fits them into the free time in your working hours, around your events. Planned time shows as dashed blocks in the calendar. Drag a block to fix a task at that time. Tasks that don't fit are listed with the reason. Turn it on in Settings → Planning.
- **Plan studying.** Open an exam or assignment and choose Plan studying. Momentum adds study sessions as subtasks before the deadline, and auto-plan places them.
- **Estimates that learn.** Momentum compares how long tasks in each list really take with what you guessed, and can suggest or use a better length. Progress shows how close your estimates are.
- **Sections.** Type + Section at the end of a list to group it. Click a section's header to fold it. The board shows sections as columns.
- **Assign tasks in shared lists.** Open a task in a shared list and choose Assign to. Type @me in the filter for your own tasks, or @unassigned for the ones nobody has.
- **Activity.** A new view (under More) lists every change to your tasks with who made it: you, an agent, a friend, a chat connection or the planner. Each shows what changed, and Undo puts it back. A task's own Activity shows the same for just that task.
- **Agents get their own access.** In Settings → Connections, add each agent with what it may do: Read only, Add tasks or Edit tasks, plus Calendar and Delete. Rename or revoke an agent any time.
- **You approve deletes and big changes.** When an agent or a chat wants to delete a task or change more than five at once, Momentum asks you first, on your computer or phone.
- **Connect agents without the app open.** Once you're signed in, Claude and other agents can connect to Momentum online. You sign in and choose what the agent may do on an approval page.
- **Faster sign-in.** After you enter the code you're signed in straight away, and a progress bar shows the first sync. A code that's wrong or expired now says which.
- **Offline edits merge better.** If one device deletes a task while another edits it offline, the edit wins and the task comes back out of the Trash.
- **Quick add fix.** "12 Dec" is read as 12 December even when other words follow it.

## v1.3.1

- **Quick add understands more.** "every other Monday", "every 1st and 15th" and "in 2 hours 15 min" now work as you'd expect.
- **End of day is respected everywhere.** If your day ends after midnight, Today, overdue, the Matrix, reminders and the chat bot's habits all agree on what day it is.
- **Calendar sync is steadier.** Google and Outlook no longer get duplicate events after a retry, far-future Outlook events stay linked, and occurrences you deleted in Google stay deleted.
- **Sync keeps every change.** A habit check-in is never counted twice after restoring a backup, an edit made while a sync runs is kept, and tasks that ended up as each other's parent are untangled.
- **Cloud backups are always encrypted.** Turning on backups to your account now needs Encrypt backups and a passphrase.
- **Chat commands.** Type commands without the slash where your chat app has none, `delete 2` removes just that occurrence of a repeating task (`delete 2 series` removes them all), and errors say what went wrong.
- **Safer.** Shared view-only lists can't be changed through quick add or the agent API, popup windows can't pose as the agent API, and links only ever open web pages in your browser.
- **Smaller fixes.** Comments on shared tasks, dragging habits and lists, the task picker, triage keys, closing dialogs, note attachments and the phone's reminders.

## v1.3.0

- **Two-way Google Calendar and Outlook sync.** Connect them in Settings → Connections → Calendars and pick which calendars show. Edits go both ways, on desktop and phone.
- **Home.** One page with today's tasks, what's next on your calendar, your habits and focus time. Choose what the app opens to in Settings → General.
- **Plan your day, shut down, review your week.** Plan my day walks through yesterday's leftovers and picks today's tasks; Shut down sweeps the rest; Review lists what's overdue, due follow-ups and old Inbox items.
- **Reorder Today and Upcoming.** Drag a task, or press Alt Up / Alt Down, and the order sticks.
- **Task templates.** Right-click a task → Save as template, then New from template copies it with its subtasks and dates counted from today.
- **Custom repeats.** Every few days, weeks, months or years, the 2nd Tuesday or last Friday, ending on a date or after a number of times. Missed repeats can be skipped to today in one go, and a repeating checklist starts unticked each time.
- **See what blocks what.** Tasks waiting on another show "blocked by …", and the task they wait on shows how many it's blocking.
- **Edit a task by typing.** Type a date, !priority, #tag or ~list into a task's title in its details and Apply it.
- **Habits.** Fix a past day from the month grid or heatmap, skip a day, or pause a habit without breaking the streak.
- **Focus.** Add a past session by hand, and Progress shows where your focus time went by list and tag, and how long tasks took against their estimate.
- **Logbook and Undo history.** Look back at everything you finished, and undo back to any recent change.
- **Search finds more.** Habits, calendar events, and words that are only in a task's notes.
- **Backups and exports.** Automatic daily backups (optionally encrypted, optionally to your account), task export as .json or .csv, calendar export as .ics, and Print or Save as PDF for any list.
- **Smaller things.** Defaults for new tasks, a date format setting, High contrast, sample data to try things out, PDF and text attachments that open inside Momentum, and lists that pop out into their own window.

## v1.2.3

- **Friend requests arrive instantly.** A request, an accepted friend or a share invite now shows up on the other person's screen within seconds, and opening Friends always shows the latest.
- **Clear old sync issues.** Settings → Account → Sync issues has a Clear button, and entries older than a week are hidden. Old reports for changes the app now handles are cleared on their own, and those changes are fetched again.

## v1.2.2

- **Sync stops repeating the same error.** A task whose list never reached your device now lands in your Inbox instead of failing every sync, and an incomplete change for a task you don't have is skipped quietly.
- **Chats answer faster after a quiet spell.** Discord and Slack show "thinking…" sooner, so the first command after a while no longer times out.
- **Connections work on the live server.** Linked chats, the webhook and the morning digest can now read your account.

## v1.2.1

- **Trash.** Deleted tasks stay in Trash for 30 days, where you can restore them or delete them for good. Restoring a subtask brings its parent back too.
- **Safer AI agents.** Agents can delete a task to the Trash and restore it. A delete needs the task's full id, never touches subtasks unless asked, and only removes one task at a time.
- **Chats can do more.** From Discord, Slack, Telegram or your webhook you can now view, update, complete, reopen, delete and restore tasks, not just add them. Each connection can be set to add-only, and the webhook starts that way.
  Correction: only the webhook starts add-only. The app has no per-connection add-only setting yet.
- **Quick add reads durations properly.** "5pm 30m" makes a 30-minute task, and "15 min", "1 h 30 min" and "90 minutes" are always durations.
- **Back-to-back tasks stack** on the calendar instead of squeezing side by side.
- **View-only shares stay view-only** everywhere on desktop and phone.
- **Clearer errors.** When the server needs an update, sharing and connections say so instead of "Something went wrong".
- **Fixes:** restoring a backup keeps its settings; an expired sign-in refreshes instead of signing you out; signing in on a second device no longer overwrites your data; shortcuts and undo wait while a dialog is open; habit colours stay what you picked on the phone; quick add pickers open on iPhone; the phone's Today and widgets roll over to the new day; "Day ends at" now counts for Today's done list and the charts; and several security fixes for shared lists.

## v1.2.0

- **Momentum on your phone.** The Android and iPhone app shows the same tasks, calendar, habits and focus timer, synced within seconds when you're signed in. It has a Today widget, lock-screen quick add, and full-screen alarms for high-priority reminders on Android.
- **Deadlines, separate from when you plan to work.** "Write report fri by mon" plans it for Friday with a Monday deadline. The Matrix now judges urgency by the deadline.
- **Durations without a time.** Type "30m" or "~2h" and Today adds up what you've planned ("4h 10m planned").
- **Someday and Waiting for.** Park a task for someday, or mark it as waiting on a person (it comes back on the follow-up date) or on another task (it comes back once that's done).
- **One thing.** A switch on Today shows only the next task, with Done and Not now. On a low-energy day it sticks to short tasks.
- **Your AI agent can use Momentum.** The `momentum` command and its MCP server let Claude Code, Claude Desktop, Cursor, Codex and Gemini CLI list, add and complete your tasks. Set it up in Settings → AI agents.
- **Calendar subscriptions.** Paste any calendar address (Google's private address, Outlook, iCloud, Proton, Fastmail) to see its events next to your tasks.
- **Import from Todoist and TickTick.** Bring in lists, sections, subtasks, priorities, dates and tags from their export files, with a preview first and one undo.
- **Friends.** Add friends by @handle or invite link. Send each other tasks, focus together, and pick check-in buddies for a habit who can nudge you once a day.
- **Shared lists and folders.** Invite friends or anyone with a link as an editor or viewer. Your reminders, tags and pins stay your own.
- **Connections.** Add and check tasks from Discord, Slack and Telegram, or send them in through your own webhook, and get a morning digest of your day.
- **Smaller things.** Choose when your day ends (for night owls), snooze a task to a chosen time from any list, see past focus sessions on the calendar, use tables in notes, give habits weekly totals, and subtasks start with their parent's tags.
- **No more rewards.** Badges, confetti, the all-done-day count, the app-wide streak and the share image are gone: points built for screenshots got in the way of a calm planner. Progress now shows plain numbers (what you finished, how long you focused, and the activity heatmap), and each habit still keeps its own streak.

## v1.1.3

- **Move tasks between days.** In Today and Upcoming, drag a task onto another day's task or heading to move it there. It keeps its time. Upcoming now has a heading for each of the next seven days.
- **The calendar makes room for an open task.** With a task open beside the week, the calendar shows the days that fit. Hold a dragged item at the edge and the next day slides in, or use the arrows by the times.
- **Tidier popups.** Several notices at once now line up instead of piling on top of each other.
- **Fixes.** No more "a change to tasks wasn't synced (NOT NULL constraint failed)" errors. Changes those errors held back are fetched again the next time you open the app.

## v1.1.2

- **Settings save when you say so.** Changes wait in an "Unsaved changes" bar until you press Save, and leaving the page asks first. The Scale slider no longer zooms the window while you drag it.
- **Backgrounds that stay put.** Your background image now saves reliably, shows only behind your task lists (the sidebar stays plain, like Microsoft To Do), and can be blurred or left sharp. Backups include the image too.
- **Streak reminders.** If a habit's streak is about to break, you get one reminder at 6 PM. Change the time, or turn it off, in Settings → Notifications.
- **Focus starts on its own.** Turn on "Start focus at time blocks" and a focus session begins when a task you've scheduled on the calendar starts, and stops when the block ends.
- **Report a problem.** Settings → Help has a form for telling us what went wrong, with an optional screenshot.
- **One colour picker.** Lists, habits, events and the Matrix all use the same picker, with presets and any custom colour. Matrix colours are under "Rules & colours", or click a quadrant's dot.
- **Clearer dragging.** A line shows where an item will land, and it settles into place when you let go.
- **Smaller popups.** Notices like "Event deleted · Undo" fit their text, and the update notice is a small card in the corner.
- **Fixes.** No more "task activity wasn't synced" errors. Being offline no longer asks you to choose your handle again. The calendar's side panel button stays visible at any scale. The page behind Getting started and dialogs no longer scrolls. Sending a sign-in code shows that it's working.

## v1.1.1

- **Handles with an @.** Typing an @ at the start of your handle no longer stops it from saving. The @ is shown for you in the field.
- **Your devices by name.** Settings → Account lists each device as Windows, macOS or Linux instead of just "Device". Devices already signed in are named the next time they sync.

## v1.1.0

- **Sync across your devices.** Sign in under Settings → Account with your email and a 6-digit code, and your tasks, lists, habits, calendar, focus sessions and settings stay the same on every computer. Edits you make offline merge when you're back online, field by field, so changes on two devices don't overwrite each other.
- **Optional, and still offline-first.** Without an account, Momentum works exactly as before and nothing leaves your device. When you first sign in, a backup is saved, and everything already on this computer is added to your account.
- **Your account.** Pick an @handle, see your signed-in devices and when they last synced, sync on demand, and sign out on one device or everywhere. When you sign out you choose to keep a copy on this device or remove it.
- **Terms and Privacy.** Read them from the sign-in form or Settings → About. In short: we never sell your data, there are no ads or analytics, and we only send emails with sign-in codes.

## v1.0.2

- **A better Day view.** The calendar's Day mode puts a brief beside the time grid: the date, how much is booked, what's on now or next, and the day as a list. With Arrange open, the grid fills the space instead.
- **Habits for limits and quitting.** Besides building a habit, you can now limit something (say, at most 5 minutes of Instagram a day) or quit it. Limits log what you used; quits log a slip. Streaks, charts and Progress all understand both. The Past year map on each habit is fixed too.
- **Your own background.** Put a colour or one of your images behind the app in Settings → Appearance, and dim it to keep text easy to read.
- **A floating bar.** The bar at the top or bottom can float like a dock. Switch it on in Settings → Appearance → Layout.
- **Open tasks in the middle.** Settings → Appearance → Open tasks in can show a task as a centred window instead of the side panel.
- **See images properly.** Click an image in a task's notes to enlarge it, then zoom and pan. Moving an image's text to another task keeps the image.
- **Tokens in every add box.** `!high`, `#tag`, `~list`, dates and `every day` work in Board columns, Matrix quadrants, the calendar and subtasks, not just the main add bar.
- **Any Matrix colour.** Each quadrant gets a full colour picker.
- **A tidier sidebar.** A bigger logo, the collapse button beside it, and a quieter search shortcut. Scale is now a slider.
- **Show completed lives in Settings.** One switch in Settings → General (or the command palette) shows or hides completed tasks in every view. View tooltips explain List, Board, Timeline and Matrix.
- **Mini window.** The Matrix tab lists every task, and the Focus tab can start a stopwatch.
- **Small fixes.** Saying a priority twice no longer adds it twice, spoken tags drop the word "tag", the quick add text is larger, toasts are evenly spaced, What's new stays open until you close it, trophies fit one row, and Friends on Progress says "coming soon".

## v1.0.1

- **Fits any window size.** The close, minimize and maximize buttons always stay visible, even with a task open. In narrow windows the sidebar shrinks to icons, and toolbars swap labels for icons with tooltips instead of getting cut off.
- **One Scale setting.** Zoom and Text size are now a single Scale (80–175%) in Settings → Appearance, still on Ctrl + / Ctrl − / Ctrl 0. Your current size carries over.
- **Settings, like a phone.** Settings opens to a list of categories you tap into and back out of, with a search box that jumps straight to any setting.
- **A cleaner task panel.** The task panel is narrower, with List, Due, Priority and Tags as chips under the title. Tags wrap instead of being cut off.
- **Focus on a task, a subtask or several.** The Focus page's task picker shows subtasks when you hover a task. Pick one, or tick several (click, Shift-click or drag).
- **Set the length in the mini window.** Its Focus tab shows the real length, with − / + and 15 / 25 / 45 / 60 presets before you start.
- **Fair progress.** A task finished within 2 minutes of being created no longer counts toward trophies, perfect days or charts, and unticking a task straight away cancels its celebration.
- **Calmer calendar.** More room between hours, readable all-day items in narrow columns, a task-count badge on Arrange tasks, and a view menu when the window is narrow.
- **Smoother motion.** Menus, dialogs and the task panel animate out as well as in, toasts stack and can be swiped away, the selected option slides in every switcher, and ticks draw themselves. Settings → Appearance → Animations still turns it all off.
- **Small fixes.** Dropdowns match the app's look, the subtask arrow lines up with its checkbox, tags sit at the end of each row, the filter is now separate from Add a task, and icon buttons have tooltips.

## v1.0.0

- **A new, calmer look.** Every screen is redrawn: warm neutrals, the Inter typeface, one radius scale, quiet borders instead of shadows, and the accent kept for what you act on. Ten accent colours are tuned for light and dark. Your accent carries over.
  ![Today in the new look](whats-new/1.0.0/today.png)
- **One switch for every view.** Any list, Today or Upcoming can show as List, Board, Timeline or Matrix from the toolbar, and Show completed replaces the Logbook. The Matrix is a mode now, so it holds just that view's tasks.
  ![A list in Matrix mode](whats-new/1.0.0/matrix.png)
- **Progress replaces Statistics.** Your week, your perfect-day streak, trophies as medals with levels to climb, and the charts, on one page. Friends will appear here once accounts arrive.
  ![The Progress page](whats-new/1.0.0/progress.png)
- **Countdowns live in the calendar.** Each countdown became an all-day event, and pinned ones still show as chips on Today.
- **Sidebar or bar.** Keep the sidebar (left or right), or switch to a single bar at the top or bottom of the window in Settings → Appearance.
- **Works in a narrow window.** Below about 720px wide, Momentum switches to a phone-style layout with a bottom bar, two-line rows and bigger touch targets.
  ![The narrow layout](whats-new/1.0.0/today-phone.png)
- **Quick add finishes your tags and lists.** Type `#` or `~` and pick from matching tags or lists with the arrow keys and Tab.
- **Subtasks show where they belong.** A subtask sits under its parent when both are in view, and on its own with its parent's name when only it is (a dated subtask in Today, for example).
- **Help, Getting started and the tour know every feature.** The command palette, the `?` sheet, Settings → Help and Getting started all list the same commands, shortcuts and tokens. Getting started ticks items off as you use them.
- **Settings, reorganised.** General, Appearance, Notifications & sounds, Voice, Data, Help, and About & updates, with a section list to jump between them.
- **Starts with your computer.** New installs open Momentum (in the tray) when you log in. Turn it off in Settings → General → Launch at login.
- **Background images are gone.** The new look keeps content on plain surfaces, so the background image setting was removed.
- **Opens on Mac and Linux.** The Mac app is now signed, so it no longer says it's "damaged" (it isn't notarized yet: the first time, right-click it and choose Open). It asks before using the microphone for voice, shows ⌘ shortcuts, and reopens from the Dock. On Linux, the window no longer opens blank on newer graphics drivers, and the `.deb` and `.rpm` install what voice needs.

## v0.9.1

- **Catch up on everything you missed.** Skipped a few updates? What's new now walks you through every one since your last, newest first. The guided tour covers every feature so far, and you can replay it from Settings or by searching "tour".
- **Images in notes behave.** Several images no longer spill over the subtasks: the panel scrolls instead. Hover an image to copy it back out, and deleting it from the note deletes the file too.
- **Delete subtasks from their parent.** Hover a subtask in the task panel and click the bin. Undo brings it back.
- **Tidier reminder popups.** The popup is now exactly the size of its cards, with no box around them.
- **Easier to change your mood.** A habit's face shows "Edit mood & note" on hover, so you can pick another face any time.
- **A little more motion.** Menus and dialogs ease in, and the task panel's sections settle in one after another. Turn it off under Settings → Animations.

## v0.9.0

- **Import many tasks at once.** Paste a list, pick "New line" or your own separator, and Momentum adds each line as a task, reading dates, priorities and tags as usual. The whole import undoes in one step.
  ![Importing pasted tasks](whats-new/0.9.0/import.png)
- **A share card for your stats.** Turn your week or month into a card with tasks done, focus hours, streak and a trophy, then save or copy it. It shows numbers only, never task names.
  ![The share card preview](whats-new/0.9.0/share-card.png)
- **Quick add pickers become chips.** Choose a priority or list and it turns into a chip you can tap to change. The popup now starts fresh every time you open it.
- **Spoken keywords stay spoken.** "List", "priority" and "tag" only work when you say them, so a typed title like "Grocery list" stays as it is. Spoken list names are matched even when they are misheard.
- **Clearer voice.** Momentum trims the silence, lifts quiet recordings and opens the microphone a moment sooner. You can now choose your microphone in Settings.
- **More things to say.** Open any view or list, pause, resume or skip focus, start a break, open or close the mini window, or say "finished" and a task name to tick it off after a quick confirmation.

## v0.8.1

- **Trophies you can climb.** Every trophy now has levels that start small: 10 tasks, then 25, 50, 100 and on up to 2500. The same goes for focus hours, habit streaks, perfect days and perfect weeks. Each level has its own metal and badge shape, from bronze to prism, and every new level gets a celebration.
  ![Trophy cards with levels and progress](whats-new/0.8.0/trophies.png)
- **Your own matrix colours.** Pick a colour for each quadrant in Matrix → Rules, use your accent for all four, or reset to the defaults. Dark mode adjusts them for you.
  ![Choosing quadrant colours](whats-new/0.8.0/matrix-colours.png)
- **Say it instead of typing symbols.** Quick add now understands "priority high", "tag chemistry" and "list School", so voice works without "!" or "#". It matches your own list names, even ones with spaces. In the quick add window you can also tap Priority, List or Tag to set them.
- **Finish tasks from the mini window.** Tasks in its Matrix tab now have checkboxes.
- **Comfortable spacing that sticks.** Comfortable and Compact now always do what you pick, including on shorter screens.
- **Smoother backgrounds.** The whole window frame is softly frosted, so a gradient no longer shows as a hard border around the page, and scrollbars are slimmer and no longer clipped by rounded corners.
- **Tidier boards.** The Unsectioned column no longer pops up while you drag. It only appears when a task actually has no section.

## v0.7.0

- **Images in your notes.** Paste, drop or add pictures straight into a task's note. Zip backups now include them, so nothing goes missing when you restore.
- **Make it yours with a background.** Pick one of 8 gradients or use your own image, then adjust the dim and blur until the text reads comfortably.
  ![A custom image behind the app](whats-new/0.7.0/background.png)
- **A mini window that stays on top.** It shows your current task, the focus timer and the matrix in a small always-on-top window. Open it from the tray, the header button or Ctrl+Alt+M (you can change the shortcut).
  ![The mini window on its Focus tab](whats-new/0.7.0/mini.png)
- **Add tasks by voice.** Hold Ctrl+Alt+Space or click the mic and say what you need. It runs on your computer with NVIDIA Parakeet, so nothing leaves it. This is optional: a one-time 482 MB download from Settings → Voice. A few spoken commands work too, like "start focus".

## v0.6.0

- **A calmer task panel.** Priority, date, list and tags now sit in one row of chips under the title, each opening its editor when you click it. Your notes get the rest of the space, and the activity log stays folded away until you want it.
  ![The task panel with chips and a roomy note](whats-new/0.6.0/drawer.png)
- **Clearer matrix colours.** The four quadrants are red, blue, violet and grey, each with its own tint, so you can tell them apart at a glance whatever accent colour you pick.
  ![The matrix in its new colours](whats-new/0.6.0/matrix.png)
- **An easier dock.** The dock now shows labels under its icons, groups your lists, views and tools, and folds anything that doesn't fit into a More menu. Hover an item to see its keyboard shortcut. Prefer it minimal? Turn labels off in Settings → Layout.
  ![The labelled dock](whats-new/0.6.0/dock.png)
- **Focus sessions that finish.** Choose how many cycles to run, or ∞ to keep going. When the last one ends you get a summary instead of another break. You can also clear the minute boxes while typing; leave one empty and it goes back to its default.
  ![The focus timer with a cycle count](whats-new/0.6.0/focus.png)
- **Folders inside folders.** Nest folders up to three levels deep. Hover a folder for quick buttons to add a list or a subfolder, and drag folders onto each other to reorganise.
- **Rearrange board columns.** Drag a section by its header, or use Move left and Move right in its menu. The Unsectioned column hides when it's empty.
- **Press N anywhere.** N now starts a new task from every view. On boards and the calendar it opens quick add already set to that list or day.
- **Fits your screen.** Momentum opens inside the space your taskbar leaves free, remembers its size and position, and switches to a compact layout on short screens.

## v0.5.0

- **A guided tour.** Momentum now shows you around: it dims the app and walks you through each part, from quick add to the calendar, habits and focus timer, with tips along the way. Take it again any time from Settings → System.
  ![The tour spotlighting quick add](whats-new/0.5.0/tour.png)
- **Top bar layout.** Pick a new layout in Settings → Layout. Top bar puts navigation across the top and gives your tasks the full width.
  ![The top bar layout](whats-new/0.5.0/topbar.png)
- **Dock layout.** A floating dock at the bottom with every view one click away. There's also Flat, an edge-to-edge look, alongside the original Classic.
  ![The dock layout](whats-new/0.5.0/dock.png)

## v0.4.1

- **Updates pop up.** When a new version is out, Momentum asks in a dialog instead of a small message at the bottom.
- **What's new tour.** After an update, Momentum walks you through what changed, with screenshots for bigger releases.

## v0.4.0

- **Celebrations.** Finish everything due today for a perfect day: the logo swooshes in with confetti. Very good weeks, 4-week runs and 52-week runs get bigger celebrations.
- **Streak flame and rest days.** Today shows your perfect-day run. Take one rest day a week without breaking it.
- **Trophies** on the Statistics page, including ones earned from your recent history.
- **Sound effects.** Pick from five sounds for tasks, habits, streaks, perfect days and the focus timer in Settings → Sounds.
- **Focus timer alarm.** The end of a focus round rings, shows a message and flashes the taskbar.
- **Zoom and bigger text.** Zoom from 80% to 175% (Ctrl + / Ctrl − / Ctrl 0) and two larger text sizes.
- **Updates panel** in Settings shows your version, the latest release's notes and download progress.
- The collapsed sidebar's icons are centered.
