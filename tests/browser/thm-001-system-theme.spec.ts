import {AxeBuilder} from "@axe-core/playwright";
import {expect, test, type Page} from "@playwright/test";

import {publishNew} from "../support/publishing.js";
import {startBrowserFixture, stopBrowserFixture, type BrowserFixture} from "./browser-fixture.js";

// Fork-local requirement THM-001: with no stored choice, Review's first theme
// follows the system color scheme; a stored choice always wins.

async function publishPage(
  fixture: BrowserFixture,
  content = '<!doctype html><html lang="en"><title>Inlet</title><h1>North shore</h1></html>',
  idempotencyKey = "thm-001-system-theme",
): Promise<string> {
  const {body} = await publishNew(fixture.server, fixture.installation, {
    accessSetting: "account_required",
    content,
    idempotencyKey,
  });
  const url = new URL(body.links.review);
  url.searchParams.delete("view");
  return url.href;
}

/** The shell's theme, the review frame's matching class, and the toggle's next action. */
async function expectTheme(page: Page, theme: "dawn" | "moon", heading = "North shore"): Promise<void> {
  await expect(page.locator("html")).toHaveAttribute("data-review-theme", theme);
  const frameRoot = page.frameLocator(".as-artifact-frame").locator("html");
  if (theme === "dawn") {
    await expect(frameRoot).toHaveClass(/\blight\b/u);
    await expect(page.getByRole("button", {name: "Use dark theme"})).toBeVisible();
  } else {
    await expect(frameRoot).not.toHaveClass(/\blight\b/u);
    await expect(page.getByRole("button", {name: "Use light theme"})).toBeVisible();
  }
  await expect(page.frameLocator(".as-artifact-frame").frameLocator("iframe").getByRole("heading", {name: heading}))
    .toBeVisible();
}

type Rgb = readonly [number, number, number];

/**
 * The colour actually painted at the bottom-right of the artifact's sandboxed
 * document, far from its text: whatever shows through the document, not a
 * computed style that would read "transparent" either way.
 */
async function documentCanvasColor(page: Page): Promise<Rgb> {
  const png = await page.frameLocator(".as-artifact-frame").locator("iframe").screenshot();
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], {type: "image/png"}));
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext("2d");
    if (context === null) throw new Error("No 2D context");
    context.drawImage(image, 0, 0);
    const [red = 0, green = 0, blue = 0] = context.getImageData(image.width - 8, image.height - 8, 1, 1).data;
    return [red, green, blue] as const;
  }, png.toString("base64"));
}

async function headingColor(page: Page): Promise<string> {
  return page.frameLocator(".as-artifact-frame").frameLocator("iframe").getByRole("heading")
    .evaluate((heading) => getComputedStyle(heading).color);
}

async function storedTheme(page: Page): Promise<string | null> {
  return page.evaluate(() => window.localStorage.getItem("artifact-review-theme"));
}

async function expectAccessible(page: Page): Promise<void> {
  const result = await new AxeBuilder({page})
    .exclude(".as-artifact-frame")
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  expect(result.violations).toEqual([]);
}

test("THM-001-B: a first visit follows the system scheme and a stored choice then wins", async ({browser}) => {
  const fixture = await startBrowserFixture(browser);
  const {page} = fixture;
  try {
    const url = await publishPage(fixture);

    await page.emulateMedia({colorScheme: "light"});
    await page.goto(url);
    await expectTheme(page, "dawn");
    await expectAccessible(page);

    // Choosing moon is stored and beats the light system scheme on reload.
    await page.getByRole("button", {name: "Use dark theme"}).click();
    await expectTheme(page, "moon");
    expect(await storedTheme(page)).toBe("moon");
    await page.reload();
    await expectTheme(page, "moon");
    await expectAccessible(page);

    // A fresh visitor on a dark system starts in moon; a stored dawn beats it.
    await page.evaluate(() => window.localStorage.clear());
    await page.emulateMedia({colorScheme: "dark"});
    await page.reload();
    await expectTheme(page, "moon");
    await page.getByRole("button", {name: "Use light theme"}).click();
    await expectTheme(page, "dawn");
    expect(await storedTheme(page)).toBe("dawn");
    await page.reload();
    await expectTheme(page, "dawn");
  } finally {
    await stopBrowserFixture(fixture);
  }
});

test("THM-001-F: denied or unreadable storage falls back to the system scheme without breaking Review", async ({browser}) => {
  const fixture = await startBrowserFixture(browser);
  const {page} = fixture;
  try {
    const url = await publishPage(fixture);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));

    // An unrecognized stored value is not a choice.
    await page.emulateMedia({colorScheme: "light"});
    await page.goto(url);
    await page.evaluate(() => window.localStorage.setItem("artifact-review-theme", "sepia"));
    await page.reload();
    await expectTheme(page, "dawn");

    // Storage that throws still yields the system theme, and toggling works in the tab.
    await page.addInitScript(() => {
      if (window !== window.top) return;
      Object.defineProperty(window, "localStorage", {
        get() { throw new DOMException("Site data unavailable", "SecurityError"); },
      });
    });
    await page.reload();
    await expectTheme(page, "dawn");
    await page.getByRole("button", {name: "Use dark theme"}).click();
    await expectTheme(page, "moon");
    await page.emulateMedia({colorScheme: "dark"});
    await page.reload();
    await expectTheme(page, "moon");
    expect(errors).toEqual([]);
  } finally {
    await stopBrowserFixture(fixture);
  }
});

test("THM-001-B: HTML without its own background reads as in a browser tab in moon and dawn", async ({browser}) => {
  const fixture = await startBrowserFixture(browser);
  const {page} = fixture;
  try {
    const plain = await publishPage(fixture);
    const authored = await publishPage(
      fixture,
      '<!doctype html><html lang="en"><title>Tide</title><style>html{background:#123456;color:#fafafa}</style><h1>Low water</h1></html>',
      "thm-001-authored-background",
    );
    const darkScheme = await publishPage(
      fixture,
      '<!doctype html><html lang="en"><title>Night</title><meta name="color-scheme" content="dark"><h1>Night tide</h1></html>',
      "thm-001-dark-scheme",
    );

    await page.emulateMedia({colorScheme: "dark"});
    await page.goto(plain);
    await expectTheme(page, "moon");
    // No authored background: a white canvas with default dark text, not the app's dark theme.
    await expect.poll(() => documentCanvasColor(page)).toEqual([255, 255, 255]);
    expect(await headingColor(page)).toBe("rgb(0, 0, 0)");

    await page.getByRole("button", {name: "Use light theme"}).click();
    await expectTheme(page, "dawn");
    await expect.poll(() => documentCanvasColor(page)).toEqual([255, 255, 255]);
    expect(await headingColor(page)).toBe("rgb(0, 0, 0)");

    // An authored background and an authored dark color scheme stay as authored in moon.
    await page.getByRole("button", {name: "Use dark theme"}).click();
    await expectTheme(page, "moon");
    await page.goto(authored);
    await expectTheme(page, "moon", "Low water");
    await expect.poll(() => documentCanvasColor(page)).toEqual([0x12, 0x34, 0x56]);
    expect(await headingColor(page)).toBe("rgb(250, 250, 250)");

    await page.goto(darkScheme);
    await expectTheme(page, "moon", "Night tide");
    await expect.poll(async () => Math.max(...await documentCanvasColor(page))).toBeLessThan(64);
    expect(await headingColor(page)).toBe("rgb(255, 255, 255)");
  } finally {
    await stopBrowserFixture(fixture);
  }
});
