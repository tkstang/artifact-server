# Fork maintenance

`tkstang/artifact-server` is a fork of `plannotator/artifact-server`. This folder records what the fork changes and how to carry those changes across an upstream release. Nothing here ships in the product. Upstream has no `fork/` folder, so files here never conflict in a sync.

The look of Review has its own guide, [`docs/fork-design.md`](../docs/fork-design.md). Read it before restyling Review, syncing upstream Review styles or bumping `@plannotator/ui`.

## How the fork syncs

The fork merges each upstream release into `main` with a merge commit. Fork features land on `main` as squash-merged PRs. The fork does not replay features as separate branches, and it does not keep changes as patch files. The reasons are recorded in [Why merge, not replay](#why-merge-not-replay).

1. Turn on rerere in your clone once, so a conflict resolution you have recorded replays automatically: `git config rerere.enabled true`. The rerere cache is local to the clone. The "Ports" notes below are the shared record.
2. Fetch upstream: `git fetch upstream --tags`.
3. Trial-merge without changing anything: `fork/sync-dry-run.sh v0.3.0` (or any upstream ref; the default is `upstream/main`). It lists each conflicting file and the fork commits that touched it. Read those features' Ports notes before resolving.
4. Merge on a branch, for example `sync/upstream-v0.3.0`, and resolve conflicts. When a resolution needs judgment, add a dated line under that feature's **Ports** heading: the file, what upstream changed, and how the fork's change was kept or retired.
5. If upstream now covers a fork feature, retire the fork's code, tests, evidence and ledger entries in the same merge, and move the feature to [Retired](#retired) with the reason.
6. Run `pnpm verify:iteration`, open the PR against the fork's `main`, and merge it with a merge commit (not squash), so the next sync starts from the right merge base.

## Hotspots

These files are edited by most fork features and by most upstream releases. Expect conflicts here first.

- `project/spec/conformance.yml` and `project/spec/artifact-server-product-spec.html`: every feature adds ledger entries and spec prose. Keep both sides' entries; check that each requirement ID is claimed by one test file (`pnpm conformance:tests`).
- `apps/web/src/review/review-comments.tsx`, `review-author.tsx`, `review-reply.tsx`, `review-app.tsx`, `review.css`: the comments panel and Review shell.
- `docs/review-mode.md`: user-facing Review behaviour.
- `tests/browser/snd-send-all.spec.ts`: the send-all flow that several features extend.
- Database migrations, see [ATG-001](#atg-001-agent-tag). Fork migrations are numbered after upstream's at the time they landed. If upstream adds a migration with the same number, the fork's must move after it, and every installation that already ran the fork's migration needs a plan before you renumber.
- `apps/web/patches/plannotator-ui-0.31.0.patch` and the `patchedDependencies` hash in `pnpm-lock.yaml`: the fork's amber comment colours. A `@plannotator/ui` bump means re-creating the patch.

## Features

Each entry gives the PR, the requirement IDs, the main files and any Ports notes. Squash commits are on `main`.

### THM-001 System theme

- **PRs:** #5 (`52250fb`), first visit follows the system colour scheme; #10 (`177d54e`), background-less HTML gets a white canvas in moon.
- **Files:** `apps/web/src/review/review-theme.ts`, `review/main.tsx`, `review-app.tsx`, `apps/web/src/review-frame/review-frame.css`, `tests/browser/thm-001-system-theme.spec.ts`.
- **Ports:** none yet.

### ATG-001 Agent tag

- **PRs:** #6 (`0e0f973`), Agent tag on agent-written comments and replies; #12 (`370e020`), the tag is recorded at write time for registered agents only, and other service keys read "Via API key".
- **Files:** `apps/web/src/review/review-author.tsx` (`isAgentAuthor` and `AuthorTag`), `review-comments.tsx`, `review-reply.tsx`, `apps/web/src/api/client.ts`, `src/application/artifact-comments.ts`, `src/core/model.ts`, `src/core/ports.ts`, the three repositories, `tests/browser/atg-001-agent-author-tag.spec.ts`, `tests/conformance/atg-001-registered-agent-author.test.ts`.
- **Migrations:** SQLite schema version 16 (`author_registered_agent`) in `src/storage/sqlite-schema.ts`; Postgres `0015_comment_registered_agent` in `src/storage/postgres-migrations.ts` (also in its `expectedHistory`); Cloudflare D1 schema 13 in `deploy/cloudflare/src/d1-migrations.ts`.
- **Ports:** none yet.

### MOL-001 Markdown contents and captions

- **PR:** #7 (`5318ffe`), Contents outline and image captions in the Markdown preview.
- **Files:** `apps/web/src/review/markdown-document-style.ts`, `markdown-renderer.ts`, `tests/browser/mol-001-markdown-contents.spec.ts`.
- **Ports:** none yet.

### MSP-001 Markdown source lines

- **PR:** #8 (`2aefd24`), comments on a Markdown preview record the source lines of the selected block.
- **Files:** `apps/web/src/review/markdown-source-map.ts`, `markdown-source.ts`, `markdown-preview.tsx`, `markdown-renderer.ts`, `review-document-frame.tsx`, `use-review-comments.ts`, `apps/web/src/review-frame/protocol.ts`, `tests/browser/markdown-source-references.spec.ts`, `tests/client/markdown-source-map.test.ts`.
- **Ports:** none yet.

### SND-001 Open-empty summary

- **PR:** #9 (`371afce`), when Open is empty because threads are with an agent, the panel says so and offers View sent.
- **Files:** `apps/web/src/review/use-sent-comments.ts`, `review-comments.tsx`, `review-app.tsx`, `project/spec/send-all-spec.md`, `tests/browser/snd-send-all.spec.ts`.
- **Ports:** none yet.

### CMT-015 Focus bar identity

- **PR:** #11 (`8dc705d`), the full-screen bar names the artifact and exact version; on a phone the Comments sheet header does.
- **Files:** `apps/web/src/review/review-app.tsx`, `review.css`, `project/spec/artifact-comments-spec.md`, `tests/browser/review-workspace.spec.ts`, `tests/browser/markdown-preview.spec.ts`.
- **Ports:** none yet.

### October design layer

- **PR:** #13 (`3e2a2f0`), priorities 1–4: visual language, comments panel, Markdown paper, header and footer. Later priorities follow in their own PRs.
- **Files:** `apps/web/src/review/october/`, `apps/web/src/review-frame/october-frame.css`, the plannotator patch, and the Review components listed in `docs/fork-design.md`.
- **Requirements:** none of its own. It changes how existing behaviour looks; the specs it changed keep their requirement IDs.
- **Ports:**
  - 2026-12-18, merging #9 and #12 into #13. `review-author.tsx`: `isAgentAuthor` took #12's rule (`principalKind === "service" && registeredAgent`), and `AuthorTag` uses it, so the reply cue and the Agent tag stay one rule. `review-comments.tsx`: kept the filter segments and avatars alongside #9's `holderName` and Open-empty summary. `snd-send-all.spec.ts`: #9's checks moved from the filter select to the segments.

### Instruction currency

- **PR:** fork PR #3, the "Keeping instructions current" section of `AGENTS.md`. Carried through the v0.2.0 sync.
- **Ports:** none yet.

## Retired

- **October renderer, Mermaid runtime and calm redesign (MDN-001 to MDN-003).** Retired in the v0.2.0 sync (`2171634`, 2026-12-16) because upstream's Markdown preview (MDV-001 to MDV-004) and Review modernization cover them. The pre-sync fork is tagged `fork-pre-sync-2026-12` (`c5e3d38`). The October look returned as the design layer above, on top of upstream's structure.

## Sync log

- **2026-12-16, upstream v0.2.0 (`f26dadd`) into fork `main` (`2171634`, PR #4).** Every conflict was resolved to upstream, and superseded fork code was removed. Fork features re-landed afterwards as PRs #5 to #8.

## Why merge, not replay

Decided 2026-12-18. The T3 Code fork replays each feature branch onto every upstream nightly. That suits a fork whose features touch separate files and whose upstream ships daily. This fork differs on both counts:

- Upstream ships tagged releases a few times a year, so replay scripts would sit unused between syncs.
- Nearly every fork feature edits the same files (see [Hotspots](#hotspots)). A merge resolves each shared file once per sync; a replay would resolve it once per feature, then again when combining.
- Features stack: most Review changes sit on the October design layer.

Patch files were ruled out because they lose git's three-way merge.

Switch to per-feature replay if upstream starts adopting fork features, or if fork features are to be offered upstream as PRs. The Features list above is the starting point for that.
