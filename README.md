# CHRONOS · Plate 01 · The Fold

This is a GPU lab for chaos control in the forced double-well Duffing oscillator.

    x'' + δx' + αx + βx³ = γ cos(ωt) + u(t),   |u| ≤ u_max,   δ = 0.3, α = −1, β = 1, γ = 0.5, ω = 1.2

The browser integrates 65,536 states at once in WebGL2 fragment shaders, alongside an uncontrolled ghost ensemble started from the same states. Five controllers run on the GPU: none, Pyragas delayed feedback, periodic LQR, a Soft Actor-Critic policy trained in PyTorch, and a hybrid that hands the SAC policy over to LQR near the target. All of them use the same RK4 scheme as the Python engine, h = T/256.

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
- The COMPARE basin covers the whole box [−2, 2]², and SAC was only trained on attractor states. Off the attractor it extrapolates, so basin percentages read lower than the benchmark (LQR 57.8%, HYBRID 87.5%) and the two sets of numbers should not be mixed. The plate draws the attractor section over the basin to show where SAC was trained.

## Plate controls

- **Top rail:** drag any number sideways to scrub it, or click it to type a value. The ⫶ glyph next to γ opens the bifurcation strip. The rail also switches between the FLOW, STROBE, BASIN and COMPARE modes.
- **COMPARE:** pick any two controllers for the left and right halves.
- **Bottom rail:** controller (HYBRID by default; in HYBRID with U on, the cobalt ellipse is the LQR handoff region and the dashed one is where control returns to SAC), SAC variant (robust or clean), Pyragas gain K, target orbit with its Floquet multipliers, and three toggles: U (UPO skeleton), G (ghost), F (force field). It also shows live capture, HOLD/RUN and EXPORT.
- **Canvas:** press and drag to drop a fresh droplet of 65,536 states; the drag radius sets its size ε. Click an orbit to make it the control target. Keys: Space pauses, R reseeds onto the attractor.
