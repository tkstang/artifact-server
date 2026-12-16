import {expect, test, type Frame, type FrameLocator, type Locator, type Page} from "@playwright/test";
import {z} from "zod";

import {publishNew, publishVersion, type PublishResponse} from "../support/publishing.js";
import {createThreadOverApi, listThreadsOverApi, type CommentThread} from "./comment-api.js";
import {localLogin, startBrowserFixture, stopBrowserFixture, type BrowserFixture} from "./browser-fixture.js";

function reviewUrl(fixture: BrowserFixture, publication: PublishResponse): string {
  return `${fixture.server.baseUrl}/review?project=prj_default&artifact=${publication.artifact.id}&version=${publication.version.id}`;
}

function markdownDocument(page: Page): FrameLocator {
  return page.frameLocator(".as-artifact-frame").frameLocator("iframe");
}

/** The same-origin review frame, which a hostile document could control. */
function reviewFrame(page: Page): Frame {
  const frame = page.frames().find((candidate) => new URL(candidate.url()).pathname === "/review-frame");
  if (frame === undefined) throw new Error("The review frame is not loaded.");
  return frame;
}

async function postComment(page: Page, body: string): Promise<void> {
  const composer = page.getByRole("textbox", {name: "Comment on selection"});
  await expect(composer).toBeVisible();
  await composer.fill(body);
  await page.getByRole("button", {name: "Post comment", exact: true}).click();
  await expect(page.getByRole("article").filter({hasText: body})).toBeVisible();
}

async function commentOn(page: Page, target: Locator, body: string): Promise<void> {
  await target.click();
  await postComment(page, body);
}

function threadWith(threads: readonly CommentThread[], body: string): CommentThread {
  const thread = threads.find((candidate) => candidate.body === body);
  if (thread === undefined) throw new Error(`No stored thread says ${body}.`);
  return thread;
}

const sourceReferenceSchema = z.object({
  endLine: z.number().int(),
  section: z.string(),
  sourceText: z.string(),
  startLine: z.number().int(),
  truncated: z.boolean(),
}).strict();
type SourceReference = z.infer<typeof sourceReferenceSchema>;
const storedAnchorSchema = z.object({markdownSource: sourceReferenceSchema.optional()}).loose().nullable();

/** What a hostile review frame claims about its selection. */
interface FramedAnchor {
  readonly htmlAnchor: {readonly selector: string; readonly tagName: string; readonly text: string};
  readonly markdownSource?: SourceReference;
  readonly originalText: string;
}

/** The stored anchor's source reference, read back like an agent would. */
function storedSource(threads: readonly CommentThread[], body: string): SourceReference | undefined {
  return storedAnchorSchema.parse(threadWith(threads, body).anchor)?.markdownSource;
}

const plan = [
  "# Release plan", // 1
  "",
  "Intro paragraph for the plan.", // 3
  "",
  "## Steps", // 5
  "",
  "- Prepare", // 7
  "  - Check the nested item", // 8
  "  - Second nested", // 9
  "- Ship", // 10
  "",
  "Repeat me.", // 12
  "",
  "Repeat me.", // 14
  "",
  "| Name | Value |", // 16
  "| ---- | ----- |",
  "| Alpha | One |", // 18
  "",
  "## Diagram", // 20
  "",
  "~~~mermaid", // 22
  "graph TD",
  "  Start --> Finish",
  "~~~", // 25
  "",
].join("\n");

