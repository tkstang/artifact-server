import {AxeBuilder} from "@axe-core/playwright";
import {expect, test, type Locator, type Page} from "@playwright/test";
import {z} from "zod";

import {ApiClient, issueApiKey, signInAdministrator} from "../support/agent-dispatch.js";
import {publishNew} from "../support/publishing.js";
import {startBrowserFixture, stopBrowserFixture, type BrowserFixture} from "./browser-fixture.js";
import {createReplyOverApi, createThreadOverApi} from "./comment-api.js";

// Fork-local requirement ATG-001: Review marks comments and replies written
// by a registered agent with a visible "Agent" tag, decided when the comment
// was written. Other service-principal keys read "Via API key".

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

const commentCapabilities = ["artifact:read", "comment:write"] as const;
const agentCapabilities = ["agent:connect", ...commentCapabilities] as const;

/** Issue a service key that writes as a service principal and registers no agent. */
async function issueServiceKey(fixture: BrowserFixture, name: string): Promise<string> {
  const administrator = await signInAdministrator(fixture.server, fixture.installation);
  return issueApiKey(fixture.server, administrator, commentCapabilities, name);
}

/** Issue a service key and register an agent with it, as a bridge does. */
async function connectAgent(
  fixture: BrowserFixture,
  name: string,
): Promise<{readonly agentId: string; readonly client: ApiClient; readonly token: string}> {
  const administrator = await signInAdministrator(fixture.server, fixture.installation);
  const token = await issueApiKey(fixture.server, administrator, agentCapabilities, name);
  const client = new ApiClient(fixture.server, token);
  const agent = await client.registerAgent({
    connectionKey: `${name.toLowerCase().replaceAll(/\W+/gu, "-")}-connection`,
    displayName: name,
    workingDirectory: "/work/estuary",
  });
  return {agentId: agent.id, client, token};
}

/** The bridge's courtesy teardown at session end, which deletes the registration. */
async function disconnectAgent(agent: {readonly agentId: string; readonly client: ApiClient}) {
  const response = await agent.client.fetch(`/api/v1/agents/${agent.agentId}/disconnect`, {method: "POST"});
  expect(response.status).toBe(204);
}

/** Admit a member and issue a key that acts as that member. */
async function issueMemberKey(
  fixture: BrowserFixture,
  name: string,
  member: {readonly displayName: string; readonly email: string},
): Promise<string> {
  const {baseUrl} = fixture.server;
  const administrator = await signInAdministrator(fixture.server, fixture.installation);
  const admitted = await fetch(`${baseUrl}/api/v1/members`, {
    body: JSON.stringify({...member, role: "member"}),
    headers: new Headers({
      "Content-Type": "application/json",
      Cookie: administrator.header,
      Origin: baseUrl,
      "Sec-Fetch-Mode": "cors",
      "Sec-Fetch-Site": "same-origin",
      "X-CSRF-Token": administrator.csrf,
    }),
    method: "POST",
  });
  expect(admitted.status).toBe(201);
  const memberId = z.object({member: z.object({id: z.string()})}).parse(await admitted.json()).member.id;
  return issueApiKey(fixture.server, administrator, commentCapabilities, name, memberId);
}

/** Where a long author name and its Agent or Via API key label land in one comment header. */
async function authorRowLayout(header: Locator) {
  return header.evaluate((node) => {
    const name = node.querySelector(":scope > strong");
    const tag = node.querySelector(":scope > [data-author-kind]");
    if (name === null || tag === null) throw new Error("Missing author name or tag.");
    const nameBox = name.getBoundingClientRect();
    const tagBox = tag.getBoundingClientRect();
    const headerBox = node.getBoundingClientRect();
    const containerBox = (node.parentElement ?? node).getBoundingClientRect();
    return {
      headerInside: headerBox.left >= containerBox.left && headerBox.right <= containerBox.right,
      nameTruncated: name.scrollWidth > name.clientWidth,
      sameRow: Math.abs(nameBox.top + nameBox.height / 2 - (tagBox.top + tagBox.height / 2)) < 4,
      tagInside: tagBox.left >= headerBox.left && tagBox.right <= headerBox.right,
      tagBesideName: tagBox.left >= nameBox.right && tagBox.left - nameBox.right <= 12,
      pageOverflow: document.documentElement.scrollWidth > window.innerWidth,
    };
  });
}

const fitsBesideTruncatedName = {
  headerInside: true, nameTruncated: true, pageOverflow: false, sameRow: true, tagBesideName: true, tagInside: true,
};

