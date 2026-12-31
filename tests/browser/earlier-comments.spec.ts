import {AxeBuilder} from "@axe-core/playwright";
import {expect, test} from "@playwright/test";

import {ApiClient, issueApiKey, signInAdministrator} from "../support/agent-dispatch.js";
import {insertMemberSession} from "../support/member-session.js";
import {RestrictedAccessClient} from "../support/restricted-access.js";
import {startBrowserFixture, stopBrowserFixture} from "./browser-fixture.js";
import {createReplyOverApi, createThreadOverApi} from "./comment-api.js";
import {htmlFile, publishFiles} from "./review-files-fixture.js";

test("CMT-024-B: open comments stay with their original version and file", async ({browser}) => {
  const fixture = await startBrowserFixture(browser);
  const {page} = fixture;
  try {
    const entry = htmlFile("index.html", "Wetland field guide");
    const notes = htmlFile("notes/tides.html", "Spring tides");
    const first = await publishFiles(fixture, [entry, notes]);
    await page.goto(first.links.review);
    const target = {artifactId: first.artifact.id, versionId: first.version.id};
    await createThreadOverApi(fixture, {...target, body: "Add a map of the inlet.", idempotencyKey: "earlier-comments-map"});
    const tide = await createThreadOverApi(fixture, {
      ...target, body: "Give the high water time.", idempotencyKey: "earlier-comments-tide", path: notes.path,
      anchor: {htmlAnchor: {selector: "h1", tagName: "H1"}, originalText: "Spring tides"},
    });
    await createThreadOverApi(fixture, {...target, body: "Check the survey date.", idempotencyKey: "earlier-comments-date"});
    const second = await publishFiles(fixture, [entry], {previous: first});
    await page.goto(second.links.review);
    const button = page.getByRole("button", {name: /Comments 0 open/u});
    await expect(button).toBeVisible();
    await expect(button).toHaveAccessibleName("Comments 0 open, 3 on earlier versions");
    await button.click();
    await expect(page.getByText("No open comments on this version.")).toBeVisible();
    const earlier = page.getByRole("region", {name: "3 open on earlier versions"});
    await expect(earlier.getByRole("link")).toHaveCount(3);
    await expect(page.getByRole("button", {name: "Open (0)"})).toBeVisible();
    const link = earlier.getByRole("link").filter({hasText: "Give the high water time."});
    await expect(link).toContainText("Spring tides");
    await expect(link).toContainText("v1");
    await expect(link).toHaveAttribute("href", new RegExp(tide.id, "u"));
    await createReplyOverApi(fixture, {
      artifactId: target.artifactId, threadId: tide.id, body: "At sunrise.", idempotencyKey: "earlier-tide-reply",
    });
    await link.press("Enter");
    const selected = page.getByRole("article").filter({hasText: "Give the high water time."});
    await expect(selected).toHaveAttribute("aria-current", "true");
    await expect(selected).toBeFocused();
    await expect(selected).toContainText("At sunrise.");
    expect(new URL(page.url()).searchParams.get("version")).toBe(first.version.id);
    expect(new URL(page.url()).searchParams.get("path")).toBe(notes.path);
    const doc = page.frameLocator(".as-artifact-frame").frameLocator("iframe");
    await expect(doc.getByRole("heading", {name: "Spring tides"})).toBeInViewport();
    await expect(doc.getByRole("button", {name: /^Comment \d+$/u})).toBeInViewport();
    await selected.getByRole("button", {name: "Resolve"}).click();
    await expect(selected).toHaveCount(0);
    await page.goBack();
    await expect(page.getByRole("button", {name: "Comments 0 open, 2 on earlier versions"})).toBeVisible();
    expect(new URL(page.url()).searchParams.get("version")).toBe(second.version.id);

    const client = await RestrictedAccessClient.start(fixture.server, fixture.installation);
    const reviewer = await client.member("Survey reviewer", "survey@example.test");
    await createThreadOverApi(fixture, {
      artifactId: target.artifactId, versionId: second.version.id, body: "Label the shore.",
      idempotencyKey: "earlier-comments-shore", token: reviewer.token,
    });
    const third = await publishFiles(fixture, [entry], {previous: second});
    await createThreadOverApi(fixture, {
      artifactId: target.artifactId, versionId: third.version.id, body: "Latest only.", idempotencyKey: "earlier-comments-newest",
    });
    const workspace = new URL(third.links.review);
    workspace.searchParams.delete("view");
    await page.goto(workspace.href);
    await expect(page.getByRole("tab", {name: "Comments 1, 3 on earlier versions"})).toBeVisible();
    await page.getByRole("button", {name: "Close inspector"}).click();
    const inspector = page.getByRole("button", {name: "Open inspector, 3 on earlier versions"});
    await expect(inspector.getByText("3 earlier")).toBeInViewport();
    await inspector.click();
    await earlier.locator("summary").click();
    const shore = earlier.getByRole("link").filter({hasText: "Label the shore."});
    await expect(shore).toContainText("Survey reviewer");
    await expect(shore).toContainText("v2");
    await shore.click();
    await expect(page.getByRole("article").filter({hasText: "Label the shore."})).toBeFocused();
    const prior = page.getByRole("region", {name: "2 open on earlier versions"});
    await prior.locator("summary").click();
    await expect(prior.getByRole("link")).toHaveCount(2);
    await expect(page.getByText("Latest only.")).toHaveCount(0);
    await page.goBack();
    await expect(page.getByRole("article").filter({hasText: "Latest only."})).toBeVisible();
  } finally {
    await stopBrowserFixture(fixture);
  }
});

