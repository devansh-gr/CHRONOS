"""Milestone 2 benchmark: NONE, PYRAGAS, LQR and SAC on the same plant, initial states, cap and noise.

All runs use chronos.torch_env in float64: RK4, h = T/256, 25 T from 1,000 states on the chaotic attractor at
phase 0 (a seed disjoint from SAC's training and validation states). Pyragas and LQR update u every RK4 step;
SAC every 8 steps (T/32), as trained. Pyragas gain and LQR control weight are each tuned over a grid and the best
setting is reported, so the baselines are not handicapped.

Metrics (target orbit x*(phi), tolerance 0.05):
  capture        ||e(t)|| < 0.05 for every step of the last 5 T; 95% Wilson interval
  settling       start of the final uninterrupted stretch inside tolerance, in periods (captured runs, median)
  effort         integral of u^2 dt over 25 T (mean over all runs)
  RMSE           sqrt(mean ||e||^2) over the whole horizon (all runs)

    .venv/bin/python benchmark.py
"""
import json
import math
import time
from pathlib import Path

import numpy as np
import torch

from chronos.control import periodic_lqr, wilson
from chronos.torch_env import CAPTURE_TOL, REPEAT, Duffing, attractor_states

ART = Path(__file__).parent / "exported_artifacts"
PERIODS, HOLD, COUNT, IC_SEED = 25, 5, 1000, 2024
torch.set_num_threads(8)


def sac_policy(path):
    w = json.loads(Path(path).read_text())
    W = [torch.tensor(w[k], dtype=torch.float64) for k in ("W1", "b1", "W2", "b2", "W3", "b3")]

    def act(o):
        h = torch.tanh(o @ W[0].T + W[1])
        h = torch.tanh(h @ W[2].T + W[3])
        return torch.tanh(h @ W[4].T + W[5])[:, 0]
    return act


def rollout(env, ics, ctrl, kp=None, K=None, policy=None, partner=None):
    env.reset(ics[:, 0], ics[:, 1])
    m, n = len(ics), env.n
    last_bad = torch.zeros(m, dtype=torch.long)
    last_bad_partner = torch.zeros(m, dtype=torch.long)
    effort = torch.zeros(m, dtype=torch.float64)
    sq = torch.zeros(m, dtype=torch.float64)
    hist = torch.zeros(n, m, dtype=torch.float64)  # velocity one period ago (Pyragas, period-1 target)
    Kt = None if K is None else torch.as_tensor(K, dtype=torch.float64)
    u = torch.zeros(m, dtype=torch.float64)
    for k in range(PERIODS * n):
        if ctrl == "pyragas":
            u = (kp * (hist[k % n] - env.v)).clamp(-env.umax, env.umax) if k >= n else torch.zeros(m, dtype=torch.float64)
            hist[k % n] = env.v
        elif ctrl == "lqr":
            e = env.error()
            u = (-(e * Kt[k % env.L]).sum(-1)).clamp(-env.umax, env.umax)
        elif ctrl == "sac" and k % REPEAT == 0:
            u = env.umax * policy(env.obs())
        env.step(u)
        effort += u ** 2 * env.h
        en = env.error().norm(dim=-1)
        sq += en ** 2
        last_bad[en >= CAPTURE_TOL] = env.k
        if partner is not None:
            p = partner[env.k % len(partner)]
            last_bad_partner[torch.hypot(env.x - p[0], env.v - p[1]) >= CAPTURE_TOL] = env.k
    settle = last_bad.double() / n
    cap = settle <= PERIODS - HOLD
    k = int(cap.sum())
    out = {"capture": k / m, "captured": k, "trials": m, "ci95": wilson(k, m),
           "median_settle_T": float(settle[cap].median()) if k else None,
           "p90_settle_T": float(settle[cap].quantile(0.9)) if k else None,
           "mean_effort": float(effort.mean()), "rmse": float((sq / (PERIODS * n)).mean().sqrt())}
    if partner is not None:
        out["captured_on_partner"] = int(((last_bad_partner.double() / n) <= PERIODS - HOLD).sum())
    return out


