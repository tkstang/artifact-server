import type {CommentAuthor} from "@/api/client";

/**
 * Whether an agent wrote a comment or reply. The Agent tag and the fork's
 * reply cue share this one rule, so a change to it changes both.
 */
export function isAgentAuthor(author: CommentAuthor): boolean {
  return author.principalKind === "service";
}

/**
 * Marks a comment written by a service principal, the only principal kind an
 * agent connection can hold. The kind is captured with the write, so the tag
 * stays true after the agent disconnects. Keys issued to a member act as that
 * member and stay untagged.
 */
export function AgentAuthorTag({author}: {readonly author: CommentAuthor}) {
  if (!isAgentAuthor(author)) return null;
  return (
    <span className="as-pill" data-author-kind="agent">
      <span className="as-visually-hidden">, </span>Agent
    </span>
  );
}
