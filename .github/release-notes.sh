#!/usr/bin/env bash
set -euo pipefail

repo="$GITHUB_SERVER_URL/$GITHUB_REPOSITORY"
range=HEAD
# Start at the parent so the current tag cannot be selected as the baseline.
previous=$(git describe --tags --abbrev=0 HEAD^ 2>/dev/null || true)
if [[ -n "$previous" ]]; then
  range="refs/tags/$previous..HEAD"
fi

printf '## Container\n\n```sh\ndocker pull %s\n```\n\n' "$IMAGE"
printf '## Commits\n\n'
git log --reverse --format="- [\`%h\`]($repo/commit/%H) %s" "$range"
if [[ -n "$previous" ]]; then
  printf '\n[Compare %s with %s](%s/compare/%s...%s)\n' \
    "$previous" "$GITHUB_REF_NAME" "$repo" "$previous" "$GITHUB_REF_NAME"
fi
