# CHRONOS

Chaos and its control in the forced Duffing oscillator

    x'' + δx' + αx + βx³ = γ cos(ωt) + u(t),   default δ = 0.3, α = −1, β = 1, γ = 0.5, ω = 1.2

This is a local web app for studying the oscillator and for comparing controllers that hold it on an unstable periodic orbit. The Python engine does all the numerics. The browser only plots what the engine returns.

## Run

    ./dev.sh

This starts the engine on `127.0.0.1:8765` and the frontend on `localhost:5173`, then opens the browser. The first run creates `backend/.venv` (Python 3.12, via uv) and installs the npm packages. In VS Code, the "CHRONOS dev" task does the same thing and runs when the folder opens.

Tests:

    cd backend && .venv/bin/python -m pytest -q

## Views

- **Phase space:** RK4 trajectories from a reference state and a ring of perturbed states, with section points, periodic-orbit overlays, replay, and x(t) and ẋ(t).
- **Poincaré section:** the stroboscopic map at any forcing phase φ, with the periodic points at that phase.
- **Sensitivity:** separation of nearby trajectories on a log axis, and the largest Lyapunov exponent by the Benettin method, with its convergence across 4 independent runs, run and block standard errors, and an h/2 check.
- **Bifurcation:** x on the φ = 0 section against γ, with a λ_max(γ) panel.
- **Periodic orbits:** period-1 and period-2 orbits from Newton shooting on the stroboscopic map, with their symmetric partners. Each one lists its Floquet multipliers, type, residuals, and the check det M = e^(−δpT).
- **Control experiment:** uncontrolled and controlled runs side by side from the same initial state. It shows e(t) and u(t), a metrics table with definitions, and a robustness sweep over measurement noise or γ mismatch with 95% Wilson intervals.

## Controllers

| Controller | Status |
|---|---|
| Pyragas delayed feedback, u = K[ẋ(t − pT) − ẋ(t)] | implemented and tested |
| Periodic discrete LQR along the target orbit | implemented and tested |
| Nonlinear MPC | not implemented |
| Soft Actor-Critic | not implemented |

Pyragas feedback is model-free. It stabilizes the period-p orbit the trajectory happens to be captured near, which is not always the requested one, and the app reports which orbit it settled on. It cannot stabilize a saddle with a single real multiplier above 1 (P1-A at the default parameters), because of the odd-number limitation.

## Numerics

- Fixed-step classical RK4 with h = T/200 everywhere, so the stroboscopic samples fall on exact grid points. It is checked against DOP853 at startup. The one-period error is about 2e-7, and the observed order is about 4.2.
- Kernels are compiled with numba. Calls into them are serialized, because numba's workqueue threading layer aborts when two parallel kernels run at once.
- The default parameters are chaotic: λ_max ≈ 0.106 ± 0.001 per unit time over 4 runs of 10,000 periods.

## Layout

- `backend/chronos/kernels.py` holds the integrator, the section, Benettin, the bifurcation sweep, and the controlled simulation.
- `backend/chronos/orbits.py` holds the Newton shooting, the monodromy computation, the classification, and the symmetric partners.
- `backend/chronos/control.py` holds the periodic LQR, the metrics, and the Wilson intervals.
- `backend/app.py` is the FastAPI layer: `/api/meta`, `simulate`, `section`, `lyapunov`, `bifurcation`, `orbits`, `experiment`, and `robustness`.
- `frontend/` is React, Vite, and Plotly (WebGL traces), with KaTeX for the equations.
- `demo/` is the earlier single-file prototype.
