"""Period-1 orbits of the Poincare map, found by Newton shooting, with Floquet multipliers."""
import numpy as np
from scipy.optimize import root

from .duffing import poincare, orbit_samples

# Seeds from a grid search over the Poincare plane (see tests); Newton refines them.
SEEDS = {"A": (0.151659, 0.208375), "B": (-0.203208, 0.036706)}


def jacobian(p, s, eps=1e-6):
    """Central differences: forward ones lose the small multiplier next to |mu| ~ 77."""
    J = np.empty((2, 2))
    for j in range(2):
        q1, q2 = np.array(s, dtype=float), np.array(s, dtype=float)
        q1[j] += eps
        q2[j] -= eps
        J[:, j] = (poincare(p, q1) - poincare(p, q2)) / (2 * eps)
    return J


def find_upo(p, seed):
    sol = root(lambda s: poincare(p, s) - s, seed, method="hybr", options={"xtol": 1e-13})
    if not sol.success:
        raise RuntimeError(f"shooting failed from {seed}: {sol.message}")
    return sol.x


def floquet(p, s):
    return np.linalg.eigvals(jacobian(p, s))


def orbits(p):
    out = {}
    for name, seed in SEEDS.items():
        s = find_upo(p, seed)
        mu = floquet(p, s)
        out[name] = {"s": s, "mu": mu, "samples": orbit_samples(p, s)}
    return out
