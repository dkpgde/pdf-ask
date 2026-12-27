import { askUrl } from "./ask/prompt.mjs";

const VIEWER = chrome.runtime.getURL("pdfjs/web/viewer.html");
const RULE_ID = 1;

const isEnabled = async () => (await chrome.storage.local.get({ enabled: true })).enabled;

// ---- PDF redirect for http(s): decided on the response's content-type ------
async function syncRedirectRule() {
  const addRules = (await isEnabled()) ? [{
    id: RULE_ID,
    priority: 1,
    action: { type: "redirect", redirect: { regexSubstitution: `${VIEWER}?src=\\0` } },
    condition: {
      regexFilter: "^https?://.*",
      resourceTypes: ["main_frame", "sub_frame"],
      responseHeaders: [{ header: "content-type", values: ["application/pdf*"] }],
      // "Download" links (Content-Disposition: attachment) stay downloads.
      excludedResponseHeaders: [{ header: "content-disposition", values: ["attachment*"] }],
    },
  }] : [];
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [RULE_ID], addRules });
}

// ---- PDF redirect for local files (declarativeNetRequest can't see file://) -
chrome.webNavigation.onBeforeNavigate.addListener(async ({ tabId, frameId, url }) => {
  if (frameId !== 0 || !/^file:\/\/.*\.pdf(?:[?#].*)?$/i.test(url)) return;
  if (!(await isEnabled()) || !(await chrome.extension.isAllowedFileSchemeAccess())) return;
  chrome.tabs.update(tabId, { url: `${VIEWER}?src=${url}` });
}, { url: [{ schemes: ["file"] }] });

// ---- Right-click menu ------------------------------------------------------
function createMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: "claude", title: "Ask Claude about “%s”", contexts: ["selection"] });
    chrome.contextMenus.create({ id: "chatgpt", title: "Ask ChatGPT about “%s”", contexts: ["selection"] });
    // The side chat needs the viewer.
    const inViewer = { contexts: ["selection"], documentUrlPatterns: [`${VIEWER}*`] };
    chrome.contextMenus.create({ id: "excerpt", title: "Side chat: excerpt", ...inViewer });
    chrome.contextMenus.create({ id: "file", title: "Side chat: whole file", ...inViewer });
  });
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const target = info.menuItemId;
  const frameUrl = info.frameUrl || info.pageUrl || "";
  if (frameUrl.startsWith(VIEWER) && tab?.id >= 0) {
    // Our viewer: let it compute the surrounding context.
    try {
      await chrome.tabs.sendMessage(tab.id, { type: "ask", target }, { frameId: info.frameId ?? 0 });
      return;
    } catch { /* fall through to selection-only */ }
  }
  if (target === "excerpt" || target === "file") return;
  // Any other page (or the browser's own PDF viewer): selection only.
  const url = askUrl({ target, selection: info.selectionText || "" });
  chrome.tabs.create({ url, index: tab ? tab.index + 1 : undefined, openerTabId: tab?.id });
});

chrome.storage.onChanged.addListener((changes) => { if ("enabled" in changes) syncRedirectRule(); });
chrome.runtime.onInstalled.addListener(() => { createMenus(); syncRedirectRule(); });
chrome.runtime.onStartup.addListener(syncRedirectRule);
