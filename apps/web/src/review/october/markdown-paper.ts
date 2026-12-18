/*
 * Fork (October design, docs/fork-design.md): calm Markdown paper. Appended
 * after upstream's document stylesheet so equal selectors win by order. Colors
 * still come from the host-theme tokens the review frame keeps current.
 */

/** Overrides for the rendered Markdown document. */
export function octoberMarkdownStyle(): string {
  return `
:root { --md-background: var(--background, #1f1f1f); }
:root.light { --md-background: color-mix(in srgb, var(--background, #ffffff) 45%, #fbfaf7); }
.markdown-body {
  max-width: 820px;
  padding: 40px 48px 96px;
  container-type: inline-size;
}
h1 { font-size: clamp(1.85rem, 4.4cqi, 2.3rem); letter-spacing: -0.03em; line-height: 1.2; margin-bottom: 0.6em; }
h2, h3, h4, h5, h6 { font-weight: 600; letter-spacing: -0.02em; line-height: 1.35; }
h2 { font-size: 1.4rem; padding-bottom: 0; border-bottom: 0; margin: 2.2em 0 0.55em; }
h3 { font-size: 1.13rem; margin: 1.7em 0 0.5em; }
strong { font-weight: 600; }
[data-markdown-contents-host] + h1 { margin-top: 0; }
.markdown-body > h1 + p { color: var(--md-muted); font-size: 1.04rem; line-height: 1.75; margin-bottom: 1.6em; }
li::marker { color: var(--md-muted); }
blockquote { border-left-color: color-mix(in srgb, var(--md-border) 40%, var(--md-muted)); padding: 2px 20px; }
:not(pre) > code { padding: 2px 5px; }
pre { padding: 18px 20px; border-color: var(--md-border); }
a { text-decoration-color: color-mix(in srgb, var(--md-link) 45%, transparent); }
a:hover { text-decoration-color: currentColor; text-decoration-thickness: 1px; }
table {
  border: 1px solid var(--md-border);
  border-collapse: separate;
  border-radius: 6px;
  border-spacing: 0;
  width: max-content;
  font-size: 0.875em;
  line-height: 1.6;
}
th, td { border: 0; border-bottom: 1px solid var(--md-border); padding: 10px 14px; text-align: left; vertical-align: top; }
tr:last-child > td { border-bottom: 0; }
th { background: var(--md-subtle); color: var(--md-muted); font-weight: 500; white-space: nowrap; }
.markdown-diagram { border-color: var(--md-border); }
.markdown-figure__caption { font-size: 0.75em; text-align: center; }
@media (max-width: 640px) {
  .markdown-body { padding: 24px 20px 64px; }
  h2 { font-size: 1.3rem; }
  th, td { padding: 9px 12px; }
}
@media (min-width: 1100px) {
  .markdown-body { padding-top: 56px; }
}
`;
}

/**
 * The Contents outline (MOL-001) as one quiet "≡ Contents ⌄" line. The icon
 * and chevron are drawn shapes, not characters, so the outline's accessible
 * name stays "Contents".
 */
export function octoberContentsStyle(): string {
  return `
:host { margin: 0 0 1.5em; }
nav { padding: 0; border: 0; border-radius: 0; color: var(--md-muted); font-size: 0.8125em; line-height: 1.6; }
details { width: fit-content; max-width: 100%; }
summary { display: flex; align-items: center; gap: 7px; font-weight: 500; list-style: none; width: fit-content; }
summary::-webkit-details-marker { display: none; }
summary::before {
  content: "";
  width: 12px;
  height: 9px;
  opacity: 0.8;
  background:
    linear-gradient(currentColor, currentColor) 0 0 / 100% 1.5px no-repeat,
    linear-gradient(currentColor, currentColor) 0 50% / 100% 1.5px no-repeat,
    linear-gradient(currentColor, currentColor) 0 100% / 100% 1.5px no-repeat;
}
summary::after {
  content: "";
  width: 5px;
  height: 5px;
  margin-top: -3px;
  opacity: 0.6;
  border-right: 1.5px solid currentColor;
  border-bottom: 1.5px solid currentColor;
  transform: rotate(45deg);
}
details[open] > summary { color: var(--md-foreground); }
details[open] > summary::after { margin-top: 3px; transform: rotate(225deg); }
summary:focus-visible { outline: 2px solid var(--md-link); outline-offset: 4px; border-radius: 2px; }
ol { margin: 10px 0 0; padding: 8px 0 8px 14px; border-left: 1px solid var(--md-border); }
li + li { margin-top: 5px; }
a { color: var(--md-muted); text-decoration: none; }
a:hover { color: var(--md-link); text-decoration: underline; }
`;
}
