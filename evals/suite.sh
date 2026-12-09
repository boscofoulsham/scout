#!/bin/sh
# Dispatcher for evals/markscheme.yml. markscheme passes each case's input in MARKSCHEME_INPUT:
#   metric:<name>    one gated metric from the labelled test split (evals/run.ts, evals/thresholds.json)
#   floor:<name>     one metric against its regression floor (evals/floors.json)
#   demo:<pipeline>  a full replayed run of an example pipeline, printing its digest
#   answers:<name>   one gate of the scout answer eval on its held-out split (evals/answers)
#   answers-fresh    every gate of the scout answer eval on its fresh held-out split
set -eu
cd "$(dirname "$0")/.."
case "$MARKSCHEME_INPUT" in
  metric:*)
    exec node evals/run.ts --split test --metric "${MARKSCHEME_INPUT#metric:}"
    ;;
  floor:*)
    exec node evals/run.ts --split test --floor "${MARKSCHEME_INPUT#floor:}"
    ;;
  answers-fresh)
    exec node evals/answers/run.ts --split fresh
    ;;
  answers:*)
    exec node evals/answers/run.ts --split test --metric "${MARKSCHEME_INPUT#answers:}"
    ;;
  demo:*)
    name="${MARKSCHEME_INPUT#demo:}"
    state="$(mktemp -d)"
    node src/cli.ts run "examples/$name/pipeline.yml" --replay --state "$state" --now 2026-12-09T07:00:00Z --no-notify >/dev/null
    cat "$state"/*/digests/*.md
    rm -rf "$state"
    ;;
  *)
    echo "unknown input: $MARKSCHEME_INPUT" >&2
    exit 2
    ;;
esac
