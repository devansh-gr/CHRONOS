"""Milestone 2: Soft Actor-Critic for chaos targeting of a period-1 UPO of the forced Duffing oscillator.

Plant: chronos.torch_env (RK4, h = T/256). The policy acts every REPEAT = 8 steps (T/32) and holds u in between.
Observation (6): [x, v, sin phi, cos phi, x - x*(phi), v - v*(phi)].
Actor: 6 -> 32 -> 32 -> (mean, log_std), tanh hidden. Deployed policy u = umax * tanh(mean), which is the
6 -> 32 -> 32 -> 1 network exported to JSON. Twin critics 7 -> 256 -> 256 -> 1, automatic entropy tuning.
Reward per decision: -||e|| + 1[||e|| < 0.05] - 0.02 (u/umax)^2, e measured after the 8 held steps.
Episodes: 25 T from states sampled on the chaotic attractor at phase 0 (truncation, so values bootstrap).

    .venv/bin/python train_sac.py --umax 0.15 --orbit P1-C
    .venv/bin/python train_sac.py --umax 0.03 --robust --init exported_artifacts/sac_policy_p1_umax0.03_clean.json

--robust: per trajectory, sigma = 0 with probability 0.25 else sigma ~ U(0, 0.02); 25% of trajectories start near
the target (||e_0|| < 0.15) and 75% on the attractor. Checkpoints are selected on mean held-out capture over
sigma in {0, 0.01}.
"""
import argparse
import copy
import json
import math
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

from chronos.torch_env import CAPTURE_TOL, REPEAT, Duffing, attractor_states

ART = Path(__file__).parent / "exported_artifacts"
torch.set_num_threads(8)


class Actor(nn.Module):
    def __init__(self):
        super().__init__()
        self.l1, self.l2, self.l3 = nn.Linear(6, 32), nn.Linear(32, 32), nn.Linear(32, 2)

    def forward(self, o):
        h = torch.tanh(self.l2(torch.tanh(self.l1(o))))
        mean, log_std = self.l3(h).unbind(-1)
        return mean, log_std.clamp(-5, 2)

    def sample(self, o):
        mean, log_std = self(o)
        std = log_std.exp()
        z = mean + std * torch.randn_like(mean)
        a = torch.tanh(z)
        logp = (-0.5 * ((z - mean) / std) ** 2 - log_std - 0.5 * math.log(2 * math.pi)) - torch.log(1 - a ** 2 + 1e-6)
        return a, logp

    def act(self, o):
        return torch.tanh(self(o)[0])


def critic():
    return nn.Sequential(nn.Linear(7, 256), nn.ReLU(), nn.Linear(256, 256), nn.ReLU(), nn.Linear(256, 1))


def decide(env, a):
    """Hold u = umax * a for REPEAT steps; return reward and next observation."""
    u = env.umax * a
    for _ in range(REPEAT):
        env.step(u)
    en = env.error().norm(dim=-1)
    r = -en + (en < CAPTURE_TOL).float() - 0.02 * a ** 2
    return r, env.obs()


