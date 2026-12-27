// Markdown with formulas → safe HTML.
import { Marked } from "./vendor/marked.mjs";
import DOMPurify from "./vendor/purify.mjs";
import katex from "./vendor/katex.mjs";

const math = (tex, displayMode) => katex.renderToString(tex, { displayMode, output: "mathml", throwOnError: false, maxSize: 20 })
  .replace(/<annotation[\s\S]*?<\/annotation>/g, ""); // the LaTeX source, which would show up as text

const BLOCK = /^(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\])/;
const INLINE = /^(?:\\\(([\s\S]+?)\\\)|\$(?!\s)((?:\\.|[^\\$\n])+?)(?<!\s)\$(?!\d))/;

const token = (name, match, display) => match && { type: name, raw: match[0], tex: (match[1] ?? match[2]).trim(), display };
const renderer = (t) => math(t.tex, t.display);

const marked = new Marked({
  gfm: true,
  breaks: true,
  // Only the Markdown and math renderers may supply markup.
  renderer: {
    html: ({ text }) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;"),
    image: () => "",
  },
  extensions: [
    { name: "blockMath", level: "block", start: (src) => src.match(/\$\$|\\\[/)?.index, tokenizer: (src) => token("blockMath", src.match(BLOCK), true), renderer },
    { name: "inlineMath", level: "inline", start: (src) => src.match(/\$|\\[([]/)?.index,
      tokenizer: (src) => token("inlineMath", src.match(BLOCK), true) || token("inlineMath", src.match(INLINE), false), renderer },
  ],
});

export function render(text) {
  try {
    if (text.length <= 50_000) {
      const fragment = DOMPurify.sanitize(marked.parse(text), {
        RETURN_DOM_FRAGMENT: true,
        USE_PROFILES: { html: true, mathMl: true },
        FORBID_TAGS: ["img", "picture", "video", "audio", "source", "style", "form", "button", "textarea", "select"],
        FORBID_ATTR: ["id", "name", "class", "style"],
      });
      for (const link of fragment.querySelectorAll("[href]")) {
        if (!/^https?:\/\//i.test(link.getAttribute("href"))) link.removeAttribute("href");
      }
      return fragment;
    }
  } catch { /* malformed Markdown or math */ }
  return Object.assign(document.createElement("pre"), { textContent: text });
}
