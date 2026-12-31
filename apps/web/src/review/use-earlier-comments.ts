import {useCallback, useEffect, useMemo, useRef, useState} from "react";

import {api, ApiError, type CommentThread} from "@/api/client";
import type {VersionListItem} from "./review-history.tsx";

function accessLost(error: Error): boolean {
  return error instanceof ApiError && [401, 403, 404, 410].includes(error.status);
}

interface EarlierPage {
  readonly threads: readonly CommentThread[];
  readonly more: boolean;
}

// Re-read only the pages requested by the reader. An incremental Open query
// would miss threads leaving Open on resolution.
async function readEarlier(
  projectId: string,
  artifactId: string,
  earlier: ReadonlyMap<string, number>,
  pages: number,
): Promise<EarlierPage> {
  const threads = new Map<string, CommentThread>();
  const readPage = async (cursor: string | null, remaining: number): Promise<boolean> => {
    const page = await api.comments(projectId, artifactId, {
      cursor, dispatched: "include", limit: 100, since: null, state: "open",
      versionId: earlier.size === 1 ? earlier.keys().next().value ?? null : null,
    });
    for (const thread of page.items) {
      if (earlier.has(thread.versionId)) threads.set(thread.id, thread);
    }
    if (page.nextCursor === null) return false;
    return remaining === 1 || readPage(page.nextCursor, remaining - 1);
  };
  const more = await readPage(null, pages);
  return {threads: [...threads.values()], more};
}

export function useEarlierComments(
  projectId: string,
  artifactId: string | null,
  versionId: string | null,
  versions: readonly VersionListItem[],
) {
  const selected = versions.find(({version}) => version.id === versionId
    && version.artifactId === artifactId && version.projectId === projectId);
  const earlier = useMemo(() => {
    const numbers = new Map<string, number>();
    if (selected) {
      for (const {version} of versions) {
        if (version.number < selected.version.number) numbers.set(version.id, version.number);
      }
    }
    return numbers;
  }, [selected, versions]);
  const [result, setResult] = useState<{versions: typeof earlier; page: EarlierPage} | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(false);
  const pages = useRef(1);
  const request = useRef(0);
  const load = useCallback(async (more = false): Promise<void> => {
    if (artifactId === null || earlier.size === 0) return;
    const current = ++request.current;
    const limit = pages.current + (more ? 1 : 0);
    setLoading(true);
    try {
      const page = await readEarlier(projectId, artifactId, earlier, limit);
      if (current !== request.current) return;
      pages.current = limit;
      setResult({versions: earlier, page});
      setError(null);
    } catch (caught) {
      if (current === request.current) {
        const failure = caught instanceof Error ? caught : new Error("Earlier comments could not be loaded.");
        if (accessLost(failure)) setResult(null);
        setError(failure);
      }
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, [artifactId, earlier, projectId]);

  useEffect(() => {
    pages.current = 1;
    setLoading(false);
    setError(null);
    setResult(null);
    void load();
    return () => { request.current += 1; };
  }, [load]);

  const page = result?.versions === earlier ? result.page : null;
  const threads = page?.threads ?? [];
  const more = page?.more === true;
  const count = threads.length === 0 ? null : `${threads.length}${more ? "+" : ""}`;
  const badge = count !== null && error === null
    ? {text: `${count} earlier`, label: `, ${count} on earlier versions`}
    : more || (error !== null && !accessLost(error)) ? {text: "Check earlier", label: ", check earlier versions"} : null;
  return {
    badge,
    count,
    error,
    load,
    loading,
    more,
    threads,
    versions: earlier,
    empty: earlier.size === 0
      ? selected !== undefined
      : page !== null && badge === null && error === null,
  };
}
