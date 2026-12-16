import {Marked, type Token, type Tokens} from "marked";

export const markdownSourceTextLimit = 2_000;

/** One rendered block's 1-based inclusive lines and its LF-normalized source. */
export interface MarkdownSourceLines {
  readonly endLine: number;
  readonly sourceText: string;
  readonly startLine: number;
  /** True when `sourceText` was capped at `markdownSourceTextLimit` characters. */
  readonly truncated: boolean;
}

/** Marked's block tokens for one source and the source lines of each rendered block. */
export interface LexedMarkdown {
  readonly sourceMap: MarkdownSourceMap;
  readonly tokens: Token[];
}

/** Lex Markdown as Review's preview does, and map its blocks to source lines. */
export function lexMarkdown(source: string): LexedMarkdown {
  const tokens = new Marked({gfm: true}).lexer(source);
  return {sourceMap: new MarkdownSourceMap(source, tokens), tokens};
}

interface SourceBlock {
  readonly endLine: number;
  readonly startLine: number;
}

/** Block tokens whose rendered element carries a source marker. */
const markedBlockTypes: ReadonlySet<string> = new Set([
  "blockquote", "code", "heading", "hr", "list", "list_item", "paragraph", "table",
]);

function countNewlines(text: string, start: number, end: number): number {
  let count = 0;
  for (let index = text.indexOf("\n", start); index !== -1 && index < end; index = text.indexOf("\n", index + 1)) {
    count += 1;
  }
  return count;
}

/**
 * A link reference definition line. Marked consumes a definition whose label
 * was already defined without emitting a token, along with the blank lines
 * after it, so such lines can sit between one token and the next.
 */
const definitionLine = /^ {0,3}\[(?:[^\]\\\n]|\\.)+\]:[^\n]*(?:\n|$)/u;

/** The length of a definition line starting at `at`, or 0 when none starts there. */
function definitionAt(text: string, at: number): number {
  if (at !== 0 && text.charAt(at - 1) !== "\n") return 0;
  return definitionLine.exec(text.slice(at, text.indexOf("\n", at) + 1 || text.length))?.[0].length ?? 0;
}

/**
 * Where `raw` starts in `text` with nothing between `cursor` and it but
 * whitespace and link reference definitions Marked consumed silently, or -1.
 * Blocks never skip ahead over other text: a token whose `raw` Marked
 * rewrote (some nested lazy blockquotes) must not match a later block that
 * happens to contain the same text.
 */
function placeAt(text: string, raw: string, cursor: number): number {
  if (raw === "") return -1;
  let at = cursor;
  while (at <= text.length) {
    if (text.startsWith(raw, at)) return at;
    const definition = definitionAt(text, at);
    if (definition > 0) {
      at += definition;
    } else if (/\s/u.test(text.charAt(at))) {
      at += 1;
    } else {
      return -1;
    }
  }
  return -1;
}

/** Skip the definitions and blank lines Marked consumed without a token before `cursor`'s next token. */
function skipSilentDefinitions(text: string, cursor: number): number {
  let at = cursor;
  for (;;) {
    const definition = definitionAt(text, at);
    if (definition > 0) {
      at += definition;
      continue;
    }
    if (at > cursor && text.charAt(at) === "\n") {
      at += 1;
      continue;
    }
    return at;
  }
}

/**
 * The checkbox Marked prefixes onto a loose task item's first paragraph. The
 * item's own text has the marker removed, so the paragraph starts at the
 * item's current position without it.
 */
function leadingCheckbox(token: Token): string | null {
  if (token.type !== "paragraph" && token.type !== "text") return null;
  const first = "tokens" in token && Array.isArray(token.tokens) ? token.tokens[0] : undefined;
  return first?.type === "checkbox" && token.raw.startsWith(first.raw) ? first.raw : null;
}

