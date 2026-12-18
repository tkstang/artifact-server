import {useRef, useState} from "react";

/** Fork (October design): a project with nothing published says so once, in
 * the catalog, and shows how to publish the first artifact here. */
export function EmptyProjectState({projectId}: {readonly projectId: string}) {
  const command = `artifactserver publish report.html --project ${projectId}`;
  const [copied, setCopied] = useState(false);
  const code = useRef<HTMLElement>(null);
  const copy = (): void => {
    void navigator.clipboard.writeText(command).then(
      () => setCopied(true),
      () => {
        // Without clipboard access, select the command so it can be copied by hand.
        setCopied(false);
        const selection = window.getSelection();
        if (code.current === null || selection === null) return;
        selection.selectAllChildren(code.current);
      },
    );
  };
  return (
    <div className="as-catalog-empty as-catalog-empty--project" role="status">
      <strong>No artifacts yet</strong>
      <p>Publish a file or a finished folder from your terminal:</p>
      <div className="as-catalog-empty__command">
        <code ref={code}>{command}</code>
        <button
          aria-label={copied ? "Publish command copied" : "Copy publish command"}
          className="as-button as-button--secondary"
          onClick={copy}
          type="button"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <p>
        Or connect an agent in <a href="/review/settings/mcp">Settings → MCP</a> and ask it to publish here.
      </p>
    </div>
  );
}
