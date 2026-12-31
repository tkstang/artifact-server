# Review mode

HTML artifacts have two Review modes. **Annotate** captures clicks for comments. **Interact** lets clicks reach the artifact so people can use a prototype. The existing mode toggle and Escape shortcut remain available.

Every artifact has a default `reviewMode`: `annotate` or `interact`. Existing artifacts and new artifacts without an explicit choice default to `annotate`. The default belongs to the artifact and remains through publication and restore of immutable versions.

## Review a file

Open a Review link to work on the version and file the sender selected. In full screen, the bar names the artifact and the version you are viewing, such as `v2 · Past` when a newer version exists. On a phone, the **Comments** sheet shows the name and version in its header while it is open. Open **Comments** to see the discussion. On a phone, **More** also gives you access to files and downloads. Use **Exit full screen** to return to the workspace.

A project with nothing published shows **No artifacts yet** in the catalog, with a publish command for that project, a **Copy** button and a link to **Settings → MCP** for connecting an agent. If the clipboard is unavailable, **Copy** selects the command so you can copy it yourself. On a wide screen the docked inspector closes while the project is empty. If that closed it, it reopens when **Refresh** finds the first artifact or when you switch to a project with artifacts; if you closed it yourself, it stays closed. While the catalog shows these steps, the canvas says **Nothing is published here yet**. With the catalog collapsed, its button **Open the catalog to publish the first one** opens the catalog. Where the catalog docks beside the canvas (any width above a phone) it also moves focus to **Copy**; on a phone the catalog drawer takes focus as usual.