test("CMT-024-B CMT-024-F: a visible discussion follows resolutions, reopening and new earlier comments", async ({browser}) => {
  const fixture = await startBrowserFixture(browser);
  const {page} = fixture;
  try {
    const files = [htmlFile("index.html", "Marsh")];
    const first = await publishFiles(fixture, files);
    const target = {artifactId: first.artifact.id, versionId: first.version.id};
    const note = await createThreadOverApi(fixture, {...target, body: "Check scale", idempotencyKey: "earlier-comments-scale-check"});
    const second = await publishFiles(fixture, files, {previous: first});
    await page.clock.install();
    await page.goto(second.links.review);
    const earlier = page.getByRole("region", {name: "1 open on earlier versions"});
    await page.getByRole("button", {name: "Comments 0 open, 1 on earlier versions"}).click();
    await expect(earlier).toBeVisible();
    await page.route("**/comments?*state=open*", (route) => route.abort(), {times: 1});
    await page.clock.fastForward(8_000);
    await expect(page.getByRole("alert")).toContainText("Showing previously loaded earlier comments.");
    const stale = page.getByRole("button", {name: "Comments 0 open, check earlier versions"});
    await expect(stale.getByText("Check earlier")).toBeVisible();
    const cached = page.getByRole("region", {name: "1 previously loaded on earlier versions"});
    await expect(cached.locator("summary")).toHaveText("1 previously loaded on earlier versions");
    await page.clock.fastForward(8_000);
    await expect(page.getByRole("button", {name: "Comments 0 open, 1 on earlier versions"})).toBeVisible();
    const actor = new ApiClient(fixture.server, fixture.installation.apiToken);
    expect((await actor.setThreadState(first, note.id, "resolved")).status).toBe(200);
    await page.clock.fastForward(8_000);
    await expect(page.getByText("No open comments on this or earlier versions.")).toBeVisible();
    await expect(earlier).toHaveCount(0);
    await expect(page.getByRole("button", {name: "Comments 0 open", exact: true})).toBeVisible();
    await page.route("**/comments?*state=open*", (route) => route.abort(), {times: 1});
    await page.clock.fastForward(8_000);
    await expect(page.getByRole("alert")).toContainText("Couldn’t load earlier comments.");
    await expect(stale).toBeVisible();
    await expect(page.getByRole("region", {name: /earlier versions/u})).toHaveCount(0);
    expect((await actor.setThreadState(first, note.id, "open")).status).toBe(200);
    await page.clock.fastForward(8_000);
    await expect(earlier.getByRole("link")).toContainText("Check scale");
    await createThreadOverApi(fixture, {...target, body: "Check depth", idempotencyKey: "earlier-comments-depth-check"});
    await page.clock.fastForward(8_000);
    await expect(page.getByRole("region", {name: "2 open on earlier versions"})).toBeVisible();
    await page.route("**/comments?*state=open*", (route) => route.fulfill({status: 403}), {times: 1});
    await page.clock.fastForward(8_000);
    await expect(page.getByRole("alert")).toContainText("Couldn’t load earlier comments.");
    await expect(page.getByRole("button", {name: "Comments 0 open", exact: true})).toBeVisible();
    await expect(page.getByRole("region", {name: /earlier versions/u})).toHaveCount(0);
  } finally {
    await stopBrowserFixture(fixture);
  }
});

