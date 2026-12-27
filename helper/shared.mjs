import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const LOCAL = process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local");

/** Saved copies of PDFs, for "Whole file" chats. */
export const FILES = path.join(LOCAL, "pdf-ask", "files");

export const CHOICES = { allow: "Allow", always: "Allow for this chat", deny: "Deny" };

/** The first of these programs that exists, then whatever is on PATH. */
export function findProgram(name, candidates) {
  const onPath = (process.env.PATH ?? "").split(path.delimiter).filter(path.isAbsolute).map((dir) => path.join(dir, name));
  return [...candidates, ...onPath].find((file) => fs.existsSync(file));
}

/** Existing folders in the given order, without duplicates and the apps' own scratch folders. */
export function usableFolders(paths) {
  const seen = new Map();
  for (let dir of paths) {
    if (!dir || !path.isAbsolute(dir)) continue;
    dir = path.resolve(dir);
    const key = dir.toLowerCase();
    if (seen.has(key) || key.startsWith(LOCAL.toLowerCase() + path.sep)) continue;
    if (/\\documents\\codex\\\d{4}-\d\d-\d\d\\/.test(key)) continue; // Codex's one-off chats
    try {
      if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) continue;
      // Codex's settings store paths in lower case; ask Windows for the real spelling.
      seen.set(key, dir.slice(1) === key.slice(1) ? fs.realpathSync.native(dir) : dir);
    } catch { /* a project can be offline or no longer accessible */ }
  }
  return [...seen.values()];
}

/** The end of a conversation, small enough for one browser message (1 MB). */
export function recent(messages) {
  const kept = [];
  let size = 0, chars = 0;
  for (let i = messages.length - 1; i >= 0 && kept.length < 60; i--) {
    const message = messages[i];
    if (!message.text.trim()) continue;
    chars += message.text.length;
    if (chars > 200_000) break;
    size += Buffer.byteLength(JSON.stringify(message)) + 1;
    if (size > 900_000) break;
    kept.push(message);
  }
  return kept.reverse();
}
