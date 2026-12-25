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
  HYBRID         SAC_CLEAN outside the normalised Riccati ellipsoid e' P^(phi) e <= r^2, periodic LQR inside;
                 P^ = P / mean eigenvalue of P over the orbit, exit at (1.25 r)^2 (hysteresis). R and r are tuned on
                 1,000 validation states (seed 99, disjoint from the test states), averaged over sigma in {0, 0.01, 0.02}
  settled_by     fraction of runs whose final in-tolerance stretch starts by 5, 10, 15, 20 T (and holds to 25 T);
                 the 20 T value is the capture rate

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


def rollout(env, ics, ctrl, kp=None, K=None, policy=None, partner=None, P=None, r=None, periods=PERIODS):
    env.reset(ics[:, 0], ics[:, 1])
    m, n = len(ics), env.n
    last_bad = torch.zeros(m, dtype=torch.long)
    last_bad_partner = torch.zeros(m, dtype=torch.long)
    effort = torch.zeros(m, dtype=torch.float64)
    sq = torch.zeros(m, dtype=torch.float64)
    hist = torch.zeros(n, m, dtype=torch.float64)  # velocity one period ago (Pyragas, period-1 target)
    Kt = None if K is None else torch.as_tensor(K, dtype=torch.float64)
    u = torch.zeros(m, dtype=torch.float64)
    inside = torch.zeros(m, dtype=torch.bool)
    Pt = None if P is None else torch.as_tensor(P, dtype=torch.float64)
    u_sac = torch.zeros(m, dtype=torch.float64)
    curve, inst = [], []
    for k in range(periods * n):
        if ctrl == "pyragas":
            u = (kp * (hist[k % n] - env.v)).clamp(-env.umax, env.umax) if k >= n else torch.zeros(m, dtype=torch.float64)
            hist[k % n] = env.v
        elif ctrl == "lqr":
            e = env.error()
            u = (-(e * Kt[k % env.L]).sum(-1)).clamp(-env.umax, env.umax)
        elif ctrl == "sac" and k % REPEAT == 0:
            u = env.umax * policy(env.obs())
        elif ctrl == "hybrid":
            e = env.error()
            if k % REPEAT == 0:
                u_sac = env.umax * policy(env.obs())
            Pk = Pt[k % env.L]
            lev = Pk[0, 0] * e[:, 0] ** 2 + 2 * Pk[0, 1] * e[:, 0] * e[:, 1] + Pk[1, 1] * e[:, 1] ** 2
            inside = torch.where(inside, lev <= (1.25 * r) ** 2, lev <= r ** 2)
            u = torch.where(inside, (-(e * Kt[k % env.L]).sum(-1)).clamp(-env.umax, env.umax), u_sac)
        env.step(u)
        effort += u ** 2 * env.h
        en = env.error().norm(dim=-1)
        sq += en ** 2
        last_bad[en >= CAPTURE_TOL] = env.k
        if partner is not None:
            p = partner[env.k % len(partner)]
            last_bad_partner[torch.hypot(env.x - p[0], env.v - p[1]) >= CAPTURE_TOL] = env.k
        if env.k % n == 0:  # end of a period: fraction locked under the benchmark rule, and instantaneously
            curve.append(float(((env.k - last_bad) >= HOLD * n).double().mean()))
            inst.append(float((en < CAPTURE_TOL).double().mean()))
    settle = last_bad.double() / n
    cap = settle <= periods - HOLD
    k = int(cap.sum())
    out = {"settled_by": {f"{H}T": float((settle <= H).double().mean()) for H in (5, 10, 15, 20)},
           "capture": k / m, "captured": k, "trials": m, "ci95": wilson(k, m),
           "median_settle_T": float(settle[cap].median()) if k else None,
           "p90_settle_T": float(settle[cap].quantile(0.9)) if k else None,
           "mean_effort": float(effort.mean()), "rmse": float((sq / (periods * n)).mean().sqrt()),
           "curve": curve, "curve_instant": inst}
    if partner is not None:
        out["captured_on_partner"] = int(((last_bad_partner.double() / n) <= PERIODS - HOLD).sum())
    return out