async function expectAccessible(page: Page): Promise<void> {
  const result = await new AxeBuilder({page})
    .exclude(".as-artifact-frame")
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  expect(result.violations).toEqual([]);
}

test("ATG-001-B: a registered agent's comments carry an accessible Agent tag, other service keys read Via API key, in both themes and at 390 px", async ({browser}) => {
  const fixture = await startBrowserFixture(browser);
  const {page} = fixture;
  try {
    const subject = await publishDiscussion(fixture);
    const pi = await connectAgent(fixture, "Pi");
    const thread = await createThreadOverApi(fixture, {
      ...subject, body: "Check the tide", idempotencyKey: "atg-001-agent-thread", token: pi.token,
    });
    expect(thread.author.principalKind).toBe("service");
    await createReplyOverApi(fixture, {
      artifactId: subject.artifactId, body: "Tide checked at noon",
      idempotencyKey: "atg-001-agent-reply", threadId: thread.id, token: pi.token,
    });
    // A service key that never registered an agent, like a seeded reviewer.
    const mayaToken = await issueServiceKey(fixture, "Maya Chen");
    await createReplyOverApi(fixture, {
      artifactId: subject.artifactId, body: "Gauge matches the log",
      idempotencyKey: "atg-001-maya-reply", threadId: thread.id, token: mayaToken,
    });
    const longName = "Coastal survey release automation for the northern estuary";
    const longAgent = await connectAgent(fixture, longName);
    const longThread = await createThreadOverApi(fixture, {
      ...subject, body: "Long-named agent note", idempotencyKey: "atg-001-long-thread", token: longAgent.token,
    });
    await createReplyOverApi(fixture, {
      artifactId: subject.artifactId, body: "Long-named agent reply",
      idempotencyKey: "atg-001-long-answer", threadId: longThread.id, token: longAgent.token,
    });
    const longKeyName = "Estuary gauge calibration export for the harbour office";
    await createReplyOverApi(fixture, {
      artifactId: subject.artifactId, body: "Long-named key reply",
      idempotencyKey: "atg-001-long-key-answer", threadId: longThread.id,
      token: await issueServiceKey(fixture, longKeyName),
    });

    await page.setViewportSize({width: 1440, height: 900});
    await page.goto(subject.url);
    const card = page.getByRole("article").filter({hasText: "Check the tide"});
    const threadHeader = card.locator(":scope > header");
    await expect(threadHeader.locator("strong")).toHaveText("Pi");
    const threadTag = threadHeader.locator("[data-author-kind='agent']");
    await expect(threadTag).toBeVisible();
    await expect(threadTag).toHaveText(", Agent");
    // Assistive technology reads the name, then "Agent" as separate text.
    await expect(threadHeader).toMatchAriaSnapshot(`
      - strong: Pi
      - text: ", Agent"
    `);

    // The other service key's reply reads "Via API key" and is never tagged.
    const mayaReply = card.getByRole("listitem").filter({hasText: "Gauge matches the log"});
    const mayaHeader = mayaReply.locator("header");
    await expect(mayaHeader.locator("[data-author-kind='api-key']")).toHaveText(", Via API key");
    await expect(mayaHeader.locator("[data-author-kind='agent']")).toHaveCount(0);
    await expect(mayaHeader).toMatchAriaSnapshot(`
      - strong: Maya Chen
      - text: ", Via API key"
    `);

    // A person replying in Review is not marked; the agent's reply is tagged.
    await card.getByRole("button", {name: "Reply", exact: true}).click();
    await card.getByRole("textbox", {name: "Reply", exact: true}).fill("Thanks, looks right");
    await card.getByRole("button", {name: "Post reply"}).click();
    const agentReply = card.getByRole("listitem").filter({hasText: "Tide checked at noon"});
    const humanReply = card.getByRole("listitem").filter({hasText: "Thanks, looks right"});
    await expect(humanReply).toBeVisible();
    await expect(agentReply.locator("[data-author-kind='agent']")).toBeVisible();
    await expect(humanReply.locator("header strong")).toHaveText("Local administrator");
    await expect(humanReply.locator("[data-author-kind]")).toHaveCount(0);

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
    expect(await authorRowLayout(longHeader)).toEqual(fitsBesideTruncatedName);
    // A reply header also holds the reply's actions button; the tag still fits.
    const longReply = longCard.getByRole("listitem").filter({hasText: "Long-named agent reply"});
    const longReplyHeader = longReply.locator("header");
    const longReplyTag = longReplyHeader.locator("[data-author-kind='agent']");
    await longReplyTag.scrollIntoViewIfNeeded();
    await expect(longReplyTag).toBeInViewport({ratio: 1});
    await expect(longReply.getByRole("button", {name: `Actions for reply by ${longName}`, exact: true})).toBeInViewport({ratio: 1});
    expect(await authorRowLayout(longReplyHeader)).toEqual(fitsBesideTruncatedName);
    // The wider "Via API key" label also stays beside a truncated long name.
    const longKeyReply = longCard.getByRole("listitem").filter({hasText: "Long-named key reply"});
    const longKeyHeader = longKeyReply.locator("header");
    const longKeyLabel = longKeyHeader.locator("[data-author-kind='api-key']");
    await longKeyLabel.scrollIntoViewIfNeeded();
    await expect(longKeyLabel).toBeInViewport({ratio: 1});
    await expect(longKeyReply.getByRole("button", {name: `Actions for reply by ${longKeyName}`, exact: true})).toBeInViewport({ratio: 1});
    expect(await authorRowLayout(longKeyHeader)).toEqual(fitsBesideTruncatedName);
    await expectAccessible(page);
    // The narrow header hides the theme button; the stored preference selects moon.
    await page.evaluate(() => window.localStorage.setItem("artifact-review-theme", "moon"));
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-review-theme", "moon");
    await page.getByRole("button", {name: "Open inspector"}).click();
    await expect(longTag).toBeInViewport({ratio: 1});
    await longReplyTag.scrollIntoViewIfNeeded();
    await expect(longReplyTag).toBeInViewport({ratio: 1});
    await longKeyLabel.scrollIntoViewIfNeeded();
    await expect(longKeyLabel).toBeInViewport({ratio: 1});
    expect(await authorRowLayout(longKeyHeader)).toEqual(fitsBesideTruncatedName);
    await expectAccessible(page);
  } finally {
    await stopBrowserFixture(fixture);
  }
});

