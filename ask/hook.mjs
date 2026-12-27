// Runs inside the PDF.js viewer page. Loads the PDF named by ?src=…, shows the
// "Ask" pill on text selection, and builds the prompt with surrounding context.
// Works with or without chrome.* APIs (so it can be tested on a plain web server).
import { askUrl, MAX_SIDE } from "./prompt.mjs";
import { installPrinting } from "./print.mjs";
import { installArticle } from "./article.mjs";
import { port } from "./worker.mjs";

const hasChrome = typeof chrome !== "undefined" && !!chrome.runtime?.id;

// ---- 1. Open the PDF -------------------------------------------------------
// PDF.js refuses cross-origin ?file= URLs, so we pass ?src= and open it ourselves.
function sourceUrl() {
  const q = location.search;
  const i = q.indexOf("src=");
  return i >= 0 ? q.slice(i + 4) : "";
}

document.addEventListener("webviewerloaded", async () => {
  window.PDFViewerApplicationOptions.set("defaultUrl", "");
  const viewer = window.PDFViewerApplication;
  await viewer.initializedPromise;
  // Apply after stored preferences so navigation always uses the file's page numbers.
  window.PDFViewerApplicationOptions.set("disablePageLabels", true);
  installPrinting(viewer, installArticle(viewer));
  const src = sourceUrl();
  if (!src) return;
  // withCredentials: send cookies, so PDFs behind a login load.
  const worker = window.pdfjsLib.PDFWorker.create({ port });
  viewer.open({ url: src, originalUrl: src, withCredentials: true, worker });
}, { once: true });

// ---- 2. Context around a selection ----------------------------------------
const app = () => window.PDFViewerApplication;

function layerOf(node) {
  const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
  const page = el?.closest(".page[data-page-number]");
  const layer = page?.querySelector(".textLayer");
  return page && layer ? { layer, page: Number(page.dataset.pageNumber) } : null;
}

/** Collect both sides in one pass, keeping PDF.js line breaks for dehyphenation. */
function splitLayer(layer, range) {
  let before = "", after = "";
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    let text;
    if (n.nodeType === Node.TEXT_NODE) text = n.data;
    else if (n.nodeName === "BR") text = "\n";
    else continue;
    if (n === range.startContainer) before += text.slice(0, range.startOffset);
    if (n === range.endContainer) after += text.slice(range.endOffset);
    if (n === range.startContainer || n === range.endContainer) continue;
    const side = range.comparePoint(n, 0);
    if (side < 0) before += text;
    if (side > 0) after += text;
  }
  return { before, after };
}

async function pageText(n) {
  const doc = app()?.pdfDocument;
  if (!doc || n < 1 || n > doc.numPages) return "";
  const content = await (await doc.getPage(n)).getTextContent();
  return content.items.map((it) => (it.str ?? "") + (it.hasEOL ? "\n" : "")).join("");
}

async function contextFor(range) {
  const start = layerOf(range.startContainer);
  const end = layerOf(range.endContainer);
  const first = start && splitLayer(start.layer, range);
  const last = start?.layer === end?.layer ? first : end && splitLayer(end.layer, range);
  const before = first?.before ?? "", after = last?.after ?? "";
  const [prev, next] = await Promise.all([
    start && before.trim().length < MAX_SIDE ? pageText(start.page - 1) : null,
    end && after.trim().length < MAX_SIDE ? pageText(end.page + 1) : null,
  ]);
  return { beforeRaw: prev == null ? before : prev + "\n" + before, afterRaw: next == null ? after : after + "\n" + next };
}

async function openTab(url) {
  if (hasChrome && chrome.tabs?.create) {
    const cur = await chrome.tabs.getCurrent().catch(() => null);
    chrome.tabs.create({ url, index: cur ? cur.index + 1 : undefined, openerTabId: cur?.id });
  } else {
    window.open(url, "_blank", "noopener");
  }
}

let savedRange = null;

async function ask(target, range, question = "") {
  if (!range) return;
  const selection = range.toString();
  if (!selection.trim()) return;
  const ctx = await contextFor(range);
  const url = askUrl({ target, question, selection, ...ctx });
  window.__pdfAskLastUrl = url; // for debugging / tests
  await openTab(url);
}

