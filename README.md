# CHRONOS

A simulated steel strip hangs between two magnets on a shaking table. Its motion is chaotic. Two controllers, a small neural network and classical control, try to hold it on one repeating path using very small pushes. The AI is good at getting the strip there, the math at keeping it there. AI + math uses each for its own part.

In technical terms: chaos control in the forced double-well Duffing oscillator with SAC, periodic LQR and a hybrid of the two.

Live demo: https://devansh-gr.github.io/CHRONOS/ (the lab, with every control: https://devansh-gr.github.io/CHRONOS/lab/)  
Technical note: [paper/chronos_note.pdf](paper/chronos_note.pdf)

    x'' + δx' + αx + βx³ = γ cos(ωt) + u(t),   |u| ≤ u_max,   δ = 0.3, α = −1, β = 1, γ = 0.5, ω = 1.2

Capping the control at 6% of the driving force, a small neural network trained with soft actor-critic captures 87.5% of 1,000 chaotic starting states. Add a little noise and that falls to 2.6%. Letting classical control take over close to the target brings it back to 80.2%, with no retraining.

![The demo during a shake: AI alone on the left, AI + math on the right](frontend/public/og.png)

## Run

    ./dev.sh

You need Node and [uv](https://docs.astral.sh/uv/). This starts the engine on `127.0.0.1:8765` and the frontend on `localhost:5173`, with the lab at `localhost:5173/lab/`. The frontend needs no server: it reads everything (orbits, gains, policy weights, benchmark) from `public/preset_default.json`, which `server.py --export` writes. `npm run build` gives a static site that runs anywhere, and every push to main deploys it to GitHub Pages.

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
| 0.15, 0.01 | 28.9% | 100% (1.69 T) | 100% (1.39 T) | not trained | 100% (1.39 T) |
| 0.15, 0.02 | 6.6% | 100% (1.70 T) | 99.8% (1.40 T) | not trained | 100% (1.39 T) |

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

## Why the AI lets go

With no noise, the AI alone settles near the target and never quite on it. It circles 0.018 to 0.034 away, 0.023 on average, and the limit for "on target" is 0.05. LQR and the hybrid settle on the target itself, to four decimals. So when the noise starts, the AI has already used up almost half of its margin.

We shook 600 settled strips for 7 beats at σ = 0.01. At the end, 80% of the AI's strips were within 0.05 at that instant, but only 5% had stayed there for 5 beats. For LQR it was 100% and 95%, for the hybrid 100% and 100%. The AI's strips stay close and keep slipping out.

The hybrid holds because LQR does the holding. The AI's part is getting strips there. The hybrid also uses stiffer LQR gains (R = 0.1) than LQR alone does at σ = 0 and 0.01 (R = 10), and that tuning is the whole difference between them once strips have settled. After a 7-beat shake at σ = 0.01, 0.014 and 0.02, the hybrid kept 100.0, 97.8 and 60.0% of 65,536 settled strips, against 95.7, 63.1 and 13.0% for LQR with R = 10 (`frontend/src/site/proof/survival.json`). LQR with R = 0.1 matched the hybrid to within 0.2 points. LQR updates its push at every solver step (256 per beat) and SAC every 8th step (32). That is not what decides the result: with everything limited to 32, on 1,000 starts, the hybrid scored 86.9, 79.2 and 29.7% at σ = 0, 0.01 and 0.02, against 87.0, 78.2 and 35.2% in the same run at full rate (`node launch/update_rate.mjs test`).

As a check on the offset, we gave the hybrid's LQR law the AI's offset path to hold in place of the target. It kept about 32% of its strips through the same 7 beats.

This is one trained network. Another one could settle closer or farther away.

## The page

Everything that moves is computed in the browser from the equation above. Top to bottom:

- The machine. 65,536 strips a side: AI alone or math alone on the left, AI + math on the right, each writing on moving paper. Once they have settled, hold the button to shake both sides at σ = 0.01. Both sides get the same kicks.
- Now you try. You get one strip and the same small pushes as the controllers.
- Why the AI lets go. The view rides along with the target, so the offset is visible, and so is the handover from AI to math.
- The shape of chaos. Position against speed with no pushes, and the target loop inside it. You can release two strips 0.001 apart and watch them part.
- The test. The benchmark table above as a chart, plus a map of 180 other shakes, by strength and length, that shows where each controller lets go.
- How it works. The equation, the controllers, the rules, the limits and the sources.

The page uses its own plain words. In terms of this README:

| On the page | Here |
|---|---|
| strip | one simulated state |
| target | the unstable periodic orbit P1-C |
| beat | one forcing period, T = 2π/ω |
| push | the control force u |
| shake, noise | random kicks to the velocity, σ |
| on target for 5 beats | captured: within 0.05 for the last 5 T |
| AI alone, math alone, AI + math | SAC clean, LQR, HYBRID |

On the machine, blue means on target for the last 5 beats and red means not. In "Now you try", blue means on target right now.

- The shake is a different test from the benchmark. It hits strips that have already settled, for a few seconds. The benchmark applies noise from the first step to 1,000 states spread over the attractor, so the two sets of percentages are not comparable.
- The browser solver is checked against Python. Over 65,536 attractor states, all 12 combinations of controller (LQR, SAC clean, SAC robust, HYBRID) and noise (0, 0.01, 0.02) land inside the Python benchmark's 95% intervals. Numbers are in `launch/gpu_parity.json`.
- The default starting point, (−0.517, 0.466), was chosen from 375 candidates on the attractor because a 100-strip run from it landed near the benchmark. The starting point changes the result. Over 12 random clouds of radius 0.03, at 24 T, the hybrid locked 79 to 100% with no noise against 33 to 60% for LQR. At σ = 0.01 it was 68 to 92% against 38 to 61%, with pure SAC at about 3%.
- The motion of each strip's tip is computed. The metal frame, and the curve of the strip between clamp and tip, are drawn.
- The machine follows a published rebuild of the Moon and Holmes experiment: J. I. Tam and P. Holmes, "Revisiting a magneto-elastic strange attractor", Journal of Sound and Vibration 333, 1767-1780 (2014), https://doi.org/10.1016/j.jsv.2013.11.022. The pushes are our addition and exist only in simulation.

`/lab/` is the workbench. It has the flow, a once-per-beat strobe, maps of which starts get on target, side-by-side comparison, delayed feedback, all seven orbits and every parameter. It uses the Python engine for non-default parameters and falls back to the static preset without it. In the flow and strobe views it counts a strip as on target after 1 beat instead of 5.

## Limits

This is one simulated oscillator with perfect state measurements and a known model. It has not been tested with sensor noise, model error or hardware. At σ = 0.02 with u_max = 0.03, the best controller here captures 37.3%.

## Fonts

Familjen Grotesk and Ysabeau Office, both under the SIL Open Font License 1.1.
