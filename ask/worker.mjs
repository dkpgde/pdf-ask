// Starts the PDF.js worker while the viewer is still loading, so both are ready together.
export const port = new Worker(new URL("../pdfjs/build/pdf.worker.mjs", import.meta.url), { type: "module" });
