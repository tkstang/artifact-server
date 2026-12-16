import {AxeBuilder} from "@axe-core/playwright";
import {expect, test, type FrameLocator, type Page} from "@playwright/test";

import {commitStagedUpload, createStagedUpload, publishNew, uploadEveryStagedFile} from "../support/publishing.js";
import {listThreadsOverApi} from "./comment-api.js";
import {localLogin, startBrowserFixture, stopBrowserFixture, type BrowserFixture} from "./browser-fixture.js";

// Fork-local requirement MOL-001: a collapsible Contents outline for rendered
// Markdown, and image titles shown as captions.

const filler = Array.from({length: 40}, (_, index) => `Filler paragraph ${index} keeps the sections apart.`).join("\n\n");

const guide = `# Field guide

Introduction paragraph.

[Authored jump](#tide-tables)

![Survey map](map.svg "Map of the northern inlet")

![Untitled pixel](map.svg)

${filler}

## Tide tables

${filler}

### Deep section

${filler}

## Closing notes

The end.
`;

function documentIn(page: Page): FrameLocator {
  return page.frameLocator(".as-artifact-frame").frameLocator("iframe");
}

async function publishGuide(fixture: BrowserFixture, source: string, key: string) {
  const files = [
    {bytes: new TextEncoder().encode(source), mediaType: "text/markdown", path: "guide.md"},
    {bytes: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="teal"/></svg>'), mediaType: "image/svg+xml", path: "map.svg"},
  ];
  const staged = await createStagedUpload(fixture.server, fixture.installation, "guide.md", files);
  for (const response of await uploadEveryStagedFile(fixture.installation, staged.body, files)) expect(response.ok).toBe(true);
  const publication = (await commitStagedUpload(fixture.installation, staged.body, key, {
    accessSetting: "account_required", kind: "new_artifact", name: "Field guide",
  })).body;
  return {
    artifactId: publication.artifact.id,
    url: `${fixture.server.baseUrl}/review?project=prj_default&artifact=${publication.artifact.id}&version=${publication.version.id}`,
  };
}

async function headingTop(document: FrameLocator, id: string): Promise<number> {
  return document.locator(`[id="${id}"]`).evaluate((node) => Math.abs(node.getBoundingClientRect().top));
}

async function expectAccessible(page: Page): Promise<void> {
  // Check the generated document itself, which the Review shell excludes.
  const result = await new AxeBuilder({page})
    .include([".as-artifact-frame", "iframe", ".markdown-body"])
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  expect(result.violations).toEqual([]);
}

test("MOL-001-B: the Contents outline navigates by pointer and keyboard in both modes, themes and at 390 px, and image titles become captions", async ({browser}) => {
  const fixture = await startBrowserFixture(browser);
  const {page} = fixture;
  try {
    const {artifactId, url} = await publishGuide(fixture, guide, "mol-001-contents-guide");
    await localLogin(fixture);
    await page.setViewportSize({width: 1280, height: 800});
    await page.goto(url);
    const document = documentIn(page);
    const contents = document.getByRole("navigation", {name: "Contents"});
    await expect(contents).toBeVisible();
    // The outline opens the document and starts collapsed.
    await expect(document.locator(".markdown-body > :first-child").getByRole("navigation", {name: "Contents"})).toHaveCount(1);
    const summary = contents.getByText("Contents", {exact: true});
    const links = contents.getByRole("link");
    await expect(links).toHaveCount(0);

    // Annotate mode, pointer: the summary toggles and a link jumps.
    await expect(page.getByRole("button", {name: /^Annotate mode$/u})).toHaveAttribute("aria-pressed", "true");
    await summary.click();
    await expect(links).toHaveText(["Field guide", "Tide tables", "Deep section", "Closing notes"]);
    await expect(links.nth(2)).toHaveAttribute("href", "#deep-section");
    await links.nth(2).click();
    await expect.poll(() => headingTop(document, "deep-section")).toBeLessThan(20);
    await expect.poll(() => document.locator("html").evaluate(() => window.location.hash)).toBe("#deep-section");
    const composer = page.getByRole("textbox", {name: "Comment on selection"});
    await expect(composer).toHaveCount(0);

    // Annotate mode, keyboard.
    await links.nth(1).focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => headingTop(document, "tide-tables")).toBeLessThan(20);
    await summary.focus();
    await page.keyboard.press("Enter");
    await expect(links).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect(links).toHaveCount(4);
    await expect(composer).toHaveCount(0);

    // Captions show the Markdown title as text; untitled images get none.
    const map = document.getByRole("img", {name: "Survey map"});
    await expect(map).not.toHaveAttribute("title");
    await expect(document.locator(".markdown-figure").filter({has: map})).toContainText("Map of the northern inlet");
    await expect(document.locator(".markdown-figure")).toHaveCount(1);

    await expectAccessible(page);
    await page.getByRole("button", {name: "Use light theme"}).click();
    await expect.poll(() => document.locator("html").evaluate((node) => getComputedStyle(node).colorScheme)).toBe("light");
    await expectAccessible(page);

    // Interact mode, pointer and keyboard.
    await page.getByRole("button", {name: "Interact mode"}).click();
    await links.nth(3).click();
    // The last heading sits near the end, so it scrolls into view, not to the top.
    await expect(document.getByRole("heading", {name: "Closing notes"})).toBeInViewport();
    await expect.poll(() => document.locator("html").evaluate(() => window.location.hash)).toBe("#closing-notes");
    await links.nth(0).focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => document.locator("html").evaluate(() => window.location.hash)).toBe("#field-guide");
    await summary.focus();
    await page.keyboard.press(" ");
    await expect(links).toHaveCount(0);
    await summary.click();
    await expect(links).toHaveCount(4);

    // A narrow viewport keeps the outline inside the document and usable.
    await page.setViewportSize({width: 390, height: 844});
    await page.getByRole("button", {name: "Annotate mode"}).click();
    await expect(contents).toBeInViewport();
    const overflow = await document.locator("html").evaluate(() =>
      window.document.documentElement.scrollWidth > window.document.documentElement.clientWidth);
    expect(overflow).toBe(false);
    await links.nth(2).click();
    await expect.poll(() => headingTop(document, "deep-section")).toBeLessThan(20);
    await expectAccessible(page);
    await page.evaluate(() => window.localStorage.setItem("artifact-review-theme", "moon"));
    await page.reload();
    await expect.poll(() => document.locator("html").evaluate((node) => getComputedStyle(node).colorScheme)).toBe("dark");
    await expect(contents).toBeVisible();
    await expectAccessible(page);

    expect(await listThreadsOverApi(fixture, artifactId)).toEqual([]);
  } finally {
    await stopBrowserFixture(fixture);
  }
});