@torch.no_grad()
def evaluate(actor, prm, orbit, n, umax, ics, periods=25, hold=5, sigma=0.0):
    """Deterministic policy from each initial state. Captured = ||e|| < tol for every step of the last `hold` T.
    Settling time = start of the final uninterrupted stretch inside tol, in periods."""
    env = Duffing(prm, orbit, n, umax, sigma=sigma, dtype=torch.float64, seed=5)
    env.reset(ics[:, 0], ics[:, 1])
    pol = copy.deepcopy(actor).double()
    last_bad = torch.zeros(len(ics), dtype=torch.long)
    for j in range(periods * n // REPEAT):
        a = pol.act(env.obs())
        for _ in range(REPEAT):
            env.step(env.umax * a)
            bad = env.error().norm(dim=-1) >= CAPTURE_TOL
            last_bad[bad] = env.k
    settle = last_bad.double() / n
    cap = settle <= periods - hold
    return float(cap.double().mean()), float(settle[cap].median()) if cap.any() else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--umax", type=float, default=0.15)
    ap.add_argument("--orbit", default="P1-C")
    ap.add_argument("--episodes", type=int, default=120)
    ap.add_argument("--envs", type=int, default=256)
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--robust", action="store_true")
    ap.add_argument("--init", default=None, help="exported policy JSON to warm-start the actor mean head from")
    args = ap.parse_args()
    torch.manual_seed(args.seed)

    phys = json.loads((ART / "physics_default.json").read_text())
    p = phys["params"]
    prm = (p["d"], p["a"], p["b"], p["g"], p["w"])
    n = phys["steps_per_period"]
    orb = next(o for o in phys["orbits"] if o["id"] == args.orbit)
    assert orb["period"] == 1
    orbit = np.array(orb["samples"])

    env = Duffing(prm, orbit, n, args.umax, seed=args.seed)
    pool = attractor_states(prm, 20000, n, seed=11)
    held_out = attractor_states(prm, 256, n, seed=99)

    actor, q1, q2 = Actor(), critic(), critic()
    if args.init:
        w = json.loads(Path(args.init).read_text())
        with torch.no_grad():
            for l, (W, b) in zip((actor.l1, actor.l2), (("W1", "b1"), ("W2", "b2"))):
                l.weight.copy_(torch.tensor(w[W])); l.bias.copy_(torch.tensor(w[b]))
            actor.l3.weight[0].copy_(torch.tensor(w["W3"][0])); actor.l3.bias[0] = w["b3"][0]
    q1t, q2t = copy.deepcopy(q1), copy.deepcopy(q2)
    log_alpha = torch.zeros((), requires_grad=True)
    opt_a = torch.optim.Adam(actor.parameters(), 3e-4)
    opt_q = torch.optim.Adam(list(q1.parameters()) + list(q2.parameters()), 3e-4)
    opt_al = torch.optim.Adam([log_alpha], 3e-4)
    gamma, tau, batch, target_ent = 0.99, 0.005, 1024, -1.0

    cap = 2_000_000
    B_o = torch.zeros(cap, 6); B_a = torch.zeros(cap); B_r = torch.zeros(cap); B_n = torch.zeros(cap, 6)
    size = ptr = 0
    steps_per_ep = 25 * n // REPEAT
    best, best_state, log = (-1, 0), None, []
    t0 = time.time()

    for ep in range(args.episodes):
        rng = np.random.default_rng(ep)
        ics = pool[rng.choice(len(pool), args.envs, replace=False)].copy()
        if args.robust:
            near = rng.random(args.envs) < 0.25
            r_, th = 0.15 * np.sqrt(rng.random(near.sum())), rng.uniform(0, 2 * np.pi, near.sum())
            ics[near] = orbit[0] + np.column_stack((r_ * np.cos(th), r_ * np.sin(th)))
            env.sigma = torch.tensor(np.where(rng.random(args.envs) < 0.25, 0.0, rng.uniform(0, 0.02, args.envs)), dtype=torch.float32)
        env.reset(ics[:, 0], ics[:, 1])
        o = env.obs()
        ret = 0.0
        for s in range(steps_per_ep):
            with torch.no_grad():
                a = torch.rand(args.envs) * 2 - 1 if ep < 2 and not args.init else actor.sample(o)[0]
            r, o2 = decide(env, a)
            idx = (torch.arange(args.envs) + ptr) % cap
            B_o[idx], B_a[idx], B_r[idx], B_n[idx] = o, a, r, o2
            ptr = (ptr + args.envs) % cap
            size = min(size + args.envs, cap)
            o = o2
            ret += float(r.mean())
            if ep < 1 and not args.init:
                continue
            j = torch.randint(0, size, (batch,))
            bo, ba, br, bn = B_o[j], B_a[j, None], B_r[j, None], B_n[j]
            alpha = log_alpha.exp().detach()
            with torch.no_grad():
                an, lpn = actor.sample(bn)
                qn = torch.min(q1t(torch.cat((bn, an[:, None]), -1)), q2t(torch.cat((bn, an[:, None]), -1)))
                y = br + gamma * (qn - alpha * lpn[:, None])
            sa = torch.cat((bo, ba), -1)
            lq = F.mse_loss(q1(sa), y) + F.mse_loss(q2(sa), y)
            opt_q.zero_grad(); lq.backward(); opt_q.step()
            ap_, lp = actor.sample(bo)
            sap = torch.cat((bo, ap_[:, None]), -1)
            la = (alpha * lp[:, None] - torch.min(q1(sap), q2(sap))).mean()
            opt_a.zero_grad(); la.backward(); opt_a.step()
            lal = -(log_alpha * (lp.detach() + target_ent)).mean()
            opt_al.zero_grad(); lal.backward(); opt_al.step()
            with torch.no_grad():
                for net, tgt in ((q1, q1t), (q2, q2t)):
                    for w_, wt in zip(net.parameters(), tgt.parameters()):
                        wt.mul_(1 - tau).add_(tau * w_)
        if ep % 5 == 4 or ep == args.episodes - 1:
            c, st = evaluate(actor, prm, orbit, n, args.umax, held_out)
            cn = evaluate(actor, prm, orbit, n, args.umax, held_out, sigma=0.01)[0] if args.robust else c
            score = ((c + cn) / 2, -(st if st is not None else 99))
            if score > best:
                best, best_state = score, copy.deepcopy(actor.state_dict())
            log.append({"episode": ep + 1, "capture": c, "capture_sigma_0.01": cn, "median_settle_T": st, "return": ret / steps_per_ep, "alpha": float(alpha)})
            print(f"ep {ep + 1:4d}  {time.time() - t0:6.0f}s  return/step {ret / steps_per_ep: .3f}  alpha {float(alpha):.3f}  "
                  f"held-out capture {c:.3f} (sigma 0.01: {cn:.3f})  median settle {st if st is None else round(st, 2)} T", flush=True)

    actor.load_state_dict(best_state)
    sd = {k: v.tolist() for k, v in actor.state_dict().items()}
    out = {
        "orbit": args.orbit, "u_max": args.umax, "repeat_steps": REPEAT, "steps_per_period": n,
        "obs": ["x", "v", "sin(phi)", "cos(phi)", "x - x*(phi)", "v - v*(phi)"],
        "policy": "u = u_max * tanh(W3 tanh(W2 tanh(W1 o + b1) + b2) + b3)",
        "W1": sd["l1.weight"], "b1": sd["l1.bias"], "W2": sd["l2.weight"], "b2": sd["l2.bias"],
        "W3": sd["l3.weight"][:1], "b3": sd["l3.bias"][:1],
        "training": {"episodes": args.episodes, "envs": args.envs, "gamma": gamma, "seconds": time.time() - t0,
                     "robust": args.robust, "init": args.init,
                     "best_held_out": {"score": best[0], "median_settle_T": -best[1]}, "log": log},
    }
    name = f"sac_policy_p1{'' if args.umax == 0.15 else f'_umax{args.umax:g}'}{'_robust' if args.robust else ''}.json"
    (ART / name).write_text(json.dumps(out))
    print("wrote", ART / name)


if __name__ == "__main__":
    main()
