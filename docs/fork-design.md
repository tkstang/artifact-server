# Fork design: the October layer

This fork keeps upstream Review's structure and behaviour and adds the October look from the earlier fork design. October reads like a document editor, not an IDE: warm neutral surfaces, sentence-case sans text, soft cards, one indigo accent and amber for comments.

Most of the look lives in files the fork owns. Upstream components and `review.css` change only where a layout needed new markup, so an upstream sync rarely touches these files.

## Where it lives

| Path | What it does |
| --- | --- |
| `apps/web/src/review/october/index.css` | Entry point. `apps/web/src/review/main.tsx` imports it after `review.css`, so equal-specificity selectors here win by order. |
| `apps/web/src/review/october/tokens.css` | October values for upstream's `--as-*` tokens (dawn and moon) and the shadcn tokens (`:root`, `.dark`). |
| `apps/web/src/review/october/foundation.css` | Sentence case, no tracking, button, badge, dialog, field and focus-ring styles. |
| `apps/web/src/review/october/shell.css` | Catalog, document and inspector cards, header, footer, tabs, focus bar (identity pill, past-version tint, wide-screen labels) and home overlay. |
| `apps/web/src/review/october/comments.css` | Comment filter segments, composer, cards, quotes, replies and their actions. |
| `apps/web/src/review/october/share.css` | Share sheet: header tile, access summary, **More ways to share** disclosure and the pinned-version footer. |
| `apps/web/src/review/october/states.css` | Empty project, no-results, select, loading and unavailable states, and the inspector note for an unavailable version. |
| `apps/web/src/review/october/empty-project.tsx` | The empty-project block in the catalog: publish command through upstream's `CopyField` (which selects it when the clipboard is unavailable) and the **Settings → MCP** link. |
| `apps/web/src/review/october/use-empty-project.ts` | Whether the project is known to be empty, and the desktop inspector rule that goes with it. |
| `apps/web/src/review/october/settings.css` | Settings navigation, eyebrows, cards (including **Check the connection**), joined copy fields and list cards. `review-settings.tsx` imports it after the upstream settings styles, because Settings loads as its own chunk. |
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
- `review-app.tsx`: the header shows "Saved ‹time› ago" and the footer shows "Version ‹n› of ‹m› · ‹k› files". **Exit full screen** in the focus bar has a visible label on wide screens (80rem and up). In an empty project the canvas shows one line pointing to the catalog, only while the catalog shows the publish steps (a finished, successful, unfiltered load that found nothing), so a failed refresh or a search never leaves it behind. Its button opens the catalog and, only where the catalog docks (tablet and desktop widths, not the phone drawer), moves focus to the publish command's **Copy**. `october/use-empty-project.ts` decides emptiness for the inspector from finished, successful, unfiltered catalog loads only, so a refresh keeps the last answer while it runs. It closes the desktop inspector when an empty project is shown at a docking width (including after widening a phone or tablet view). Only a dock it closed comes back, when the project's first artifact appears or a populated project is shown; a dock the person closed stays closed, and one they open while the project is empty stays open. EMP-001 in the ledger records this behaviour.
- `review-share.tsx`: the overview leads with the pinned Review link and the access summary with **Manage access**. **Latest release**, **Raw version** and **Review with an agent** sit under a **More ways to share** disclosure, which closes each time the sheet opens. The header shows "Exact version · v‹n›" and the footer says the Review link stays pinned to that version. Tests open the disclosure before using the secondary links.
- `review-catalog.tsx`: an empty project renders `EmptyProjectState` instead of the one-line state. `CatalogBrowser` takes the project ID for its command.
- `review-settings.tsx`: imports `october/settings.css`.

The CMT-024 earlier count uses the amber comment wash in the Comments tab, full-screen button and closed inspector trigger. On phones it sits below the button label. The disclosure in `review-comments.tsx` opens by default when the selected filter is empty. Its entries are ordinary links, separate from the current version’s cards and actions.

## Kept from upstream on purpose

These October details were not ported because upstream's structure carries behaviour that tests and requirements rely on:

- The focus bar stays docked at the bottom centre with upstream's mode group, **More** and collapse controls, and the full-width bar under 68rem. October put it at the top.
- **Interact mode** and **Annotate mode** stay two buttons. October had one **Commenting** toggle.
- Settings keeps the grouped navigation (**Workspace**, **Installation**, **Connections**), the phone page picker, **Back to review** beside the brand and the project name in the header.
- Gates, the file-not-found card and the no-results state keep upstream's layout; they already match October closely.

## Rules for keeping it working

- Keep compact October sizes to fine pointers. Upstream gives coarse pointers 44px targets. `shell.css`, `comments.css`, `share.css` and `states.css` restore 44px under `any-pointer: coarse` (so a touchscreen beside a mouse counts) for each control whose minimum they lower: the version switch, inspector tabs, History toggles, focus-options menu items, filter segments, card actions, the reply trigger, the quoted anchor, the **More ways to share** toggle, the publish command's **Copy** and the empty canvas's catalog button. Artifact cards and the whole-document field drop their minimum but stay taller than 44px through their content. Add a coarse-pointer rule when you lower another control's minimum.
- Leave a card's background colour without a transition. A fade between themes is caught by axe as low contrast mid-transition.
- Keep themed surfaces themed. Tests check that a surface such as the selection composer changes colour with the theme, so use `var(--as-surface)` rather than `transparent`.
- Leave accessible names and visible labels that tests read unchanged: version labels such as `v3`, the catalog position `10 / 11`, presence copy and the filter names.

## After an upstream sync

1. If upstream changed a selector the October files override, check that the override still matches. `rg -n "as-<name>" apps/web/src/review/review.css apps/web/src/review/october` shows both sides.
2. If upstream bumped `@plannotator/ui`, carry the colour lines in the patch forward and run `pnpm install` so `pnpm-lock.yaml` records the new patch hash.
3. If upstream rewrote one of the components above, put the fork's markup back and keep its comment.
4. Build the web app and run the comment, Markdown, catalog, workspace, share and settings browser specs. Run axe in both themes at 1440 and 390 px; it should report no violations.
