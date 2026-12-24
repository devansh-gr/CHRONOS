# CHRONOS

A control room for a chaotic forced Duffing oscillator. Branch eight timelines a millionth apart, watch them split in 3D, then stabilize them onto an unstable periodic orbit with Pyragas delayed feedback or state feedback.

## Run

```
./dev.sh
```

Starts the Python engine on `127.0.0.1:8765` and the Vite frontend on `localhost:5173`, then opens the browser. First run creates `backend/.venv` (Python 3.12, via uv) and installs npm packages.

## Layout

- `backend/chronos/` numerical engine: RK4 Duffing integrator, Newton shooting for period-1 orbits, Floquet multipliers, controllers, session with event detection and deterministic replay.
- `backend/app.py` FastAPI: `GET /api/system` (parameters, orbits, attractor), `WS /ws` (batched states at 30 Hz, commands in).
- `backend/tests/` `cd backend && .venv/bin/python -m pytest`
- `frontend/` React + Vite + React Three Fiber. Time runs along the depth axis, so each timeline is a thread; the plane at the front is the Poincare section.
- `demo/` the earlier single-file browser prototype.
- `notes/` math notes.
