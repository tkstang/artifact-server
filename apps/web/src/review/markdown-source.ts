import type {ReviewAnchor} from "@/review-frame/protocol";

import type {MarkdownSourceLines, MarkdownSourceMap} from "./markdown-source-map.ts";

/**
 * Where a comment on a Markdown Preview points in the version's source text.
 * Line bounds are 1-based and inclusive, and cover the smallest rendered block
 * (paragraph, heading, list item, table, code or Mermaid fence, ...) that
 * contains the comment's primary target.
 */
export interface MarkdownSourceReference extends MarkdownSourceLines {
  /** Plain text of the nearest heading at or before the block, or "". */
  readonly section: string;
}

/**
 * The anchor Review stores on a comment thread. `markdownSource` is computed
 * by the trusted application document from its own render; the review frame
 * never supplies it (its selection schema drops unknown fields).
 */
export type ReviewCommentAnchor = ReviewAnchor & {
  readonly markdownSource?: MarkdownSourceReference;
};

const sectionTextLimit = 200;
/** The server's limit on one serialized comment anchor (src/core/publishing-limits.ts). */
const commentAnchorByteLimit = 16_384;
/** The attribute that names a rendered element's source block. */
export const markdownBlockAttribute = "data-md-block";

function collapsedText(node: Node): string {
  return (node.textContent ?? "").replace(/\s+/gu, " ").trim();
}

/** The whitespace-collapsed text the review frame records for an element. */
function textSnapshot(element: Element): string {
  return collapsedText(element).slice(0, 180);
}

/** Plain text of the last heading at or before a block, in document order. */
function sectionOf(block: Element, document: Document): string {
  let section = "";
  for (const heading of document.querySelectorAll("main h1, main h2, main h3, main h4, main h5, main h6")) {
    const position = block.compareDocumentPosition(heading);
    const before = heading === block
      || ((position & Node.DOCUMENT_POSITION_PRECEDING) !== 0 && (position & Node.DOCUMENT_POSITION_CONTAINS) === 0);
    if (!before) break;
    section = collapsedText(heading).slice(0, sectionTextLimit);
  }
  return section;
}

/**
 * Elements the browser separates from their neighbours when it turns a
 * selection into text (block, list, table, and line-break boxes in the
 * renderer's output). Their boundaries count as whitespace here too, so a
 * selection across two paragraphs reads "Alpha Beta" in both.
 */
const separatedElements: ReadonlySet<string> = new Set([
  "blockquote", "br", "div", "figure", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "li", "main", "ol", "p", "pre",
  "svg", "table", "tbody", "td", "th", "thead", "tr", "ul",
]);

/** A subtree's collapsed text and where each of its text nodes sits in it. */
interface RenderedText {
  readonly ends: readonly number[];
  readonly nodes: readonly Text[];
  readonly starts: readonly number[];
  readonly text: string;
}

function isTextNode(node: Node): node is Text {
  return node.nodeType === Node.TEXT_NODE;
}

function isElementNode(node: Node): node is Element {
  return node.nodeType === Node.ELEMENT_NODE;
}

/**
 * Rendered text of a subtree with whitespace collapsed as a selection's text
 * is, and the offsets each text node covers in it. A diagram's two theme
 * variants hold the same labels and only one is visible, so only the first
 * counts.
 */
