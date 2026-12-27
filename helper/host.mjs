// Started by the browser while a side chat is open, and ends with it.
// Messages in both directions are JSON with a 4-byte length in front (native messaging).
import fs from "node:fs";
import path from "node:path";
import * as claude from "./claude.mjs";
import * as codex from "./codex.mjs";
import { FILES } from "./shared.mjs";

const agents = { claude, codex };
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

function emit(message) {
  const body = Buffer.from(JSON.stringify(message));
  if (body.length > 1_000_000) {
    if (message.type === "ask") throw new Error("The approval request is too large to display.");
    const type = ["done", "closed"].includes(message.type) ? message.type : "error";
    return emit({ type, during: message.type, chat: message.chat, agent: message.agent, error: "The agent's message is too large to display." });
  }
  const size = Buffer.alloc(4);
  size.writeUInt32LE(body.length);
  process.stdout.write(Buffer.concat([size, body]));
}

// ---- Saved PDFs ------------------------------------------------------------
const fileId = /^[0-9a-f]{16}$/;
function cleanUp() {
  fs.mkdirSync(FILES, { recursive: true });
  for (const name of fs.readdirSync(FILES).filter((name) => fileId.test(name))) {
    const dir = path.join(FILES, name);
    try {
      const stat = fs.lstatSync(dir);
      if (stat.isDirectory() && Date.now() - stat.mtimeMs > KEEP_MS) fs.rmSync(dir, { recursive: true, force: true });
    } catch { /* another helper may be using it */ }
  }
}

let partial;
function discardPartial() {
  if (partial) fs.rmSync(partial, { force: true });
  partial = null;
}

/** One part of a PDF ("pdf") or of its text ("txt"). */
function saveFile({ id, kind, data, first, last, request }) {
  if (typeof id !== "string" || !fileId.test(id) || !["pdf", "txt"].includes(kind)) throw new Error("Bad file message");
  const dir = path.join(FILES, id);
  const file = path.join(dir, `document.${kind}`);
  // Each panel has its own process. Publish complete files even when two tabs share a PDF.
  const temp = `${file}.${process.pid}.part`;
  if (first) {
    discardPartial();
    fs.mkdirSync(dir, { recursive: true });
    if (!fs.lstatSync(dir).isDirectory()) throw new Error("Invalid PDF folder");
    partial = temp;
  }
  if (partial !== temp) throw new Error("Unexpected file part");
  fs.writeFileSync(temp, Buffer.from(data, "base64"), { flag: first ? "wx" : "a" });
  if (last) {
    fs.renameSync(temp, file);
    partial = null;
  }
  emit({ type: "saved", request, file });
}

// ---- Questions to the reader -----------------------------------------------
const asked = new Map();
let lastAsk = 0;

function ask(question, signal, chat) {
  if (signal?.aborted || chat !== active) return null;
  return new Promise((resolve) => {
    const id = ++lastAsk;
    if (question.detail?.length > 100_000) {
      emit({ type: "tool", chat, text: "Denied an approval request too large to display in full." });
      return resolve(null);
    }
    emit({ type: "ask", chat, id, ...question });
    asked.set(id, resolve);
    signal?.addEventListener("abort", () => { if (settle(id, null)) emit({ type: "unask", chat, id }); }, { once: true });
  });
}

function settle(id, value) {
  const resolve = asked.get(id);
  asked.delete(id);
  resolve?.(value);
  return !!resolve;
}

// ---- Messages from the panel -----------------------------------------------
let chat, active, fileDir;
const foldersByAgent = new Map();
const knownThreads = new Map();

function closeChat() {
  active = null;
  chat?.close();
  chat = null;
  dismissQuestions();
}

function dismissQuestions() {
  for (const id of asked.keys()) {
    settle(id, null);
    if (active) emit({ type: "unask", id, chat: active });
  }
}

async function handle(m) {
  if (["threads", "history", "open", "app"].includes(m.type)) {
    if (!foldersByAgent.get(m.agent)?.includes(m.cwd)) throw new Error("Choose a known folder.");
    if (m.id != null && knownThreads.get(m.agent + m.id) !== m.cwd) throw new Error("Choose a chat in this folder.");
  }
  switch (m.type) {
    case "setup": {
      const folders = await agents[m.agent].folders();
      foldersByAgent.set(m.agent, folders);
      return emit({ type: "setup", agent: m.agent, folders });
    }
    case "models": // takes a moment, so nothing waits for it; without it, only the defaults are offered
      if (foldersByAgent.has(m.agent)) void agents[m.agent].models().then((models) => emit({ type: "models", agent: m.agent, models }), () => {});
      return;
    case "threads": {
      const threads = await agents[m.agent].threads(m.cwd);
      for (const t of threads) {
        knownThreads.set(m.agent + t.id, m.cwd);
        t.title = t.title.slice(0, 80);
      }
      return emit({ type: "threads", agent: m.agent, cwd: m.cwd, threads });
    }
    case "history": return emit({ type: "history", id: m.id, messages: await agents[m.agent].history(m.id, m.cwd) });
    case "file": return saveFile(m);
    case "cancel": return discardPartial();
    case "open": {
      closeChat();
      active = m.chat;
      fileDir = typeof m.fileId === "string" && fileId.test(m.fileId) ? path.join(FILES, m.fileId) : undefined;
      // A closed chat may still have something to say; "chat" tells the panel which one is talking.
      const forChat = (message) => {
        if (active !== m.chat) return;
        if (message.type === "chat") knownThreads.set(m.agent + message.id, m.cwd);
        if (message.type === "done" || message.type === "closed") dismissQuestions();
        emit({ ...message, chat: m.chat });
      };
      chat = await agents[m.agent].open({ cwd: m.cwd, id: m.id, fileDir, emit: forChat, ask: (q, signal) => ask(q, signal, m.chat) });
      return;
    }
    case "send":
      if (!chat || m.chat !== active) return;
      if (fileDir) fs.utimesSync(fileDir, new Date(), new Date());
      return chat.send(m.text, m);
    case "stop":
      dismissQuestions();
      return chat?.stop();
    case "close": return closeChat();
    case "app": // the chat must not be running here at the same time
      closeChat();
      claude.openInApp(m.id, m.cwd);
      return emit({ type: "in-app" });
    case "answer": return settle(m.id, m.value);
  }
}

cleanUp();
// Fill each frame once. Concatenating the growing buffer on every pipe read was quadratic.
let header = true, frame = Buffer.alloc(4), offset = 0;
for await (const chunk of process.stdin) {
  for (let at = 0; at < chunk.length;) {
    const n = chunk.copy(frame, offset, at);
    at += n;
    offset += n;
    if (offset < frame.length) break;
    offset = 0;
    if (header) {
      const size = frame.readUInt32LE();
      if (!size || size > 64 * 1024 * 1024) throw new Error("Invalid message size");
      frame = Buffer.allocUnsafe(size);
    } else {
      const m = JSON.parse(frame.toString("utf8"));
      frame = Buffer.alloc(4);
      try { await handle(m); }
      catch (error) { emit({ type: "error", during: m.type, agent: m.agent, chat: m.chat, request: m.request, error: error.message }); }
    }
    header = !header;
  }
}
closeChat();
discardPartial();
process.exit();
