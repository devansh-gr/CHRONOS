"""Where each controller settles without noise: distance to the target orbit over one period, on the 1,000 test states.

    .venv/bin/python settled_offset.py          # quoted in Section 6.1 of paper/chronos_note.pdf
"""
import json

import numpy as np
import torch

from benchmark import ART, COUNT, IC_SEED, hybrid_tables, sac_policy
from chronos.torch_env import REPEAT, Duffing, attractor_states

SETTLE = 120  # periods before the recorded one

phys = json.loads((ART / "physics_default.json").read_text())
p, n = phys["params"], phys["steps_per_period"]
prm = (p["d"], p["a"], p["b"], p["g"], p["w"])
orbit = np.array(next(o for o in phys["orbits"] if o["id"] == "P1-C")["samples"])
hyb = json.loads((ART / "benchmark_summary.json").read_text())["hybrid"]["0.03"]
policy = sac_policy(ART / "sac_policy_p1_umax0.03_clean.json")
K, P = (torch.as_tensor(a, dtype=torch.float64) for a in hybrid_tables(orbit, n, prm, hyb["R"]))
ics = attractor_states(prm, COUNT, n, seed=IC_SEED)

for name in ("SAC_CLEAN", "HYBRID"):
    env = Duffing(prm, orbit, n, 0.03, dtype=torch.float64)
    env.reset(ics[:, 0], ics[:, 1])
    inside, rec = torch.zeros(COUNT, dtype=torch.bool), []
    for k in range((SETTLE + 1) * n):
        e = env.error()
        if k % n == 0 and k // n in (25, 40, 60, SETTLE):
            d = e.norm(dim=-1)
            print(f"{name:10s} {k // n:4d} T: {int((d < 0.05).sum())} within 0.05, their mean error at phase 0 {float(d[d < 0.05].mean()):.3g}")
        if k >= SETTLE * n:
            rec.append(e.norm(dim=-1))
        if k % REPEAT == 0:
            u = env.umax * policy(env.obs())
        f = u
        if name == "HYBRID":
            Pk = P[k % n]
            lev = Pk[0, 0] * e[:, 0] ** 2 + 2 * Pk[0, 1] * e[:, 0] * e[:, 1] + Pk[1, 1] * e[:, 1] ** 2
            inside = torch.where(inside, lev <= hyb["r_exit"] ** 2, lev <= hyb["r"] ** 2)
            f = torch.where(inside, (-(e * K[k % n]).sum(-1)).clamp(-env.umax, env.umax), u)
        env.step(f)
    d = torch.stack(rec)
    ok = d.max(0).values < 0.05
    print(f"{name:10s} settled {int(ok.sum())} of {COUNT}; error over the period: min {float(d[:, ok].min()):.4f}, mean {float(d[:, ok].mean()):.4f}, max {float(d[:, ok].max()):.4f}")
