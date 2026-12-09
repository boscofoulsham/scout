#!/usr/bin/env bash
# Runs one scout pipeline from a local checkout and appends everything it prints to a log.
# Used by cron.txt and com.example.scout.plist.
#
# Usage: run-scout.sh /path/to/your/repo [pipelines/jobs.yml]
set -euo pipefail

repo="${1:?usage: run-scout.sh /path/to/your/repo [pipeline.yml]}"
pipeline="${2:-pipelines/jobs.yml}"

cd "$repo"
{
  echo "== $(date -u +%Y-%m-%dT%H:%M:%SZ) scout run $pipeline"
  # scout's lookback reaches back to the last completed run, so a missed schedule loses nothing.
  npx --yes github:boscofoulsham/scout run "$pipeline" --state state
  echo "== done"
} >> "$repo/scout.log" 2>&1
