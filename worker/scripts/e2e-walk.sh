#!/usr/bin/env bash
# Browser walk of every FEATURE_MAP route at 390/768/1440, pointer fine and coarse,
# against `wrangler dev` with the built SPA and a throwaway local D1. No secrets needed.
#   cd worker && bash scripts/e2e-walk.sh            (PORT defaults to 8798)
# The spec (frontend/e2e/walk.spec.ts) seeds an org admin with links, a file, a page,
# a project and a campaign with click events, through the API plus local D1 SQL.
set -euo pipefail
cd "$(dirname "$0")/.."

PORT="${PORT:-8798}"
BASE="http://127.0.0.1:${PORT}"
# A fresh local D1 and results folder per run, never a delete. shortcut: old runs pile up under .wrangler/ and e2e-walk-results/, clear them by hand.
RUN="$(date +%Y%m%d-%H%M%S)"
PERSIST="${PERSIST:-.wrangler/e2e-walk-$RUN}"

[ -f .dev.vars ] || cp .dev.vars.example .dev.vars
npx wrangler d1 migrations apply champbeam --local --persist-to "$PERSIST" >/dev/null
[ -f ../frontend/dist/index.html ] || npm --prefix ../frontend run build

LOG="$(mktemp)"
node node_modules/wrangler/bin/wrangler.js dev --port "$PORT" --ip 127.0.0.1 --persist-to "$PERSIST" \
  --var "BETTER_AUTH_URL:$BASE" --var "FRONTEND_URL:$BASE" --var "SUPER_ADMIN_EMAILS:walk-admin@example.com" >"$LOG" 2>&1 &
DEV_PID=$!
stop_dev() { pkill -P "$DEV_PID" 2>/dev/null || true; kill "$DEV_PID" 2>/dev/null || true; }
trap stop_dev EXIT

for _ in $(seq 1 90); do grep -q "Ready on" "$LOG" && break; sleep 1; done
grep -q "Ready on" "$LOG" || { cat "$LOG"; echo "wrangler dev did not start" >&2; exit 1; }

cd ../frontend
E2E_WALK_OUT="$PWD/e2e-walk-results/$RUN" E2E_BASE_URL="$BASE" E2E_WALK_PERSIST="$PWD/../worker/$PERSIST" npx playwright test walk --workers=2 "$@"
