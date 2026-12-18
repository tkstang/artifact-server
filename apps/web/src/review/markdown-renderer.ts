import DOMPurify from "dompurify";
import {Marked, Renderer, type Token, type Tokens} from "marked";

import {openDiagramSandbox, type DiagramSandbox} from "./diagram-sandbox-client.ts";
import {diagramBudgetErrorName, diagramTextLimit} from "./diagram-sandbox-protocol.ts";
import {markdownDocumentScript, markdownDocumentStyle} from "./markdown-document-style.ts";
import {octoberMarkdownStyle} from "./october/markdown-paper.ts";
import {markdownHeadingId} from "./markdown-headings.ts";
import {highlightCode, supportedLanguage} from "./markdown-highlighter.ts";
import {markdownBlockAttribute} from "./markdown-source.ts";
import {lexMarkdown, type MarkdownSourceMap} from "./markdown-source-map.ts";
import {
  resolveMarkdownLink,
  resolveMarkdownReference,
  type MarkdownReferenceScope,
} from "./markdown-references.ts";

export interface MarkdownRenderOptions extends MarkdownReferenceScope {
  /** Theme for the first paint only; later theme changes restyle with CSS. */
  readonly isLight: boolean;
  readonly signal: AbortSignal;
}

export const markdownSourceByteLimit = 1_048_576;
const diagramCountLimit = 12;
const diagramThemes = ["light", "dark"] as const;
const highlightedCodeLimit = 20_000;
const highlightedDocumentLimit = 200_000;
const highlightedBlockLimit = 128;

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

/** A rendered Markdown document and the source lines of its marked blocks. */
export interface RenderedMarkdown {
  readonly html: string;
  readonly sourceMap: MarkdownSourceMap;
}

/** ` data-md-block="N"` for a block's elements; empty when the block has no lines. */
type BlockMarker = string;

/** Put a block marker on the first element of one renderer result. */
function markFirstElement(html: string, marker: BlockMarker): string {
  return marker === "" ? html : html.replace(/^(\s*<[a-z][a-z0-9]*)/iu, `$1${marker}`);
}

function codeFallback(text: string, message?: string, marker: BlockMarker = ""): string {
  const notice = message === undefined ? "" : `<p class="render-notice"${marker}>${escapeHtml(message)}</p>`;
  return `${notice}<pre${marker}><code>${escapeHtml(text)}</code></pre>`;
}

