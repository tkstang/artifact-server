import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {Popover} from "@base-ui/react/popover";
import {Cancel01Icon, Link01Icon} from "@hugeicons/core-free-icons";
import {HugeiconsIcon} from "@hugeicons/react";

import {
  api,
  type AgentDispatch,
  type AgentPresence,
  type CommentThread,
} from "@/api/client";
import {useCommentPoll} from "@/components/comments/comment-poll";
import {bundleOfThreads} from "@/components/dispatch/dispatch-bundle";
import {
  dispatchIsCancelable,
  DispatchReceipt,
} from "@/components/dispatch/dispatch-state";
import {useDispatchUndo} from "@/components/dispatch/dispatch-toast";
import {PresenceAvatar} from "@/components/dispatch/presence-avatar";
import {SendToAgentControl} from "@/components/dispatch/send-to-agent-dialog";
import {useAgentDestination} from "@/components/dispatch/use-agent-destination";
import {formatTimestamp} from "@/lib/presentation";
import {reviewAnchorSchema} from "@/review-frame/protocol";

import {CommentAvatar} from "./october/comment-avatar.tsx";
import {AuthorTag, isAgentAuthor} from "./review-author.tsx";
import {reviewHref} from "./review-routes.ts";
import {ReviewReply} from "./review-reply.tsx";
import {ReviewDraftComposer} from "./review-draft-composer.tsx";
import {SelectionComposer, selectionExcerpt, type SelectionEditor} from "./review-selection.tsx";
import {useCommentViewport} from "./use-comment-viewport.ts";
import type {ReviewCommentSession} from "./use-review-comments.ts";
import {threadIsWithAgent, useSentComments} from "./use-sent-comments.ts";

function agentPresenceSummary(agents: readonly AgentPresence[] | null): string {
  if (agents === null) return "Checking presence…";
  const connectedCount = agents.filter((agent) => agent.connected).length;
  const offlineCount = agents.length - connectedCount;
  if (offlineCount === 0) {
    return connectedCount === 0 ? "No agents connected" : `${connectedCount} connected`;
  }
  return `${connectedCount} connected · ${offlineCount} offline`;
}

type CommentView = "all" | "open" | "resolved" | "sent";

const commentViews = ["open", "all", "resolved", "sent"] as const satisfies readonly CommentView[];

function holderName(dispatch: AgentDispatch): string {
  return dispatch.agentDisplayName.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}

export interface ReviewCommentsInspectorHandle {
  readonly reload: () => Promise<void>;
  readonly compose: () => void;
}

