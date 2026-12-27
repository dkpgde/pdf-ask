// Both PDF.js print buttons and Ctrl+P call window.print.
export function installPrinting(viewer, articleOptions) {
  const printWithPdfJs = window.print;
  let job;

  window.print = async () => {
    const { pdfDocument: doc, documentInfo: info, pdfViewer } = viewer;
    if (job?.preparing || viewer.printService) return;
    job?.cleanup();
    const { cut, last } = await articleOptions();
    if (viewer.pdfDocument !== doc || job || viewer.printService) return;
    // Keep PDF.js in charge when the original bytes may differ from the viewer.
    if (cut || !navigator.pdfViewerEnabled || !doc || !info || !viewer.supportsPrinting || !pdfViewer.printingAllowed ||
        info.EncryptFilterName || info.IsXFAPresent || info.IsAcroFormPresent ||
        pdfViewer.pagesRotation || viewer._hasChanges()) {
      return printWithPdfJs();
    }

    const controller = new AbortController();
    const { signal } = controller;
    const pdf = document.createElement("embed");
    job = { preparing: true, cleanup };
    let timer;
    function cleanup() {
      clearTimeout(timer);
      controller.abort();
      job = null;
      pdf.remove();
      if (pdf.src) URL.revokeObjectURL(pdf.src);
    }
    function fallback() {
      if (signal.aborted) return;
      cleanup();
      printWithPdfJs();
    }
    viewer.eventBus.on("pagesdestroy", cleanup, { signal });

    try {
      // Reuse the loaded file, including for local and authenticated URLs.
      const bytes = last ? await doc.extractPages({
        document: null, includePages: Array.from({ length: last }, (_, i) => i),
      }) : await doc.getData();
      if (signal.aborted) return;
      if (!bytes) return fallback();
      pdf.id = "pdfask-print";
      pdf.tabIndex = -1;
      pdf.type = "application/pdf";
      pdf.src = URL.createObjectURL(new Blob([bytes], { type: pdf.type }));
      document.body.append(pdf);
      if (!pdf.postMessage) return fallback();

      // Chromium's PDF viewer is ready after documentLoaded, not the DOM load event.
      timer = setTimeout(fallback, 10000);
      function onMessage({ origin, data }) {
        if (origin !== "chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai" ||
            data?.type !== "documentLoaded") return;
        window.removeEventListener("message", onMessage);
        clearTimeout(timer);
        if (data.load_state !== "success" || pdfViewer.pagesRotation || viewer._hasChanges()) return fallback();
        try {
          pdf.postMessage({ type: "print" });
        } catch {
          return fallback();
        }
        job.preparing = false;
        // The plugin doesn't fire afterprint on the viewer. Release on return.
        for (const type of ["pointerdown", "keydown", "wheel"]) {
          window.addEventListener(type, cleanup, { signal, capture: true, passive: true });
        }
      }
      window.addEventListener("message", onMessage, { signal });
      pdf.postMessage({ type: "initialize" });
    } catch {
      fallback();
    }
  };
}
