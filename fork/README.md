# Fork maintenance

`tkstang/artifact-server` is a fork of `plannotator/artifact-server`. This folder records what the fork changes and how to carry those changes across an upstream release. Nothing here ships in the product. The `fork/` path is unused upstream today, so these files are unlikely to conflict in a sync while upstream leaves that path alone.

The look of Review has its own guide, [`docs/fork-design.md`](../docs/fork-design.md). Read it before restyling Review, syncing upstream Review styles or bumping `@plannotator/ui`.

## How the fork syncs

The fork merges each upstream release into `main` with a merge commit. Fork features land on `main` as squash-merged PRs. The fork does not replay features as separate branches, and it does not keep changes as patch files. The reasons are recorded in [Why merge, not replay](#why-merge-not-replay).

1. Turn on rerere in your clone once, so a conflict resolution you have recorded replays automatically: `git config rerere.enabled true`. The rerere cache is local to the clone. The "Ports" notes below are the shared record.
2. Fetch upstream: `git fetch upstream --tags`.
3. Trial-merge: `fork/sync-dry-run.sh v0.3.0` (or any upstream ref; the default is `upstream/main`). It leaves refs, the index and the working tree untouched. It lists each conflicting file and the fork commits since the last sync that touched it. Read those features' Ports notes before resolving.
4. Merge on a branch, for example `sync/upstream-v0.3.0`, and resolve conflicts. When a resolution needs judgment, add a dated line under that feature's **Ports** heading: the file, what upstream changed, and how the fork's change was kept or retired.
5. If upstream now covers a fork feature, retire the fork's code, tests, evidence and ledger entries in the same merge, and move the feature to [Retired](#retired) with the reason.
6. Run `pnpm verify:iteration`, open the PR against the fork's `main`, and merge it with a merge commit (not squash), so the next sync starts from the right merge base.

## Hotspots

Most fork features edit these files. Upstream changed the ledger and `pnpm-lock.yaml` in most past releases; the others are where fork features overlap each other. Expect conflicts here first.

- `project/spec/conformance.yml` and `project/spec/artifact-server-product-spec.html`: most features add or revise ledger entries, and most add spec prose. Keep both sides' entries. `pnpm conformance:validate` checks the ledger. `pnpm conformance:tests` checks that the `-B`/`-F` IDs named in `*.test.ts` titles exist in the ledger and that no ID is claimed by more than one test title; it does not read browser `*.spec.ts` files, and it does not require every ID to have a test.
- `apps/web/src/review/review-comments.tsx`, `review-author.tsx`, `review-reply.tsx`, `review-app.tsx`, `review.css`: the comments panel and Review shell.
- `docs/review-mode.md`: user-facing Review behaviour.
- `tests/browser/snd-send-all.spec.ts`: the send-all flow that several features extend.
- Database migrations, see [ATG-001](#atg-001-agent-tag). Fork migrations are numbered after upstream's at the time they landed, and each backend detects them differently, so a collision is handled per backend. If upstream adds a migration with the same number, the fork's must move after it, and every installation that already ran the fork's migration needs a plan before you renumber.
- `apps/web/patches/plannotator-ui-0.31.0.patch` and the `patchedDependencies` hash in `pnpm-lock.yaml`: the fork's amber comment colours. A `@plannotator/ui` bump means re-creating the patch.

## Features

Each entry gives the PR, the requirement IDs, the main files and any Ports notes. Squash commits are on `main`.

### THM-001 System theme

- **PRs:** #5 (`52250fb`), first visit follows the system colour scheme; #10 (`177d54e`), background-less HTML gets a white canvas in moon.
- **Files:** `apps/web/src/review/review-theme.ts`, `review/main.tsx`, `review-app.tsx`, `apps/web/src/review-frame/review-frame.css`, `tests/browser/thm-001-system-theme.spec.ts`.
- **Ports:** none yet.

### ATG-001 Agent tag

- **PRs:** #6 (`0e0f973`) tagged every comment and reply written by a service principal. #12 (`370e020`) narrowed that: the server records at write time whether a registered agent wrote it, only those get the Agent tag, and other service keys read "Via API key".
- **Files:** `apps/web/src/review/review-author.tsx` (`isAgentAuthor` and `AuthorTag`), `review-comments.tsx`, `review-reply.tsx`, `review.css`, `apps/web/src/api/client.ts`, `src/application/artifact-comments.ts`, `src/core/model.ts`, `src/core/ports.ts`, `src/mcp/artifact-mcp-server.ts` (the MCP writer schema), `src/storage/sqlite-artifact-repository.ts`, `src/storage/postgres-artifact-repository.ts`, `deploy/cloudflare/src/d1-artifact-repository.ts`, `tests/browser/atg-001-agent-author-tag.spec.ts`, `tests/conformance/atg-001-registered-agent-author.test.ts`, and the backend upgrade tests in `tests/integration/external-storage-runtime.test.ts` and `deploy/cloudflare/tests/`.
- **Migrations:**
  - SQLite: schema version 16, set in `src/storage/sqlite-schema.ts`; the `author_registered_agent` column upgrade is in `src/storage/sqlite-artifact-repository.ts`, which checks for the column before adding it.
  - Postgres: `0015_comment_registered_agent` in `src/storage/postgres-migrations.ts`. The migrator reads the number and the name from that key separately and checks applied rows against `expectedHistory`. A renumber keeps the name `comment_registered_agent` and changes three places: the loader key, the `migration_id` in `expectedHistory`, and `requiredPostgresSchemaVersion`.
  - Cloudflare D1: schema 13 in `deploy/cloudflare/src/d1-migrations.ts`, which tolerates an existing column.
- **Ports:** none yet.

### MOL-001 Markdown contents and captions

- **PR:** #7 (`5318ffe`), Contents outline and image captions in the Markdown preview.
- **Files:** `apps/web/src/review/markdown-document-style.ts`, `markdown-renderer.ts`, `tests/browser/mol-001-markdown-contents.spec.ts`.
- **Ports:** none yet.

### MSP-001 Markdown source lines

- **PR:** #8 (`2aefd24`), a comment on a Markdown preview records the source lines of the selected block when Review can resolve the primary target exactly and the enriched anchor fits.
- **Files:** `apps/web/src/review/markdown-source-map.ts`, `markdown-source.ts`, `markdown-preview.tsx`, `markdown-renderer.ts`, `review-document-frame.tsx`, `use-review-comments.ts`, `apps/web/src/review-frame/protocol.ts`, `tests/browser/markdown-source-references.spec.ts`, `tests/client/markdown-source-map.test.ts`.
- **Ports:** none yet.

### SND-001 Open-empty summary

- **PR:** #9 (`371afce`), when Open is empty because threads are with an agent, the panel says so and offers View sent.
- **Files:** `apps/web/src/review/use-sent-comments.ts`, `review-comments.tsx`, `review-app.tsx`, `project/spec/send-all-spec.md`, `tests/browser/snd-send-all.spec.ts`.
- **Ports:** none yet.

### CMT-015 Focus bar identity

- **PR:** #11 (`8dc705d`), the full-screen bar names the artifact and exact version; on a phone, while the Comments sheet is open, its header does. It changed the acceptance criterion of `CMT-015-B`.
- **Files:** `apps/web/src/review/review-app.tsx`, `review.css`, `project/spec/artifact-comments-spec.md`, `tests/browser/review-workspace.spec.ts`, `tests/browser/markdown-preview.spec.ts`.
- **Ports:** none yet.

### CMT-024 Open comments on earlier versions

- **PR:** #17. It changed the acceptance criterion of `MDV-003-B`.
- **Behaviour:** Review counts unresolved earlier threads, including Sent, separately from the selected version’s Open and Sent filters. Follow links into the matching filter on the original file. Compare publication numbers even after a restore. Retry missing linked history on the visible poll. Keep late history responses and delayed thread selection from overriding newer choices.
- **Files:** `apps/web/src/review/use-earlier-comments.ts`, `use-review-comments.ts`, `review-routes.ts`, `review-app.tsx`, `review-comments.tsx`, `october/comments.css`, `tests/browser/earlier-comments.spec.ts`, `tests/browser/markdown-preview.spec.ts`, `tests/browser/linked-artifacts.spec.ts`, `project/evidence/cmt-024-earlier-comments-browser.json`.
- **Ports:** none yet.

### October design layer

- **PRs:** #13 (`3e2a2f0`), priorities 1–4: visual language, comments panel, Markdown paper, header and footer. #15, priorities 5–8: focus bar, share sheet led by the pinned Review link, empty and error states, and Settings.
- **Files:** `apps/web/src/review/october/` (including `settings.css`, which `review-settings.tsx` imports because Settings loads as its own chunk, and `use-empty-project.ts`), `apps/web/src/review-frame/october-frame.css`, the plannotator patch, and the Review components listed in `docs/fork-design.md`.
- **Requirements:** #15 adds EMP-001 for the empty-project catalog (publish command and Copy fallback, and the inspector rule), with evidence in `project/evidence/emp-001-empty-project-browser.json`. #15 also extended the share sheet's keyboard tests, so the fork re-recorded upstream's CMT-017 in `project/evidence/cmt-017-share-browser.json` and points its ledger entry there instead of the shared `browser.json`; on a sync, keep the fork's evidence path unless upstream re-records CMT-017 itself. #13 has none of its own. Besides the restyle, it changes behaviour that no requirement covers: the comment filter is a row of segments instead of a select, and an open thread whose latest reply came from a registered agent shows a "replied" cue. The specs it changed keep their requirement IDs.
- **Ports:**
  - 2026-12-18, merging #9 and #12 into #13 (`9973d8c`).
    - `review-author.tsx`: `isAgentAuthor` took #12's rule (`principalKind === "service" && registeredAgent`), and `AuthorTag` uses it, so the reply cue and the Agent tag stay one rule.
    - `review-comments.tsx`: kept the filter segments and avatars alongside #9's `holderName` and Open-empty summary.
    - `review-reply.tsx`: kept the October avatar next to #12's `AuthorTag`.
    - `docs/review-mode.md`: combined the filter and cue lines with #12's tag wording; the cue now says "registered agent".
    - `snd-send-all.spec.ts`: #9's checks moved from the filter select to the segments.

### Instruction currency

- **PR:** fork PR #3, the "Keeping instructions current" section of `AGENTS.md`. Carried through the v0.2.0 sync.
- **Ports:** none yet.

## Retired

- **October renderer, Mermaid runtime and calm redesign (MDN-001 to MDN-003)**, from fork PRs #1 (`a20a64c`, Markdown and Mermaid rendering) and #2 (`a036707`, the calm design pass). Retired in the v0.2.0 sync (`2171634`, 2026-12-16) because upstream's Markdown preview (MDV-001 to MDV-004) and Review modernization cover them. The pre-sync fork is tagged `fork-pre-sync-2026-12` (`c5e3d38`). The October look returned as the design layer above, on top of upstream's structure.

## Sync log

- **2026-12-16, upstream v0.2.0.** The tag `v0.2.0` is `94b48e2`. The sync took upstream `main` at `f26dadd`, two commits later, which is the merge base for the next sync. Branch `sync/upstream-v0.2.0` merged it as `2171634`, and PR #4 landed that on `main` as `90ca17e`, the first-parent boundary `fork/sync-dry-run.sh` reports as the last sync. Every conflict was resolved to upstream, and superseded fork code was removed. Fork features re-landed afterwards as PRs #5 to #8.

## Why merge, not replay

Decided 2026-12-18. Thomas's T3 Code fork replays each feature branch onto selected upstream nightly tags (its `fork/port.sh`). That suits a fork whose features touch separate files and whose upstream ships often. This fork differs:

- Upstream has shipped four tagged releases (0.1.0 to 0.1.2 in September 2026, 0.2.0 in December), so replay scripts would sit unused between syncs.
- Fork features overlap in the same files (see [Hotspots](#hotspots)). A merge resolves each shared file once per sync; a replay would resolve it once per feature, then again when combining.
- Later features build on earlier ones: #13 restyles the panel #9 and #12 changed, and further design PRs build on #13.

Patch files were ruled out. `git am -3` can apply them with a three-way merge, but a patch series is a second copy of what the commits already hold, and keeping it current is the replay work above.

Switch to per-feature replay if upstream starts adopting fork features, or if fork features are to be offered upstream as PRs. The Features list above is the starting point for that.