/** The same discussion appears in the desktop inspector and the mobile sheet. */
export const ReviewCommentsInspector = forwardRef<ReviewCommentsInspectorHandle, {
  readonly requestedThread: React.RefObject<string | null>;
  readonly focusMode?: boolean;
  readonly canDeleteAny: boolean;
  readonly canDispatch: boolean;
  readonly editor: SelectionEditor;
  readonly canComment: boolean;
  readonly principalId: string;
  readonly session: ReviewCommentSession;
  /** False while a closed drawer keeps the panel mounted but out of sight. */
  readonly shown?: boolean;
  readonly versionId: string | null;
}>(function ReviewCommentsInspector({
  requestedThread,
  focusMode = false,
  canDeleteAny,
  canDispatch,
  canComment,
  editor,
  principalId,
  session,
  shown = true,
  versionId,
}, ref) {
  const unanchored = new Set(session.unanchoredIds);
  const numbering = useMemo(() => new Map(
    session.annotations.map(({threadId}, index) => [threadId, index + 1]),
  ), [session.annotations]);
  const [agents, setAgents] = useState<readonly AgentPresence[] | null>(null);
  const [agentError, setAgentError] = useState<Error | null>(null);
  const destination = useAgentDestination(agents ?? [], principalId, session.projectId, agents !== null);
  const presenceRequest = useRef(0);
  const [view, setView] = useState<CommentView>("open");
  const {
    error: sentError,
    load: loadSent,
    loaded: sentLoaded,
    loading: sentLoading,
    receipts,
    replies: sentReplies,
    threads: sentThreads,
  } = useSentComments(session, versionId, view === "sent", shown && view === "open");
  const selectedCard = useRef<HTMLElement>(null);
  const commentsRoot = useRef<HTMLDivElement>(null);
  useCommentViewport(commentsRoot);
  const filter = useRef<HTMLDivElement>(null);
  // Fork (October design): the filter is a row of segments; focus lands on
  // the pressed one. focusFilter waits a frame for a view change to render.
  const focusPressedFilter = useCallback(() => {
    filter.current?.querySelector<HTMLButtonElement>("[aria-pressed=\"true\"]")?.focus();
  }, []);
  const focusFilter = useCallback(() => {
    window.requestAnimationFrame(focusPressedFilter);
  }, [focusPressedFilter]);
  const [changing, setChanging] = useState<string | null>(null);
  const [resolved, setResolved] = useState<CommentThread | null>(null);

  const loadAgents = useCallback(async (): Promise<void> => {
    const request = ++presenceRequest.current;
    try {
      const listed = await api.agentPresence();
      if (presenceRequest.current !== request) return;
      setAgents(listed);
      setAgentError(null);
    } catch (caught) {
      if (presenceRequest.current !== request) return;
      setAgentError(caught instanceof Error ? caught : new Error("Agent presence failed."));
    }
  }, []);

  const reloadDispatchSurface = useCallback(async (): Promise<void> => {
    await Promise.all([session.reload(), loadSent(), loadAgents()]);
  }, [loadAgents, loadSent, session.reload]);
  useImperativeHandle(ref, () => ({
    compose: () => {
      const root = commentsRoot.current;
      const input = root?.querySelector("div[data-new-thread-composer] textarea");
      if (input instanceof HTMLTextAreaElement) input.focus();
      else root?.querySelector<HTMLButtonElement>(".as-comments__start")?.click();
    },
    reload: reloadDispatchSurface,
  }), [reloadDispatchSurface]);
  useEffect(() => {
    void loadAgents();
    return () => { presenceRequest.current += 1; };
  }, [loadAgents]);
  useCommentPoll(loadAgents, session.projectId !== "");

  const openThreads = session.threads.filter((thread) => thread.state === "open");
  const showSent = () => {
    setView("sent");
    setResolved(null);
    focusFilter();
  };
  const dispatchUndo = useDispatchUndo({
    busy: destination.busy,
    canCancel: canDispatch,
    canRetry: (ids) => {
      if (!canDispatch || session.loadError !== null || agentError !== null) return false;
      const open = new Set(openThreads.map(({id}) => id));
      return ids.every((id) => open.has(id));
    },
    onSent: () => setResolved(null),
    projectId: session.projectId,
    receipts,
    refresh: reloadDispatchSurface,
    showSent,
  });
  const returned = openThreads.filter(({id}) => {
    const state = receipts.get(id)?.state;
    return state === "canceled" || state === "failed";
  });
  const resolvedThreads = session.threads.filter((thread) => thread.state === "resolved");
  // Until held threads load, Open cannot tell sent comments from resolved ones.
  const sentKnown = sentLoaded && sentError === null;
  const holders = new Map<string, {readonly count: number; readonly dispatch: AgentDispatch}>();
  for (const thread of sentKnown ? sentThreads : []) {
    const receipt = receipts.get(thread.id);
    if (receipt === undefined || !threadIsWithAgent(thread, receipt)) continue;
    holders.set(receipt.agentId, {count: (holders.get(receipt.agentId)?.count ?? 0) + 1, dispatch: receipt});
  }
  // Tell same-name recipients apart by folder, or by a short id once an agent is gone.
  const holderLabel = (dispatch: AgentDispatch): string => {
    const shared = [...holders.values()].some((other) =>
      other.dispatch.agentId !== dispatch.agentId && holderName(other.dispatch) === holderName(dispatch)
    );
    if (!shared) return dispatch.agentDisplayName;
    const agent = agents?.find(({id}) => id === dispatch.agentId);
    return `${dispatch.agentDisplayName} · ${agent === undefined ? dispatch.agentId.slice(-8) : destination.directory(agent)}`;
  };
  const [firstHolder, ...otherHolders] = [...holders.values()]
    .map(({count, dispatch}) => ({count, label: holderLabel(dispatch)}))
    .toSorted((left, right) => right.count - left.count || left.label.localeCompare(right.label));
  const withAgentSummary = firstHolder === undefined ? null
    : `No open comments. ${firstHolder.count === 1 ? "1 comment is" : `${firstHolder.count} comments are`} with ${
      firstHolder.label}${otherHolders.map(({count, label}) => `, ${count} with ${label}`).join("")}.`;
  const {earlier} = session;
  const sentResolved = sentKnown && sentThreads.every(({state}) => state === "resolved");
  const allResolved = sentResolved && resolvedThreads.length + sentThreads.length > 0;
  const openEmpty = earlier.empty && earlier.versions.size > 0 && sentResolved
    ? "No open comments on this or earlier versions."
    : allResolved && earlier.empty
      ? "All comments on this version are resolved."
      : "No open comments on this version.";
  const visibleThreads = view === "sent"
    ? sentThreads
    : view === "all"
      ? [...openThreads, ...resolvedThreads]
      : view === "open"
        ? openThreads
        : resolvedThreads;
  const visibleReplies = view === "sent" ? sentReplies : session.repliesByThread;
  const loadingVisible = view === "sent" ? sentLoading : session.loading;
  const visibleError = view === "sent" ? sentError : session.loadError;
  const now = Date.now();
  const hasDestination = destination.connected.length > 0;
  const canSend = canDispatch && !dispatchUndo.pending && agentError === null && session.loadError === null;

  const cancelLink = () => { requestedThread.current = null; };
  useEffect(() => {
    const id = requestedThread.current;
    if (!id || !shown || session.selectedThreadId === id) return;
    const thread = session.threads.find((item) => item.id === id && item.versionId === versionId);
    const sent = sentThreads.some((item) => item.id === id && item.versionId === versionId);
    if (!thread && !sent) return;
    setView(sent ? "sent" : thread?.state === "resolved" ? "resolved" : "open");
    session.selectThread(id);
  }, [requestedThread, sentThreads, session, shown, versionId]);

  useEffect(() => {
    if (session.selectedThreadId === null) return undefined;
    if (requestedThread.current !== session.selectedThreadId) {
      setView((previous) => previous === "all" ? previous : "open");
    }
    const frame = window.requestAnimationFrame(() => {
      if (requestedThread.current === session.selectedThreadId) {
        cancelLink();
        selectedCard.current?.focus();
      }
      selectedCard.current?.scrollIntoView({block: "nearest"});
    });
    return () => window.cancelAnimationFrame(frame);
  }, [requestedThread, session.selectedThreadId, session.selectionRequest]);

  const undoAvailable = resolved !== null && canComment && view !== "sent" &&
    session.threads.some((item) => item.id === resolved.id && item.state === "resolved" &&
      item.updatedAt === resolved.updatedAt);

  const changeState = async (thread: CommentThread, undo = false): Promise<void> => {
    if (changing !== null) return;
    const origin = document.activeElement;
    const index = visibleThreads.findIndex(({id}) => id === thread.id);
    const neighbor = visibleThreads[index + 1] ?? visibleThreads[index - 1];
    setChanging(thread.id);
    const updated = await session.changeState(thread);
    setChanging(null);
    if (updated === null) return;
    setResolved(updated.state === "resolved" ? updated : null);
    if (undo) {
      cancelLink();
      session.selectThread(updated.id);
    }
    // Preserve focus if the user moved elsewhere while saving.
    window.requestAnimationFrame(() => {
      if (document.activeElement !== document.body && document.activeElement !== origin) return;
      const cards = Array.from(commentsRoot.current?.querySelectorAll("article") ?? []);
      const card = cards.find((item) => item.dataset["thread"] === updated.id)
        ?? cards.find((item) => item.dataset["thread"] === neighbor?.id);
      // In this frame, so a Tab after the guard above is not overridden.
      if (card === undefined) focusPressedFilter();
      else card.focus();
    });
  };

  return (
    <div className="as-comments" onInputCapture={cancelLink} ref={commentsRoot}>
      {dispatchUndo.element}
      {agents === null || agents.length === 0 ? null : (
        <div className="as-comments__agents">
          <span>{agentPresenceSummary(agents)}</span>
          <div aria-label="Agent presence" role="group">
            {agents.map((agent) => (
              <PresenceAvatar agent={agent} directory={destination.directory(agent)} key={agent.id} now={now} />
            ))}
          </div>
        </div>
      )}
      {canDispatch && !hasDestination && destination.disconnectedName !== null ? (
        <p className="as-comments__read-only" role="status">{destination.disconnectedName} disconnected — pick another</p>
      ) : null}
      {agentError === null ? null : (
        <p className="as-comments__error" role="alert">
          {agentError.message} <button onClick={() => void loadAgents()} type="button">Retry connection</button>
        </p>
      )}
      {canSend && hasDestination && (view === "open" || view === "all") ? (
        <div className="as-comments__send-all">
          <SendToAgentControl
            destination={destination}
            buttonSize="xs"
            buttonVariant="default"
            feedback={dispatchUndo.feedback}
            label={`Send all open (${openThreads.length})…`}
            onRefresh={reloadDispatchSurface}
            oneAgentLabel={(name) => `Send all open (${openThreads.length}) to ${name}`}
            openCount={openThreads.length}
            projectId={session.projectId}
            resolveBundle={() => Promise.resolve(bundleOfThreads(openThreads))}
          />
        </div>
      ) : null}
      <div className="as-comments__tools">
        <div aria-label="Comment filter" className="as-comment-segments" ref={filter} role="group">
          {commentViews.map((value) => {
            const count = value === "open" ? openThreads.length
              : value === "all" ? session.threads.length
                : value === "resolved" ? resolvedThreads.length
                  : sentThreads.length;
            const label = value === "open" ? "Open" : value === "all" ? "All unsent"
              : value === "resolved" ? "Resolved" : "Sent";
            return (
              <button
                aria-pressed={view === value}
                className="as-comment-segment"
                key={value}
                onClick={() => {
                  cancelLink();
                  // Pressing the current view changes nothing and keeps Undo.
                  if (value === view) return;
                  setResolved(null);
                  setView(value);
                }}
                type="button"
              >
                {label} ({count})
              </button>
            );
          })}
        </div>
        {agents === null && agentError === null ? (
          <span className="as-comments__checking" role="status">Checking agents…</span>
        ) : null}
        {!canDispatch || agents === null || hasDestination || agentError !== null ? null : (
          <Popover.Root>
            <Popover.Trigger className="as-comments__connect">
              <HugeiconsIcon aria-hidden="true" icon={Link01Icon} size={16} strokeWidth={1.6} />
              Connect agent
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Positioner align="end" className="as-focus-options" sideOffset={6}>
                <Popover.Popup aria-label="Connect agent" className="as-agent-setup">
                  <Popover.Title>Connect an agent</Popover.Title>
                  <p>Set up an MCP client to receive comments on this version.</p>
                  <a href="/review/settings/mcp">Open connection settings</a>
                  {agents.length === 0 ? (
                    <SendToAgentControl
                      destination={destination}
                      feedback={dispatchUndo.feedback}
                      label={`Send all open (${openThreads.length})…`}
                      onRefresh={reloadDispatchSurface}
                      openCount={openThreads.length}
                      projectId={session.projectId}
                      resolveBundle={() => Promise.resolve(bundleOfThreads(openThreads))}
                    />
                  ) : null}
                </Popover.Popup>
              </Popover.Positioner>
            </Popover.Portal>
          </Popover.Root>
        )}
      </div>
      {canComment && editor.active !== null ? (
        <SelectionComposer
          draft={editor.active}
          editor={editor}
          key={editor.active.context.threadId}
          session={session}
        />
      ) : canComment && versionId !== null && session.artifactId !== null ? (
        <ReviewDraftComposer
          context={{artifactId: session.artifactId, principalId, threadId: null, versionId}}
          key={`${session.artifactId}-${versionId}`}
          submit={(body, key) => session.submit(body, null, null, key)}
        />
      ) : null}
      {canComment ? null : (
        <p className="as-comments__read-only">
          Comments are read-only for this account or archived project.
        </p>
      )}
      {undoAvailable ? (
        <div className="as-resolution">
          <span role="status">Comment resolved</span>
          <button
            className="as-button"
            disabled={changing !== null}
            onClick={() => void changeState(resolved, true)}
            type="button"
          >
            {changing === resolved.id ? "Reopening…" : "Undo"}
          </button>
          <button
            aria-label="Dismiss resolution"
            className="as-icon-button"
            onClick={() => {
              setResolved(null);
              focusFilter();
            }}
            type="button"
          >
            <HugeiconsIcon aria-hidden="true" icon={Cancel01Icon} size={14} strokeWidth={1.8} />
          </button>
        </div>
      ) : null}
      {session.error === null ? null : (
        <p className="as-comments__error" role="alert">
          {session.error.message} <button onClick={() => void session.reload()} type="button">Refresh comments</button>
        </p>
      )}
      {visibleError === null ? null : (
        <p className="as-comments__error" role="alert">
          {visibleThreads.length === 0 ? "Couldn’t load comments." : "Showing previously loaded comments."}
          {" "}{visibleError.message}{" "}
          <button
            disabled={loadingVisible}
            onClick={() => void (view === "sent" ? loadSent() : session.reload())}
            type="button"
          >
            {loadingVisible ? "Retrying…" : view === "sent" ? "Retry sent" : "Retry comments"}
          </button>
        </p>
      )}
      <div className="as-comments__conversation">
        {earlier.error === null ? null : (
          <p className="as-comments__error" role="alert">
            {earlier.count === null ? "Couldn’t load earlier comments." : "Showing previously loaded earlier comments."}
            {" "}{earlier.error.message}{" "}
            <button disabled={earlier.loading} onClick={() => void earlier.load()} type="button">
              {earlier.loading ? "Retrying…" : "Retry earlier comments"}
            </button>
          </p>
        )}
        {earlier.count === null && !earlier.more ? null : (
          <EarlierComments earlier={earlier} expanded={visibleThreads.length === 0} focusMode={focusMode} />
        )}
        {editor.notice === null ? null : <p className="as-inspector-empty" role="status">{editor.notice}</p>}
        {view === "sent" && sentThreads.length > 0 ? (
          <p className="as-comments__read-only">Sent comments stay out of Open while held for delivery.</p>
        ) : null}
        {view === "sent" && returned.length > 0 ? (
          <div className="as-comments__read-only">
            {returned.length === 1 ? "1 comment returned to Open." : `${returned.length} comments returned to Open.`}
            <button
              className="as-button"
              onClick={() => {
                setView("open");
                focusFilter();
              }}
              type="button"
            >
              View open
            </button>
          </div>
        ) : null}
        {visibleError === null && loadingVisible && visibleThreads.length === 0 ? (
          <p className="as-inspector-empty">Loading comments…</p>
        ) : null}
        {visibleError === null && !loadingVisible && visibleThreads.length === 0 && (view !== "sent" || returned.length === 0) ? (
          <p className="as-inspector-empty">
            {view === "all"
              ? "No comments on this version yet."
              : view === "sent"
                ? "No sent comments on this version."
                : view === "open" ? withAgentSummary ?? openEmpty : "No resolved comments on this version."}
            {view === "open" && withAgentSummary !== null ? (
              <>
                {" "}
                <button className="as-button" onClick={showSent} type="button">View sent</button>
              </>
            ) : null}
          </p>
        ) : null}
        <ol className="as-comment-list">
          {visibleThreads.map((thread) => {
            const receipt = receipts.get(thread.id);
            const sentDispatch = view === "sent" ? receipt : undefined;
            const recipient = receipt && agents?.find(({id}) => id === receipt.agentId);
            const showReceipt = receipt && (view === "sent" || receipt.state === "failed" || receipt.state === "canceled");
            const replies = visibleReplies.get(thread.id) ?? [];
            const parsed = reviewAnchorSchema.safeParse(thread.anchor);
            const target = parsed.success && thread.path !== null ? parsed.data : null;
            const lost = view !== "sent" && thread.state === "open" && target !== null
              && session.activePath === thread.path && unanchored.has(thread.id);
            const number = numbering.get(thread.id);
            // Fork (October design): an open thread whose latest reply an
            // agent wrote asks for a check, in every view. It reads the
            // recorded reply author, so it outlives the agent's connection.
            const lastReply = replies.at(-1);
            const agentReply = thread.state === "open" && lastReply !== undefined && isAgentAuthor(lastReply.author)
              ? lastReply
              : undefined;
            // Matches the card's Resolve action below.
            const canResolve = view !== "sent" && canComment;
            const updated = new Date(thread.updatedAt);
            return (
              <li key={thread.id}>
                <article
                  aria-current={session.selectedThreadId === thread.id ? "true" : undefined}
                  className="as-comment-card"
                  data-thread={thread.id}
                  tabIndex={-1}
                  data-selected={session.selectedThreadId === thread.id}
                  ref={session.selectedThreadId === thread.id ? selectedCard : null}
                >
                  <header>
                    <CommentAvatar displayName={thread.author.displayName} />
                    <strong title={thread.author.displayName}>{thread.author.displayName}</strong>
                    <AuthorTag author={thread.author} />
                    <time dateTime={thread.updatedAt} title={formatTimestamp(thread.updatedAt)}>
                      {updated.toLocaleTimeString(undefined, {hour: "numeric", minute: "2-digit"})}
                    </time>
                    <span className={thread.state === "open" ? "as-visually-hidden" : undefined} data-state={thread.state}>{thread.state}</span>
                  </header>
                  <div className="as-comment-card__body">
                    {target === null ? null : (
                      <button
                        className="as-comment-quote"
                        disabled={view === "sent" || thread.state !== "open" || lost}
                        onClick={() => {
                          if (thread.path !== null && thread.path !== session.activePath) session.openPath(thread.path);
                          cancelLink();
                          session.selectThread(thread.id);
                        }}
                        type="button"
                      >
                        {number === undefined ? null : <span className="as-comment-pin">{number}</span>}
                        <span>{selectionExcerpt(target.originalText, target.htmlAnchor)}</span>
                        {target.htmlAdditionalTargets?.length
                          ? <small>+{target.htmlAdditionalTargets.length}</small> : null}
                      </button>
                    )}
                    <p>{thread.body}</p>
                    {agentReply === undefined ? null : (
                      <p className="as-comment-card__state">
                        {agentReply.author.displayName} replied{canResolve ? " — check it and resolve" : ""}
                      </p>
                    )}
                    <footer>
                      <div className="as-comment-card__meta">
                        <span className="as-visually-hidden">
                          Updated <time dateTime={thread.updatedAt}>
                            {formatTimestamp(thread.updatedAt)}
                          </time>
                        </span>
                        <span className={target !== null && !lost && session.activePath === thread.path ? "as-visually-hidden" : undefined}>
                          {thread.path === null ? "Whole version" : (
                            <>Page <code>{thread.path}</code></>
                          )}
                        </span>
                      </div>
                      {lost ? (
                        <small>Location unavailable in this version. The saved selection could not be found.</small>
                      ) : null}

                    </footer>
                  </div>
                  {showReceipt ? (
                    <DispatchReceipt
                      agent={recipient}
                      directory={recipient && destination.ambiguous(recipient) ? destination.directory(recipient) : null}
                      dispatch={receipt}
                      hasReplies={replies.length > 0}
                    />
                  ) : null}
                  {replies.length === 0 ? null : (
                    <section
                      aria-label={`${replies.length} ${replies.length === 1 ? "reply" : "replies"}`}
                      className="as-comment-card__conversation"
                    >
                      <p className="as-comment-card__conversation-label">
                        {replies.length} {replies.length === 1 ? "reply" : "replies"}
                      </p>
                      <ol className="as-comment-replies">
                        {replies.map((reply) => (
                          <ReviewReply
                            canDeleteAny={canDeleteAny}
                            canMutate={canComment}
                            key={reply.id}
                            onDelete={async (item) => {
                              const removed = await session.deleteReply(item);
                              if (removed && view === "sent") await loadSent();
                              return removed;
                            }}
                            onUpdate={async (item, body) => {
                              const updatedReply = await session.updateReply(item, body);
                              if (updatedReply && view === "sent") await loadSent();
                              return updatedReply;
                            }}
                            principalId={principalId}
                            reply={reply}
                          />
                        ))}
                      </ol>
                    </section>
                  )}
                  <div className="as-comment-card__actions">
                    {view !== "sent" && canComment && thread.state === "open"
                        && session.artifactId !== null ? (
                      <ReviewDraftComposer
                        context={{artifactId: session.artifactId, principalId, threadId: thread.id, versionId: null}}
                        submit={(body, key) => session.createReply(thread, body, key)}
                      />
                    ) : null}
                    {view === "sent" ? (
                      canDispatch && sentDispatch !== undefined && dispatchIsCancelable(sentDispatch.state) ? (
                        <button
                          className="as-button"
                          disabled={dispatchUndo.pending || destination.busy}
                          onClick={() => void dispatchUndo.cancel([sentDispatch])}
                          type="button"
                        >
                          {sentDispatch.threadIds.length > 1
                            ? `Cancel send (${sentDispatch.threadIds.length} comments)`
                            : "Cancel send"}
                        </button>
                      ) : null
                    ) : (
                      <>
                        {canSend && hasDestination && thread.state === "open" ? (
                          <SendToAgentControl
                            destination={destination}
                            buttonSize="xs"
                            buttonVariant="outline"
                            feedback={dispatchUndo.feedback}
                            label="Send…"
                            onRefresh={reloadDispatchSurface}
                            oneAgentLabel={(name) => `Send to ${name}`}
                            openCount={1}
                            projectId={session.projectId}
                            reasonDisplay="hidden"
                            resolveBundle={() => Promise.resolve(bundleOfThreads([thread]))}
                          />
                        ) : null}
                        {thread.path === null || (target !== null && !lost && thread.state === "open") ? null : (
                          <button
                            className="as-button"
                            onClick={() => {
                              if (thread.path !== null) session.openPath(thread.path);
                            }}
                            type="button"
                          >
                            Open file
                          </button>
                        )}
                        {canComment ? (
                          <button
                            className="as-button"
                            disabled={changing !== null}
                            onClick={() => void changeState(thread)}
                            type="button"
                          >
                            {changing === thread.id
                              ? thread.state === "open" ? "Resolving…" : "Reopening…"
                              : thread.state === "open" ? "Resolve" : "Reopen"}
                          </button>
                        ) : null}
                      </>
                    )}
                  </div>
                </article>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
});

function EarlierComments({earlier, expanded, focusMode}: {
  readonly earlier: ReviewCommentSession["earlier"];
  readonly expanded: boolean;
  readonly focusMode: boolean;
}) {
  const title = earlier.count === null ? "More comments to check for earlier versions"
    : earlier.error ? `${earlier.count} previously loaded on earlier versions`
    : `${earlier.count} open on earlier versions`;
  return (
    <section aria-label={title} className="as-earlier-comments">
      <details open={expanded}>
        <summary>{title}</summary>
        {earlier.threads.map((thread) => {
          const anchor = reviewAnchorSchema.safeParse(thread.anchor);
          const quote = anchor.success ? selectionExcerpt(anchor.data.originalText, anchor.data.htmlAnchor) : null;
          return (
            <a
              href={reviewHref({
                artifactId: thread.artifactId, mode: "annotate", path: thread.path,
                projectId: thread.projectId, threadId: thread.id, versionId: thread.versionId,
                view: focusMode ? "focus" : null,
              })}
              key={thread.id}
            >
              <span>
                <b>v{earlier.versions.get(thread.versionId)}</b>
                <strong title={thread.author.displayName}>{thread.author.displayName}</strong>
                <AuthorTag author={thread.author} />
                <time dateTime={thread.createdAt}>{formatTimestamp(thread.createdAt)}</time>
              </span>
              <small>{quote || thread.path || "Whole version"}</small>
              <span>{thread.body.length > 180 ? `${thread.body.slice(0, 180)}…` : thread.body}</span>
            </a>
          );
        })}
        {earlier.more ? (
          <button className="as-button" disabled={earlier.loading} onClick={() => void earlier.load(true)} type="button">
            Load more comments
          </button>
        ) : null}
      </details>
    </section>
  );
}
