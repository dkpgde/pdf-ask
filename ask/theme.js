// The theme shared by all of the extension's pages: "system", "light" or "dark".
// A classic script, so that pages can apply it before they are first painted.
globalThis.pdfAskTheme = (() => {
  const KEY = "pdfask-theme";
  const THEMES = ["system", "light", "dark"];
  const changed = new Set();

  const get = () => THEMES.includes(localStorage.getItem(KEY)) ? localStorage.getItem(KEY) : "system";
  function apply() {
    // Every colour is a light-dark() pair, so this is all it takes. Empty: follow the system.
    document.documentElement.style.colorScheme = get() === "system" ? "" : get();
    for (const listener of changed) listener(get());
  }
  function set(theme) {
    localStorage.setItem(KEY, theme);
    apply();
  }

  addEventListener("storage", (e) => { if (e.key === KEY || e.key === null) apply(); }); // changed on another page
  apply();
  return { THEMES, get, set, onChange(listener) { changed.add(listener); listener(get()); } };
})();
