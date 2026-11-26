# Agents can see images attached to task notes

Momentum task: "Agent API can't see images in task notes" (Ai Features list).

## Problem Statement

Users often capture a task by pasting a screenshot into its **Note**: feedback from a friend, a UI sketch, a photo of a worksheet. When an agent (Claude through the Momentum MCP server, or the `momentum` CLI) reads that task, it only gets the Markdown reference `![](attachment:<file>.png)`. The agent can't see the image, so for a screenshot-only task it has nothing to work from, and the user has to retype what the picture says.

## Solution

`get_task` returns the task's **Attachments** (the images its note references) as real images. Over MCP they arrive as image content blocks next to the usual JSON text, so the agent sees them. The human CLI lists the attachment names instead of printing image data. `list_tasks` and `search_tasks` don't change: they stay small, and an agent calls `get_task` when it needs the pictures.

## User Stories

1. As a user who pasted a screenshot into a task, I want my agent to see that screenshot when it reads the task, so that I don't have to describe it again.
2. As an agent, I want `get_task` to include each note image as an MCP image block, so that I can read the picture with vision.
3. As an agent, I want the JSON text to still contain the note with its `attachment:` references, so that I know where each image sits in the note.
4. As an agent, I want each image labelled with its attachment name in the JSON, so that I can match image blocks to references.
5. As an agent, I want images on subtasks returned too, so that a task tree with screenshots is fully readable. (Capped, see below.)
6. As a user on a second device, I want an image that hasn't downloaded yet to be fetched when the agent asks, so that the agent sees it even if I never opened the task here.
7. As an agent, I want a clear note when an image couldn't be included (missing, too large, over the cap, offline), so that I know there's something I'm not seeing.
8. As a user, I want `list_tasks` and `search_tasks` unchanged, so that listing many tasks stays fast and small.
9. As a CLI user, I want `momentum get` to print the attachment names, not base64, so that my terminal stays readable.
10. As a CLI user, I want `momentum get --json` to include the image data, so that scripts can use it.
11. As a user, I want only file names of the attachment shape to be read, so that a note someone else wrote can't make the app read arbitrary files.
12. As a user, I want the response to stay within what MCP clients accept, so that one huge photo doesn't break the call.
13. As a user, I want the agent call to finish within the bridge's time limit, so that a slow download doesn't fail the whole `get_task`.
14. As a maintainer, I want the `get_task` tool description to mention images, so that agents know to call it for screenshots.

## Implementation Decisions

- **Where the images come from.** The app's agent API (the JS handler that answers `get`) collects the attachment names referenced in the note of the task and its subtasks, using the existing attachment-ref helper in the attachments domain module. Only names that pass the existing attachment-name validation are used.
- **Reading and fetching.** For each name, read the file from the app's attachments folder through the existing app-files helpers. If it's missing locally, try the existing on-demand download used for synced note images, with a time budget so the whole reply stays under the bridge's 10-second reply timeout (for example about 6 seconds in total for downloads).
- **Caps.**
  - Only image types the attachments module knows (png, jpeg, gif, webp).
  - At most **4 images** per call.
  - At most **5 MB per image** (the common vision limit).
  - At most **8 MB in total**.

  Anything skipped is reported, not dropped silently.
- **Reply shape from the app.** `get` adds an `attachments` array to its result. Each entry is either `{ name, mimeType, data }` (base64) or `{ name, skipped: "missing" | "too_large" | "over_limit" | "unsupported" | "offline" }`. Other operations don't change.
- **MCP mapping (CLI process).** For `get_task`, the MCP server takes `attachments` out of the result, sends the rest as the existing text block, and adds one `{ type: "image", data, mimeType }` content block per included image, in note order. Skipped entries stay in the text JSON (names and reasons only), so the agent knows about them. Every other tool keeps today's single text block.
- **Human CLI.** `get` prints one line per attachment (name and size, or the skip reason). `--json` prints the full result, data included.
- **Tool description.** Update `get_task`'s description to say it returns the task's note images.
- **Privacy.** No new network destination: downloads use the existing note-image storage (D291), which is already on the privacy page. Record a D-number in PLAN.md.

## Testing Decisions

- Test behaviour at the two process boundaries. Don't test helper internals.
- **Seam 1: the app's agent API `get`** (vitest, beside the existing agent API tests). Mock the app-files read and download.
  - Images come back in note order.
  - Subtask images are included.
  - Invalid names are never read.
  - A missing local file triggers a download.
  - The caps produce the right skip reasons.
  - Non-image files are marked `unsupported`.
  - A note with no images gives `attachments: []`.
- **Seam 2: MCP reply mapping** (cargo test, beside the existing `mcp_reply` and tool tests in the CLI).
  - A `get_task` result with `attachments` gives one text block without the image data plus one image block per included image.
  - Other tools still give one text block.
  - Errors are unchanged.
- Prior art: the agent API, agent ops and agent parse tests on the JS side; the `tools/call` tests in the CLI.
- **Check end to end:**
  - Build the CLI.
  - Paste an image into a task note in the running app.
  - Call `get_task` through the MCP server and confirm the image block arrives. The "Feed back from zeus" task is a real example.

## Out of Scope

- Images in `list_tasks` or `search_tasks` output.
- Letting agents add or replace images (writing attachments).
- PDF and text file attachments (FEAT-25), beyond reporting them as `unsupported`.
- Resizing or recompressing images.
- MCP resources (`resources/list`, `resources/read`). Image blocks on `get_task` are enough for now.

## Further Notes

- Image blocks in `tools/call` results are supported by every MCP protocol version the server already negotiates (2024-11-05 onward).
- Prompted by two open tasks ("Feed back from zeus" and the sidebar task) whose content is mostly a screenshot.
