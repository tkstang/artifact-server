import {useEffect, useLayoutEffect, useRef, useState} from "react";

interface CatalogState {
  readonly constrained: boolean;
  readonly error: unknown;
  readonly items: readonly unknown[];
  readonly loading: boolean;
}

/** Fork (October design): whether the project is known to have nothing
 * published, and keep the docked inspector closed while it is.
 *
 * Only a finished, unfiltered catalog load decides. A refresh keeps the
 * last answer while it runs, so the inspector does not open and close
 * again. When an empty project is shown with the inspector docked open,
 * including after widening a phone or tablet view, the dock closes. Only a
 * dock this rule closed comes back, once a project with an artifact is
 * shown: the empty project's first publication, or a switch to a populated
 * project. A dock the person closed stays closed, and opening it by hand
 * while the project is empty cancels the pending reopen.
 *
 * The canvas follows what the catalog is showing right now, not the held
 * answer: "publish" only while it shows the publish steps (a finished,
 * successful, unfiltered load that found nothing), "quiet" while a known
 * empty project reloads, and "welcome" otherwise, so a failed refresh or
 * a search never leaves stale publishing instructions on the canvas. */
export type EmptyCanvas = "publish" | "quiet" | "welcome";

/** See EmptyCanvas above for the canvas states. */
export function useEmptyProject({
  catalog, inspectorDockable, inspectorOpen, projectId, selectedArtifactId, setInspectorOpen,
}: {
  readonly catalog: CatalogState;
  readonly inspectorDockable: boolean;
  readonly inspectorOpen: boolean;
  readonly projectId: string;
  readonly selectedArtifactId: string | null;
  readonly setInspectorOpen: (open: boolean) => void;
}): EmptyCanvas {
  const {constrained, error, items, loading} = catalog;
  const [answer, setAnswer] = useState<{readonly empty: boolean; readonly projectId: string} | null>(null);
  const wasLoading = useRef(loading);
  useEffect(() => {
    const finished = wasLoading.current && !loading;
    wasLoading.current = loading;
    if (!finished || projectId === "" || error !== null || constrained) return;
    setAnswer({empty: items.length === 0, projectId});
  }, [constrained, error, items.length, loading, projectId]);

  const known = answer?.projectId === projectId ? answer.empty : null;
  const empty = known === true && selectedArtifactId === null;
  const hasArtifact = known === false || selectedArtifactId !== null;
  const wasSuppressed = useRef(false);
  const reopen = useRef(false);
  useLayoutEffect(() => {
    const suppress = empty && inspectorDockable;
    const entering = suppress && !wasSuppressed.current;
    wasSuppressed.current = suppress;
    if (suppress) {
      if (entering && inspectorOpen) {
        reopen.current = true;
        setInspectorOpen(false);
      } else if (!entering && inspectorOpen) {
        // Opened by hand while empty: that is the person's choice now.
        reopen.current = false;
      }
    } else if (hasArtifact && inspectorDockable && reopen.current) {
      reopen.current = false;
      setInspectorOpen(true);
    }
  }, [empty, hasArtifact, inspectorDockable, inspectorOpen, setInspectorOpen]);
  if (projectId === "" || selectedArtifactId !== null || error !== null) return "welcome";
  // The held answer must agree, so the line does not flash in the frame
  // after a project switch, before the new project's load starts.
  if (known === true && !loading && !constrained && items.length === 0) return "publish";
  return empty && loading && !constrained ? "quiet" : "welcome";
}