/** Sanitize one Mermaid result into a single inert SVG element, or null. */
function sanitizeDiagram(rendered: string): string | null {
  if (/url\s*\(\s*["']?\s*(?!#)[^\s)"']|@import/iu.test(rendered)) return null;
  // Parse only after sanitation; never mount diagram-provided markup in the application.
  const fragment = DOMPurify.sanitize(rendered, {
    ADD_TAGS: ["style"],
    // Source markers are Review's own: a diagram must not claim another block's lines.
    FORBID_ATTR: ["href", "xlink:href", markdownBlockAttribute],
    FORBID_TAGS: ["foreignObject", "foreignobject", "script", "a", "image", "use", "animate", "animateMotion", "animateTransform", "set"],
    RETURN_DOM_FRAGMENT: true,
    USE_PROFILES: {svg: true, svgFilters: true},
  });
  const svg = fragment.firstElementChild;
  const extraText = Array.from(fragment.childNodes).some((node) =>
    node.nodeType !== Node.ELEMENT_NODE && (node.textContent ?? "").trim() !== ""
  );
  if (fragment.children.length !== 1 || svg?.namespaceURI !== "http://www.w3.org/2000/svg"
    || svg.localName !== "svg" || extraText) {
    return null;
  }
  return svg.outerHTML;
}

interface DiagramRenderer {
  readonly render: (text: string, id: string, marker: BlockMarker) => Promise<string>;
  readonly close: () => void;
}

/**
 * Render each diagram once per Review theme so a theme switch is a CSS change.
 * The sandbox frame, which loads Mermaid, opens only for the first Mermaid
 * fence; documents without one never load the diagram renderer.
 */
function diagramRenderer(signal: AbortSignal): DiagramRenderer {
  let sandbox: DiagramSandbox | undefined;
  return {
    close: () => sandbox?.close(),
    render: async (text, id, marker) => {
      signal.throwIfAborted();
      if (text.length > diagramTextLimit) return codeFallback(text, "Diagram exceeds the preview size limit.", marker);
      // User configuration, event links, and custom CSS cannot cross the renderer's security boundary.
      if (/%%\s*\{|^\s*---|(?:^|[;\n])\s*(?:click|classDef|style|linkStyle)\s/imu.test(text)) {
        return codeFallback(text, "Diagram configuration and interactive styling are disabled in preview.", marker);
      }
      try {
        sandbox ??= openDiagramSandbox(signal);
        const renderer = sandbox;
        const [light, dark] = await Promise.all(diagramThemes.map(async (theme) =>
          sanitizeDiagram(await renderer.render(text, theme, `${id}-${theme}`))));
        signal.throwIfAborted();
        if (light === null || dark === null || light === undefined || dark === undefined) {
          return codeFallback(text, "This diagram did not produce a valid SVG preview.", marker);
        }
        return `<figure class="markdown-diagram"${marker}>`
          + `<div class="markdown-diagram__variant" data-theme="light">${light}</div>`
          + `<div class="markdown-diagram__variant" data-theme="dark">${dark}</div></figure>`;
      } catch (cause) {
        signal.throwIfAborted();
        return codeFallback(text, cause instanceof Error && cause.name === diagramBudgetErrorName
          ? "This document's diagrams exceeded the preview time limit. Its source is shown below."
          : "This diagram could not be rendered. Its source is shown below.", marker);
      }
    },
  };
}

function isCodeToken(token: Token): token is Tokens.Code {
  return token.type === "code";
}

function isListToken(token: Token): token is Tokens.List {
  return token.type === "list";
}

/** Every fenced or indented code block, in document order. */
function codeTokens(tokens: readonly Token[], found: Tokens.Code[] = []): Tokens.Code[] {
  for (const token of tokens) {
    if (isCodeToken(token)) {
      found.push(token);
    } else if (isListToken(token)) {
      for (const item of token.items) codeTokens(item.tokens, found);
    } else if ("tokens" in token && token.tokens !== undefined) {
      codeTokens(token.tokens, found);
    }
  }
  return found;
}

/** A stable identity so diagram IDs survive reopening the same immutable source. */
function documentIdentity(entryPath: string, source: string): string {
  let hash = 2166136261;
  for (let index = 0; index < entryPath.length; index += 1) {
    hash = Math.imul(hash ^ entryPath.charCodeAt(index), 16777619);
  }
  for (let index = 0; index < source.length; index += 1) {
    hash = Math.imul(hash ^ source.charCodeAt(index), 16777619);
  }
  return (hash >>> 0).toString(16);
}

/**
 * The Contents outline's placeholder, for documents with two or more
 * headings. The document script builds the outline from the sanitized headings
 * in a shadow root on this element, so the light DOM holds nothing a comment
 * anchor or text search could match.
 */
function markdownContentsHost(headingCount: number): string {
  return headingCount < 2 ? "" : "<div data-markdown-contents-host=\"\"></div>";
}

/**
 * Render untrusted Markdown into a safe document for the existing isolated
 * review frame. Every rendered block element carries `data-md-block`, the
 * index of its line range in the returned source map, so Review can tell
 * which source lines a comment's target came from.
 */
export async function renderMarkdownDocument(source: string, options: MarkdownRenderOptions): Promise<RenderedMarkdown> {
  const {signal} = options;
  signal.throwIfAborted();
  if (new TextEncoder().encode(source).byteLength > markdownSourceByteLimit) {
    throw new Error("Markdown preview supports files up to 1 MiB. Download this file to read it.");
  }
  const documentId = documentIdentity(options.entryPath, source);
  const headingIds = new Set<string>();
  const renderedCode = new WeakMap<Token, string>();
  const diagrams = diagramRenderer(signal);
  let diagramCount = 0;
  let highlightedCharacters = 0;
  let highlightedBlocks = 0;
  // Assigned once the source is lexed, before any block renders.
  let sourceMap: MarkdownSourceMap | null = null;
  const marker = (token: Token): BlockMarker => {
    const index = sourceMap?.blockIndex(token);
    return index === undefined ? "" : ` ${markdownBlockAttribute}="${index}"`;
  };

  let headingCount = 0;

  const renderer = new Renderer();
  renderer.heading = function (token) {
    const {depth, text, tokens} = token;
    const id = markdownHeadingId(text, headingIds);
    headingCount += 1;
    return `<h${depth} id="${escapeHtml(id)}"${marker(token)}>${this.parser.parseInline(tokens)}</h${depth}>`;
  };
  renderer.paragraph = function (token) {
    return markFirstElement(Renderer.prototype.paragraph.call(this, token), marker(token));
  };
  renderer.list = function (token) {
    return markFirstElement(Renderer.prototype.list.call(this, token), marker(token));
  };
  renderer.listitem = function (token) {
    return markFirstElement(Renderer.prototype.listitem.call(this, token), marker(token));
  };
  renderer.table = function (token) {
    return markFirstElement(Renderer.prototype.table.call(this, token), marker(token));
  };
  renderer.blockquote = function (token) {
    return markFirstElement(Renderer.prototype.blockquote.call(this, token), marker(token));
  };
  renderer.hr = function (token) {
    return markFirstElement(Renderer.prototype.hr.call(this, token), marker(token));
  };
  // Authored HTML is shown as text: the preview never parses author markup.
  renderer.html = ({text}) => escapeHtml(text);
  renderer.code = (token) => renderedCode.get(token) ?? codeFallback(token.text, undefined, marker(token));
  renderer.link = function ({href, title, tokens}) {
    const label = this.parser.parseInline(tokens);
    const link = resolveMarkdownLink(href, options);
    if (link === null) return label;
    const titleAttribute = title === null || title === undefined ? "" : ` title="${escapeHtml(title)}"`;
    const relay = link.kind === "external"
      ? ' data-review-link="external" rel="noopener noreferrer"'
      : link.kind === "path"
        ? ` data-review-link="path" data-review-path="${escapeHtml(link.path)}"`
        : "";
    return `<a href="${escapeHtml(link.href)}"${titleAttribute}${relay}>${label}</a>`;
  };
  renderer.image = ({href, title, text}) => {
    const safeHref = resolveMarkdownReference(href, options, true);
    if (safeHref === null) return `<span class="render-notice">${escapeHtml(text || "Image unavailable")}</span>`;
    const image = `<img src="${escapeHtml(safeHref)}" alt="${escapeHtml(text)}" loading="lazy">`;
    // A Markdown image title is shown as a visible caption instead of a tooltip.
    if (title === null || title === undefined || title.trim() === "") return image;
    return `<span class="markdown-figure">${image}<span class="markdown-figure__caption">${escapeHtml(title)}</span></span>`;
  };

  const renderCode = async (token: Tokens.Code): Promise<void> => {
    signal.throwIfAborted();
    const info = (token.lang ?? "").trim();
    if (info.split(/\s/u, 1)[0]?.toLowerCase() === "mermaid") {
      diagramCount += 1;
      renderedCode.set(token, diagramCount > diagramCountLimit
        ? codeFallback(token.text, `Additional diagrams are shown as source (preview limit: ${diagramCountLimit}).`, marker(token))
        : await diagrams.render(token.text, `markdown-diagram-${documentId}-${diagramCount}`, marker(token)));
      return;
    }
    const language = supportedLanguage(info);
    const canHighlight = language !== null && token.text.length <= highlightedCodeLimit
      && highlightedBlocks < highlightedBlockLimit
      && highlightedCharacters + token.text.length <= highlightedDocumentLimit;
    if (!canHighlight) return;
    highlightedBlocks += 1;
    highlightedCharacters += token.text.length;
    try {
      renderedCode.set(token, markFirstElement(await highlightCode(token.text, language), marker(token)));
    } catch {
      // An unavailable grammar leaves the block as literal code.
    }
  };

  // Lex and render synchronously, and run only the code jobs asynchronously.
  // Marked's async mode and its token walker both slow down sharply on large
  // documents (seconds for 1 MiB), so code fences are collected directly.
  const markdown = new Marked({gfm: true, renderer});
  const lexed = lexMarkdown(source);
  const {tokens} = lexed;
  sourceMap = lexed.sourceMap;
  try {
    await Promise.all(codeTokens(tokens).map(renderCode));
  } finally {
    diagrams.close();
  }
  signal.throwIfAborted();
  const parsed = markdown.parser(tokens);
  // Headings are counted while parsing, so the placeholder is added afterwards.
  const rendered = markdownContentsHost(headingCount) + parsed;
  signal.throwIfAborted();
  const body = DOMPurify.sanitize(rendered, {
    ADD_TAGS: ["style"],
    FORBID_TAGS: ["script", "iframe", "object", "embed", "form", "foreignObject", "foreignobject"],
    USE_PROFILES: {html: true, svg: true, svgFilters: true},
  });
  signal.throwIfAborted();
  // The document follows Review's theme through the viewer's host-theme
  // tokens, so a theme switch restyles it in place instead of re-rendering.
  const html = `<!doctype html>
<html class="${options.isLight ? "light" : ""}">
<head>
<meta charset="utf-8">
<base href="about:srcdoc">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="plannotator-theme" content="host">
<title>Markdown document</title>
<style>${markdownDocumentStyle()}${octoberMarkdownStyle()}</style>
<script>${markdownDocumentScript()}</script>
</head>
<body><main class="markdown-body">${body}</main></body>
</html>`;
  return {html, sourceMap: lexed.sourceMap};
}
