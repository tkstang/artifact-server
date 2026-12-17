import {AxeBuilder} from "@axe-core/playwright";
import {expect, test, type Page} from "@playwright/test";

import {publishNew} from "../support/publishing.js";
import {startBrowserFixture, stopBrowserFixture, type BrowserFixture} from "./browser-fixture.js";

// Fork-local requirement THM-001: with no stored choice, Review's first theme
// follows the system color scheme; a stored choice always wins.

async function publishPage(fixture: BrowserFixture): Promise<string> {
  const {body} = await publishNew(fixture.server, fixture.installation, {
    accessSetting: "account_required",
    content: '<!doctype html><html lang="en"><title>Inlet</title><h1>North shore</h1></html>',
    idempotencyKey: "thm-001-system-theme",
  });
  const url = new URL(body.links.review);
  url.searchParams.delete("view");
  return url.href;
}

/** The shell's theme, the review frame's matching class, and the toggle's next action. */
async function expectTheme(page: Page, theme: "dawn" | "moon"): Promise<void> {
  await expect(page.locator("html")).toHaveAttribute("data-review-theme", theme);
  const frameRoot = page.frameLocator(".as-artifact-frame").locator("html");
  if (theme === "dawn") {
    await expect(frameRoot).toHaveClass(/\blight\b/u);
    await expect(page.getByRole("button", {name: "Use dark theme"})).toBeVisible();
  } else {
    await expect(frameRoot).not.toHaveClass(/\blight\b/u);
    await expect(page.getByRole("button", {name: "Use light theme"})).toBeVisible();
  }
  await expect(page.frameLocator(".as-artifact-frame").frameLocator("iframe").getByRole("heading", {name: "North shore"}))
    .toBeVisible();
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
