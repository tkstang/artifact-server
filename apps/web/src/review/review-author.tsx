import type {CommentWriter} from "@/api/client";

/**
 * Marks how a comment was written, from what the server recorded with the
 * write. A registered agent gets the Agent tag, and the record never changes,
 * so the tag stays after the agent disconnects or its registration is gone.
 * Any other service-principal key reads "Via API key". Keys issued to a member
 * act as that member and stay unmarked, as do the member's own comments.
 */
export function AuthorTag({author}: {readonly author: CommentWriter}) {
  if (author.principalKind !== "service") return null;
  if (author.registeredAgent) {
    return (
      <span className="as-pill" data-author-kind="agent">
        <span className="as-visually-hidden">, </span>Agent
      </span>
    );
  }
  return (
    <span className="as-author-via" data-author-kind="api-key">
      <span className="as-visually-hidden">, </span>Via API key
    </span>
  );
}
