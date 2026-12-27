// Tells Chrome and Brave how to start the helper. Run it again after moving this folder.
//   node helper/install.mjs [extension id]
import { execFileSync, execSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const NAME = "com.pdfask.helper";
const here = import.meta.dirname;

/** Browsers derive the ID of an unpacked extension from its folder. */
function extensionId() {
  const folder = path.dirname(here).replace(/^[a-z]:/, (drive) => drive.toUpperCase());
  const hash = createHash("sha256").update(Buffer.from(folder, "utf16le")).digest("hex");
  return hash.slice(0, 32).replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
}

if (process.platform !== "win32") {
  console.error("The side chat helper only supports Windows for now.");
  process.exit(1);
}

execSync("npm install --ignore-scripts --omit=optional --no-fund --no-audit", { cwd: here, stdio: "inherit" });

const launcher = path.join(here, "host.bat");
const manifest = path.join(here, `${NAME}.json`);
const id = process.argv[2] ?? extensionId();
if (!/^[a-p]{32}$/.test(id)) throw new Error("Expected a Chrome or Brave extension ID.");
fs.writeFileSync(launcher, `@echo off\r\nchcp 65001 >nul\r\n"${process.execPath}" "%~dp0host.mjs"\r\n`);
fs.writeFileSync(manifest, JSON.stringify({
  name: NAME,
  description: "PDF Ask side chat",
  path: launcher,
  type: "stdio",
  allowed_origins: [`chrome-extension://${id}/`],
}, null, 2));

for (const browser of ["Google\\Chrome", "BraveSoftware\\Brave-Browser"]) {
  execFileSync("reg", ["add", `HKCU\\Software\\${browser}\\NativeMessagingHosts\\${NAME}`, "/ve", "/t", "REG_SZ", "/d", manifest, "/f"], { stdio: "ignore" });
}
console.log(`Installed for extension ${id}. Go back to the side chat and press Try again.`);
