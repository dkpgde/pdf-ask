// "Print main article only": finds the literature list or appendix and stops printing there.

// PDF.js can split a line at every font change, link or adjusted space.
function linesOf(items) {
  const lines = [];
  for (const item of items) {
    if (!item.str) continue;
    const [a, b, , , tx, ty] = item.transform;
    const vertical = Math.abs(a) < 0.01 && b > 0;
    if (!item.str.trim() || !item.height || (!vertical && (a <= 0 || Math.abs(b) > 0.01))) continue;
    const [x, y] = vertical ? [ty, -tx] : [tx, ty];
    const line = lines.at(-1), size = item.height;
    if (line?.vertical === vertical && Math.abs(line.y - y) < size * 0.25 && x >= line.right - size && x < line.right + size * 2) {
      line.text += (x - line.right > size * 0.12 ? " " : "") + item.str;
      line.right = x + item.width;
    } else {
      lines.push({ x, y, size, vertical, right: x + item.width, text: item.str });
    }
  }
  return lines;
}

const heading = /^(?:(?:\d+(?:\.\d+)*|[ivxlcdm]+)[.)]?\s+)?(?:references(?: and notes)?|bibliography|works cited|literature(?: cited)?|reference list|(?:online |supplementary )?(?:appendix\s+[a-z0-9]+(?:[.:–—-]\s*.*)?|(?:appendices|appendix)(?:[.:–—-]\s*[^,]*)?)|literaturverzeichnis|anhang|références|referencias|bibliografía)[.:]?$/i;

// "… see Appendix B." or a table cell can look like a heading. A real one has extra
// space above it and isn't smaller than the page's body text.
function standsOut(line, lines) {
  const chars = new Map();
  for (const l of lines) chars.set(l.size, (chars.get(l.size) || 0) + l.text.length);
  const body = [...chars].sort((a, b) => b[1] - a[1])[0][0];
  const gaps = lines.filter(l => !l.vertical && l.y > line.y + line.size * 0.5 && l.x < line.right && l.right > line.x)
    .map(l => l.y - line.y);
  return line.size > body * 0.95 && Math.min(...gaps) > line.size * 1.4;
}

function boundary(lines, page, n) {
  const index = lines.findIndex(l => {
    const text = l.text.trim().replace(/\s+/g, " ");
    return !l.vertical && !/^[a-z]+\.$/.test(text) && heading.test(text) && standsOut(l, lines);
  });
  if (index < 0) return null;
  const before = lines.slice(0, index).filter(l => l.text.length > 30 && !/orcid\.org|https?:/i.test(l.text));
  if (before.length < 2 && !before.some(l => l.text.length > 55)) return { last: n - 1 };

  // A bibliography in the right column must not erase the end of the left column.
  const [left, , right] = page.view, mid = (left + right) / 2;
  const columns = lines.filter(l => l.x > mid && l.text.length > 25).length > 2 &&
    lines.filter(l => l.right < mid && l.text.length > 25).length > 2;
  const h = lines[index];
  return { last: n, cut: { y: h.y + h.size, x: columns && h.x > mid ? mid : left,
    clearRight: columns && h.right < mid } };
}

// Blank everything from the heading down on the last printed page.
function hideRest(canvas, page, rotation, cut) {
  const ctx = canvas.getContext("2d");
  const width = page.getViewport({ scale: 1, rotation }).width;
  const viewport = page.getViewport({ scale: canvas.width / width, rotation });
  const [left, bottom, right, top] = page.view;
  ctx.save();
  ctx.setTransform(...viewport.transform);
  ctx.scale(1, -1);
  ctx.fillStyle = "white";
  ctx.fillRect(cut.x, -cut.y, right - cut.x, cut.y - bottom);
  if (cut.clearRight) ctx.fillRect((left + right) / 2, -top, (right - left) / 2, top - cut.y);
  ctx.restore();
}

export function installArticle(viewer) {
  const button = document.getElementById("articleButton");
  const last = document.getElementById("articleLast");
  const label = button.textContent;
  let doc, key, on, scanning, end;

  // A typed last page wins over the detected one.
  const limit = () => !on ? null : last.value ? { last: last.valueAsNumber } : end;

  async function findEnd(file) {
    for (let n = 1; n <= file.numPages; n++) {
      if (doc !== file) return null;
      const page = await file.getPage(n);
      const { items } = await page.getTextContent({ disableNormalization: true });
      const result = boundary(linesOf(items), page, n);
      if (result?.last) return result;
    }
    return null;
  }

  async function update() {
    button.setAttribute("aria-pressed", on);
    last.parentElement.hidden = !on;
    if (!on) { button.textContent = label; return; }
    if (!last.value) {
      const file = doc;
      button.textContent = "Finding references…";
      // Scan once per document, and only after the first page is on screen.
      scanning ??= viewer.pdfViewer.onePageRendered.then(() => findEnd(file)).catch(() => null);
      const result = await scanning;
      if (doc !== file || !on) return;
      end = result;
    }
    const stop = limit();
    button.textContent = stop ? `Print 1–${stop.last} of ${doc.numPages}` : "No references found";
  }

  viewer.eventBus.on("pagesinit", () => {
    doc = viewer.pdfDocument;
    key = "pdfask-article-" + doc.fingerprints[0];
    const prefs = JSON.parse(localStorage.getItem(key) || "{}");
    on = !!prefs.main;
    last.max = doc.numPages;
    last.value = prefs.last || "";
    button.disabled = false;
    update();
  });
  viewer.eventBus.on("pagesdestroy", () => {
    doc = scanning = end = null;
    button.disabled = true;
    last.parentElement.hidden = true;
  });
  function save() {
    localStorage.setItem(key, JSON.stringify({ main: on, last: last.value }));
    update();
  }
  button.addEventListener("click", () => { on = !on; save(); });
  last.addEventListener("change", () => {
    if (!last.validity.valid) last.value = "";
    save();
  });

  // PDF.js creates its service synchronously in beforeprint, before it starts rendering.
  viewer.eventBus.on("beforeprint", () => {
    const service = viewer.printService;
    const stop = limit();
    if (!service || !stop) return;
    const { last: lastPage, cut } = stop;
    service.pagesOverview.length = lastPage;
    if (!cut) return;
    const render = service.useRenderedPage.bind(service);
    service.useRenderedPage = async () => {
      if (service.currentPage + 1 === lastPage) {
        const page = await service.pdfDocument.getPage(lastPage);
        if (service.active) hideRest(service.scratchCanvas, page, service.pagesOverview[lastPage - 1].rotation, cut);
      }
      return render();
    };
  });

  return async () => {
    if (on && !last.value) end = await scanning;
    const stop = limit();
    return { cut: !!stop?.cut, last: stop?.last };
  };
}
