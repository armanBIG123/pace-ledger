#!/usr/bin/env bash
# Every database change in supabase/migrations/ needs its own number (the
# digits before the first _). Supabase records each change by that number,
# so two files sharing one means the second never runs, and the deploy
# stops for every change after it. Run by the Build check on every pull
# request, and again by the deploy before it touches the database.
set -euo pipefail
shopt -s nullglob
dupes=$(for f in supabase/migrations/*.sql; do basename "$f" | cut -d_ -f1; done | sort | uniq -d)
if [ -n "$dupes" ]; then
  for v in $dupes; do
    echo "::error::Two database changes share the number $v:"
    ls supabase/migrations/${v}_*.sql
  done
  echo "Give the newer one its own number (for example, the next hour) and update anything that names its file."
  exit 1
fi
echo "Every database change has its own number."