test("CMT-024-F: a partial page never claims an exact total and a failed read can be retried", async ({browser}) => {
  const fixture = await startBrowserFixture(browser);
  const {page} = fixture;
  try {
    const files = [htmlFile("index.html", "Depth readings")];
    const first = await publishFiles(fixture, files);
    await Promise.all(Array.from({length: 101}, (_, index) => createThreadOverApi(fixture, {
      artifactId: first.artifact.id, versionId: first.version.id,
      body: `Reading ${index + 1}.`, idempotencyKey: `earlier-reading-${index + 1}`,
    })));
    const second = await publishFiles(fixture, files, {previous: first});
    await page.route("**/comments?*state=open*", (route) => route.abort(), {times: 1});
    await page.goto(second.links.review);
    await page.getByRole("button", {name: /Comments 0 open/u}).click();
    await expect(page.getByRole("alert")).toContainText("Couldn’t load earlier comments.");
    await expect(page.getByText("No open comments on this or earlier versions.")).toHaveCount(0);
    await expect(page.getByRole("button", {name: "Comments 0 open, check earlier versions"})).toBeVisible();
    await expect(page.getByRole("region", {name: /earlier versions/u})).toHaveCount(0);
    await page.getByRole("button", {name: "Retry earlier comments"}).click();
    const partial = page.getByRole("region", {name: "100+ open on earlier versions"});
    await expect(partial.getByRole("link")).toHaveCount(100);
    await partial.getByRole("button", {name: "Load more comments"}).click();
    const all = page.getByRole("region", {name: "101 open on earlier versions"});
    await expect(all.getByRole("link")).toHaveCount(101);
    await expect(all.getByRole("link").filter({hasText: "Reading 1."})).toHaveCount(1);
  } finally {
    await stopBrowserFixture(fixture);
  }
});

test("CMT-024-F: public files and members outside a restricted discussion reveal no earlier comments", async ({browser}) => {
  const fixture = await startBrowserFixture(browser);
  const {page, context, server, installation} = fixture;
  try {
    const client = await RestrictedAccessClient.start(server, installation);
    const owner = await client.member("Editor", "editor@example.test");
    const other = await client.member("Reader", "reader@example.test");
    const publisher = {...fixture, installation: {...installation, apiToken: owner.token}};
    const files = [htmlFile("index.html", "Shore guide")];
    const first = await publishFiles(publisher, files, {access: "public_link"});
    await createThreadOverApi(publisher, {
      artifactId: first.artifact.id, versionId: first.version.id, body: "Private feedback.", idempotencyKey: "earlier-comments-private-note",
    });
    const second = await publishFiles(publisher, files, {previous: first});
    await page.goto(second.links.artifact);
    await expect(page.getByRole("heading", {name: "Shore guide"})).toBeVisible();
    await expect(page.locator("body")).not.toContainText(/earlier versions|Private feedback/u);
    expect((await client.api(owner, "PATCH", `/api/v1/artifacts/${first.artifact.id}/access`, {
      accessSetting: "restricted", expectedCurrentVersionId: second.version.id,
    })).status).toBe(200);
    if (other.memberId === null) throw new Error("Missing reader account.");
    const cookies = insertMemberSession(installation, other.memberId);
    await context.addCookies([
      {name: "artifact_session", url: server.baseUrl, value: cookies.session, httpOnly: true},
      {name: "artifact_csrf", url: server.baseUrl, value: cookies.csrf},
    ]);
    await page.goto(second.links.review);
    await expect(page.getByText("Review target unavailable")).toBeVisible();
    await expect(page.locator("body")).not.toContainText(/earlier versions|Private feedback/u);
  } finally {
    await stopBrowserFixture(fixture);
  }
});

