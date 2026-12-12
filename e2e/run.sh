#!/usr/bin/env bash
# MotorPrint end-to-end smoke test (pre-deploy check).
#
#   bash e2e/run.sh            # prints E2E_SMOKE_OK only if every step passed
#
# What it does
#   1. Builds the frontend for the test backend URL, but only when needed (see "Build" below).
#   2. Starts the backend (uvicorn) on port 8077 with a fresh temp SQLite DATABASE_URL.
#   3. Starts the frontend production server (`next start`) on port 3077.
#   4. Runs e2e/smoke.py (Playwright for Python, Chromium with a fake camera/mic).
#   5. Always stops both servers (trap) and removes the temp DB.
#
# Ports: fixed, 8077 (API) and 3077 (web). NEXT_PUBLIC_API_URL is baked in at build time, so the frontend is
#   built with NEXT_PUBLIC_API_URL=http://localhost:8077. The run fails fast if either port is already taken.
#   Override with E2E_API_PORT / E2E_WEB_PORT (forces a rebuild when the API port changes).
#
# Build: the test build is made in an isolated copy, $E2E_BUILD_DIR (default ~/.cache/motorprint-e2e/frontend),
#   so it never overwrites frontend/.next (which the team builds for its own API URL). The copy's .next is
#   rebuilt only if it is missing, if it was built for a different API URL, or if anything under frontend/src,
#   frontend/public, the frontend config files or packages/motor-core/src is newer than it. node_modules is a
#   symlink to frontend/node_modules (run `npm ci` in frontend/ first). Set E2E_FORCE_BUILD=1 to always rebuild.
#
# Env: E2E_CHROME (browser binary; default /usr/bin/google-chrome if present, else Playwright's bundled
#   Chromium), E2E_HEADED=1 to watch, E2E_PYTHON (default python3).
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
API_PORT="${E2E_API_PORT:-8077}"
WEB_PORT="${E2E_WEB_PORT:-3077}"
API_URL="http://localhost:${API_PORT}"
WEB_URL="http://localhost:${WEB_PORT}"
BUILD_DIR="${E2E_BUILD_DIR:-$HOME/.cache/motorprint-e2e/frontend}"
PY="${E2E_PYTHON:-python3}"
T0=$(date +%s)

TMP="$(mktemp -d -t motorprint-e2e.XXXXXX)"
BE_PID=""; FE_PID=""

