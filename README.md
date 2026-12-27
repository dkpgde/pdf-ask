# PDF Ask

A Chrome and Brave extension for reading PDFs with Claude or ChatGPT. Highlight a passage, type a
question, and it opens in your own chat with the surrounding text already included.

![Asking about a highlighted sentence in a PDF](docs/images/ask.png)

- **Context included.** Up to about 1,500 characters on each side of the selection are sent along,
  continuing onto the neighbouring page when needed.
- **No API key.** It uses the normal Claude and ChatGPT websites with your existing account.
- **Shorter printouts.** *Article only* stops printing at the reference list or appendix.
- **Works with web and local PDFs**, including ones behind a login.

## Install

Requires Chrome 128 or newer, or a current version of Brave.

1. Clone this repository, or download it as a ZIP and unpack it.
2. Open `chrome://extensions` (or `brave://extensions`) and switch on **Developer mode**.
3. Click **Load unpacked** and choose the repository folder.
4. For PDFs on your computer: open **Details** on the PDF Ask card and switch on
   **Allow access to file URLs**.

## Use

### Asking about a passage

Open any PDF and highlight some text. In the box that appears, type a question, or leave it empty
for "What does this mean?", then choose **Claude** or **ChatGPT**. **Enter** sends to the one you
used last; **Esc** closes the box. The same options are in the right-click menu.

Claude opens with the message filled in, ready to send. ChatGPT sends it straight away.

The right-click menu also works on ordinary web pages, with the selected text only.

### Printing without the references

Switch on **Article only** in the toolbar. It looks for the reference list or appendix, whichever
comes first, and shows the page range it will print.

![The Article only button and Last page field](docs/images/article-only.png)

Detection isn't perfect. In a textbook with references after every chapter, for example, it stops
at the first list. Set **Last page** to override it, or clear the field to go back to automatic.
Both settings are remembered per PDF, and the PDF itself is never changed.

### Going back to the browser's own viewer

Click the extension's icon and untick **Open PDFs in the PDF Ask viewer**.

## Privacy

The extension has no server, analytics or tracking. Your selection, question and surrounding text
leave your browser only when you choose a chat, as part of the address opened on `claude.ai` or
`chatgpt.com`.

| Permission | Why it is needed |
| --- | --- |
| Access to all sites | PDFs can be on any site, and the viewer has to load them |
| `declarativeNetRequestWithHostAccess` | Opens PDF links in the PDF Ask viewer |
| `webNavigation` | Does the same for local files |
| `tabs` | Opens the chat next to the current tab |
| `contextMenus` | Adds the right-click items |
| `storage` | Remembers whether the viewer is on |

## Limitations

- PDFs that a site serves as downloads still download. Open the downloaded file instead.
- Scanned PDFs without selectable text can't be highlighted, and their references can't be found.
- The page box counts from the start of the file, which may differ from the printed page numbers.

## Development

There is no build step. After changing the code, press reload on the extension's card.

```sh
node --test test/*.test.mjs
```

| Path | Contents |
| --- | --- |
| `background.mjs` | Redirects PDFs to the viewer; right-click menu |
| `ask/hook.mjs` | Opens the PDF, the question box, and the text around a selection |
| `ask/prompt.mjs` | Builds the prompt and keeps the address within its length limit |
| `ask/article.mjs` | Finds the reference list or appendix |
| `ask/print.mjs` | Prints the original PDF directly where possible |
| `ask/worker.mjs` | Starts the PDF.js worker early |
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
their folders.

Not affiliated with Anthropic, OpenAI or Mozilla.
