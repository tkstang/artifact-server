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
 * while the project is empty cancels the pending reopen. */
export function useEmptyProject({
  catalog, inspectorDockable, inspectorOpen, projectId, selectedArtifactId, setInspectorOpen,
}: {
  readonly catalog: CatalogState;
  readonly inspectorDockable: boolean;
  readonly inspectorOpen: boolean;
  readonly projectId: string;
  readonly selectedArtifactId: string | null;
  readonly setInspectorOpen: (open: boolean) => void;
}): boolean {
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
  return empty;
}
