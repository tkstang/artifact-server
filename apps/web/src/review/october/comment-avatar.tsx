import type {CSSProperties} from "react";

/*
 * Fork (October design, docs/fork-design.md): who wrote a comment reads at a
 * glance. Each name keeps one avatar colour on every card and every visit.
 */

/** Fills dark enough to carry white initials at 4.9:1 or better in both themes. */
const avatarFills = [
  "#b4532a",
  "#2f7d6b",
  "#0369a1",
  "#7e22ce",
  "#be185d",
  "#4d7c0f",
  "#a16207",
  "#1d4ed8",
] as const;

/** The same name always gets the same fill. */
export function avatarFill(displayName: string): string {
  let hash = 0;
  for (const character of displayName) {
    hash = (hash * 31 + (character.codePointAt(0) ?? 0)) >>> 0;
  }
  return avatarFills[hash % avatarFills.length] ?? avatarFills[0];
}

const graphemes = new Intl.Segmenter(undefined, {granularity: "grapheme"});

/** First and last word's first character, whole even for emoji and accents. */
export function initials(displayName: string): string {
  const words = displayName.trim().split(/\s+/u).filter((word) => word !== "");
  const picked = words.length <= 1 ? words : [words[0], words.at(-1)];
  return picked
    .map((word) => graphemes.segment(word ?? "")[Symbol.iterator]().next().value?.segment ?? "")
    .join("")
    .toLocaleUpperCase() || "?";
}

/** Decoration only: the author's name beside it is the accessible text. */
export function CommentAvatar({displayName}: {readonly displayName: string}) {
  const style: CSSProperties = {background: avatarFill(displayName), color: "#fff"};
  return (
    <span aria-hidden="true" className="as-comment-initials" style={style}>
      {initials(displayName)}
    </span>
  );
}
