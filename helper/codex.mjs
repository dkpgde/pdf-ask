// Codex, through `codex app-server` (one JSON message per line), using its own sign-in and settings.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { CHOICES, findProgram, recent, usableFolders } from "./shared.mjs";

/** The desktop app keeps a copy in a folder whose name changes with updates. */
function program() {
  const bin = path.join(process.env.LOCALAPPDATA ?? "", "OpenAI", "Codex", "bin");
  const copies = fs.existsSync(bin) ? fs.readdirSync(bin).map((dir) => path.join(bin, dir, "codex.exe")).filter(fs.existsSync) : [];
  copies.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return findProgram("codex.exe", copies);
}

let server = null;  // promise of { call, reply }
let chat = null;    // { threadId, emit, ask, turnId }
const items = new Map(); // running items, to show what an approval is about

function start() {
  const file = program();
  if (!file) throw new Error("Codex was not found. Install the Codex app and sign in there.");
  const child = spawn(file, ["app-server"], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
  const waiting = new Map();
  let lastId = 0;
  const write = (message) => child.stdin.write(JSON.stringify(message) + "\n");
  const call = (method, params) => new Promise((resolve, reject) => {
    waiting.set(++lastId, { resolve, reject });
    write({ id: lastId, method, params });
  });
  const gone = (error) => {
    server = null;
    for (const { reject } of waiting.values()) reject(new Error(error));
    chat?.emit({ type: "closed", error });
    chat = null;
  };
  child.on("error", (error) => gone(error.message));
  child.on("exit", () => gone("Codex stopped."));
  child.stdin.on("error", () => {}); // reported by "exit"
  createInterface({ input: child.stdout }).on("line", async (line) => {
    const m = JSON.parse(line);
    if (m.method && m.id !== undefined) {
      try { write({ id: m.id, result: await answer(m.method, m.params) }); }
      catch (error) { write({ id: m.id, error: { code: -32601, message: error.message } }); }
    } else if (m.method) notified(m.method, m.params);
    else {
      const { resolve, reject } = waiting.get(m.id) ?? {};
      waiting.delete(m.id);
      if (m.error) reject?.(new Error(m.error.message)); else resolve?.(m.result);
    }
  });
  return call("initialize", { clientInfo: { name: "pdf-ask", title: "PDF Ask", version: "1.1.0" } })
    .then(() => { write({ method: "initialized" }); return call; });
}

const call = async (method, params) => (await (server ??= start()))(method, params);

function describe(item) {
  switch (item.type) {
    case "commandExecution": return item.command;
    case "fileChange": return `Edit ${item.changes.map((c) => c.path).join(", ")}`;
    case "mcpToolCall": return `${item.server} ${item.tool}`;
    case "webSearch": return `Web search ${item.query ?? ""}`;
    default: return null;
  }
}

function notified(method, params) {
  if (!chat || params?.threadId !== chat.threadId) return;
  if (method === "item/started") {
    if (params.item.type === "fileChange") items.set(params.item.id, params.item);
    if (params.item.type === "agentMessage") chat.emit({ type: "delta", text: "\n\n" });
    const text = describe(params.item);
    if (text) chat.emit({ type: "tool", text });
  } else if (method === "item/agentMessage/delta") chat.emit({ type: "delta", text: params.delta });
  else if (method === "turn/completed") {
    if (chat.turnId && chat.turnId !== params.turn.id) return;
    chat.turnId = null;
    items.clear();
    chat.emit({ type: "done", error: params.turn.error?.message });
  }
}

/** Codex asks something: an approval, or a question for the reader. */
async function answer(method, params) {
  if (!chat || params.threadId !== chat.threadId || (chat.turnId && params.turnId && params.turnId !== chat.turnId)) {
    throw new Error("No matching chat");
  }
  const choose = async (title, detail, choices = [CHOICES.allow, CHOICES.always, CHOICES.deny]) =>
    chat.ask({ title, detail: detail.filter(Boolean).join("\n\n"), choices });
  const decision = (choice) => ({ decision: { [CHOICES.allow]: "accept", [CHOICES.always]: "acceptForSession" }[choice] ?? "decline" });

  switch (method) {
    case "item/commandExecution/requestApproval":
      return decision(await choose("Codex wants to run a command", [params.reason, params.command, params.cwd && `In ${params.cwd}`,
        params.additionalPermissions && JSON.stringify(params.additionalPermissions, null, 2),
        params.networkApprovalContext && `Network: ${JSON.stringify(params.networkApprovalContext)}`]));
    case "item/fileChange/requestApproval":
      return decision(await choose("Codex wants to change files", [params.reason, params.grantRoot && `Writes under ${params.grantRoot}`,
        ...(items.get(params.itemId)?.changes ?? []).map((c) => `${c.path}\n${c.diff}`)]));
    case "item/permissions/requestApproval": {
      const choice = await choose("Codex asks for more access", [params.reason, params.cwd, JSON.stringify(params.permissions, null, 2)]);
      return { permissions: [CHOICES.allow, CHOICES.always].includes(choice) ? params.permissions : {}, scope: choice === CHOICES.always ? "session" : "turn" };
    }
    case "mcpServer/elicitation/request": {
      // Only plain yes/no requests; forms are declined.
      const isForm = Object.keys(params.requestedSchema?.properties ?? {}).length > 0;
      if (isForm || params.url) {
        chat.emit({ type: "tool", text: "Declined a tool request that requires a form or external link." });
        return { action: "decline", content: null };
      }
      const choice = await choose(`${params.serverName ?? "A tool"} asks`, [params.message], [CHOICES.allow, CHOICES.deny]);
      return choice === CHOICES.allow ? { action: "accept", content: {} } : { action: "decline", content: null };
    }
    case "item/tool/requestUserInput": {
      const answers = await chat.ask({
        title: "Codex has a question",
        questions: params.questions.map((q) => ({ key: q.id, text: q.question, options: (q.options ?? []).map((o) => o.label) })),
      });
      return { answers: Object.fromEntries(Object.entries(answers ?? {}).map(([key, list]) => [key, { answers: list }])) };
    }
    default: throw new Error(`Not supported: ${method}`);
  }
}

export async function folders() {
  const { account, requiresOpenaiAuth } = await call("account/read", { refreshToken: false });
  if (!account && requiresOpenaiAuth) throw new Error("Codex is signed out. Open the Codex app and sign in.");
  const [{ data }, { config }] = await Promise.all([call("thread/list", { limit: 100 }), call("config/read", { includeLayers: false })]);
  return usableFolders([...data.map((t) => t.cwd), ...Object.keys(config.projects ?? {})]);
}

let defaults = {}; // from Codex's own settings

/** The models this account can use. An empty id means: whatever Codex is set to. */
export async function models() {
  const [{ data }, { config }] = await Promise.all([call("model/list", {}), call("config/read", { includeLayers: false })]);
  const list = data.filter((m) => !m.hidden).map((m) => ({
    id: m.model, name: m.displayName, about: m.description, efforts: m.supportedReasoningEfforts.map((e) => e.reasoningEffort), effort: m.defaultReasoningEffort,
  }));
  const usual = list.find((m) => m.id === (config.model ?? data.find((d) => d.isDefault)?.model));
  defaults = { model: config.model ?? usual?.id, effort: config.model_reasoning_effort ?? usual?.effort };
  // Codex's effort setting applies to every model.
  return [{ ...usual, id: "", name: `Default (${usual?.name ?? config.model})`, efforts: usual?.efforts ?? [] }, ...list]
    .map((m) => ({ ...m, effort: config.model_reasoning_effort ?? m.effort }));
}

export async function threads(cwd) {
  const { data } = await call("thread/list", { cwd, limit: 40, sortKey: "updated_at" });
  return data.map((t) => ({ id: t.id, title: t.name || t.preview || "Untitled", at: t.updatedAt * 1000 }));
}

export async function history(id) {
  const { thread } = await call("thread/read", { threadId: id, includeTurns: true });
  return recent(thread.turns.flatMap((turn) => turn.items).flatMap((item) => {
    if (item.type === "agentMessage") return [{ role: "assistant", text: item.text }];
    if (item.type === "userMessage") return [{ role: "user", text: item.content.map((c) => c.text ?? "").join("\n") }];
    return [];
  }));
}

export async function open({ cwd, id, emit, ask }) {
  const { thread } = await (id ? call("thread/resume", { threadId: id, excludeTurns: true }) : call("thread/start", { cwd })).catch((error) => {
    if (!/active writer/.test(error.message)) throw error;
    throw new Error("This chat is open somewhere else, in the Codex app or another tab. Close it there, or start a new chat.");
  });
  const mine = chat = { threadId: thread.id, emit, ask };
  emit({ type: "chat", id: thread.id });
  const using = {};
  // Codex keeps a choice for the rest of the thread, so going back to "default" has to be said.
  const choice = (key, value) => {
    const send = value || (using[key] ? defaults[key] : undefined);
    using[key] = value;
    return send;
  };
  return {
    async send(text, { model, effort }) {
      try {
        const { turn } = await call("turn/start", {
          threadId: thread.id, input: [{ type: "text", text, text_elements: [] }], model: choice("model", model), effort: choice("effort", effort),
        });
        mine.turnId = turn.id;
      } catch (error) { emit({ type: "done", error: error.message }); }
    },
    stop() { if (mine.turnId) call("turn/interrupt", { threadId: thread.id, turnId: mine.turnId }).catch(() => {}); },
    close() {
      if (chat !== mine) return;
      if (mine.turnId) this.stop();
      chat = null;
      items.clear();
      call("thread/unsubscribe", { threadId: thread.id }).catch(() => {});
    },
  };
}
