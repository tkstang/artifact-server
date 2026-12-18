import {CopyField} from "../copy-field.tsx";

/** Fork (October design): a project with nothing published says so once, in
 * the catalog, and shows how to publish the first artifact here. */
export function EmptyProjectState({projectId}: {readonly projectId: string}) {
  return (
    <div className="as-catalog-empty as-catalog-empty--project">
      {/* Only the message is a live region; the copy field announces its own result. */}
      <div className="as-catalog-empty__message" role="status">
        <strong>No artifacts yet</strong>
        <p>Publish a file or a finished folder from your terminal:</p>
      </div>
      <CopyField
        format="code"
        label="publish command"
        value={`artifactserver publish report.html --project ${projectId}`}
      />
      <p>
        Or connect an agent in <a href="/review/settings/mcp">Settings → MCP</a> and ask it to publish here.
      </p>
    </div>
  );
}
