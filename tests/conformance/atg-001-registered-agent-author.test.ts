import {afterEach, beforeEach, describe, expect, test} from "vitest";
import {z} from "zod";

import {
  agentListSchema,
  ApiClient,
  issueApiKey,
  MutableClock,
  signInAdministrator,
} from "../support/agent-dispatch.js";
import {publishNew, type PublishResponse} from "../support/publishing.js";
import {
  createTestInstallation,
  removeTestInstallation,
  type RunningTestServer,
  startTestServer,
  type TestInstallation,
} from "../support/runtime-harness.js";

// Fork-local requirement ATG-001: a comment records, when it is written,
// whether its writer was a registered agent, and that record never changes.

const retentionMilliseconds = 7 * 24 * 60 * 60 * 1_000;
const agentCapabilities = ["agent:connect", "artifact:read", "comment:write"] as const;
const writerCapabilities = ["artifact:read", "comment:write"] as const;

const writerSchema = z.object({
  displayName: z.string(),
  principalId: z.string(),
  principalKind: z.enum(["human", "service"]),
  registeredAgent: z.boolean(),
}).loose();
const threadSchema = z.object({author: writerSchema, id: z.string()}).loose();
const replySchema = z.object({author: writerSchema, id: z.string()}).loose();
const threadCreationSchema = z.object({replayed: z.boolean(), thread: threadSchema}).loose();
const replyCreationSchema = z.object({replayed: z.boolean(), reply: replySchema}).loose();
const threadDetailsSchema = z.object({
  replies: z.array(replySchema),
  thread: threadSchema,
}).loose();

type Cookies = Awaited<ReturnType<typeof signInAdministrator>>;

async function register(client: ApiClient, name: string): Promise<string> {
  const agent = await client.registerAgent({
    connectionKey: `${name}-connection`,
    displayName: name,
    workingDirectory: `/work/${name}`,
  });
  return agent.id;
}

/** The bridge's courtesy teardown, which deletes the registration row. */
async function disconnect(client: ApiClient, agentId: string): Promise<void> {
  const response = await client.fetch(`/api/v1/agents/${agentId}/disconnect`, {
    method: "POST",
  });
  expect(response.status).toBe(204);
}

