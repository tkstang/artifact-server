import type {CommentAuthor} from "@/api/client";

/**
 * Marks a comment written by a service principal, the only principal kind an
 * agent connection can hold. The kind is captured with the write, so the tag
 * stays true after the agent disconnects. Keys issued to a member act as that
 * member and stay untagged.
 */
export function AgentAuthorTag({author}: {readonly author: CommentAuthor}) {
  if (author.principalKind !== "service") return null;
  return (
    <span className="as-pill" data-author-kind="agent">
      <span className="as-visually-hidden">, </span>Agent
    </span>
  );
}
