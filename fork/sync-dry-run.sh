#!/usr/bin/env bash
# Trial-merges an upstream ref into the current HEAD, then lists each
# conflicting file and the fork commits since the last upstream sync that
# touched it. It leaves refs, the index and the working tree untouched; git may
# still write objects to the repository.
#
#   git fetch upstream --tags
#   fork/sync-dry-run.sh [upstream-ref]     # default: upstream/main
#
# Exit status: 0 when the merge is clean, 1 when it conflicts, 2 on bad input.
# Read the Ports notes in fork/README.md for each feature it names.
set -euo pipefail

ref=${1:-upstream/main}
if ! git rev-parse --verify --quiet "$ref^{commit}" >/dev/null; then
  echo "Unknown ref: $ref (run: git fetch upstream --tags)" >&2
  exit 2
fi
if ! base=$(git merge-base HEAD "$ref"); then
  echo "HEAD and $ref share no history, so there is nothing to trial-merge." >&2
  exit 2
fi

# The last sync is the newest first-parent commit that brought the merge base
# in through a side parent. Fork work since then is what a sync must carry.
# Without such a merge, the fork has only ever built on the merge base itself.
boundary=$base
for commit in $(git rev-list --first-parent HEAD); do
  [[ $commit == "$base" ]] && break
  if ! git merge-base --is-ancestor "$base" "$commit^1" 2>/dev/null; then
    boundary=$commit
    break
  fi
done

echo "Fork HEAD:  $(git log -1 --format='%h %s' HEAD)"
echo "Upstream:   $ref ($(git rev-parse --short "$ref"))"
echo "Merge base: $(git log -1 --format='%h %s' "$base")"
if [[ $boundary != "$base" ]]; then
  echo "Last sync:  $(git log -1 --format='%h %s' "$boundary")"
fi
echo "Upstream commits to bring in: $(git rev-list --count "HEAD..$ref")"
echo

status=0
git merge-tree --write-tree --name-only --no-messages HEAD "$ref" >/dev/null || status=$?
if [[ $status -eq 0 ]]; then
  echo "Merges cleanly."
  exit 0
fi
if [[ $status -ne 1 ]]; then
  echo "git merge-tree failed with status $status" >&2
  exit 2
fi

# Run it again NUL-delimited, so any file name survives. The first record is
# the tree ID; the rest name the conflicting files.
count=0
while IFS= read -r -d '' file; do
  if [[ $count -eq 0 ]]; then
    count=1
    continue
  fi
  count=$((count + 1))
  echo "  $file"
  touched=$(git log --first-parent --no-merges --format='      %h %s' "$boundary..HEAD" -- ":(top,literal)$file")
  if [[ -n $touched ]]; then
    echo "    fork commits since the last sync:"
    echo "$touched"
  else
    echo "    no fork commits since the last sync touched it"
  fi
  echo
done < <(git merge-tree --write-tree --name-only --no-messages -z HEAD "$ref")

if [[ $count -le 1 ]]; then
  echo "The merge conflicts, but git named no conflicting file. Its messages:"
  git merge-tree --write-tree HEAD "$ref" | tail -n +2 || true
else
  echo "Conflicts in $((count - 1)) file(s)."
fi
exit 1
