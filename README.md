# CHRONOS

Chaos control in the forced double-well Duffing oscillator: classical control, reinforcement learning, and a hybrid of the two.

Live demo: https://devansh-gr.github.io/CHRONOS/ (GPU lab: https://devansh-gr.github.io/CHRONOS/lab/)

    x'' + δx' + αx + βx³ = γ cos(ωt) + u(t),   |u| ≤ u_max,   δ = 0.3, α = −1, β = 1, γ = 0.5, ω = 1.2

The frontend is a single page. Three stacked strips plot position against time for 100 nearly identical starting states, sweeping left to right like a heart monitor: no control, periodic LQR, and either the SAC policy alone or the SAC-to-LQR hybrid. Below the strips sits a plain-language write-up with the benchmark table. The physics in `frontend/src/sim.js` is the same RK4 scheme as the Python engine (h = T/256), with the exported LQR gains, Riccati tables and PyTorch actor weights evaluated in JavaScript. Run over 1,000 attractor states, it reproduces the Python benchmark within its confidence intervals.

## Run

    ./dev.sh

This starts the engine on `127.0.0.1:8765` and the frontend on `localhost:5173`. The frontend needs no server: it reads everything (orbits, gains, policy weights, benchmark) from `public/preset_default.json`, which `server.py --export` writes. `npm run build` gives a static site that runs anywhere.

## Rebuild the science

    cd backend
    .venv/bin/python verify_physics.py          # Milestone 1 gate, writes exported_artifacts/physics_default.json
    .venv/bin/python train_sac.py --umax 0.15
    .venv/bin/python train_sac.py --umax 0.03    # then rename to sac_policy_p1_umax0.03_clean.json
    .venv/bin/python train_sac.py --umax 0.03 --robust --init exported_artifacts/sac_policy_p1_umax0.03_clean.json
    .venv/bin/python benchmark.py               # writes exported_artifacts/benchmark_summary.json
    .venv/bin/python server.py --export ../frontend/public/preset_default.json
    .venv/bin/python -m pytest -q

## What the verification shows

- The default preset is chaotic: λ₁ = 0.1047 ± 0.0020 at γ = 0.50. At γ = 0.20, λ₁ = −0.1500, which is −δ/2, as a stable cycle with complex Floquet multipliers should give.
- Seven UPOs, found by Newton shooting on the stroboscopic map, each with ‖P(s) − s‖ ≤ 7.5e-13. For all seven, |μ₁μ₂| equals e^(−δpT) to 9 digits.
- P1-A has μ₁ = +76.88, so the odd-number limitation applies and Pyragas cannot stabilize it. P1-B and P1-C are mirror-image flip saddles with μ₁ = −6.2295.

## Benchmark (target P1-C, 1,000 attractor states, 25 T)

Capture means ‖x − x*(φ)‖ < 0.05 held for the whole final 5 T. Pyragas gain and LQR weight R are tuned per setting over a grid. HYBRID runs SAC clean outside the Riccati ellipsoid e′P̂(φ)e ≤ r² and periodic LQR inside it, where P̂ is the cost-to-go normalised by its mean eigenvalue. It leaves the LQR region at 1.25 r. R and r were picked on 1,000 separate validation states (seed 99), averaged over all three noise levels. At u_max = 0.03 that gave R = 0.1, r = 0.2. Nothing was retrained.

| u_max, σ | Pyragas | LQR | SAC clean | SAC robust | HYBRID |
|---|---|---|---|---|---|
| 0.03, 0 | 1.0% | 54.9% | 87.5% | 71.1% | **89.7%** |
| 0.03, 0.01 | 0.7% | 53.2% | 2.6% | 50.5% | **80.2%** |
| 0.03, 0.02 | 0.0% | 26.4% | 0.0% | 3.0% | **37.3%** |
| 0.15, 0 | 50.3% | 100% (1.68 T) | 100% (1.39 T) | not trained | 100% (1.39 T) |

- On its own, SAC is good at the global problem: it carries states across the attractor into the target's neighbourhood. Once it gets there it is brittle, and a little noise wrecks it (87.5% falls to 2.6% at σ = 0.01).
- Periodic LQR is the reverse. It only works where the linearisation holds, but inside that region the Riccati gains reject noise.
- HYBRID hands off at the boundary and beats both pure controllers at every noise level at u_max = 0.03: +34.8, +27.0 and +10.9 points over LQR. It also uses less control effort than either (∫u² dt over 25 T: 0.023, against 0.066 for SAC and 0.077 for LQR at σ = 0).
- Retraining SAC with noise (SAC robust) was the wrong fix. It lost clean capture and still trails LQR under noise.
- Pyragas is model-free and can't tell P1-C from its mirror image. At u_max = 0.15, 436 of the 1,000 states settle on P1-B instead.

## Frontend

- It plays on load. The first sweep fills 16 forcing periods in 8 seconds, then the strips scroll left like an oscilloscope.
- Noise (σ = 0 or 0.01) and the row 3 switch (pure SAC or hybrid) act live on the running strips. Replay restarts from the default cluster. Randomize start drops the 100 states around a random point on the attractor. Space pauses.
- A line turns cyan once its state has stayed within 0.05 of the target orbit for 5 periods, the same rule as the benchmark. On the default start with noise on, pure SAC sits at 3 to 4% and the hybrid at 75 to 94% between 16 and 32 T.
- The default cluster (spread 0.03 around (−0.517, 0.466)) was picked so the race looks like the benchmark. Across 12 random drops at 24 T, the hybrid held 70 to 95% with no noise against 35 to 55% for LQR. With noise it held 70 to 82% against 40 to 55%, and pure SAC 1 to 4%.
- Left long enough, LQR keeps catching states, so the gap is widest in the first 25 periods. That is also the window the benchmark measures.
- `/lab/` is the earlier GPU workbench: 65,536-state WebGL2 ensembles, strobe, basins, compare and Floquet directions. It uses the engine for non-default parameters and falls back to the static preset without it.
