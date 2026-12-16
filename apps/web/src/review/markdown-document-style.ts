/**
 * Trusted presentation for the generated document. Colors come from the
 * viewer's host-theme tokens (`--background`, `--foreground`, ...), which the
 * review frame keeps current, and the `light` class it toggles on the root.
 * Fallbacks cover the first paint before the viewer pushes tokens.
 */
export function markdownDocumentStyle(): string {
  return `
:root {
  color-scheme: dark;
  --md-background: var(--background, oklch(0.145 0.008 326));
  --md-foreground: var(--foreground, oklch(0.985 0 0));
  --md-muted: var(--muted-foreground, oklch(0.711 0.019 323.02));
  --md-border: var(--border, oklch(1 0 0 / 10%));
  --md-subtle: var(--muted, oklch(0.274 0.006 286.033));
  --md-code: var(--code-bg, oklch(0.2 0.006 286.033));
  --md-link: var(--ring, oklch(0.75 0.13 277));
  background: var(--md-background);
  color: var(--md-foreground);
  font-family: "Atkinson Hyperlegible Next", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  font-size: 16px;
  line-height: 1.65;
  -webkit-text-size-adjust: 100%;
}
:root.light { color-scheme: light; }
* { box-sizing: border-box; }
body { margin: 0; }
.markdown-body {
  max-width: 860px;
  margin: 0 auto;
  padding: 32px 40px 96px;
  overflow-wrap: break-word;
}
.markdown-body > :first-child { margin-top: 0; }
h1, h2, h3, h4, h5, h6 {
  line-height: 1.25;
  margin: 1.75em 0 0.6em;
  font-weight: 650;
  scroll-margin-top: 16px;
}
h1 { font-size: 2em; letter-spacing: -0.01em; }
h2 { font-size: 1.5em; padding-bottom: 0.3em; border-bottom: 1px solid var(--md-border); }
h3 { font-size: 1.25em; }
h4 { font-size: 1em; }
h5, h6 { font-size: 0.875em; color: var(--md-muted); }
p, ul, ol, blockquote, pre, table, figure, dl { margin: 0 0 1em; }
ul, ol { padding-left: 1.75em; }
li + li { margin-top: 0.25em; }
li > ul, li > ol { margin: 0.25em 0 0; }
li:has(> input[type="checkbox"]) { list-style: none; }
li > input[type="checkbox"] { margin: 0 0.5em 0 -1.4em; vertical-align: -0.1em; }
a { color: var(--md-link); text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 3px; }
a:hover { text-decoration-thickness: 2px; }
strong { font-weight: 650; }
img { max-width: 100%; height: auto; border-radius: 4px; }
hr { height: 1px; margin: 2em 0; border: 0; background: var(--md-border); }
blockquote {
  margin-left: 0;
  padding: 0 1em;
  color: var(--md-muted);
  border-left: 3px solid var(--md-border);
}
code, pre, kbd {
  font-family: "Atkinson Hyperlegible Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.875em;
}
:not(pre) > code {
  padding: 0.15em 0.4em;
  border-radius: 4px;
  background: var(--md-subtle);
}
pre {
  overflow: auto;
  padding: 14px 16px;
  border: 1px solid var(--md-border);
  border-radius: 6px;
  background: var(--md-code) !important;
  line-height: 1.55;
  tab-size: 2;
}
pre code { padding: 0; background: none; font-size: inherit; }
.shiki span { color: var(--shiki-dark); }
:root.light .shiki span { color: var(--shiki-light); }
table {
  display: block;
  max-width: 100%;
  overflow: auto;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}
th, td { padding: 6px 13px; border: 1px solid var(--md-border); }
th { font-weight: 650; background: var(--md-subtle); }
.markdown-diagram {
  margin: 0 0 1em;
  padding: 16px;
  overflow: auto;
  border: 1px solid var(--md-border);
  border-radius: 6px;
  text-align: center;
}
.markdown-diagram svg { max-width: 100%; height: auto; }
:root.light .markdown-diagram__variant[data-theme="dark"],
:root:not(.light) .markdown-diagram__variant[data-theme="light"] { display: none; }
.markdown-contents {
  margin: 0 0 1.5em;
  padding: 8px 14px;
  border: 1px solid var(--md-border);
  border-radius: 6px;
  font-size: 0.875em;
  user-select: none;
}
.markdown-contents summary { cursor: pointer; font-weight: 650; }
.markdown-contents ol { margin: 0.5em 0 0.25em; padding: 0; list-style: none; }
.markdown-contents li + li { margin-top: 0.2em; }
.markdown-contents__depth-2 { padding-left: 1em; }
.markdown-contents__depth-3 { padding-left: 2em; }
.markdown-contents__depth-4,
.markdown-contents__depth-5,
.markdown-contents__depth-6 { padding-left: 3em; }
.markdown-figure { display: inline-flex; flex-direction: column; max-width: 100%; vertical-align: top; }
.markdown-figure__caption { margin-top: 0.35em; color: var(--md-muted); font-size: 0.875em; }
.render-notice {
  margin: 0 0 0.5em;
  color: var(--md-muted);
  font-size: 0.875em;
  font-style: italic;
}
@media (max-width: 640px) {
  .markdown-body { padding: 20px 18px 64px; }
  h1 { font-size: 1.7em; }
}
`;
}

/**
 * The document's only script. The sandbox cannot open tabs or navigate away
 * usefully, so a plain click on an external or bundled-file link is handed to
 * the review frame, which validates it and asks Review to act. Clicks that the
 * annotation layer already claimed (Annotate mode) are left alone, except in
 * the generated Contents outline, which a window capture listener keeps
 * navigational before the annotation layer's document listeners run.
 */
export function markdownDocumentScript(): string {
  return `(() => {
  // The generated Contents outline is navigation, not content: its clicks
  // never reach the annotation layer, so a summary toggles and a link jumps to
  // its heading in Annotate mode too. Authored links keep upstream behavior.
  addEventListener("click", (event) => {
    if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const node = event.target instanceof Element ? event.target : null;
    if (node === null || node.closest("[data-markdown-contents]") === null) return;
    event.stopPropagation();
    const link = node.closest("a[href^='#']");
    if (link === null) return;
    event.preventDefault();
    location.href = new URL(link.getAttribute("href"), document.URL).href;
  }, true);
  addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    const link = event.target instanceof Element ? event.target.closest("a[data-review-link]") : null;
    if (link === null) return;
    event.preventDefault();
    const kind = link.getAttribute("data-review-link");
    const target = kind === "path" ? link.getAttribute("data-review-path") : link.href;
    parent.postMessage({kind, target, type: "as-markdown-link"}, "*");
  });
})();`;
}