function renderedText(root: Element): RenderedText {
  const pieces: string[] = [];
  const nodes: Text[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  let length = 0;
  let pendingSpace = false;
  const visit = (node: Node): void => {
    if (isTextNode(node)) {
      let piece = node.data.replace(/\s+/gu, " ");
      if (piece.startsWith(" ")) {
        pendingSpace = true;
        piece = piece.slice(1);
      }
      if (piece === "") return;
      const trailingSpace = piece.endsWith(" ");
      if (trailingSpace) piece = piece.slice(0, -1);
      if (pendingSpace && length > 0) {
        pieces.push(" ");
        length += 1;
      }
      nodes.push(node);
      starts.push(length);
      pieces.push(piece);
      length += piece.length;
      ends.push(length);
      pendingSpace = trailingSpace;
      return;
    }
    if (!isElementNode(node)) return;
    const element = node;
    if (element !== root && element.matches(".markdown-diagram__variant ~ .markdown-diagram__variant")) return;
    // Style and script text is never rendered, so a selection never contains it.
    if (element.localName === "style" || element.localName === "script") return;
    const separated = separatedElements.has(element.localName);
    if (separated) pendingSpace = true;
    for (let child = element.firstChild; child !== null; child = child.nextSibling) visit(child);
    if (separated) pendingSpace = true;
  };
  visit(root);
  return {ends, nodes, starts, text: pieces.join("")};
}

function collapsedSelection(text: string): string {
  return text.replace(/\s+/gu, " ").trim();
}

/** The review frame caps selection text at this many characters (Plannotator's MAX_SELECTION_TEXT). */
const selectionTextLimit = 10_000;

/**
 * The single element an untrusted anchor selects in the host's own copy, or
 * null. The frame runs Review's own bridge over a document with no author
 * script, so its anchor is checked against what it recorded rather than shown
 * back to the commenter: the element's text snapshot, and the quoted text.
 */
function anchoredElement(anchor: ReviewAnchor, document: Document): Element | null {
  const {htmlAnchor, originalText} = anchor;
  if (htmlAnchor === null) return null;
  let matches: NodeListOf<Element>;
  try {
    matches = document.querySelectorAll(htmlAnchor.selector);
  } catch {
    return null;
  }
  const element = matches.length === 1 ? matches[0] : undefined;
  if (element === undefined || element.localName !== htmlAnchor.tagName.toLowerCase()) return null;
  // The frame recorded this element's text; a different text is a different element.
  const snapshot = textSnapshot(element);
  if ((htmlAnchor.text ?? "") !== snapshot) return null;
  const quote = collapsedSelection(originalText);
  if (quote !== "" && !renderedText(element).text.includes(quote)) return null;
  return element;
}

const documentTexts = new WeakMap<Document, RenderedText>();

/** Index of the text node holding a character offset of the rendered text, or -1. */
function nodeAt(rendered: RenderedText, offset: number): number {
  let low = 0;
  let high = rendered.starts.length - 1;
  while (low <= high) {
    const middle = (low + high) >>> 1;
    if ((rendered.starts[middle] ?? 0) > offset) high = middle - 1;
    else if ((rendered.ends[middle] ?? 0) <= offset) low = middle + 1;
    else return middle;
  }
  return -1;
}

/**
 * The innermost marked block containing a text selection, or null. The
 * selected text must occur exactly once in the whole rendered document;
 * otherwise Review cannot tell which occurrence was selected.
 */
function selectedTextBlock(selectedText: string, document: Document): Element | null {
  const needle = collapsedSelection(selectedText);
  // A capped selection (one character shorter when the cap would split a
  // surrogate pair) is only the start of what was selected.
  if (needle === "" || selectedText.length >= selectionTextLimit - 1) return null;
  const root = document.querySelector("main") ?? document.body;
  let rendered = documentTexts.get(document);
  if (rendered === undefined) {
    rendered = renderedText(root);
    documentTexts.set(document, rendered);
  }
  const first = rendered.text.indexOf(needle);
  if (first === -1 || rendered.text.indexOf(needle, first + 1) !== -1) return null;
  const start = rendered.nodes[nodeAt(rendered, first)];
  const end = rendered.nodes[nodeAt(rendered, first + needle.length - 1)];
  if (start === undefined || end === undefined) return null;
  let block = start.parentElement?.closest(`[${markdownBlockAttribute}]`) ?? null;
  while (block !== null && !block.contains(end)) {
    block = block.parentElement?.closest(`[${markdownBlockAttribute}]`) ?? null;
  }
  return block;
}

/**
 * Resolve a selection's primary target against the host's own rendered copy
 * of the document. Returns null whenever the target cannot be identified
 * exactly, so the comment saves without a source reference.
 */
export function resolveMarkdownSource(
  anchor: ReviewAnchor,
  document: Document,
  sourceMap: MarkdownSourceMap,
): MarkdownSourceReference | null {
  const target = anchor.htmlAnchor === null
    ? selectedTextBlock(anchor.originalText, document)
    : anchoredElement(anchor, document);
  const block = target?.closest(`[${markdownBlockAttribute}]`);
  const marker = block?.getAttribute(markdownBlockAttribute);
  if (block === null || block === undefined || marker === null || marker === undefined || !/^\d+$/u.test(marker)) {
    return null;
  }
  const lines = sourceMap.lines(Number(marker));
  return lines === null ? null : {...lines, section: sectionOf(block, document)};
}

/**
 * The anchor to store for a frame selection: only the fields the frame may
 * suggest, plus a host-computed source reference when one resolves and the
 * stored anchor stays within the server's size limit.
 */
export function withMarkdownSource(
  anchor: ReviewAnchor,
  reference: MarkdownSourceReference | null,
): ReviewCommentAnchor {
  const {htmlAdditionalTargets, htmlAnchor, originalText} = anchor;
  const base: ReviewAnchor = htmlAdditionalTargets === undefined
    ? {htmlAnchor, originalText}
    : {htmlAdditionalTargets, htmlAnchor, originalText};
  if (reference === null) return base;
  const enriched: ReviewCommentAnchor = {...base, markdownSource: reference};
  const bytes = new TextEncoder().encode(JSON.stringify(enriched)).byteLength;
  return bytes <= commentAnchorByteLimit ? enriched : base;
}