// ---- 3. Floating pill with a question box ----------------------------------
// Enter sends to the last-used chat; the buttons pick one explicitly.
const TARGET_KEY = "pdfask-target";
let enterTarget = localStorage.getItem(TARGET_KEY) || "claude";

const pill = document.createElement("div");
pill.id = "pdfask-pill";
pill.hidden = true;
pill.innerHTML =
  '<input type="text" placeholder="What does this mean?" aria-label="Your question" spellcheck="true" />' +
  '<button type="button" data-target="claude">Claude</button>' +
  '<button type="button" data-target="chatgpt">ChatGPT</button>';
const input = pill.querySelector("input");

function markEnterTarget() {
  for (const b of pill.querySelectorAll("button")) b.classList.toggle("pdfask-default", b.dataset.target === enterTarget);
}

function send(target) {
  enterTarget = target;
  localStorage.setItem(TARGET_KEY, target);
  const question = input.value;
  const range = savedRange;
  hidePill();
  ask(target, range, question);
}

// Buttons must not steal focus/selection; the input must be focusable.
pill.addEventListener("mousedown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
pill.addEventListener("click", (e) => {
  const target = e.target.closest("button")?.dataset.target;
  if (target) send(target);
});
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); send(enterTarget); }
  else if (e.key === "Escape") { e.preventDefault(); hidePill(); }
});

// Focusing the input clears the page selection, so paint our own highlight.
const highlights = typeof CSS !== "undefined" && CSS.highlights;
function paintHighlight(range) { if (highlights) highlights.set("pdfask", new Highlight(range)); }
function clearHighlight() { if (highlights) highlights.delete("pdfask"); }

function hidePill() {
  if (pill.hidden) return;
  pill.hidden = true;
  input.value = "";
  clearHighlight();
}

/** The pill is "in use" once the reader clicked into it or typed something. */
const engaged = () => !pill.hidden && (pill.contains(document.activeElement) || input.value !== "");

function currentRange() {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0 || !sel.toString().trim()) return null;
  const range = sel.getRangeAt(0);
  const viewer = document.getElementById("viewerContainer");
  return viewer?.contains(range.commonAncestorContainer) ? range : null;
}

function placePill() {
  if (!savedRange) return;
  const rects = savedRange.getClientRects();
  const r = rects[rects.length - 1] ?? savedRange.getBoundingClientRect();
  const w = pill.offsetWidth, h = pill.offsetHeight;
  let top = r.bottom + 8;
  if (top + h > innerHeight - 8) top = r.top - h - 8;
  pill.style.left = `${Math.max(8, Math.min(r.right - w / 2, innerWidth - w - 8))}px`;
  pill.style.top = `${Math.max(8, Math.min(top, innerHeight - h - 8))}px`;
}

function showPill(range, { focus = false } = {}) {
  savedRange = range.cloneRange();
  if (!pill.isConnected) document.body.append(pill);
  markEnterTarget();
  pill.hidden = false;
  placePill();
  paintHighlight(savedRange);
  if (focus) input.focus();
}

function maybeShowPill() {
  if (engaged()) return;
  const range = currentRange();
  if (range) showPill(range); else hidePill();
}

document.addEventListener("mouseup", (e) => {
  if (pill.contains(e.target)) return;
  setTimeout(maybeShowPill, 0); // let the selection settle
});
document.addEventListener("keyup", (e) => {
  if (pill.contains(e.target)) return; // typing in the box (Shift for capitals!)
  if (e.shiftKey || e.key === "Shift") maybeShowPill();
});
document.addEventListener("mousedown", (e) => { if (!pill.contains(e.target)) hidePill(); });
document.addEventListener("selectionchange", () => { if (!pill.hidden && !engaged() && !currentRange()) hidePill(); });
document.addEventListener("scroll", () => { if (engaged()) placePill(); else hidePill(); }, true);
addEventListener("resize", () => { if (!pill.hidden) placePill(); });

// ---- 4. Right-click menu (sent by background.mjs) --------------------------
// Opens the question box with the clicked chat as the Enter target.
if (hasChrome) {
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type !== "ask") return;
    const range = currentRange() ?? savedRange;
    if (!range) return;
    enterTarget = msg.target;
    showPill(range, { focus: true });
  });
}
