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

/** The single element an untrusted anchor selects in the host's own copy, or null. */
function anchoredElement(anchor: NonNullable<ReviewAnchor["htmlAnchor"]>, document: Document): Element | null {
  let matches: NodeListOf<Element>;
  try {
    matches = document.querySelectorAll(anchor.selector);
  } catch {
    return null;
  }
  const element = matches.length === 1 ? matches[0] : undefined;
  if (element === undefined || element.localName !== anchor.tagName.toLowerCase()) return null;
  // The frame recorded this element's text; a different text is a different element.
  if (anchor.text !== undefined && anchor.text !== "" && textSnapshot(element) !== anchor.text) return null;
  return element;
}

/** The innermost marked block whose text alone contains a text selection, or null when ambiguous. */
function selectedTextBlock(selectedText: string, document: Document): Element | null {
  const needle = selectedText.replace(/\s+/gu, " ").trim();
  if (needle === "") return null;
  const containing = Array.from(document.querySelectorAll(`[${markdownBlockAttribute}]`)).filter((block) =>
    (block.textContent ?? "").replace(/\s+/gu, " ").includes(needle)
  );
  const innermost = containing.filter((block) =>
    !containing.some((other) => other !== block && block.contains(other))
  );
  return innermost.length === 1 ? innermost[0] ?? null : null;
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
    : anchoredElement(anchor.htmlAnchor, document);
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