test("ATG-001-F: the tag is fixed when the comment is written, never by the author's name or later agent presence", async ({browser}) => {
  const fixture = await startBrowserFixture(browser);
  const {page} = fixture;
  try {
    const subject = await publishDiscussion(fixture);
    // A member's key acts as that member, even when everything is named "Agent".
    const memberToken = await issueMemberKey(fixture, "Agent", {
      displayName: "Agent Smith", email: "agent.smith@example.test",
    });
    await createThreadOverApi(fixture, {
      ...subject, body: "Written with a member key", idempotencyKey: "atg-001-member-thread", token: memberToken,
    });
    // An agent writes, then its session ends and the registration is deleted.
    const pi = await connectAgent(fixture, "Pi");
    await createThreadOverApi(fixture, {
      ...subject, body: "Written before the agent left", idempotencyKey: "atg-001-offline-agent", token: pi.token,
    });
    await disconnectAgent(pi);
    // Written after the same key's agent left: no registration exists any more.
    await createThreadOverApi(fixture, {
      ...subject, body: "Written after the agent left", idempotencyKey: "atg-001-departed-key", token: pi.token,
    });
    const agents = await fetch(`${fixture.server.baseUrl}/api/v1/agents?projectId=prj_default`, {
      headers: {Authorization: `Bearer ${fixture.installation.apiToken}`},
    });
    expect(agents.status).toBe(200);
    expect(z.object({items: z.array(z.unknown())}).parse(await agents.json()).items).toEqual([]);

    await page.goto(subject.url);
    const memberCard = page.getByRole("article").filter({hasText: "Written with a member key"});
    await expect(memberCard.locator(":scope > header strong")).toHaveText("Agent");
    await expect(memberCard.locator(":scope > header [data-author-kind]")).toHaveCount(0);
    const offlineCard = page.getByRole("article").filter({hasText: "Written before the agent left"});
    await expect(offlineCard.locator(":scope > header [data-author-kind='agent']")).toBeVisible();
    const departedHeader = page.getByRole("article").filter({hasText: "Written after the agent left"})
      .locator(":scope > header");
    await expect(departedHeader.locator("[data-author-kind='api-key']")).toBeVisible();
    await expect(departedHeader.locator("[data-author-kind='agent']")).toHaveCount(0);
  } finally {
    await stopBrowserFixture(fixture);
  }
});
