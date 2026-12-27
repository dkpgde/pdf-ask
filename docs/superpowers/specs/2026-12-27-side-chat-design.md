# Side chat design

**Status:** approved December 27, 2026.

## Why

Ask about a PDF in a chat right next to it, answered by the Claude Code or Codex that is already
installed and signed in. No API key.

## What he asked for

- A side chat with two options:
  - **Excerpt:** gets the highlighted text, the question and the text around it, as today.
  - **Whole file:** has the whole PDF; each message carries only the highlighted part and the question.
- A choice of which folder a new chat runs in, limited to folders the chosen agent already knows.
- Permissions: whatever is the default in each harness.
- Existing threads only if they turn out to be trivial to add. They were, and are included.

## How it behaves

- The question box gets two more buttons, **Excerpt** and **Whole file**. The Claude and ChatGPT
  website buttons stay as they are.
- Both open the browser's side panel next to the PDF. The top of the panel shows the agent
  (Claude Code or Codex) and the folder. Both are remembered; the first time, he picks them before
  anything is sent.
- The answer appears as it is written. He can type follow-ups, and stop an answer.
- Highlighting something else and pressing the same button continues the open chat. The other button,
  another agent, another folder, another PDF or **New chat** starts a new one.
- Each agent keeps its own permission settings. When those settings make it ask, the question appears
  in the panel. Reading the saved PDF copy never needs approval.
- If the helper or an agent is missing or signed out, the panel says so and names the fix.

## How the whole file gets there

The viewer already holds the PDF, including ones behind a login. It passes the helper two things,
once per PDF: the original file, and its text with page numbers marked. The helper saves both in its
own folder, and the chat is told where they are and which page the highlight is on.

The agent looks up the parts it needs instead of receiving every page up front. A 100-page PDF would
otherwise use up a lot of the plan's limits. Codex works from the text; Claude can also look at the
original pages, for figures and formulas. A scanned PDF has no text, so only Claude can read it.

Saved copies are deleted after 30 days without use.

## Approaches

- **Small helper started by the browser (chosen; the how was left to the builder).** Runs only while
  a chat is open, and only this extension can reach it. Needs one install command, run by him.
- **Local web app, like T3 Code.** Has to be kept running and protected from other websites.
- **Links into the desktop apps.** No chat in the browser.

## Constraints

- PDF text is untrusted. It is passed as material to read, and the harness's own approval settings apply.
- Websites must not be able to load the chat page or start a chat.
- Claude Code: `~/.local/bin/claude.exe`. Codex: the copy its desktop app keeps in
  `%LOCALAPPDATA%\OpenAI\Codex\bin\<id>\codex.exe`; the id can change with updates, so look it up
  each time.
- The browser is Brave; Chrome should work too.

## Not included

Picking arbitrary folders, model settings, chats on ordinary web pages.

## Left to the builder

The helper's message format, panel styling, and how files are split for transfer.
