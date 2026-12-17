import {expect} from "@playwright/test";
import {z} from "zod";

import {apiHeaders} from "../support/runtime-harness.js";
import type {BrowserFixture} from "./browser-fixture.js";

/**
 * The comment shapes these browser tests read, mirroring the response shaping
 * in `src/http/create-http-app.ts` rather than the specification example.
 */
const authorSchema = z.object({
  displayName: z.string(),
  principalId: z.string(),
  principalKind: z.string(),
});

const threadSchema = z.object({
  anchor: z.unknown(),
  artifactId: z.string(),
  author: authorSchema,
  body: z.string(),
  id: z.string(),
  path: z.string().nullable(),
  replyCount: z.number(),
  state: z.enum(["open", "resolved"]),
  versionId: z.string(),
});

const threadPageSchema = z.object({
  items: z.array(threadSchema),
  nextCursor: z.string().nullable(),
});

const createdThreadSchema = z.object({
  replayed: z.boolean(),
  thread: threadSchema,
});

const replySchema = z.object({
  author: authorSchema,
  body: z.string(),
  id: z.string(),
  threadId: z.string(),
});

const createdReplySchema = z.object({
  replayed: z.boolean(),
  reply: replySchema,
});

export type CommentThread = z.infer<typeof threadSchema>;

/** The installation's service token, or another API key when one is given. */
function commentHeaders(fixture: BrowserFixture, idempotencyKey: string, token: string | undefined): Headers {
  const headers = apiHeaders(fixture.installation, idempotencyKey);
  if (token !== undefined) headers.set("Authorization", `Bearer ${token}`);
  return headers;
}

/** Seed one reply through the same HTTP contract used by agents and Review. */
export async function createReplyOverApi(
  fixture: BrowserFixture,
  input: {
    readonly artifactId: string;
    readonly body: string;
    readonly idempotencyKey: string;
    readonly projectId?: string;
    readonly threadId: string;
    /** An API key to write with instead of the installation's service token. */
    readonly token?: string;
  },
): Promise<z.infer<typeof replySchema>> {
  const projectId = input.projectId ?? "prj_default";
  const response = await fetch(
    `${fixture.server.baseUrl}/api/v1/artifacts/${input.artifactId}/comments/${input.threadId}/replies?projectId=${projectId}`,
    {
      body: JSON.stringify({body: input.body}),
      headers: commentHeaders(fixture, input.idempotencyKey, input.token),
      method: "POST",
    },
  );
  expect(response.status).toBe(201);
  return createdReplySchema.parse(await response.json()).reply;
}

/**
 * Seed one thread the way an agent does: over the API, with a service token,
 * before anybody opens the browser.
 */
export async function createThreadOverApi(
  fixture: BrowserFixture,
  input: {
    readonly anchor?: unknown;
    readonly artifactId: string;
    readonly body: string;
    readonly idempotencyKey: string;
    readonly path?: string;
    readonly projectId?: string;
    /** An API key to write with instead of the installation's service token. */
    readonly token?: string;
    readonly versionId: string;
  },
): Promise<CommentThread> {
  const projectId = input.projectId ?? "prj_default";
  const draft = input.path === undefined
    ? {anchor: input.anchor ?? {kind: "page"}, body: input.body}
    : {anchor: input.anchor ?? {kind: "page"}, body: input.body, path: input.path};
  const response = await fetch(
    `${fixture.server.baseUrl}/api/v1/artifacts/${input.artifactId}/versions/${input.versionId}/comments?projectId=${projectId}`,
    {
      body: JSON.stringify(draft),
      headers: commentHeaders(fixture, input.idempotencyKey, input.token),
      method: "POST",
    },
  );
  expect(response.status).toBe(201);
  return createdThreadSchema.parse(await response.json()).thread;
}

/** Read the stored threads for one artifact straight from the API. */
export async function listThreadsOverApi(
  fixture: BrowserFixture,
  artifactId: string,
  projectId = "prj_default",
): Promise<readonly CommentThread[]> {
  const response = await fetch(
    `${fixture.server.baseUrl}/api/v1/artifacts/${artifactId}/comments?projectId=${projectId}`,
    {headers: {Authorization: `Bearer ${fixture.installation.apiToken}`}},
  );
  expect(response.status).toBe(200);
  return threadPageSchema.parse(await response.json()).items;
}