describe("registered-agent comment authorship", () => {
  let clock: MutableClock;
  let installation: TestInstallation;
  let server: RunningTestServer;
  let published: PublishResponse;
  let administrator: Cookies;

  beforeEach(async () => {
    clock = new MutableClock();
    installation = await createTestInstallation();
    server = await startTestServer(installation, {clock});
    published = (await publishNew(server, installation, {
      accessSetting: "account_required",
      content: "<!doctype html><title>Survey</title>",
      idempotencyKey: "atg-001-tide-visit",
      name: "Survey",
    })).body;
    administrator = await signInAdministrator(server, installation);
  });

  afterEach(async () => {
    await server.stop();
    await removeTestInstallation(installation);
  });

  async function serviceClient(
    name: string,
    capabilities: readonly string[],
  ): Promise<ApiClient> {
    return new ApiClient(
      server,
      await issueApiKey(server, administrator, capabilities, name),
    );
  }

  async function openThread(client: ApiClient, body: string, idempotencyKey: string) {
    const response = await client.fetch(
      `/api/v1/artifacts/${published.artifact.id}/versions/${published.version.id}` +
        `/comments?projectId=${published.artifact.projectId}`,
      {body: JSON.stringify({body}), idempotencyKey, method: "POST"},
    );
    expect([200, 201]).toContain(response.status);
    return threadCreationSchema.parse(await response.json());
  }

  async function reply(client: ApiClient, threadId: string, body: string, idempotencyKey: string) {
    const response = await client.fetch(
      `/api/v1/artifacts/${published.artifact.id}/comments/${threadId}` +
        `/replies?projectId=${published.artifact.projectId}`,
      {body: JSON.stringify({body}), idempotencyKey, method: "POST"},
    );
    expect([200, 201]).toContain(response.status);
    return replyCreationSchema.parse(await response.json()).reply;
  }

  async function personReply(threadId: string, body: string, idempotencyKey: string) {
    const response = await fetch(
      `${server.baseUrl}/api/v1/artifacts/${published.artifact.id}/comments/${threadId}` +
        `/replies?projectId=${published.artifact.projectId}`,
      {
        body: JSON.stringify({body}),
        headers: new Headers({
          "Content-Type": "application/json",
          Cookie: administrator.header,
          "Idempotency-Key": idempotencyKey,
          Origin: server.baseUrl,
          "Sec-Fetch-Mode": "cors",
          "Sec-Fetch-Site": "same-origin",
          "X-CSRF-Token": administrator.csrf,
        }),
        method: "POST",
      },
    );
    expect(response.status).toBe(201);
    return replyCreationSchema.parse(await response.json()).reply;
  }

  async function readThread(threadId: string) {
    const response = await fetch(
      `${server.baseUrl}/api/v1/artifacts/${published.artifact.id}/comments/${threadId}` +
        `?projectId=${published.artifact.projectId}`,
      {headers: {Authorization: `Bearer ${installation.apiToken}`}},
    );
    expect(response.status).toBe(200);
    return threadDetailsSchema.parse(await response.json());
  }

  test("ATG-001-B: a registered agent's thread and reply keep registeredAgent after it disconnects and its registration is gone, while other keys and people never get it", async () => {
    expect.hasAssertions();
    const pi = await serviceClient("Pi", agentCapabilities);
    const piAgentId = await register(pi, "pi");
    const opened = await openThread(pi, "Tide gauge reads high.", "atg-001-pi-tide-note");
    expect(opened.thread.author).toMatchObject({principalKind: "service", registeredAgent: true});
    const piReply = await reply(pi, opened.thread.id, "Recalibrated.", "atg-001-pi-tide-answer");
    expect(piReply.author).toMatchObject({principalKind: "service", registeredAgent: true});

    // A service key that never registered an agent writes as a plain API key.
    const maya = await serviceClient("Maya Chen", writerCapabilities);
    const mayaReply = await reply(maya, opened.thread.id, "Looks right to me.", "atg-001-maya-answer");
    expect(mayaReply.author).toMatchObject({principalKind: "service", registeredAgent: false});
    // A person is never a registered agent.
    const person = await personReply(opened.thread.id, "Thanks both.", "atg-001-person-answer");
    expect(person.author).toMatchObject({principalKind: "human", registeredAgent: false});

    // The agent disconnects: its registration row is deleted outright.
    await disconnect(pi, piAgentId);
    const remaining = agentListSchema.parse(await (await pi.listAgents()).json());
    expect(remaining.items).toEqual([]);
    const details = await readThread(opened.thread.id);
    expect(details.thread.author.registeredAgent).toBe(true);
    expect(Object.fromEntries(details.replies.map(({author}) => [
      author.displayName,
      author.registeredAgent,
    ]))).toEqual({"Local administrator": false, "Maya Chen": false, Pi: true});
    // A retry of the original write replays the stored record unchanged.
    const replayed = await openThread(pi, "Tide gauge reads high.", "atg-001-pi-tide-note");
    expect(replayed.replayed).toBe(true);
    expect(replayed.thread.author.registeredAgent).toBe(true);
  });

  test("ATG-001-F: a key whose agent disconnected or aged out before the write, or that registered after it, is not recorded as an agent", async () => {
    expect.hasAssertions();
    // Keys come first: the administrator session does not outlive the clock jump.
    const departed = await serviceClient("Departed agent", agentCapabilities);
    const silent = await serviceClient("Silent agent", agentCapabilities);
    const early = await serviceClient("Early writer", agentCapabilities);
    const bystander = await serviceClient("Bystander", writerCapabilities);

    // Registered, then disconnected before writing: no row exists at the write.
    await disconnect(departed, await register(departed, "departed"));
    const late = await openThread(departed, "Written after disconnecting.", "atg-001-after-leave");
    expect(late.thread.author).toMatchObject({principalKind: "service", registeredAgent: false});

    // Registered once, then silent past the retention window: the row is dead.
    await register(silent, "silent");
    clock.advance(retentionMilliseconds + 1_000);
    const stale = await openThread(silent, "Written after going silent.", "atg-001-after-quiet");
    expect(stale.thread.author.registeredAgent).toBe(false);

    // Registering later never rewrites what an earlier write recorded.
    const before = await openThread(early, "Written before registering.", "atg-001-before-join");
    await register(early, "early");
    const after = await openThread(early, "Written after registering.", "atg-001-after-join");
    expect(after.thread.author.registeredAgent).toBe(true);
    expect((await readThread(before.thread.id)).thread.author.registeredAgent).toBe(false);

    // Another principal's live agent does not make this key an agent.
    const unrelated = await openThread(bystander, "Written beside a live agent.", "atg-001-bystander");
    expect(unrelated.thread.author.registeredAgent).toBe(false);
  });
});