cleanup() {
  local code=$?
  for pid in "$FE_PID" "$BE_PID"; do
    [ -n "$pid" ] || continue
    # kill the whole process group (npx/next spawn children)
    kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
  done
  sleep 0.5
  for pid in "$FE_PID" "$BE_PID"; do
    [ -n "$pid" ] && { kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null || true; }
  done
  rm -rf "$TMP"
  exit "$code"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

fail() { echo "E2E_FAIL: $*" >&2; exit 1; }
log() { echo "[e2e $(( $(date +%s) - T0 ))s] $*"; }

port_busy() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
port_busy "$API_PORT" && fail "port $API_PORT is already in use"
port_busy "$WEB_PORT" && fail "port $WEB_PORT is already in use"

wait_http() { # url, seconds, pid
  local url="$1" secs="$2" pid="$3" i
  for ((i = 0; i < secs * 4; i++)); do
    curl -fsS -o /dev/null "$url" 2>/dev/null && return 0
    kill -0 "$pid" 2>/dev/null || return 1
    sleep 0.25
  done
  return 1
}

# ---------------------------------------------------------------- build (only when needed)
[ -d "$ROOT/frontend/node_modules" ] || fail "frontend/node_modules missing: run npm ci in frontend/"
STAMP="$BUILD_DIR/.e2e-api-url"
need_build=0
if [ "${E2E_FORCE_BUILD:-0}" = 1 ] || [ ! -f "$BUILD_DIR/.next/BUILD_ID" ]; then
  need_build=1
elif [ "$(cat "$STAMP" 2>/dev/null)" != "$API_URL" ]; then
  need_build=1
else
  newer="$(find "$ROOT/frontend/src" "$ROOT/frontend/public" "$ROOT/packages/motor-core/src" \
              "$ROOT/frontend/package.json" "$ROOT/frontend/next.config.ts" "$ROOT/frontend/tsconfig.json" \
              "$ROOT/frontend/postcss.config.mjs" \
              -newer "$BUILD_DIR/.next/BUILD_ID" -type f 2>/dev/null | head -1)"
  [ -n "$newer" ] && need_build=1
fi
if [ "$need_build" = 1 ]; then
  log "building frontend for $API_URL in $BUILD_DIR (takes ~1-2 min)"
  mkdir -p "$BUILD_DIR"
  # fresh copy of the sources (never node_modules or .next)
  find "$BUILD_DIR" -mindepth 1 -maxdepth 1 ! -name node_modules -exec rm -rf {} +
  (cd "$ROOT/frontend" && tar cf - --exclude=./node_modules --exclude=./.next --exclude=./tsconfig.tsbuildinfo .) \
    | (cd "$BUILD_DIR" && tar xf -) || fail "copying frontend sources"
  ln -sfn "$ROOT/frontend/node_modules" "$BUILD_DIR/node_modules"
  # the package-local import @motorprint/core resolves through node_modules (symlink into packages/motor-core)
  (cd "$BUILD_DIR" && NEXT_PUBLIC_API_URL="$API_URL" NEXT_TELEMETRY_DISABLED=1 npx --no-install next build \
      > "$TMP/build.log" 2>&1) || { tail -40 "$TMP/build.log"; fail "next build failed"; }
  echo "$API_URL" > "$STAMP"
  log "build done"
else
  log "reusing frontend build in $BUILD_DIR (up to date, API $API_URL)"
fi
grep -rqs "$API_URL" "$BUILD_DIR/.next/static" || fail "build does not contain $API_URL"

# ---------------------------------------------------------------- servers
DB="$TMP/e2e.db"
log "starting backend on :$API_PORT (DATABASE_URL=sqlite:///$DB)"
# setsid: each server leads its own process group, so cleanup can stop it with all its children
DATABASE_URL="sqlite:///$DB" FRONTEND_ORIGIN="$WEB_URL,http://127.0.0.1:$WEB_PORT" ANTHROPIC_API_KEY="" ADMIN_KEY="" \
  setsid bash -c 'cd "$1" && exec "$2" -m uvicorn app.main:app --host 127.0.0.1 --port "$3"' _ \
  "$ROOT/backend" "$PY" "$API_PORT" > "$TMP/backend.log" 2>&1 &
BE_PID=$!
wait_http "$API_URL/api/health" 30 "$BE_PID" || { tail -30 "$TMP/backend.log"; fail "backend did not start"; }

log "starting frontend (next start) on :$WEB_PORT"
NEXT_TELEMETRY_DISABLED=1 setsid bash -c 'cd "$1" && exec ./node_modules/.bin/next start -p "$2" -H 127.0.0.1' _ \
  "$BUILD_DIR" "$WEB_PORT" > "$TMP/frontend.log" 2>&1 &
FE_PID=$!
wait_http "$WEB_URL/" 60 "$FE_PID" || { tail -30 "$TMP/frontend.log"; fail "frontend did not start"; }

# ---------------------------------------------------------------- smoke
log "running smoke"
E2E_WEB_URL="$WEB_URL" E2E_API_URL="$API_URL" "$PY" "$ROOT/e2e/smoke.py"
rc=$?
if [ $rc -ne 0 ]; then
  echo "---- backend log (tail) ----"; tail -20 "$TMP/backend.log"
  echo "---- frontend log (tail) ----"; tail -20 "$TMP/frontend.log"
  fail "smoke failed (exit $rc)"
fi
log "total $(( $(date +%s) - T0 ))s"
echo "E2E_SMOKE_OK"
