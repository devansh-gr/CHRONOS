"""Milestone 1 gate: verify the default Duffing preset is chaotic and solve its UPOs, Floquet structure and
periodic LQR gains. Every assertion must pass. Writes exported_artifacts/physics_default.json.

    .venv/bin/python verify_physics.py
"""
import json
import math
import time
from pathlib import Path

import numpy as np

from chronos import kernels as K
from chronos.control import orbit_samples, periodic_lqr
from chronos.orbits import N_SHOOT, find_orbits, monodromy_dop853

N = N_SHOOT  # 256 RK4 steps per forcing period, shared with the GPU integrator
PRM = dict(d=0.30, a=-1.00, b=1.00, g=0.50, w=1.20)
UMAX = 0.15
LQR_Q, LQR_R = (1.0, 1.0), 1.0
OUT = Path(__file__).parent / "exported_artifacts"


def tup(**over):
    p = {**PRM, **over}
    return p["d"], p["a"], p["b"], p["g"], p["w"]


def lyapunov(g, runs=4, periods=2000, transient=200):
    rng = np.random.default_rng(1)
    lam = [K.benettin(x0, v0, transient, periods, N, *tup(g=g))[-1] for x0, v0 in rng.uniform([-1.2, -0.8], [1.2, 0.8], (runs, 2))]
    return float(np.mean(lam)), float(np.std(lam, ddof=1) / math.sqrt(runs)), lam


def check(cond, msg):
    print(("  PASS  " if cond else "  FAIL  ") + msg)
    assert cond, msg


