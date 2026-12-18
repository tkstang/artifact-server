import {useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore} from "react";

// Upstream docks the inspector above this width; below it the inspector is a drawer.
const drawerQuery = "(max-width: 1180px)";

function subscribeToDock(update: () => void): () => void {
  const query = window.matchMedia(drawerQuery);
  query.addEventListener("change", update);
  return () => query.removeEventListener("change", update);
}

function dockable(): boolean {
  return !window.matchMedia(drawerQuery).matches;
}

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
 * again. The dock closes when an empty project is shown at a docking width,
 * including after widening a phone or tablet view, and reopens once a load
 * finds an artifact. Opening or closing it by hand in between still works. */
export function useEmptyProject({catalog, projectId, selectedArtifactId, setInspectorOpen}: {
  readonly catalog: CatalogState;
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
  const docked = useSyncExternalStore(subscribeToDock, dockable);
  const wasSuppressed = useRef(false);
  const closedForEmpty = useRef(false);
  useLayoutEffect(() => {
    const suppress = empty && docked;
    const entering = suppress && !wasSuppressed.current;
    wasSuppressed.current = suppress;
    if (entering) {
      closedForEmpty.current = true;
      setInspectorOpen(false);
    } else if (hasArtifact && docked && closedForEmpty.current) {
      closedForEmpty.current = false;
      setInspectorOpen(true);
    }
  }, [docked, empty, hasArtifact, setInspectorOpen]);
  return empty;
}
