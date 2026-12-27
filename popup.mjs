const box = document.getElementById("enabled");
const note = document.getElementById("file");

box.checked = (await chrome.storage.local.get({ enabled: true })).enabled;
box.addEventListener("change", () => chrome.storage.local.set({ enabled: box.checked }));

// Read by the side chat (panel/panel.mjs), which shares this storage.
const followups = document.getElementById("followups");
followups.checked = localStorage.getItem("pdfask-review-followups") !== "off";
followups.addEventListener("change", () => localStorage.setItem("pdfask-review-followups", followups.checked ? "on" : "off"));

const themes = document.getElementById("theme");
pdfAskTheme.onChange((theme) => { themes.querySelector(`[value="${theme}"]`).checked = true; });
themes.addEventListener("change", (e) => pdfAskTheme.set(e.target.value));

note.hidden = false;
if (await chrome.extension.isAllowedFileSchemeAccess()) {
  note.textContent = "Local PDF files: enabled.";
} else {
  note.className = "off";
  note.innerHTML = 'Local PDF files are off. Turn on <b>Allow access to file URLs</b> on the extension page.<button id="go">Open extension page</button>';
  document.getElementById("go").addEventListener("click", () =>
    chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` }));
}
