// Claude Code, through the Agent SDK, using the installed program and its sign-in and settings.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getSessionMessages, listSessions, query } from "@anthropic-ai/claude-agent-sdk";
import { CHOICES, findProgram, recent, usableFolders } from "./shared.mjs";

// An API key in the environment would be billed instead of the signed-in plan.
const { ANTHROPIC_API_KEY, ...env } = process.env;

const program = () => findProgram("claude.exe", [path.join(os.homedir(), ".local", "bin", "claude.exe")]);

export async function folders() {
  if (!program()) throw new Error("Claude Code was not found. Install it, then run “claude” once to sign in.");
  const sessions = await listSessions();
  let projects = {};
  try {
    projects = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".claude.json"), "utf8")).projects ?? {};
  } catch { /* no settings file yet */ }
  return usableFolders([...sessions.map((s) => s.cwd), ...Object.keys(projects)]);
}

export async function threads(cwd) {
  const sessions = await listSessions({ dir: cwd, limit: 40, includeWorktrees: false });
  return sessions.filter((s) => !s.archived)
    .map((s) => ({ id: s.sessionId, title: s.customTitle || s.summary || s.firstPrompt || "Untitled", at: s.lastModified }));
}

/** Notes that Claude Code itself adds to a chat, such as after a change of model. */
const INTERNAL = /<(system-reminder|local-command-[a-z]+|command-[a-z]+)>[\s\S]*?<\/\1>/g;

export async function history(id, cwd) {
  const messages = await getSessionMessages(id, { dir: cwd });
  return recent(messages.filter((m) => !m.parent_tool_use_id).map((m) => {
    const content = m.message?.content ?? "";
    const text = typeof content === "string" ? content
      : content.filter((block) => block.type === "text").map((block) => block.text).join("\n\n");
    return { role: m.type, text: text.replace(INTERNAL, "") };
  }));
}

function readSettings() {
  try { return JSON.parse(fs.readFileSync(path.join(os.homedir(), ".claude", "settings.json"), "utf8")); } catch { return {}; }
}

/** The models this account can use. An empty id means: whatever Claude Code is set to. */
export async function models() {
  const session = query({
    prompt: (async function* () { await new Promise(() => {}); })(), // asks nothing
    options: { env, cwd: os.homedir(), pathToClaudeCodeExecutable: program(), persistSession: false },
  });
  try {
    const list = (await session.supportedModels()).map((m) => ({
      id: m.value, name: /\d/.test(m.displayName) ? m.displayName : m.description?.split(" · ")[0] || m.displayName, // "Opus", "Default": the version is in the description
      about: m.description, efforts: m.supportedEffortLevels ?? [],
    }));
    const { model, effortLevel } = readSettings();
    const usual = list.find((m) => m.id === (model ?? "default"));
    return [
      { ...usual, id: "", name: `Default (${usual?.name ?? model})`, efforts: usual?.efforts ?? [], effort: effortLevel },
      ...list.filter((m) => m.id !== "default"),
    ];
  } finally { session.close(); }
}

/** Chats started by other programs are missing from the app's lists, so hand this one over. */
export function openInApp(id, cwd) {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error("Unknown chat");
  const file = program();
  const [major, minor, patch] = execFileSync(file, ["--version"], { encoding: "utf8", windowsHide: true }).match(/\d+/g).map(Number);
  if (major * 1e6 + minor * 1e3 + patch < 2_001_285) {
    throw new Error("Opening a chat in the Claude app needs Claude Code 2.1.285 or newer. Run “claude update” in a terminal, then try again.");
  }
  // Claude Code only does this from a real terminal window. It closes by itself unless there is an error to read.
  const cmd = path.join(process.env.SystemRoot, "System32", "cmd.exe");
  spawn(cmd, ["/d", "/s", "/c", `"start "Opening in the Claude app" "${cmd}" /d /s /c ""${file}" --desktop --resume ${id} || pause""`],
    { cwd, env, windowsVerbatimArguments: true, windowsHide: true, stdio: "ignore" });
}

