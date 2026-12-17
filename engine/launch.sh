#!/bin/sh
# Fantasy RPG — launch the engine (server + browser).
# Usage: ./launch.sh [port]
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
PORT="${1:-8090}"

PY="${PYTHON:-python3}"

# Kill any previous server on this port
PID=$(lsof -ti :"$PORT" 2>/dev/null || true)
if [ -n "$PID" ]; then kill "$PID" 2>/dev/null || true; sleep 0.5; fi

# Start the server detached so it survives this script exiting
nohup "$PY" "$HERE/server.py" --port "$PORT" >/dev/null 2>&1 &
SERVER_PID=$!
sleep 0.7

URL="http://127.0.0.1:$PORT/"
echo "[engine] starting in background: PID $SERVER_PID"
echo "[engine] URL $URL"

# Open browser (first available opener)
if command -v xdg-open >/dev/null 2>&1; then
  xdg-open "$URL" 2>/dev/null || echo "[engine] xdg-open failed; visit $URL"
elif command -v firefox >/dev/null 2>&1; then
  firefox "$URL" 2>/dev/null || echo "[engine] firefox failed; visit $URL"
elif command -v google-chrome >/dev/null 2>&1; then
  google-chrome "$URL" 2>/dev/null || echo "[engine] google-chrome failed; visit $URL"
else
  echo "[engine] no browser found; open $URL manually"
fi
