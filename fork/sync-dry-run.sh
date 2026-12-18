#!/usr/bin/env bash
# Trial-merges an upstream ref into the current HEAD without changing anything,
# then lists each conflicting file and the fork commits that touched it.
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

base=$(git merge-base HEAD "$ref")
echo "Fork HEAD:  $(git log -1 --format='%h %s' HEAD)"
echo "Upstream:   $ref ($(git rev-parse --short "$ref"))"
echo "Merge base: $(git log -1 --format='%h %s' "$base")"
echo "Upstream commits to bring in: $(git rev-list --count "HEAD..$ref")"
echo

status=0
output=$(git merge-tree --write-tree --name-only --no-messages HEAD "$ref") || status=$?
if [[ $status -eq 0 ]]; then
  echo "Merges cleanly."
  exit 0
fi
if [[ $status -ne 1 ]]; then
  echo "git merge-tree failed with status $status" >&2
  exit 2
fi

# The first line is the tree ID; the rest name the conflicting files.
files=$(printf '%s\n' "$output" | tail -n +2 | sed '/^$/d' | sort -u)
echo "Conflicts in $(printf '%s\n' "$files" | wc -l | tr -d ' ') file(s):"
while IFS= read -r file; do
  echo
  echo "  $file"
  touched=$(git log --first-parent --format='      %h %s' "$base..HEAD" -- "$file")
  if [[ -n $touched ]]; then
    echo "    fork commits since the merge base:"
    echo "$touched"
  else
    echo "    no fork commits since the merge base (an earlier sync's resolution)"
  fi
done <<< "$files"
exit 1
