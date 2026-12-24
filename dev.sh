#!/usr/bin/env bash
# Launch CHRONOS locally: Python engine on :8765, Vite frontend on :5173.
set -e
cd "$(dirname "$0")"
if [ ! -x backend/.venv/bin/python ]; then
  uv venv -q --python 3.12 backend/.venv && uv pip install -q -p backend/.venv -r backend/requirements.txt
fi
[ -d frontend/node_modules ] || (cd frontend && npm install)
(cd backend && exec .venv/bin/uvicorn server:app --host 127.0.0.1 --port 8765) &
ENGINE=$!
trap 'kill $ENGINE 2>/dev/null' EXIT
cd frontend && npx vite --open