test("CMT-024-B: earlier links are accessible in both themes on desktop and phone", async ({browser}) => {
  const fixture = await startBrowserFixture(browser);
  const {page} = fixture;
  try {
    const files = [htmlFile("index.html", "Field guide")];
    const first = await publishFiles(fixture, files);
    await createThreadOverApi(fixture, {
      artifactId: first.artifact.id, versionId: first.version.id, body: "Check the map.", idempotencyKey: "earlier-comments-map",
    });
    const second = await publishFiles(fixture, files, {previous: first});
    const check = async (colorScheme: "light" | "dark", width: number) => {
      await page.emulateMedia({colorScheme});
      await page.setViewportSize({width, height: 844});
      await page.goto(second.links.review);
      await expect(page.locator("html")).toHaveAttribute("data-review-theme", colorScheme === "light" ? "dawn" : "moon");
      const button = page.getByRole("button", {name: "Comments 0 open, 1 on earlier versions"});
      await expect(button.getByText("1 earlier")).toBeInViewport();
      await button.click();
      const earlier = page.getByRole("region", {name: "1 open on earlier versions"});
      await expect(earlier.getByRole("link")).toBeInViewport();
      await expect(earlier.getByText("Via API key")).toBeInViewport();
      await expect(page.getByRole("complementary", {name: "Comments"})).toHaveCSS("opacity", "1");
      const result = await new AxeBuilder({page}).exclude(".as-artifact-frame").withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(result.violations).toEqual([]);
    };
    await check("light", 1440);
    await check("light", 390);
    await page.evaluate(() => localStorage.removeItem("artifact-review-theme"));
    await check("dark", 1440);
    await check("dark", 390);
  } finally {
    await stopBrowserFixture(fixture);
  }
});