- In **Annotate**, select text or a page element. Check the excerpt, add another target if needed and select **Post comment**. A numbered marker opens its thread. Use **Add a comment** (the "Comment on the whole document…" field near the top of **Comments**) for a note about the version as a whole.
- In **Comments**, choose **Open**, **All unsent**, **Resolved** or **Sent** to filter threads; each shows its count. Pressing the selected filter again changes nothing.
- **Comments** counts open threads on this version. A separate **3 earlier** badge means three threads are still open on versions published before this one. Expand **3 open on earlier versions** and follow a link to read the replies or resolve the thread on its original file. Use Back to return. The earlier count includes unresolved threads held under **Sent**. On the original version the link opens the matching filter, including **Resolved** if someone has since resolved the thread. The selected version’s **Open** count still excludes **Sent**. When the inspector is closed, **Open inspector** also shows the earlier badge.
- A **+** after the earlier count means more comments remain to check. If the first page contains only comments on this or later versions, the badge says **Check earlier**. Choose **Load more comments** to check another page. If a read fails, **Check earlier** appears until a read succeeds. The panel labels any saved results as previously loaded and offers **Retry earlier comments**. Losing access clears the badge and list.
- A card says when an agent answered: the thread is open and its latest reply was written by a registered agent, the same rule as the **Agent** tag. The line names that reply's author and stays after the agent disconnects. It shows wherever the open thread is listed, **Sent** included. Where the card offers **Resolve**, it reads "Pi replied — check it and resolve"; in **Sent**, or for an account that cannot resolve, it reads "Pi replied".
- A comment or reply written by a registered agent shows an **Agent** tag beside the author's name. Artifact Server records this when the comment is written, so the tag stays after the agent disconnects or its registration is deleted. A comment from any other service-principal API key shows a muted **Via API key** label instead, and so do service-principal comments written before this change. A key that acts for a member, and a person's own comment, show neither.
- On a Markdown Preview, a comment also records the source lines of the block you selected whenever Review can place that block exactly, so agents can open the right lines of that version. A text selection records lines only when its text appears once in the document; select a page element instead when it repeats. See [Markdown source lines on comments](./mcp.md#markdown-source-lines-on-comments).
- Use **Cancel** on an unfinished reply to keep a local draft. Select **Resume reply** on that thread to continue. **Discard** removes the draft.
- A Markdown file with two or more headings opens with a collapsed **Contents** list. Expand it and choose a heading to jump there, by pointer or keyboard, in either mode. Choosing a contents entry never starts a comment. An image with a Markdown title shows the title as a caption.
- In **Files**, choose the file you want to preview. You can download that file or download the version as a ZIP when it contains several files.
- In **History**, select **Versions** to compare two versions or **Activity** to see what happened. Opening an older version leaves the current release alone. **Make current** requires confirmation.
- Drag a panel divider to change its width. Shift-click it to restore the default. With the divider focused, use the left and right arrows to resize it or **Shift+Enter** to reset it. A plain click or **Enter** closes the panel.

On a first visit, Review uses a light or dark theme to match your system setting. **Use light theme** and **Use dark theme** switch it, and Review remembers your choice in this browser. The theme styles Review, not your artifact: in either theme, an HTML page shows a white canvas wherever it paints no background of its own, as in its own browser tab, so a page with no background gets black text on white. A page that sets its own background keeps it, a page that declares a dark color scheme gets the browser's dark canvas, and a partly transparent background now blends with white rather than with Review's dark theme.

Open **Keyboard shortcuts** in the catalog footer to see the available keys or turn off single-key shortcuts. When those shortcuts are enabled, **?** opens the same list.

## Share a review

Open **Share** and check the version and file under **Review version**. For an interactive example, choose **Interact** under **Open in**. Select **Copy Review link** to include that choice in the link. It has no effect on the saved default. The Review link stays pinned to the version shown. The latest release and raw version links, and **Review with an agent**, are under **More ways to share**.

| Destination | What the recipient opens |
| --- | --- |
| Review version | The selected version, file and discussion, subject to the recipient's access. |
| Latest release | The current release without Review. This address follows later releases and works while the release is public. |
| Raw version | The selected version's entry file without Review. For a private version, first open the raw artifact from Review to authorize the browser. |

**Manage access** changes who can open the artifact. Even while viewing an older version, the public link serves the current release. Check its version before saving. If the version or the audience changed, review the refreshed details and choose again.

## Choose a default when publishing

With the CLI:

```sh
artifactserver publish ./dist --name "Product prototype" --review-mode interact
```

`--review-mode` applies only to a new artifact. It cannot be combined with `--artifact` when publishing a new version.

With MCP, include `reviewMode` in the `new_artifact` target of `artifact_commit_upload`:

```json
{
  "kind": "new_artifact",
  "name": "Product prototype",
  "reviewMode": "interact"
}
```

The HTTP upload-commit request accepts the same field in `target`. A `new_version` target does not accept it.

## Change an existing default

Read the artifact to obtain its current version ID. Call `artifact_set_review_mode` with `artifactId`, `reviewMode`, `expectedCurrentVersionId`, a new `idempotencyKey`, and, when needed, `projectId`.

The HTTP equivalent is:

```http
PATCH /api/v1/artifacts/art_example/review-mode?projectId=prj_example
Idempotency-Key: example-review-mode-change
Content-Type: application/json

{"reviewMode":"interact","expectedCurrentVersionId":"ver_example"}
```

The project query is optional. The operation requires artifact-management permission and checks that the current version still matches `expectedCurrentVersionId`. Reuse the idempotency key only for an exact retry. Changing the default records a `change_review_mode` action; it creates no version and changes no stored file bytes or version IDs.

## Override a mode in a link

Add `mode=interact` or `mode=annotate` to a Review URL. For example, add `&mode=interact` to the returned `links.review` URL, which already has query parameters.

The initial mode is chosen in this order: a valid link override, the artifact's stored default, then `annotate`. An invalid mode value is ignored. Review navigation preserves a valid override, and browser back and forward restore it. Changing the mode with the toggle or Escape does not change the stored default. Refreshing Review data or changing the selected version does not reset a manual choice.

Mode selection changes how you interact with HTML pages and Markdown Preview in Review, and nothing else. It does not change artifact access, sandboxing, raw-content links, or the presentation of image and video previews.
