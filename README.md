# CHRONOS

Chaos control in the forced double-well Duffing oscillator: classical control, reinforcement learning, and a hybrid of the two.

Live demo: https://devansh-gr.github.io/CHRONOS/ (GPU lab: https://devansh-gr.github.io/CHRONOS/lab/)  
Technical note: [paper/chronos_note.pdf](paper/chronos_note.pdf)

    x'' + δx' + αx + βx³ = γ cos(ωt) + u(t),   |u| ≤ u_max,   δ = 0.3, α = −1, β = 1, γ = 0.5, ω = 1.2

Capping the control at 6% of the driving force, a small neural network trained with soft actor-critic captures 87.5% of 1,000 chaotic starting states. Add a little noise and that falls to 2.6%. Letting classical control take over close to the target brings it back to 80.2%, with no retraining.

![Two copies of the same swarm during a shake: AI alone on the left, AI plus math on the right](frontend/public/og.png)

## Run

    ./dev.sh

This starts the engine on `127.0.0.1:8765` and the frontend on `localhost:5173`. The frontend needs no server: it reads everything (orbits, gains, policy weights, benchmark) from `public/preset_default.json`, which `server.py --export` writes. `npm run build` gives a static site that runs anywhere, and every push to main deploys it to GitHub Pages.

## Rebuild the science

    cd backend
    .venv/bin/python verify_physics.py          # Milestone 1 gate, writes exported_artifacts/physics_default.json
    .venv/bin/python train_sac.py --umax 0.15 --episodes 200
    .venv/bin/python train_sac.py --umax 0.03 --episodes 200    # then rename to sac_policy_p1_umax0.03_clean.json
    .venv/bin/python train_sac.py --umax 0.03 --episodes 200 --robust --init exported_artifacts/sac_policy_p1_umax0.03_clean.json
    .venv/bin/python benchmark.py               # writes exported_artifacts/benchmark_summary.json
    .venv/bin/python benchmark.py --curves      # adds the 1 to 40 T capture curves to the same file (about 15 s)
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
- HYBRID hands off at the boundary. At u_max = 0.03 it captures 34.8, 27.0 and 10.9 points more than LQR at σ = 0, 0.01 and 0.02. Without noise it is level with SAC (89.7% against 87.5%, and the 95% intervals overlap). The gain over SAC is under noise: 80.2% against 2.6% at σ = 0.01.
- Control effort (∫u² dt over 25 T), HYBRID / SAC clean / LQR: 0.023 / 0.066 / 0.077 at σ = 0 and 0.041 / 0.067 / 0.078 at σ = 0.01. At σ = 0.02 the saving over SAC is gone: 0.064 / 0.062 / 0.104.
- Retraining SAC with noise (SAC robust) helps under noise and costs clean capture (71.1% against 87.5%). At σ = 0.01 it is about level with LQR (50.5% against 53.2%, overlapping intervals) and well short of HYBRID, which uses the original network.
- Each network is a single training run, so the table says nothing about variation between training seeds.
- Pyragas is model-free and can't tell P1-C from its mirror image. At u_max = 0.15, 436 of the 1,000 states settle on P1-B instead.

### Past 25 periods

`benchmark.py --curves` runs the same 1,000 states for 40 T and records the locked fraction at the end of every period. At σ > 0 it draws fresh noise, so its 25 T values are a repeat of the table and differ from it by up to 4 points.

| σ | LQR, 25 T / 40 T | SAC clean | SAC robust | HYBRID |
|---|---|---|---|---|
| 0 | 54.9 / 79.8% | 87.5 / 98.7% | 71.1 / 90.7% | 89.7 / 99.2% |
| 0.01 | 50.6 / 72.9% | 3.2 / 3.9% | 54.5 / 70.4% | 80.9 / 94.3% |
| 0.02 | 26.5 / 36.4% | 0.1 / 0.0% | 2.3 / 2.8% | 37.2 / 47.3% |

LQR keeps catching states as they wander past the target, so at σ = 0 and 0.01 the gap at 25 T is wider than it would be on a longer run. It is still about 20 points behind at 40 T.

## Frontend

- The hero runs two copies of the same swarm of 65,536 states on the GPU (WebGL2), side by side. The left one is controlled by the AI alone or by LQR alone, the right one by the hybrid. It plays itself: a few seconds of chaos, then both controllers try to gather their copy onto the target orbit.
- The swarm fast-forwards until every state on the hybrid side is locked. Hold the button to shake both sides with noise at σ = 0.01. Click the scene to drop a new swarm there.
- The percentage on each side is the share of states that have stayed within 0.05 of the target for 5 periods, the benchmark's capture rule.
- The shake is a different test from the benchmark. It hits swarms that have already locked, for a few seconds. The benchmark applies noise from the first step to 1,000 states spread over the attractor, so the two sets of percentages are not comparable.
- The browser solver is checked against Python. Over 65,536 attractor states, all 12 combinations of controller (LQR, SAC clean, SAC robust, HYBRID) and noise (0, 0.01, 0.02) land inside the Python benchmark's 95% intervals. Numbers are in `launch/gpu_parity.json`.
- The default starting point, (−0.517, 0.466), was picked by hand, and the starting point changes the result. Over 12 random clouds of radius 0.03, at 24 T, the hybrid locked 79 to 100% with no noise against 33 to 60% for LQR. At σ = 0.01 it was 68 to 92% against 38 to 61%, with pure SAC at about 3%.
- `/lab/` is the earlier GPU workbench: strobe, basins, compare and Floquet directions. It uses the engine for non-default parameters and falls back to the static preset without it.

## Limits

This is one simulated oscillator with perfect state measurements and a known model. It has not been tested with sensor noise, model error or hardware. At σ = 0.02 the best controller here captures 37.3%.
