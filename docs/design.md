# Design

**Goal:** while reading a PDF, highlight a confusing passage and get an explanation that takes the
surrounding text into account, in the reader's own Claude or ChatGPT web chat.

## Approach

The extension opens PDFs in its own copy of the PDF.js viewer. It therefore knows exactly where a
selection sits and can reliably take the text around it.

Alternatives considered:

- **Keep the browser's viewer** and search a re-parsed copy of the PDF for the selection. Repeated
  phrases are ambiguous, and line breaks and hyphens cause mismatches.
- **A separate drag-and-drop reader page.** It changes how people open PDFs.

## Opening PDFs

- Web PDFs are redirected based on the response's content type, so links without a `.pdf` ending
  work too. Attachments are left alone.
- Local files are caught on navigation, because the redirect rules can't see `file://` addresses.
- The PDF.js worker starts while the viewer is still loading, which shortens the wait for the
  first page.

## Asking

- The context is capped at 1,500 characters per side and spills into the previous or next page.
- The chat's address stays within 7,000 characters, measured after encoding. The context is
  shortened first, then the selection.
- Each question opens a new tab at `claude.ai/new?q=…` or `chatgpt.com/?q=…`.

```
What does this mean? «selection»

Context (the highlighted part is marked with >>> <<<):
…before… >>>selection<<< …after…
```

## Printing

- The original PDF is handed to the browser's own print path where possible, which keeps the text
  sharp and avoids page headers and footers. Edited, rotated, encrypted and form PDFs use PDF.js
  printing instead.
- *Article only* looks for a heading such as "References" or "Appendix A". The line must have extra
  space above it and be at least as large as the body text, so a sentence ending in
  "see Appendix B." doesn't count.
- If the heading is partway down a page, the rest of that page is blanked. This also goes through
  PDF.js printing.

## Not planned

Sending into an existing chat, a chat panel inside the viewer, API keys.
