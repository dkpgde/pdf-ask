# PDF Ask

A Chrome and Brave extension for reading PDFs with Claude or ChatGPT. Highlight a passage, type a
question, and it opens in your own chat with the surrounding text already included.

![Asking about a highlighted sentence in a PDF](docs/images/ask.png)

- **Context included.** Up to about 1,500 characters on each side of the selection are sent along,
  continuing onto the neighbouring page when needed.
- **No API key.** It uses the normal Claude and ChatGPT websites with your existing account.
- **Side chat.** Or ask the Claude Code or Codex installed on your computer, next to the PDF, with
  just the excerpt or the whole file. You see and can edit the full message before it is sent.
- **Shorter printouts.** *Article only* stops printing at the reference list or appendix.
- **Works with web and local PDFs**, including ones behind a login.
- **Light and dark themes**, following your system or set by you.

## Install

Requires Chrome 128 or newer, or a current version of Brave.

1. Clone this repository, or download it as a ZIP and unpack it.
2. Open `chrome://extensions` (or `brave://extensions`) and switch on **Developer mode**.
3. Click **Load unpacked** and choose the repository folder.
4. For PDFs on your computer: open **Details** on the PDF Ask card and switch on
   **Allow access to file URLs**.

### Side chat (optional, Windows only)

Needs [Node.js](https://nodejs.org) 20.11 or newer, and Claude Code or the Codex app, signed in.

Double-click `setup-side-chat.bat` in the repository folder, once. Run it again if you move the
folder.

## Use

### Asking about a passage

Open any PDF and highlight some text. In the box that appears, type a question, or leave it empty
for "What does this mean?", then choose **Claude** or **ChatGPT**. **Enter** sends to the one you
used last; **Esc** closes the box. The same options are in the right-click menu.

Claude opens with the message filled in, ready to send. ChatGPT sends it straight away.

The right-click menu also works on ordinary web pages, with the selected text only.

### Side chat

<img src="docs/images/side-chat.png" alt="The side chat, with a message to review before it is sent" width="360">

Two more buttons open a chat beside the PDF:

- **Excerpt** uses the highlight with the text around it.
- **Whole file** gives the chat the complete PDF. Each question then carries only the highlight, and
  the agent looks up the rest itself.

Either way, the message first appears under **Review before sending**, exactly as the agent will get
it. Edit any part of it, then press **Send** or **Ctrl+Enter**; **Cancel** sends nothing. You can
still change the agent, folder, chat or model at this point. Questions you ask in the meantime wait
their turn.

To send Excerpt questions straight into a chat that is already open, click the extension's icon and
untick **Review excerpt follow-ups**. The first message of a chat and everything with Whole file are
still shown for review.

At the top, choose Claude Code or Codex, the folder it runs in, and a new or an earlier chat. The
folders are the ones the agent already knows. Choose one you trust: the agent can use tools and
project settings there. Pressing the same button again continues the chat; the other button or
another PDF starts a new one.

Messages you type in the panel are sent as they are, without a review, because nothing is added to
them. In a new chat you can check **Include the whole PDF**, which does add something, so that
message is shown for review as well.

Below the message box, choose the model and effort. *Default* is whatever the agent is set to, and
a change applies from the next message.

Claude Code chats started here don't show up in the Claude desktop app by themselves. **Open in app**
moves the current one there (needs Claude Code 2.1.285 or newer).

The agent keeps its own settings, including what it may do without asking. When it has to ask, the
question appears in the chat.

### Printing without the references

Switch on **Article only** in the toolbar. It looks for the reference list or appendix, whichever
comes first, and shows the page range it will print.

![The Article only button and Last page field](docs/images/article-only.png)

Detection isn't perfect. In a textbook with references after every chapter, for example, it stops
at the first list. Set **Last page** to override it, or clear the field to go back to automatic.
Both settings are remembered per PDF, and the PDF itself is never changed.

### Theme

The viewer, side chat and pop-up follow your system's light or dark theme. To choose one yourself,
click the extension's icon, or the button at the top right of the side chat. PDF pages keep their
own colours.

### Going back to the browser's own viewer

Click the extension's icon and untick **Open PDFs in the PDF Ask viewer**.

## Privacy

The extension has no server, analytics or tracking. Choosing a website chat includes your
selection, question and surrounding text in the address opened on `claude.ai` or `chatgpt.com`.

The side chat sends them to Claude Code or Codex on your computer instead, which pass on what they
use to Anthropic or OpenAI. Unless you switch off the review of excerpt follow-ups, nothing goes to
the agent until you confirm it. **Whole file** saves the PDF and extracted text in
`%LOCALAPPDATA%\pdf-ask\files` before the review, so that the message can show where they are; they
stay there if you cancel. When the helper starts, it removes copies last saved or used by an attached
side chat more than 30 days ago. The agents keep their own chat histories.

| Permission | Why it is needed |
| --- | --- |
| Access to all sites | PDFs can be on any site, and the viewer has to load them |
| `declarativeNetRequestWithHostAccess` | Opens PDF links in the PDF Ask viewer |
| `webNavigation` | Does the same for local files |
| `tabs` | Opens the chat next to the current tab |
| `contextMenus` | Adds the right-click items |
| `storage` | Remembers whether the viewer is on |
| `sidePanel` | Shows the side chat |
| `nativeMessaging` | Starts the helper for the side chat, only while one is open |

## Limitations

- PDFs that a site serves as downloads still download. Open the downloaded file instead.
- Scanned PDFs without selectable text can't be highlighted, and their references can't be found.
- The page box counts from the start of the file, which may differ from the printed page numbers.
- A Codex chat that is open in the Codex app can't be continued here until it is closed there.
- Both agents count towards your normal plan limits.

## Development

There is no build step. After changing the code, press reload on the extension's card.

```sh
node --test test/*.test.mjs
```

| Path | Contents |
| --- | --- |
| `background.mjs` | Redirects PDFs to the viewer; right-click menu |
| `ask/hook.mjs` | Opens the PDF, the question box, and the text around a selection |
| `ask/prompt.mjs` | Builds the prompts and keeps the address within its length limit |
| `ask/article.mjs` | Finds the reference list or appendix |
| `ask/print.mjs` | Prints the original PDF directly where possible |
| `ask/worker.mjs` | Starts the PDF.js worker early |
| `ask/theme.js` | The light or dark theme, shared by all pages |
| `popup.html`, `popup.mjs` | The pop-up behind the extension's icon |
| `panel/` | The side chat; `vendor/` holds marked, DOMPurify and KaTeX |
| `helper/` | Runs Claude Code and Codex for the side chat |
| `pdfjs/` | PDF.js 6.5.438 |

The design is described in [docs/design.md](docs/design.md).

### Upgrading PDF.js

`pdfjs/` is the prebuilt PDF.js release. Only `pdfjs/web/viewer.html` is changed; reapply these
edits after an upgrade:

1. Load `ask/worker.mjs` before `pdf.mjs`.
2. Load `ask/hook.css` and `ask/hook.mjs` before `viewer.mjs`.
3. In the content security policy, add `file: chrome-extension:` to `connect-src` and
   `object-src blob:`.
4. Add the *Article only* button and *Last page* field inside `toolbarViewerRight`.

Source maps and the demo PDF from the release are left out of the repository.

## License

[MIT](LICENSE). The bundled [PDF.js](https://github.com/mozilla/pdf.js) is licensed under
[Apache 2.0](pdfjs/LICENSE); its fonts, character maps and decoders carry their own licenses in
their folders. The libraries in `panel/vendor/` have their licenses next to them.

Not affiliated with Anthropic, OpenAI or Mozilla.
