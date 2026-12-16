import { describe, expect, it } from "vitest";

import { lexMarkdown } from "../../apps/web/src/review/markdown-source-map.js";

/** Every marked block in marker order: [startLine, endLine, sourceText]. */
function blocks(source: string): (readonly [number, number, string])[] {
  const {sourceMap} = lexMarkdown(source);
  const found: (readonly [number, number, string])[] = [];
  for (let index = 0; ; index += 1) {
    const lines = sourceMap.lines(index);
    if (lines === null) return found;
    found.push([lines.startLine, lines.endLine, lines.sourceText]);
  }
}

describe("MSP-001 Markdown source line references", () => {
  it("maps nested list items and blockquote children to their own source lines", () => {
    const source = "# Plan\n\n- Alpha\n  - Beta\n    - Gamma\n  - Delta\n- Epsilon\n\n> Quote\n> - inner\n>   - deeper\n>\n> Tail\nlazy\n";
    expect(blocks(source)).toEqual([
      [1, 1, "# Plan"],
      [3, 7, "- Alpha\n  - Beta\n    - Gamma\n  - Delta\n- Epsilon"],
      [3, 6, "- Alpha\n  - Beta\n    - Gamma\n  - Delta"],
      [4, 6, "  - Beta\n    - Gamma\n  - Delta"],
      [4, 5, "  - Beta\n    - Gamma"],
      [5, 5, "    - Gamma"],
      [5, 5, "    - Gamma"],
      [6, 6, "  - Delta"],
      [7, 7, "- Epsilon"],
      [9, 14, "> Quote\n> - inner\n>   - deeper\n>\n> Tail\nlazy"],
      [9, 9, "> Quote"],
      [10, 11, "> - inner\n>   - deeper"],
      [10, 11, "> - inner\n>   - deeper"],
      [11, 11, ">   - deeper"],
      [11, 11, ">   - deeper"],
      [13, 14, "> Tail\nlazy"],
    ]);
  });

  it("keeps repeated blocks, setext headings, tilde fences, tables and loose task items on their own lines", () => {
    const source = "Same text.\n\nSame text.\n\nSetext title\n============\n\n~~~mermaid\ngraph TD\n  A --> B\n~~~\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n---\n\n1. one\n\n   loose\n\n2. [x] two\n   more\n";
    expect(blocks(source)).toEqual([
      [1, 1, "Same text."],
      [3, 3, "Same text."],
      [5, 6, "Setext title\n============"],
      [8, 11, "~~~mermaid\ngraph TD\n  A --> B\n~~~"],
      [13, 15, "| a | b |\n| - | - |\n| 1 | 2 |"],
      [17, 17, "---"],
      [19, 24, "1. one\n\n   loose\n\n2. [x] two\n   more"],
      [19, 21, "1. one\n\n   loose"],
      [19, 19, "1. one"],
      [21, 21, "   loose"],
      [23, 24, "2. [x] two\n   more"],
      [23, 24, "2. [x] two\n   more"],
    ]);
  });

  it("counts CRLF and lone CR line endings as lines and returns LF-normalized source", () => {
    const expected = [[1, 1, "# Title"], [3, 4, "First line\nsecond line"], [6, 8, "```js\nlet x;\n```"]];
    expect(blocks("# Title\r\n\r\nFirst line\r\nsecond line\r\n\r\n```js\r\nlet x;\r\n```\r\n")).toEqual(expected);
    expect(blocks("# Title\r\rFirst line\rsecond line\r\r```js\rlet x;\r```\r")).toEqual(expected);
  });

  it("caps a long block's source text and says so", () => {
    const paragraph = "word ".repeat(500).trim();
    const {sourceMap} = lexMarkdown(`# Long\n\n${paragraph}\n`);
    const lines = sourceMap.lines(1);
    expect(lines?.startLine).toBe(3);
    expect(lines?.truncated).toBe(true);
    expect(lines?.sourceText).toBe(paragraph.slice(0, 2_000));
    expect(sourceMap.lines(0)?.truncated).toBe(false);
  });

  it("never lets a task item's checkbox pull its paragraphs onto a later literal [x] line", () => {
    expect(blocks("- [x] first\n\n  [x] first\n")).toEqual([
      [1, 3, "- [x] first\n\n  [x] first"],
      [1, 3, "- [x] first\n\n  [x] first"],
      [1, 1, "- [x] first"],
      [3, 3, "  [x] first"],
    ]);
  });

  it("leaves blockquotes whose raw text Marked rewrote unmapped instead of giving them another block's lines", () => {
    const rewritten = "> > Deep\n> > More\nlazy\n\n> > > Deep\n> More\nlazy\n";
    expect(blocks(rewritten)).toEqual([]);
    // Once a block cannot be placed, later blocks at that level are left unmapped too.
    expect(blocks(`${rewritten}\nAfter\n`)).toEqual([]);
  });

  it("never places a block on the lines of a repeated link definition Marked consumed without a token", () => {
    // Marked emits a token for the first definition only; what it consumed for
    // the repeats cannot be accounted for, so nothing after them is mapped.
    expect(blocks("[a]: /\n[a]: /\n\nAlpha\n\nAlpha\n\nAlpha\n")).toEqual([]);
    // A repeated definition's title line matches a later paragraph's text.
    expect(blocks('[a]: /\n[a]: /\n"Title"\n\n"Title"\n')).toEqual([]);
    expect(blocks('[a]: /\n[a]: /\n"Title"\n\n> > Deep\n> > More\nlazy\n\nAfter\n\nAfter\n')).toEqual([]);
    // Blocks before the repeat keep their lines.
    expect(blocks("Intro\n\n[a]: /\n[a]: /\n\nAlpha\n")).toEqual([[1, 1, "Intro"]]);
  });

  it("covers the blank lines in an unclosed fence's body", () => {
    expect(blocks("```\nx\n\n")).toEqual([[1, 3, "```\nx\n"]]);
  });
});