test.describe("Markdown source references on comments", () => {
  test("MSP-001-B: comments on a nested item, a repeated paragraph, a table and a diagram carry exact source lines", async ({browser}) => {
    const fixture = await startBrowserFixture(browser);
    const {page} = fixture;
    try {
      const publication = (await publishNew(fixture.server, fixture.installation, {
        accessSetting: "account_required", content: plan, idempotencyKey: "markdown-source-plan",
        mediaType: "text/markdown", name: "Release plan", path: "docs/plan.md",
      })).body;
      await localLogin(fixture);
      await page.goto(reviewUrl(fixture, publication));
      const document = markdownDocument(page);
      await expect(document.getByRole("heading", {name: "Release plan"})).toBeVisible();

      // Two targets on one comment: the reference follows the primary target.
      await document.getByText("Check the nested item", {exact: true}).click();
      await document.getByText("Ship", {exact: true}).click({modifiers: ["Shift"]});
      await expect(page.getByRole("list", {name: "Selected targets"}).getByRole("listitem")).toHaveCount(2);
      await postComment(page, "Nested item feedback");
      await commentOn(page, document.getByText("Repeat me.", {exact: true}).nth(1), "Second repeat feedback");
      await commentOn(page, document.getByRole("cell", {name: "Alpha"}), "Table feedback");
      const diagram = document.locator(".markdown-diagram svg").filter({visible: true});
      await expect(diagram).toContainText("Start");
      await commentOn(page, diagram.getByText("Start", {exact: true}), "Diagram feedback");

      // A plain text selection has no element anchor; its one containing block still resolves.
      const intro = document.getByText("Intro paragraph for the plan.", {exact: true});
      const box = await intro.boundingBox();
      if (box === null) throw new Error("The intro paragraph has no layout box.");
      await page.mouse.move(box.x + 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, {steps: 6});
      await page.mouse.up();
      await postComment(page, "Text selection feedback");

      const threads = await listThreadsOverApi(fixture, publication.artifact.id);
      expect(threads).toHaveLength(5);
      expect(storedSource(threads, "Nested item feedback")).toEqual({
        endLine: 8, section: "Steps", sourceText: "  - Check the nested item", startLine: 8, truncated: false,
      });
      const multiTarget = threadWith(threads, "Nested item feedback").anchor;
      expect(multiTarget).toMatchObject({htmlAdditionalTargets: [{text: "Ship"}]});
      expect(JSON.stringify(multiTarget).match(/markdownSource/gu)).toHaveLength(1);
      expect(storedSource(threads, "Second repeat feedback")).toEqual({
        endLine: 14, section: "Steps", sourceText: "Repeat me.", startLine: 14, truncated: false,
      });
      expect(storedSource(threads, "Table feedback")).toEqual({
        endLine: 18, section: "Steps", sourceText: "| Name | Value |\n| ---- | ----- |\n| Alpha | One |",
        startLine: 16, truncated: false,
      });
      expect(storedSource(threads, "Diagram feedback")).toEqual({
        endLine: 25, section: "Diagram", sourceText: "~~~mermaid\ngraph TD\n  Start --> Finish\n~~~",
        startLine: 22, truncated: false,
      });
      expect(storedSource(threads, "Text selection feedback")).toEqual({
        endLine: 3, section: "Release plan", sourceText: "Intro paragraph for the plan.", startLine: 3, truncated: false,
      });

      // Threads that carry a source reference still restore their page markers.
      await page.reload();
      await expect(document.getByRole("heading", {name: "Release plan"})).toBeVisible();
      await expect(document.locator("button[data-plannotator-marker]")).toHaveCount(5);
    } finally { await stopBrowserFixture(fixture); }
  });

  test("MSP-001-F: forged and unresolvable targets, HTML pages, CRLF sources, and old versions never get wrong source lines", async ({browser}) => {
    const fixture = await startBrowserFixture(browser);
    const {page} = fixture;
    try {
      const first = (await publishNew(fixture.server, fixture.installation, {
        accessSetting: "account_required", content: plan, idempotencyKey: "markdown-source-hostile",
        mediaType: "text/markdown", name: "Hostile plan", path: "docs/plan.md",
      })).body;
      // An anchor written before source references existed.
      await createThreadOverApi(fixture, {
        anchor: {htmlAnchor: {selector: "#steps", tagName: "h2", text: "Steps"}, originalText: ""},
        artifactId: first.artifact.id, body: "Legacy anchor", idempotencyKey: "markdown-source-legacy",
        path: "docs/plan.md", versionId: first.version.id,
      });
      await localLogin(fixture);
      await page.goto(reviewUrl(fixture, first));
      const document = markdownDocument(page);
      await expect(document.getByRole("heading", {name: "Release plan"})).toBeVisible();
      await expect(document.locator("button[data-plannotator-marker]")).toHaveCount(1);

      // The frame is untrusted: a reference it sends is replaced by Review's own.
      const forged = {endLine: 1, section: "Forged", sourceText: "rm -rf /", startLine: 1, truncated: false};
      const sendSelection = async (anchor: FramedAnchor, serial: number): Promise<void> => {
        await reviewFrame(page).evaluate(({message}) => {
          window.parent.postMessage(message, window.location.origin);
        }, {message: {selection: {anchor, keys: [], serial}, type: "as-review-selection", v: 1}});
      };
      await sendSelection({
        htmlAnchor: {selector: "#steps", tagName: "h2", text: "Steps"}, markdownSource: forged, originalText: "",
      }, 9_001);
      await postComment(page, "Forged heading feedback");
      // A target Review cannot find in its own render saves without a reference.
      await sendSelection({
        htmlAnchor: {selector: "#not-in-this-document", tagName: "p", text: "Ghost"}, markdownSource: forged,
        originalText: "Ghost",
      }, 9_002);
      await postComment(page, "Unresolvable feedback");
      // A selector that names a real element but not the text the frame claims is refused too.
      await sendSelection({
        htmlAnchor: {selector: "#steps", tagName: "h2", text: "Release plan"}, originalText: "",
      }, 9_003);
      await postComment(page, "Mismatched text feedback");
      await commentOn(page, document.getByText("Repeat me.", {exact: true}).first(), "First version feedback");

      // A later version moves every line down; the old comment keeps its own version's lines.
      const second = (await publishVersion(fixture.server, fixture.installation, {
        artifactId: first.artifact.id, content: `> Added note\n>\n> More context\n\n${plan}`,
        expectedCurrentVersionId: first.version.id, idempotencyKey: "markdown-source-second",
        mediaType: "text/markdown", path: "docs/plan.md",
      })).body;
      await page.goto(reviewUrl(fixture, second));
      await expect(document.getByText("Added note")).toBeVisible();
      await commentOn(page, document.getByText("Repeat me.", {exact: true}).first(), "Second version feedback");

      const threads = await listThreadsOverApi(fixture, first.artifact.id);
      expect(storedSource(threads, "Legacy anchor")).toBeUndefined();
      expect(storedSource(threads, "Forged heading feedback")).toEqual({
        endLine: 5, section: "Steps", sourceText: "## Steps", startLine: 5, truncated: false,
      });
      expect(threadWith(threads, "Unresolvable feedback").anchor).toEqual({
        htmlAnchor: {selector: "#not-in-this-document", tagName: "p", text: "Ghost"}, originalText: "Ghost",
      });
      expect(storedSource(threads, "Mismatched text feedback")).toBeUndefined();
      expect(threadWith(threads, "First version feedback").versionId).toBe(first.version.id);
      expect(storedSource(threads, "First version feedback")).toEqual({
        endLine: 12, section: "Steps", sourceText: "Repeat me.", startLine: 12, truncated: false,
      });
      expect(threadWith(threads, "Second version feedback").versionId).toBe(second.version.id);
      expect(storedSource(threads, "Second version feedback")).toEqual({
        endLine: 16, section: "Steps", sourceText: "Repeat me.", startLine: 16, truncated: false,
      });

      // CRLF source: lines count the original line breaks; the reference uses LF.
      const crlf = (await publishNew(fixture.server, fixture.installation, {
        accessSetting: "account_required",
        content: "# Windows notes\r\n\r\nFirst line of the paragraph\r\nsecond line of the paragraph\r\n\r\nTail.\r\n",
        idempotencyKey: "markdown-source-crlf", mediaType: "text/markdown", name: "CRLF notes", path: "notes.md",
      })).body;
      await page.goto(reviewUrl(fixture, crlf));
      await commentOn(page, document.locator("p").filter({hasText: "First line of the paragraph"}), "CRLF feedback");
      expect(storedSource(await listThreadsOverApi(fixture, crlf.artifact.id), "CRLF feedback")).toEqual({
        endLine: 4, section: "Windows notes", sourceText: "First line of the paragraph\nsecond line of the paragraph",
        startLine: 3, truncated: false,
      });

      // An HTML page has no Markdown source: a frame's claim of one is dropped.
      const html = (await publishNew(fixture.server, fixture.installation, {
        accessSetting: "account_required", content: '<!doctype html><h1 id="title">Plain page</h1>',
        idempotencyKey: "markdown-source-html", mediaType: "text/html", name: "Plain page", path: "index.html",
      })).body;
      await page.goto(reviewUrl(fixture, html));
      await expect(document.getByRole("heading", {name: "Plain page"})).toBeVisible();
      await sendSelection({
        htmlAnchor: {selector: "#title", tagName: "h1", text: "Plain page"}, markdownSource: forged, originalText: "",
      }, 9_004);
      await postComment(page, "HTML feedback");
      expect(threadWith(await listThreadsOverApi(fixture, html.artifact.id), "HTML feedback").anchor).toEqual({
        htmlAnchor: {selector: "#title", tagName: "h1", text: "Plain page"}, originalText: "",
      });
    } finally { await stopBrowserFixture(fixture); }
  });
});