def main():
    t0 = time.time()
    T = 2 * math.pi / PRM["w"]
    print(f"Forced Duffing, delta={PRM['d']} alpha={PRM['a']} beta={PRM['b']} gamma={PRM['g']} omega={PRM['w']}, T={T:.9f}")
    print(f"Integrator: classical RK4, h = T/{N}\n")

    # integrator order against DOP853
    from scipy.integrate import solve_ivp
    d, a, b, g, w = tup()
    ref = solve_ivp(lambda t, y: [y[1], -d * y[1] - a * y[0] - b * y[0] ** 3 + g * math.cos(w * t)], (0, T), [0.1, 0.0],
                    method="DOP853", rtol=1e-13, atol=1e-14).y[:, -1]
    e1 = np.linalg.norm(np.array(K.stroboscopic(0.1, 0.0, 1, N, d, a, b, g, w)) - ref)
    e2 = np.linalg.norm(np.array(K.stroboscopic(0.1, 0.0, 1, 2 * N, d, a, b, g, w)) - ref)
    print("1. Integrator")
    check(e1 < 1e-6, f"one-period error vs DOP853 = {e1:.2e}; at h/2 {e2:.2e}; observed order {math.log2(e1 / e2):.2f}")

    print("\n2. Largest Lyapunov exponent (Benettin, renormalised every T, 4 runs x 2000 T after 200 T transient)")
    lam5, se5, runs5 = lyapunov(0.50)
    lam2, se2, runs2 = lyapunov(0.20)
    check(lam5 > 0.08, f"gamma=0.50: lambda_1 = {lam5:.4f} +- {se5:.4f} (runs {', '.join(f'{x:.4f}' for x in runs5)})")
    check(lam2 < 0, f"gamma=0.20: lambda_1 = {lam2:.4f} +- {se2:.4f} (period-1 attractor)")

    print("\n3. Unstable periodic orbits (Newton shooting on P(s) = Phi_pT(s) - s, symmetric partners added)")
    orbs = find_orbits(tup())
    out_orbits = []
    for o in orbs:
        p = o["period"]
        _, M = monodromy_dop853(o["s"], p, tup())
        mu, vec = np.linalg.eig(M)
        order = np.argsort(-np.abs(mu))
        mu, vec = mu[order], vec[:, order]
        real = bool(np.all(np.abs(mu.imag) < 1e-9))
        det_target = math.exp(-PRM["d"] * p * T)
        check(o["residual_rk4"] < 1e-10, f"{o['id']}  s = ({o['s'][0]: .9f}, {o['s'][1]: .9f})  ||P(s)|| = {o['residual_rk4']:.1e}")
        check(abs(mu[0]) > 1, f"{o['id']}  mu_1 = {mu[0].real: .6f}, mu_2 = {mu[1].real: .6f}  (|mu_1| > 1: unstable)")
        check(abs(abs(mu[0] * mu[1]) - det_target) < 1e-6 * det_target,
              f"{o['id']}  |mu_1 mu_2| = {abs(mu[0] * mu[1]):.9f}, exp(-delta p T) = {det_target:.9f}")
        if real and mu[0].real > 1:
            verdict = "VIOLATES Pyragas odd-number limitation: one real multiplier > +1, delayed feedback cannot stabilize it"
        elif real and mu[0].real < -1:
            verdict = "flip saddle (mu_1 < -1): admissible for Pyragas delayed feedback"
        else:
            verdict = "complex unstable pair: no odd-number obstruction"
        print(f"        {o['id']}  {verdict}")
        samples = orbit_samples(o["s"], p, N, tup())
        Kt, mcl, sweeps = periodic_lqr(samples, N, tup(), q=LQR_Q, r=LQR_R, tol=1e-8, max_sweeps=2000)
        check(np.abs(mcl).max() < 1, f"{o['id']}  periodic LQR (Q=I, R={LQR_R}): {sweeps} Riccati sweeps, closed-loop |mu| = "
              f"{', '.join(f'{x:.2e}' for x in np.abs(mcl))}, peak |K| = {np.abs(Kt).max():.3f}")
        out_orbits.append({
            "id": o["id"], "period": p, "s": o["s"].tolist(), "type": o["type"],
            "mu": [float(m.real) for m in mu] if real else [[float(m.real), float(m.imag)] for m in mu],
            "unstable_dir": vec[:, 0].real.tolist(), "stable_dir": vec[:, 1].real.tolist(),
            "pyragas_admissible": not (real and mu[0].real > 1),
            "residual": o["residual_rk4"], "residual_dop853": o["residual_dop853"],
            "samples": np.round(samples, 9).tolist(), "lqr_K": np.round(Kt, 9).tolist(),
            "lqr_closed_loop_mu_abs": [float(x) for x in np.abs(mcl)], "lqr_sweeps": sweeps,
        })
    check(any(o["period"] == 1 for o in orbs) and any(o["period"] == 2 for o in orbs), "period-1 and period-2 UPOs found")

    print("\n4. Bifurcation diagram, gamma in [0.15, 0.65], 600 values, 300 T transient, 120 T recorded")
    gammas = np.linspace(0.15, 0.65, 600)
    P, L = K.bifurcation(gammas, 0.1, 0.0, 300, 120, N, d, a, b, w)
    check(np.all(np.isfinite(P)), f"computed; chaotic fraction (lambda > 0.01) = {np.mean(L > 0.01):.2f}")

    OUT.mkdir(exist_ok=True)
    art = {
        "params": PRM, "T": T, "steps_per_period": N, "u_max_benchmark": UMAX,
        "integrator": {"method": f"RK4, h = T/{N}", "one_period_error": e1, "observed_order": math.log2(e1 / e2)},
        "lyapunov": {"gamma_0.50": {"mean": lam5, "se": se5, "runs": runs5}, "gamma_0.20": {"mean": lam2, "se": se2, "runs": runs2},
                     "method": "Benettin, tangent vector renormalised every T, 4 runs x 2000 T after 200 T transient"},
        "lqr": {"Q": LQR_Q, "R": LQR_R, "tol": 1e-8},
        "orbits": out_orbits,
        "bifurcation": {"gamma": np.round(gammas, 6).tolist(), "x": np.round(P, 5).tolist(), "lambda": np.round(L, 5).tolist()},
    }
    (OUT / "physics_default.json").write_text(json.dumps(art))
    print(f"\nAll assertions passed in {time.time() - t0:.1f} s. Wrote {OUT / 'physics_default.json'}")


if __name__ == "__main__":
    main()