test("CMT-024-B: earlier comments include unresolved sends and open the original Sent or Resolved card", async ({browser}) => {
  const fixture = await startBrowserFixture(browser);
  const {page, server, installation} = fixture;
  try {
    const files = [htmlFile("index.html", "Tide chart")];
    const first = await publishFiles(fixture, files);
    const target = {artifactId: first.artifact.id, versionId: first.version.id};
    const sent = await createThreadOverApi(fixture, {
      ...target, body: "Check the tide times.", idempotencyKey: "earlier-sent-times",
    });
    const open = await createThreadOverApi(fixture, {
      ...target, body: "Add a scale.", idempotencyKey: "earlier-open-scale",
    });
    const owner = new ApiClient(server, installation.apiToken);
    const admin = await signInAdministrator(server, installation);
    const key = await issueApiKey(server, admin, ["agent:connect"], "Chart editor");
    const agent = await new ApiClient(server, key).registerAgent({
      connectionKey: "earlier-chart-editor", displayName: "Chart editor", workingDirectory: "/work/chart",
    });
    expect((await owner.sendDispatch({
      agentId: agent.id, idempotencyKey: "earlier-send-times", projectId: "prj_default", threadIds: [sent.id],
    })).status).toBe(201);
    const second = await publishFiles(fixture, files, {previous: first});
    await page.goto(second.links.review);
    await page.getByRole("button", {name: /Comments 0 open/u}).click();
    const earlier = page.getByRole("region", {name: "2 open on earlier versions"});
    await expect(earlier.getByRole("link")).toHaveCount(2);
    const resolvedLink = earlier.getByRole("link").filter({hasText: open.body});
    const href = await resolvedLink.getAttribute("href");
    if (!href) throw new Error("Missing thread link");
    expect((await owner.setThreadState(first, open.id, "resolved")).status).toBe(200);
    await page.goto(new URL(href, server.baseUrl).href);
    await expect(page.getByRole("article").filter({hasText: open.body})).toBeFocused();
    await expect(page.getByRole("button", {name: "Resolved (1)"})).toHaveAttribute("aria-pressed", "true");
    await page.goto(second.links.review);
    await page.getByRole("button", {name: /Comments 0 open/u}).click();
    const remaining = page.getByRole("region", {name: "1 open on earlier versions"});
    await remaining.getByRole("link").filter({hasText: sent.body}).press("Enter");
    const selected = page.getByRole("article").filter({hasText: sent.body});
    await expect(selected).toBeFocused();
    await expect(selected).toHaveAttribute("aria-current", "true");
    await expect(page.getByRole("button", {name: "Sent (1)", exact: true})).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", {name: "Open (0)"})).toBeVisible();

    // The same link opens slowly this time. A reader's action takes priority.
    await createThreadOverApi(fixture, {
      ...target, path: "index.html", body: "Read the heading.", idempotencyKey: "earlier-open-heading",
      anchor: {htmlAnchor: {selector: "h1", tagName: "H1"}, originalText: "Tide chart"},
    });
    const slowSent = async (action: () => Promise<void>) => {
      const held = Promise.withResolvers<void>();
      const pattern = "**/comments?*dispatched=only*";
      await page.route(pattern, async (route) => {
        await held.promise;
        await route.continue();
      });
      try {
        await page.reload();
        await expect(page.getByRole("button", {name: "Open (1)", exact: true})).toBeVisible();
        await action();
      } finally {
        held.resolve();
        await page.unrouteAll({behavior: "wait"});
      }
      await expect(page.getByRole("button", {name: "Sent (1)", exact: true})).toBeVisible();
      await page.evaluate(() => new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }));
    };
    const draft = page.getByRole("textbox", {name: "Add a comment"});
    await slowSent(async () => {
      await page.getByRole("button", {name: "Add a comment"}).click();
      await draft.fill("Keep typing");
    });
    await expect(draft).toBeFocused();
    const resolved = page.getByRole("button", {name: "Resolved (1)"});
    await slowSent(() => resolved.click());
    await expect(resolved).toHaveAttribute("aria-pressed", "true");
    const heading = page.getByRole("article").filter({hasText: "Read the heading."});
    await slowSent(() => heading.getByRole("button", {name: /Tide chart/u}).click());
    await expect(heading).toHaveAttribute("aria-current", "true");
  } finally {
    await stopBrowserFixture(fixture);
  }
});

test("CMT-024-F: a full page of current comments cannot hide the only earlier link", async ({browser}) => {
  const fixture = await startBrowserFixture(browser);
  const {page} = fixture;
  try {
    const files = [htmlFile("index.html", "River survey")];
    const first = await publishFiles(fixture, files);
    await createThreadOverApi(fixture, {
      artifactId: first.artifact.id, versionId: first.version.id,
      body: "Original survey note.", idempotencyKey: "earlier-original-survey",
    });
    const second = await publishFiles(fixture, files, {previous: first});
    const third = await publishFiles(fixture, files, {previous: second});
    await Promise.all(Array.from({length: 100}, (_, index) => createThreadOverApi(fixture, {
      artifactId: first.artifact.id, versionId: third.version.id,
      body: `Reading ${index}.`, idempotencyKey: `current-reading-${index}`,
    })));
    await page.goto(third.links.review);
    const button = page.getByRole("button", {name: "Comments 100 open, check earlier versions"});
    await expect(button.getByText("Check earlier")).toBeVisible();
    await button.click();
    await page.locator("summary").filter({hasText: "More comments to check"}).click();
    await page.getByRole("button", {name: "Load more comments"}).click();
    await expect(page.getByRole("button", {name: "Comments 100 open, 1 on earlier versions"})).toBeVisible();
    const earlier = page.getByRole("region", {name: "1 open on earlier versions"});
    await expect(earlier.getByRole("link")).toHaveCount(1);
    await expect(earlier.getByRole("link")).toContainText("Original survey note.");
  } finally {
    await stopBrowserFixture(fixture);
  }
});
