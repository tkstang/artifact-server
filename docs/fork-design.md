# Fork design: the October layer

This fork keeps upstream Review's structure and behaviour and adds the October look from the earlier fork design. October reads like a document editor, not an IDE: warm neutral surfaces, sentence-case sans text, soft cards, one indigo accent and amber for comments.

Most of the look lives in files the fork owns. Upstream components and `review.css` change only where a layout needed new markup, so an upstream sync rarely touches these files.

## Where it lives

| Path | What it does |
| --- | --- |
| `apps/web/src/review/october/index.css` | Entry point. `apps/web/src/review/main.tsx` imports it after `review.css`, so equal-specificity selectors here win by order. |
| `apps/web/src/review/october/tokens.css` | October values for upstream's `--as-*` tokens (dawn and moon) and the shadcn tokens (`:root`, `.dark`). |
| `apps/web/src/review/october/foundation.css` | Sentence case, no tracking, button, badge, dialog, field and focus-ring styles. |
| `apps/web/src/review/october/shell.css` | Catalog, document and inspector cards, header, footer, tabs, focus bar and home overlay. |
| `apps/web/src/review/october/comments.css` | Comment filter segments, composer, cards, quotes, replies and their actions. |
| `apps/web/src/review/october/comment-avatar.tsx` | Initials avatar with one stable colour per name. |
| `apps/web/src/review/october/markdown-paper.ts` | Markdown paper and the quiet **Contents** line, appended after upstream's document styles in `markdown-renderer.ts` and `markdown-document-style.ts`. |
| `apps/web/src/review-frame/october-frame.css` | Removes the indigo ring around the document in Annotate mode. |
| `apps/web/src/index.css` | Atkinson Hyperlegible Next and Mono as the sans and mono fonts. |
| `apps/web/patches/plannotator-ui-0.31.0.patch` | Amber comment highlights, pinned outlines and margin markers inside the document frame. |

## Upstream components changed for the layout

Each change has a `Fork (October design)` comment.

- `review-comments.tsx`: the filter is a row of segments with counts (**Open**, **All unsent**, **Resolved**, **Sent**) instead of a select and a separate **Sent** button. The whole-document composer sits under the filters. Cards show the avatar and, when the latest reply on an open thread was written by an agent, "‹reply author› replied", followed by "— check it and resolve" where the card offers **Resolve**. The agent rule is `isAgentAuthor` in `review-author.tsx`, shared with the Agent tag.
- `review-reply.tsx`: replies show the avatar.
- `review-draft-composer.tsx`: the closed composer shows a "Comment on the whole document…" field. Its accessible name is still **Add a comment**.
- `review-app.tsx`: the header shows "Saved ‹time› ago" and the footer shows "Version ‹n› of ‹m› · ‹k› files".

## Rules for keeping it working

- Keep compact October sizes to fine pointers. Upstream gives coarse pointers 44px targets. `shell.css` and `comments.css` restore 44px under `any-pointer: coarse` (so a touchscreen beside a mouse counts) for each control whose minimum they lower: the version switch, inspector tabs, History toggles, focus-options menu items, filter segments, card actions, the reply trigger and the quoted anchor. Artifact cards and the whole-document field drop their minimum but stay taller than 44px through their content. Add a coarse-pointer rule when you lower another control's minimum.
- Leave a card's background colour without a transition. A fade between themes is caught by axe as low contrast mid-transition.
- Keep themed surfaces themed. Tests check that a surface such as the selection composer changes colour with the theme, so use `var(--as-surface)` rather than `transparent`.
- Leave accessible names and visible labels that tests read unchanged: version labels such as `v3`, the catalog position `10 / 11`, presence copy and the filter names.

## After an upstream sync

1. If upstream changed a selector the October files override, check that the override still matches. `rg -n "as-<name>" apps/web/src/review/review.css apps/web/src/review/october` shows both sides.
2. If upstream bumped `@plannotator/ui`, carry the colour lines in the patch forward and run `pnpm install` so `pnpm-lock.yaml` records the new patch hash.
3. If upstream rewrote one of the components above, put the fork's markup back and keep its comment.
4. Build the web app and run the comment, Markdown, catalog and workspace browser specs. Run axe in both themes at 1440 and 390 px; it should report no violations.