def hybrid_tables(orbit, n, prm, R):
    Kt, _, _, P = periodic_lqr(orbit, n, prm, q=(1.0, 1.0), r=R, tol=1e-8, max_sweeps=2000, return_P=True)
    return Kt, P / np.linalg.eigvalsh(P).mean()


def tune_hybrid(prm, n, orbit, umax, sac_path, val_ics):
    pol, grid = sac_policy(sac_path), {}
    for R in (0.1, 1.0, 10.0):
        Kt, Pn = hybrid_tables(orbit, n, prm, R)
        for r in (0.10, 0.15, 0.20, 0.25, 0.30):
            caps = [rollout(Duffing(prm, orbit, n, umax, sigma=s, dtype=torch.float64, seed=3), val_ics, "hybrid",
                            K=Kt, P=Pn, r=r, policy=pol)["capture"] for s in (0.0, 0.01, 0.02)]
            grid[f"R={R},r={r}"] = {"captures": caps, "mean": float(np.mean(caps))}
    best = max(grid, key=lambda k: grid[k]["mean"])
    R, r = (float(x.split("=")[1]) for x in best.split(","))
    return {"R": R, "r": r, "r_exit": 1.25 * r, "validation": grid}


def compare(prm, n, orbit, partner, umax, sigma, seed, sac_paths, ics, hybrid=None):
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
    for name, path in sac_paths.items():
        rows[name] = {**rollout(env, ics, "sac", policy=sac_policy(path)), "policy": Path(path).name} if Path(path).exists() else None
    if hybrid:
        Kt, Pn = hybrid_tables(orbit, n, prm, hybrid["R"])
        rows["HYBRID"] = {**rollout(env, ics, "hybrid", K=Kt, P=Pn, r=hybrid["r"], policy=sac_policy(sac_paths["SAC_CLEAN"])),
                          "R": hybrid["R"], "r": hybrid["r"]}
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
    policies = {0.15: {"SAC_CLEAN": ART / "sac_policy_p1.json"},
                0.03: {"SAC_CLEAN": ART / "sac_policy_p1_umax0.03_clean.json", "SAC_ROBUST": ART / "sac_policy_p1_umax0.03_robust.json"}}
    val_ics = attractor_states(prm, COUNT, n, seed=99)
    hyb = {u: tune_hybrid(prm, n, target, u, policies[u]["SAC_CLEAN"], val_ics) for u in (0.03, 0.15)}
    for u, h in hyb.items():
        print(f"HYBRID at u_max {u}: chose R = {h['R']}, r = {h['r']} (validation mean capture {h['validation'][f'R={h[chr(82)]},r={h[chr(114)]}']['mean']:.3f})")
    for umax in (0.03, 0.15):
        sac = policies[umax]
        for sigma in (0.0, 0.01, 0.02):
            rows = compare(prm, n, target, partner, umax, sigma, 7, sac, ics, hybrid=hyb[umax])
            results.append({"u_max": umax, "sigma": sigma, "controllers": rows})
            print(f"\nu_max = {umax}, sigma = {sigma}")
            print(f"  {'':10s} {'5T':>6s} {'10T':>6s} {'15T':>6s} {'capture':>8s} {'95% CI':>15s} {'median ts':>10s} {'effort':>8s} {'RMSE':>7s}  setting")
            for name, r in rows.items():
                if r is None:
                    print(f"  {name:10s} not trained"); continue
                ci = f"[{r['ci95'][0]:.3f}, {r['ci95'][1]:.3f}]"
                ts = "-" if r["median_settle_T"] is None else f"{r['median_settle_T']:.2f} T"
                sb = " ".join(f"{r['settled_by'][h]*100:5.1f}%" for h in ("5T", "10T", "15T"))
                extra = {"PYRAGAS": lambda: f"K = {r['gain']}, {r['captured_on_partner']} captured on partner P1-B",
                         "LQR": lambda: f"Q = I, R = {r['R']}", "HYBRID": lambda: f"SAC_CLEAN + LQR R = {r['R']}, r = {r['r']}"}.get(name, lambda: r.get("policy", ""))()
                print(f"  {name:10s} {sb} {r['capture']*100:7.1f}% {ci:>15s} {ts:>10s} {r['mean_effort']:8.4f} {r['rmse']:7.4f}  {extra}")
    summary = {"target": "P1-C", "partner": "P1-B", "horizon_T": PERIODS, "hold_T": HOLD, "tolerance": CAPTURE_TOL,
               "initial_states": f"{COUNT} on the attractor at phase 0, seed {IC_SEED}", "integrator": f"RK4 float64, h = T/{n}",
               "sac_decision_interval": f"T/{n // REPEAT}", "hybrid": hyb, "results": results, "seconds": time.time() - t0}
    (ART / "benchmark_summary.json").write_text(json.dumps(summary, indent=1))
    print(f"\nwrote {ART / 'benchmark_summary.json'} in {time.time() - t0:.0f} s")