/** A fenced code block, whose body may end in blank lines. */
const fenceStart = /^ {0,3}(?:`{3,}|~{3,})/u;

function isListToken(token: Token): token is Tokens.List {
  return token.type === "list";
}

function isListItemToken(token: Token): token is Tokens.ListItem {
  return token.type === "list_item";
}

function isBlockquoteToken(token: Token): token is Tokens.Blockquote {
  return token.type === "blockquote";
}

/**
 * Line bounds of every rendered block of one Markdown source, computed from
 * Marked's block tokens. Each token's `raw` must start at a running offset
 * inside the text it was lexed from (after whitespace only), so identical
 * blocks keep their own lines and a token Marked rewrote is left unmapped.
 * Lists, list items, and blockquotes lex their children from dedented text
 * that keeps the container's line structure, so a child's line within that
 * text is its line offset within the container.
 */
export class MarkdownSourceMap {
  readonly #blocks: SourceBlock[] = [];
  readonly #indexByToken = new WeakMap<Token, number>();
  readonly #source: string;
  #lineStarts: readonly number[] | null = null;

  /** `tokens` must come from lexing `source`; Marked normalizes CR and CRLF to LF first. */
  constructor(source: string, tokens: readonly Token[]) {
    this.#source = source.replace(/\r\n|\r/gu, "\n");
    this.#walk(tokens, this.#source, 1, true);
  }

  /** The block index a rendered token's element is marked with. */
  blockIndex(token: Token): number | undefined {
    return this.#indexByToken.get(token);
  }

  /** The source lines for one marked block, or null for an unknown index. */
  lines(index: number): MarkdownSourceLines | null {
    const block = this.#blocks[index];
    if (block === undefined) return null;
    const lineStarts = this.#lineOffsets();
    const start = lineStarts[block.startLine - 1] ?? this.#source.length;
    const next = lineStarts[block.endLine];
    const text = this.#source.slice(start, next === undefined ? this.#source.length : next - 1);
    const truncated = text.length > markdownSourceTextLimit;
    let end = markdownSourceTextLimit;
    // Never split a surrogate pair at the cap.
    if (truncated && /[\uD800-\uDBFF]/u.test(text.charAt(end - 1))) end -= 1;
    return {
      endLine: block.endLine,
      sourceText: truncated ? text.slice(0, end) : text,
      startLine: block.startLine,
      truncated,
    };
  }

  #lineOffsets(): readonly number[] {
    if (this.#lineStarts !== null) return this.#lineStarts;
    const starts = [0];
    for (let index = this.#source.indexOf("\n"); index !== -1; index = this.#source.indexOf("\n", index + 1)) {
      starts.push(index + 1);
    }
    this.#lineStarts = starts;
    return starts;
  }

  /**
   * Place each token at the cursor. A token that cannot be placed exactly is
   * omitted with its descendants: a wrong line is worse than none. At the top
   * level Marked consumes the source by each token's `raw` length, so later
   * siblings can still be placed (and are verified against the text); inside
   * a container nothing after an unplaced token is mapped.
   */
  #walk(tokens: readonly Token[], text: string, firstLine: number, topLevel = false): void {
    let cursor = 0;
    let line = firstLine;
    let lost = false;
    for (const token of tokens) {
      // A task item's checkbox is synthesized by Marked and has no lines of its own.
      if (token.type === "checkbox") continue;
      const checkbox = leadingCheckbox(token);
      const raw = checkbox === null ? token.raw : token.raw.slice(checkbox.length);
      const at = lost ? -1 : placeAt(text, raw, cursor);
      if (at === -1) {
        if (topLevel) {
          const next = Math.min(skipSilentDefinitions(text, cursor) + token.raw.length, text.length);
          line += countNewlines(text, cursor, next);
          cursor = next;
        } else {
          lost = true;
        }
        continue;
      }
      line += countNewlines(text, cursor, at);
      const startLine = line;
      // An unclosed fence's body runs to the end of its text, blank lines
      // included; other blocks end at their last non-empty line.
      let contentEnd = raw.length;
      if (token.type === "code" && fenceStart.test(raw)) {
        if (raw.endsWith("\n")) contentEnd -= 1;
      } else {
        while (contentEnd > 0 && raw.charAt(contentEnd - 1) === "\n") contentEnd -= 1;
      }
      const endLine = startLine + countNewlines(raw, 0, contentEnd);
      line += countNewlines(raw, 0, raw.length);
      cursor = at + raw.length;

      if (markedBlockTypes.has(token.type)) {
        this.#indexByToken.set(token, this.#blocks.length);
        this.#blocks.push({endLine, startLine});
      }
      if (isListToken(token)) {
        this.#walk(token.items, raw, startLine);
      } else if (isListItemToken(token) || isBlockquoteToken(token)) {
        this.#walk(token.tokens, token.text, startLine);
      }
    }
  }
}