function describe(name, input) {
  const what = input.file_path ?? input.command ?? input.pattern ?? input.query ?? input.url ?? input.description ?? "";
  return `${name} ${String(what).slice(0, 200)}${input.pages ? ` (pages ${input.pages})` : ""}`;
}

export async function open({ cwd, id, fileDir, emit, ask }) {
  const inbox = [];
  let wake = () => {};
  let closed = false, stopped = false, streamed = false;

  async function* input() {
    while (!closed) {
      while (inbox.length) yield { type: "user", message: { role: "user", content: inbox.shift() }, parent_tool_use_id: null };
      await new Promise((resolve) => { wake = resolve; });
    }
  }

  async function canUseTool(name, toolInput, { signal, suggestions }) {
    if (name === "AskUserQuestion") {
      const answers = await ask({
        title: "Claude has a question",
        questions: toolInput.questions.map((q) => ({
          key: q.question, text: q.question, multi: q.multiSelect, options: q.options.map((o) => o.label),
        })),
      }, signal);
      if (!answers) return { behavior: "deny", message: "The user did not answer." };
      const joined = Object.fromEntries(Object.entries(answers).map(([key, list]) => [key, list.join(", ")]));
      return { behavior: "allow", updatedInput: { ...toolInput, answers: joined } };
    }
    const rules = suggestions?.filter((s) => s.type === "addRules" && s.behavior === "allow");
    const choice = await ask({
      title: `Claude wants to use ${name}`,
      detail: JSON.stringify(toolInput, null, 2) + (rules?.length
        ? `\n\nAllow for this chat would also allow these rules:\n${JSON.stringify(rules.flatMap((s) => s.rules), null, 2)}` : ""),
      choices: rules?.length ? [CHOICES.allow, CHOICES.always, CHOICES.deny] : [CHOICES.allow, CHOICES.deny],
    }, signal);
    if (choice === CHOICES.allow) return { behavior: "allow", updatedInput: toolInput };
    if (choice === CHOICES.always && rules?.length) {
      // Never write to a settings file: the permission ends with the chat.
      return { behavior: "allow", updatedInput: toolInput, updatedPermissions: rules.map((s) => ({ ...s, destination: "session" })) };
    }
    return { behavior: "deny", message: "The user declined this." };
  }

  const session = query({
    prompt: input(),
    options: {
      cwd, env, canUseTool,
      resume: id,
      pathToClaudeCodeExecutable: program(),
      additionalDirectories: fileDir ? [fileDir] : [],
      includePartialMessages: true,
    },
  });

  (async () => {
    try {
      for await (const m of session) {
        if (m.parent_tool_use_id) continue; // a subagent's own messages
        if (m.type === "system" && m.subtype === "init") emit({ type: "chat", id: m.session_id });
        else if (m.type === "stream_event") {
          if (m.event.type === "content_block_start" && m.event.content_block.type === "text") emit({ type: "delta", text: "\n\n" });
          if (m.event.delta?.type === "text_delta") { streamed = true; emit({ type: "delta", text: m.event.delta.text }); }
        } else if (m.type === "assistant") {
          for (const block of m.message.content) {
            if (block.type === "tool_use") emit({ type: "tool", text: describe(block.name, block.input) });
            // Errors such as "please log in" arrive whole, without streaming.
            if (block.type === "text" && !streamed) emit({ type: "delta", text: block.text });
            if (block.type === "text") streamed = false;
          }
        } else if (m.type === "result") {
          const failed = m.subtype !== "success" && !stopped;
          emit({ type: "done", error: failed ? m.errors?.join("\n") || m.subtype : undefined });
          stopped = false;
        }
      }
      if (!closed) emit({ type: "closed" });
    } catch (error) {
      if (!closed) emit({ type: "closed", error: error.message });
    }
  })();

  let using = { model: "", effort: "" };
  return {
    async send(text, { model = "", effort = "" }) {
      if (model !== using.model) await session.setModel(model || undefined);
      if (effort !== using.effort) await session.applyFlagSettings({ effortLevel: effort || null });
      using = { model, effort };
      inbox.push(text);
      wake();
    },
    stop() { stopped = true; session.interrupt().catch(() => {}); },
    close() { closed = true; wake(); session.close(); },
  };
}