CURVE_T = 40


def curves():
    """Capture fraction at the end of every period 1..40 T (u_max 0.03), merged into benchmark_summary.json.
    Same 1,000 test states and settings as the headline table; each controller gets a fresh noise stream
    (seed 7), so at sigma > 0 the 25 T value is an independent repeat of the table, not the same draw."""
    t0 = time.time()
    phys = json.loads((ART / "physics_default.json").read_text())
    p, n = phys["params"], phys["steps_per_period"]
    prm = (p["d"], p["a"], p["b"], p["g"], p["w"])
    target = np.array(next(o for o in phys["orbits"] if o["id"] == "P1-C")["samples"])
    summ = json.loads((ART / "benchmark_summary.json").read_text())
    ics = attractor_states(prm, COUNT, n, seed=IC_SEED)
    hyb = summ["hybrid"]["0.03"]
    Kh, Ph = hybrid_tables(target, n, prm, hyb["R"])
    out = {"u_max": 0.03, "periods": CURVE_T, "rule": f"||e|| < {CAPTURE_TOL} held for the last {HOLD} T",
           "note": "fresh noise stream per controller (seed 7); same initial states as the table", "by_sigma": {}}
    for row in (r for r in summ["results"] if r["u_max"] == 0.03):
        sigma = row["sigma"]
        Kl, _, _ = periodic_lqr(target, n, prm, q=(1.0, 1.0), r=row["controllers"]["LQR"]["R"], tol=1e-8, max_sweeps=2000)
        env = lambda: Duffing(prm, target, n, 0.03, sigma=sigma, dtype=torch.float64, seed=7)
        runs = {"LQR": rollout(env(), ics, "lqr", K=Kl, periods=CURVE_T),
                "SAC_CLEAN": rollout(env(), ics, "sac", policy=sac_policy(ART / "sac_policy_p1_umax0.03_clean.json"), periods=CURVE_T),
                "SAC_ROBUST": rollout(env(), ics, "sac", policy=sac_policy(ART / "sac_policy_p1_umax0.03_robust.json"), periods=CURVE_T),
                "HYBRID": rollout(env(), ics, "hybrid", K=Kh, P=Ph, r=hyb["r"], policy=sac_policy(ART / "sac_policy_p1_umax0.03_clean.json"), periods=CURVE_T)}
        out["by_sigma"][str(sigma)] = {k: {"locked": [round(x, 4) for x in v["curve"]], "instant": [round(x, 4) for x in v["curve_instant"]]} for k, v in runs.items()}
        print(f"sigma {sigma}: " + "  ".join(f"{k} 25T {100 * v['curve'][24]:.1f}% (table {100 * row['controllers'][k]['capture']:.1f}%) 40T {100 * v['curve'][39]:.1f}%" for k, v in runs.items()))
    summ["curves_40T"] = out
    (ART / "benchmark_summary.json").write_text(json.dumps(summ, indent=1))
    print(f"merged curves_40T in {time.time() - t0:.0f} s")


if __name__ == "__main__":
    import sys
    curves() if "--curves" in sys.argv else main()
