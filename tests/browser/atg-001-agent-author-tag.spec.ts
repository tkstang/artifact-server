import {AxeBuilder} from "@axe-core/playwright";
import {expect, test, type Page} from "@playwright/test";
import {z} from "zod";

import {signInAdministrator} from "../support/agent-dispatch.js";
import {publishNew} from "../support/publishing.js";
import {startBrowserFixture, stopBrowserFixture, type BrowserFixture} from "./browser-fixture.js";
import {createReplyOverApi, createThreadOverApi} from "./comment-api.js";

// Fork-local requirement ATG-001: Review marks comments and replies written
// by an agent (a service principal) with a visible "Agent" tag.

async function publishDiscussion(fixture: BrowserFixture) {
  const {body} = await publishNew(fixture.server, fixture.installation, {
    accessSetting: "account_required",
    content: `<!doctype html><html lang="en"><title>Visit</title>
      <h1 id="survey">Marsh survey</h1><p>North inlet, 9:40 AM.</p></html>`,
    idempotencyKey: "atg-001-marsh-visit",
  });
  const url = new URL(body.links.review);
  url.searchParams.delete("view");
  return {artifactId: body.artifact.id, url: url.href, versionId: body.version.id};
}

/** Issue a key through the administrator API: a service key, or one acting for a member. */
async function issueKey(
  fixture: BrowserFixture,
  name: string,
  member?: {readonly displayName: string; readonly email: string},
): Promise<string> {
  const {baseUrl} = fixture.server;
  const administrator = await signInAdministrator(fixture.server, fixture.installation);
  const headers = new Headers({
    "Content-Type": "application/json",
    Cookie: administrator.header,
    Origin: baseUrl,
    "Sec-Fetch-Mode": "cors",
    "Sec-Fetch-Site": "same-origin",
    "X-CSRF-Token": administrator.csrf,
  });
  let memberId: string | undefined;
  if (member !== undefined) {
    const admitted = await fetch(`${baseUrl}/api/v1/members`, {
      body: JSON.stringify({...member, role: "member"}),
      headers,
      method: "POST",
    });
    expect(admitted.status).toBe(201);
    memberId = z.object({member: z.object({id: z.string()})}).parse(await admitted.json()).member.id;
  }
  const common = {
    capabilities: ["artifact:read", "comment:write"],
    expiresAt: "2099-01-01T00:00:00.000Z",
    name,
  };
  const issued = await fetch(`${baseUrl}/api/v1/api-keys`, {
    body: JSON.stringify(memberId === undefined ? common : {...common, memberId}),
    headers,
    method: "POST",
  });
  expect(issued.status).toBe(201);
  return z.object({token: z.string()}).parse(await issued.json()).token;
}

async function commentWithKey(
  fixture: BrowserFixture,
  token: string,
  subject: {readonly artifactId: string; readonly versionId: string},
  body: string,
): Promise<void> {
  const response = await fetch(
    `${fixture.server.baseUrl}/api/v1/artifacts/${subject.artifactId}/versions/${subject.versionId}/comments?projectId=prj_default`,
    {
      body: JSON.stringify({anchor: {kind: "page"}, body}),
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `atg-001-${body}`,
      },
      method: "POST",
    },
  );
  expect(response.status).toBe(201);
}

async function expectAccessible(page: Page): Promise<void> {
  const result = await new AxeBuilder({page})
    .exclude(".as-artifact-frame")
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  expect(result.violations).toEqual([]);
}