test("MOL-001-F: authored links stay commentable, authored markup cannot imitate the outline, and short documents get none", async ({browser}) => {
  const fixture = await startBrowserFixture(browser);
  const {page} = fixture;
  try {
    const hostile = `${guide}
## <img src=x onerror="parent.postMessage('owned','*')"> & "quoted" heading

<div data-markdown-contents-host><a href="#closing-notes">Spoofed outline</a></div>

![Trap](map.svg "<b>bold</b> caption")
`.replace("Introduction paragraph.", "Introduction paragraph.\n\nTiming lives in [Tide tables](#tide-tables) below.");
    const {artifactId, url} = await publishGuide(fixture, hostile, "mol-001-contents-hostile");
    await localLogin(fixture);
    await page.goto(url);
    const document = documentIn(page);
    const contents = document.getByRole("navigation", {name: "Contents"});
    await expect(contents).toHaveCount(1);
    await contents.getByText("Contents", {exact: true}).click();
    // Heading markup is outline text only.
    await expect(contents.getByRole("link").last()).toHaveText(`<img src=x onerror="parent.postMessage('owned','*')"> & "quoted" heading`);
    await expect(contents.locator("img")).toHaveCount(0);
    await expect(document.locator("[data-markdown-contents-host]")).toHaveCount(1);
    await expect(document.getByText('<div data-markdown-contents-host><a href="#closing-notes">Spoofed outline</a></div>')).toBeVisible();
    await expect(document.locator(".markdown-figure__caption").last()).toHaveText("<b>bold</b> caption");
    await expect(document.locator(".markdown-figure b")).toHaveCount(0);

    // An authored fragment link remains an annotation target, as upstream intends.
    const hashBefore = await document.locator("html").evaluate(() => window.location.hash);
    await document.getByRole("link", {name: "Authored jump"}).click();
    const composer = page.getByRole("textbox", {name: "Comment on selection"});
    await expect(composer).toBeVisible();
    expect(await document.locator("html").evaluate(() => window.location.hash)).toBe(hashBefore);
    await composer.fill("Authored link feedback");

    // A modified click on a Contents entry never reaches the open draft, even
    // with Shift, which adds a target anywhere else on the page.
    const targets = page.getByRole("list", {name: "Selected targets"});
    await expect(targets.getByRole("listitem")).toHaveCount(1);
    await contents.getByRole("link", {name: "Tide tables"}).click({modifiers: ["Shift"]});
    await document.getByText("Introduction paragraph.", {exact: true}).click({modifiers: ["Shift"]});
    await expect(targets.getByRole("listitem")).toHaveCount(2);
    await expect(targets.getByRole("listitem").nth(1)).toContainText("Introduction paragraph.");
    expect(await document.locator("html").evaluate(() => window.location.hash)).toBe(hashBefore);
    await expect(composer).toHaveValue("Authored link feedback");
    await page.getByRole("button", {name: "Post comment", exact: true}).click();
    await expect(page.getByRole("article").filter({hasText: "Authored link feedback"})).toBeVisible();
    const [authoredJump] = await listThreadsOverApi(fixture, artifactId);
    expect(authoredJump?.anchor).toMatchObject({
      htmlAdditionalTargets: [{text: "Introduction paragraph."}],
      originalText: "Authored jump",
    });

    // An authored link with the same destination and label as a Contents
    // entry keeps its comment after a reload. A drag selection stores only its
    // text, so the restore takes the first occurrence in the document; the twin
    // comes before the heading, so only the outline could precede it.
    const twin = document.locator("p").filter({hasText: "Timing lives in"}).getByRole("link", {name: "Tide tables"});
    await twin.scrollIntoViewIfNeeded();
    const twinBox = await twin.boundingBox();
    if (twinBox === null) throw new Error("Missing the authored twin link");
    // Drag from just after the link back to its first letter, selecting only its label.
    await page.mouse.move(twinBox.x + twinBox.width + 1, twinBox.y + twinBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(twinBox.x + twinBox.width / 2, twinBox.y + twinBox.height / 2, {steps: 5});
    await page.mouse.move(twinBox.x + 1, twinBox.y + twinBox.height / 2, {steps: 5});
    await page.mouse.up();
    await expect(composer).toBeVisible();
    await composer.fill("Twin link feedback");
    await page.getByRole("button", {name: "Post comment", exact: true}).click();
    await expect(page.getByRole("article").filter({hasText: "Twin link feedback"})).toBeVisible();
    const twinThread = (await listThreadsOverApi(fixture, artifactId)).find((thread) => thread.body === "Twin link feedback");
    expect(twinThread?.anchor).toMatchObject({originalText: "Tide tables"});
    await page.reload();
    await twin.scrollIntoViewIfNeeded();
    const markers = document.locator("button[data-plannotator-marker]");
    // Two markers for the two-target comment, one for the twin.
    await expect(markers).toHaveCount(3);
    await expect.poll(async () => {
      const link = await twin.boundingBox();
      if (link === null) return false;
      const boxes = await Promise.all((await markers.all()).map((marker) => marker.boundingBox()));
      return boxes.some((box) => box !== null
        && Math.abs(box.y + box.height / 2 - (link.y + link.height / 2)) < link.height);
    }).toBe(true);

    // Hovering a Contents entry never leaves the annotation layer aimed at
    // it: a keyboard click on an authored link afterwards comments on that
    // link, not on the outline entry the pointer last rested on.
    await document.locator("html").evaluate(() => window.scrollTo(0, 0));
    await contents.getByText("Contents", {exact: true}).click();
    await contents.getByRole("link", {name: "Tide tables"}).hover();
    await document.getByRole("link", {name: "Authored jump"}).focus();
    await document.getByRole("link", {name: "Authored jump"}).press("Enter");
    await expect(composer).toBeVisible();
    await expect(targets.getByRole("listitem")).toHaveCount(1);
    await expect(targets.getByRole("listitem").first()).toContainText("Authored jump");

    // With that draft open, Space on the focused summary still toggles the
    // outline instead of being typed into the comment.
    const details = contents.locator("details");
    await expect(details).toHaveJSProperty("open", true);
    await contents.getByText("Contents", {exact: true}).focus();
    await contents.getByText("Contents", {exact: true}).press(" ");
    await expect(details).toHaveJSProperty("open", false);
    await expect(composer).toHaveValue("");
    await page.keyboard.press("Escape");

    // One heading is not enough for an outline.
    const short = await publishNew(fixture.server, fixture.installation, {
      accessSetting: "account_required", content: "# Only heading\n\nBody.\n",
      idempotencyKey: "mol-001-contents-short", mediaType: "text/markdown", name: "Short", path: "short.md",
    });
    await page.goto(`${fixture.server.baseUrl}/review?project=prj_default&artifact=${short.body.artifact.id}&version=${short.body.version.id}`);
    await expect(document.getByRole("heading", {name: "Only heading"})).toBeVisible();
    await expect(document.getByRole("navigation", {name: "Contents"})).toHaveCount(0);
  } finally {
    await stopBrowserFixture(fixture);
  }
});
