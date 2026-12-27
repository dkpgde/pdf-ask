const box = document.getElementById("enabled");
const note = document.getElementById("file");

box.checked = (await chrome.storage.local.get({ enabled: true })).enabled;
box.addEventListener("change", () => chrome.storage.local.set({ enabled: box.checked }));

note.hidden = false;
if (await chrome.extension.isAllowedFileSchemeAccess()) {
  note.className = "note ok";
  note.textContent = "Local PDF files: enabled.";
} else {
  note.innerHTML = 'Local PDF files are off. Turn on <b>Allow access to file URLs</b> on the extension page.<br><button id="go">Open extension page</button>';
  document.getElementById("go").addEventListener("click", () =>
    chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` }));
}