test("ATG-001-B: agent-written comments and replies carry an accessible Agent tag in both themes and at 390 px", async ({browser}) => {
  const fixture = await startBrowserFixture(browser);
  const {page} = fixture;
  try {
    const subject = await publishDiscussion(fixture);
    // The installation API token is a service principal, the kind agents hold.
    const thread = await createThreadOverApi(fixture, {
      ...subject, body: "Check the tide", idempotencyKey: "atg-001-agent-thread",
    });
    expect(thread.author.principalKind).toBe("service");
    await createReplyOverApi(fixture, {
      artifactId: subject.artifactId, body: "Tide checked at noon",
      idempotencyKey: "atg-001-agent-reply", threadId: thread.id,
    });
    const longName = "Coastal survey release automation for the northern estuary";
    await commentWithKey(fixture, await issueKey(fixture, longName), subject, "Long-named agent note");

    await page.setViewportSize({width: 1440, height: 900});
    await page.goto(subject.url);
    const card = page.getByRole("article").filter({hasText: "Check the tide"});
    const threadHeader = card.locator(":scope > header");
    await expect(threadHeader.locator("strong")).toHaveText(thread.author.displayName);
    const threadTag = threadHeader.locator("[data-author-kind='agent']");
    await expect(threadTag).toBeVisible();
    await expect(threadTag).toHaveText(", Agent");
    // Assistive technology reads the name, then "Agent" as separate text.
    await expect(threadHeader).toMatchAriaSnapshot(`
      - strong: ${thread.author.displayName}
      - text: ", Agent"
    `);

    // A person replying in Review is not tagged; the agent's reply is.
    await card.getByRole("button", {name: "Reply", exact: true}).click();
    await card.getByRole("textbox", {name: "Reply", exact: true}).fill("Thanks, looks right");
    await card.getByRole("button", {name: "Post reply"}).click();
    const agentReply = card.getByRole("listitem").filter({hasText: "Tide checked at noon"});
    const humanReply = card.getByRole("listitem").filter({hasText: "Thanks, looks right"});
    await expect(humanReply).toBeVisible();
    await expect(agentReply.locator("[data-author-kind='agent']")).toBeVisible();
    await expect(humanReply.locator("header strong")).toHaveText("Local administrator");
    await expect(humanReply.locator("[data-author-kind='agent']")).toHaveCount(0);
    // The tag adds text after the name; it never renames the author's controls.
    await expect(agentReply.getByRole("button", {name: `Actions for reply by ${thread.author.displayName}`, exact: true}))
      .toBeVisible();

    await expect(page.locator("html")).toHaveAttribute("data-review-theme", "moon");
    await expectAccessible(page);
    await page.getByRole("button", {name: "Use light theme"}).click();
    await expect(page.locator("html")).toHaveAttribute("data-review-theme", "dawn");
    await expectAccessible(page);

    await page.setViewportSize({width: 390, height: 844});
    await page.goto(subject.url);
    await expect(page.locator("html")).toHaveAttribute("data-review-theme", "dawn");
    await page.getByRole("button", {name: "Open inspector"}).click();
    const longCard = page.getByRole("article").filter({hasText: "Long-named agent note"});
    const longHeader = longCard.locator(":scope > header");
    const longTag = longHeader.locator("[data-author-kind='agent']");
    await expect(longTag).toBeInViewport({ratio: 1});
    const layout = await longHeader.evaluate((header) => {
      const name = header.querySelector("strong");
      const tag = header.querySelector("[data-author-kind='agent']");
      if (name === null || tag === null) throw new Error("Missing author name or tag.");
      const nameBox = name.getBoundingClientRect();
      const tagBox = tag.getBoundingClientRect();
      const headerBox = header.getBoundingClientRect();
      return {
        nameTruncated: name.scrollWidth > name.clientWidth,
        sameRow: Math.abs(nameBox.top + nameBox.height / 2 - (tagBox.top + tagBox.height / 2)) < 4,
        tagInside: tagBox.left >= headerBox.left && tagBox.right <= headerBox.right,
        tagBesideName: tagBox.left >= nameBox.right && tagBox.left - nameBox.right <= 12,
        pageOverflow: document.documentElement.scrollWidth > window.innerWidth,
      };
    });
    expect(layout).toEqual({
      nameTruncated: true, pageOverflow: false, sameRow: true, tagBesideName: true, tagInside: true,
    });
    await expectAccessible(page);
    // The narrow header hides the theme button; the stored preference selects moon.
    await page.evaluate(() => window.localStorage.setItem("artifact-review-theme", "moon"));
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-review-theme", "moon");
    await page.getByRole("button", {name: "Open inspector"}).click();
    await expect(longTag).toBeInViewport({ratio: 1});
    await expectAccessible(page);
  } finally {
    await stopBrowserFixture(fixture);
  }
});

test("ATG-001-F: the tag follows the recorded principal kind, not the author's name or agent presence", async ({browser}) => {
  const fixture = await startBrowserFixture(browser);
  const {page} = fixture;
  try {
    const subject = await publishDiscussion(fixture);
    // A member's key acts as that member, even when everything is named "Agent".
    const memberToken = await issueKey(fixture, "Agent", {
      displayName: "Agent Smith", email: "agent.smith@example.test",
    });
    await commentWithKey(fixture, memberToken, subject, "Written with a member key");
    await createThreadOverApi(fixture, {
      ...subject, body: "Written by a disconnected agent", idempotencyKey: "atg-001-offline-agent",
    });
    // No agent ever registered, so nothing about presence can supply the tag.
    const agents = await fetch(`${fixture.server.baseUrl}/api/v1/agents?projectId=prj_default`, {
      headers: {Authorization: `Bearer ${fixture.installation.apiToken}`},
    });
    expect(agents.status).toBe(200);
    expect(z.object({items: z.array(z.unknown())}).parse(await agents.json()).items).toEqual([]);

    await page.goto(subject.url);
    const memberCard = page.getByRole("article").filter({hasText: "Written with a member key"});
    await expect(memberCard.locator(":scope > header strong")).toHaveText("Agent");
    await expect(memberCard.locator("[data-author-kind='agent']")).toHaveCount(0);
    const offlineCard = page.getByRole("article").filter({hasText: "Written by a disconnected agent"});
    await expect(offlineCard.locator(":scope > header [data-author-kind='agent']")).toBeVisible();
  } finally {
    await stopBrowserFixture(fixture);
  }
});
