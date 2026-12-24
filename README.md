# CHRONOS · Plate 01 · The Fold

This is a GPU lab for chaos control in the forced double-well Duffing oscillator.

    x'' + δx' + αx + βx³ = γ cos(ωt) + u(t),   |u| ≤ u_max,   δ = 0.3, α = −1, β = 1, γ = 0.5, ω = 1.2

The browser integrates 65,536 states at once in WebGL2 fragment shaders, alongside an uncontrolled ghost ensemble started from the same states. Four controllers run on the GPU: none, Pyragas delayed feedback, periodic LQR, and a Soft Actor-Critic policy trained in PyTorch. All of them use the same RK4 scheme as the Python engine, h = T/256.

## Run

    ./dev.sh

This starts the engine on `127.0.0.1:8765` and the plate on `localhost:5173`. If you build the frontend without the engine (`npm run build`), it falls back to `public/preset_default.json`, and UPOs are then only available at the default parameters.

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

Capture means ‖x − x*(φ)‖ < 0.05 for the whole final 5 T. Pyragas gain and LQR weight R are tuned over a grid.

| u_max, σ | Pyragas | LQR | SAC clean | SAC robust |
|---|---|---|---|---|
| 0.03, 0 | 1.0% | 54.9% | **87.5%** | 71.1% |
| 0.03, 0.01 | 0.7% | **53.2%** | 2.6% | 50.5% |
| 0.03, 0.02 | 0.0% | **26.4%** | 0.0% | 3.0% |
| 0.15, 0 | 50.3% | 100% (1.68 T) | 100% (**1.39 T**) | not trained |

- At u_max = 0.03, which is 6% of the forcing, the SAC policy trained without noise captures far more than local LQR. Under noise it collapses.
- Training with noise recovers a lot of that: 2.6% becomes 50.5% at σ = 0.01. It still does not beat LQR under noise, and it gives up clean-case capture (87.5% down to 71.1%).
- Pyragas is model-free and can't tell P1-C from its mirror image. At u_max = 0.15, 436 of the 1,000 states settle on P1-B instead.

## Plate controls

- **Top rail:** drag any number sideways to scrub it, or click it to type a value. The ⫶ glyph next to γ opens the bifurcation strip. The rail also switches between the FLOW, STROBE, BASIN and COMPARE modes.
- **Bottom rail:** controller, SAC variant (robust or clean), Pyragas gain K, target orbit with its Floquet multipliers, and three toggles: U (UPO skeleton), G (ghost), F (force field). It also shows live capture, HOLD/RUN and EXPORT.
- **Canvas:** press and drag to drop a fresh droplet of 65,536 states; the drag radius sets its size ε. Click an orbit to make it the control target. Keys: Space pauses, R reseeds onto the attractor.
