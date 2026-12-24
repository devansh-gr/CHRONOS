"""UPO records for export: Floquet multipliers and directions (DOP853 monodromy), RK4 samples at h = T/n along
the orbit, and the periodic LQR gain table for the same samples."""
import math

import numpy as np

from .control import orbit_samples, periodic_lqr
from .orbits import find_orbits, monodromy_dop853


def orbit_record(o, prm, n, q=(1.0, 1.0), r=10.0):
    p = o["period"]
    _, M = monodromy_dop853(o["s"], p, prm)
    mu, vec = np.linalg.eig(M)
    order = np.argsort(-np.abs(mu))
    mu, vec = mu[order], vec[:, order]
    real = bool(np.all(np.abs(mu.imag) < 1e-9))
    samples = orbit_samples(o["s"], p, n, prm)
    Kt, mcl, sweeps = periodic_lqr(samples, n, prm, q=q, r=r, tol=1e-8, max_sweeps=2000)
    return {
        "id": o["id"], "period": p, "s": o["s"].tolist(), "type": o["type"],
        "mu": [float(m.real) for m in mu] if real else [[float(m.real), float(m.imag)] for m in mu],
        "mu_real": real, "det_M": float(abs(mu[0] * mu[1])), "det_expected": math.exp(-prm[0] * p * 2 * math.pi / prm[4]),
        "unstable_dir": vec[:, 0].real.tolist(), "stable_dir": vec[:, 1].real.tolist(),
        "pyragas_admissible": not (real and mu[0].real > 1),
        "residual": o["residual_rk4"], "residual_dop853": o["residual_dop853"],
        "samples": np.round(samples, 9).tolist(), "lqr_K": np.round(Kt, 9).tolist(),
        "lqr_closed_loop_mu_abs": [float(x) for x in np.abs(mcl)], "lqr_sweeps": sweeps,
    }


def solve(prm, n, q=(1.0, 1.0), r=10.0):
    return [orbit_record(o, prm, n, q, r) for o in find_orbits(prm)]