def compare(prm, n, orbit, partner, umax, sigma, seed, sac_path, ics):
    env = Duffing(prm, orbit, n, umax, sigma=sigma, dtype=torch.float64, seed=seed)
    rows = {"NONE": rollout(env, ics, "none")}
    tune = {}
    best = None
    for kp in (0.25, 0.5, 1.0, 1.5, 2.0, 3.0):
        r = rollout(env, ics, "pyragas", kp=kp, partner=partner)
        tune[f"K={kp}"] = r["capture"]
        if best is None or r["capture"] > best[1]["capture"]:
            best = (kp, r)
    rows["PYRAGAS"] = {**best[1], "gain": best[0], "tuning": tune}
    tune, best = {}, None
    for R in (0.1, 1.0, 10.0):
        Kt, mcl, _ = periodic_lqr(orbit, n, prm, q=(1.0, 1.0), r=R, tol=1e-8, max_sweeps=2000)
        r = rollout(env, ics, "lqr", K=Kt)
        tune[f"R={R}"] = r["capture"]
        if best is None or (r["capture"], -(r["median_settle_T"] or 99)) > (best[1]["capture"], -(best[1]["median_settle_T"] or 99)):
            best = (R, r)
    rows["LQR"] = {**best[1], "R": best[0], "Q": [1.0, 1.0], "tuning": tune}
    if sac_path and Path(sac_path).exists():
        rows["SAC"] = {**rollout(env, ics, "sac", policy=sac_policy(sac_path)), "policy": Path(sac_path).name}
    else:
        rows["SAC"] = None
    return rows


def main():
    t0 = time.time()
    phys = json.loads((ART / "physics_default.json").read_text())
    p = phys["params"]
    prm = (p["d"], p["a"], p["b"], p["g"], p["w"])
    n = phys["steps_per_period"]
    orbs = {o["id"]: o for o in phys["orbits"]}
    target, partner = np.array(orbs["P1-C"]["samples"]), torch.tensor(orbs["P1-B"]["samples"], dtype=torch.float64)
    ics = attractor_states(prm, COUNT, n, seed=IC_SEED)
    results = []
    for umax, sac in ((0.15, ART / "sac_policy_p1.json"), (0.03, ART / "sac_policy_p1_umax0.03.json")):
        for sigma in (0.0, 0.01):
            rows = compare(prm, n, target, partner, umax, sigma, 7, sac, ics)
            results.append({"u_max": umax, "sigma": sigma, "controllers": rows})
            print(f"\nu_max = {umax}, sigma = {sigma}")
            print(f"  {'':8s} {'capture':>8s} {'95% CI':>15s} {'median ts':>10s} {'p90 ts':>8s} {'effort':>8s} {'RMSE':>7s}  setting")
            for name, r in rows.items():
                if r is None:
                    print(f"  {name:8s} not trained"); continue
                ci = f"[{r['ci95'][0]:.3f}, {r['ci95'][1]:.3f}]"
                ts = "-" if r["median_settle_T"] is None else f"{r['median_settle_T']:.2f} T"
                p90 = "-" if r["p90_settle_T"] is None else f"{r['p90_settle_T']:.2f}"
                extra = {"PYRAGAS": lambda: f"K = {r['gain']}, {r['captured_on_partner']} captured on partner P1-B",
                         "LQR": lambda: f"Q = I, R = {r['R']}", "SAC": lambda: r["policy"]}.get(name, lambda: "")()
                print(f"  {name:8s} {r['capture']*100:7.1f}% {ci:>15s} {ts:>10s} {p90:>8s} {r['mean_effort']:8.4f} {r['rmse']:7.4f}  {extra}")
    summary = {"target": "P1-C", "partner": "P1-B", "horizon_T": PERIODS, "hold_T": HOLD, "tolerance": CAPTURE_TOL,
               "initial_states": f"{COUNT} on the attractor at phase 0, seed {IC_SEED}", "integrator": f"RK4 float64, h = T/{n}",
               "sac_decision_interval": f"T/{n // REPEAT}", "results": results, "seconds": time.time() - t0}
    (ART / "benchmark_summary.json").write_text(json.dumps(summary, indent=1))
    print(f"\nwrote {ART / 'benchmark_summary.json'} in {time.time() - t0:.0f} s")


if __name__ == "__main__":
    main()
