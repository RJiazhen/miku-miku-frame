#!/usr/bin/env bash
# Both desktop jobs must verify Electron and upload their installers for this commit.
set -euo pipefail
sha=$(git rev-parse HEAD)
for attempt in {1..12}; do
  run=$(gh run list --workflow desktop.yml --branch main --event push --commit "$sha" \
    --limit 1 --json databaseId --jq '.[0].databaseId // empty')
  if [[ -n "$run" ]]; then
    exec gh run watch "$run" --interval 15 --exit-status
  fi
  sleep 5
done
echo "No main desktop validation run found for $sha" >&2
exit 1
