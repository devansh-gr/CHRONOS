"""Periodic orbits of the forced Duffing oscillator, located as fixed points of the stroboscopic map.

The flow is nonautonomous with period T = 2*pi/w, so the forcing phase is part of the state. Fixing the phase
at 0 and sampling once per period gives the stroboscopic (Poincare) map P: R^2 -> R^2. A period-p orbit is a
fixed point of P^p. Its stability is given by the eigenvalues of the monodromy matrix M = D(P^p), the Floquet
multipliers. For this system det M = exp(-d * p * T) exactly (Liouville), which is used as a check.
"""
import math
import numpy as np
from scipy.integrate import solve_ivp

from .kernels import rk4, stroboscopic

N_SHOOT = 256  # same RK4 resolution as the simulations, so the orbits are orbits of the simulated system


def _map(s, p, n, prm):
    d, a, b, g, w = prm
    return np.array(stroboscopic(s[0], s[1], p, n, d, a, b, g, w))


def _mirror(s, prm, n=N_SHOOT):
    """Phase-0 point of the symmetric partner y(t) = -x(t + T/2). The equation is invariant under
    (x, v, t) -> (-x, -v, t + T/2) for every parameter set, so partners always exist and share multipliers."""
    d, a, b, g, w = prm
    h = 2 * math.pi / w / n
    x, v = s
    for k in range(n // 2):
        x, v = rk4(k * h, x, v, 0.0, h, d, a, b, g, w)
    return np.array([-x, -v])


def _jac(s, p, n, prm, eps=1e-6):
    J = np.empty((2, 2))
    for j in range(2):
        e = np.zeros(2); e[j] = eps
        J[:, j] = (_map(s + e, p, n, prm) - _map(s - e, p, n, prm)) / (2 * eps)
    return J


def newton(seed, p, prm, n=N_SHOOT, tol=1e-12, iters=40):
    s = np.array(seed, dtype=float)
    for _ in range(iters):
        F = _map(s, p, n, prm) - s
        if np.linalg.norm(F) < tol:
            return s
        try:
            s = s - np.linalg.solve(_jac(s, p, n, prm) - np.eye(2), F)
        except np.linalg.LinAlgError:
            return None
        if not np.all(np.isfinite(s)) or np.abs(s).max() > 4:
            return None
    return s if np.linalg.norm(_map(s, p, n, prm) - s) < 1e-9 else None


def monodromy_dop853(s, p, prm):
    """Integrate state + variational equations with DOP853 (rtol 1e-12) over p periods.
    Returns the end state and the monodromy matrix, independently of the RK4 integrator."""
    d, a, b, g, w = prm

    def f(t, y):
        x, v = y[0], y[1]
        Phi = y[2:].reshape(2, 2)
        A = np.array([[0.0, 1.0], [-a - 3 * b * x * x, -d]])
        return np.concatenate(([v, -d * v - a * x - b * x**3 + g * math.cos(w * t)], (A @ Phi).ravel()))

    y0 = np.concatenate((s, np.eye(2).ravel()))
    sol = solve_ivp(f, (0, p * 2 * math.pi / w), y0, method="DOP853", rtol=1e-12, atol=1e-13)
    return sol.y[:2, -1], sol.y[2:, -1].reshape(2, 2)


def classify(mu):
    mu = np.asarray(mu)
    if np.all(np.abs(mu) < 1):
        return "stable"
    if np.iscomplexobj(mu) and np.any(np.abs(mu.imag) > 1e-9):
        return "unstable focus"
    big = mu[np.argmax(np.abs(mu))].real
    return "flip saddle" if big < 0 else "saddle"


def find_orbits(prm, periods=(1, 2), grid=(13, 11)):
    """Newton from a grid of seeds over the attractor's bounding box, deduplicated. For period 2, points that
    are really period-1 orbits are dropped, and the two points of each period-2 orbit are merged."""
    found = []

    def known(s, p):
        pts = [o["s"] for o in found if o["period"] <= p]
        pts += [_map(o["s"], 1, N_SHOOT, prm) for o in found if o["period"] == 2 == p]
        return any(np.linalg.norm(s - q) < 1e-6 for q in pts)

    xs = np.linspace(-1.6, 1.6, grid[0])
    vs = np.linspace(-1.0, 1.2, grid[1])
    for p in periods:
        for x in xs:
            for v in vs:
                s = newton((x, v), p, prm)
                if s is None:
                    continue
                if known(s, p) or (p > 1 and np.linalg.norm(_map(s, 1, N_SHOOT, prm) - s) < 1e-7):
                    continue  # duplicate, or actually period 1
                found.append(verify(s, p, prm))
    for o in list(found):  # symmetric partners the seed grid missed
        s = newton(_mirror(o["s"], prm), o["period"], prm)
        if s is not None and not known(s, o["period"]):
            found.append(verify(s, o["period"], prm))
    found.sort(key=lambda o: (o["period"], -round(abs(o["mu_max"]), 6), o["s"][0]))
    for i, o in enumerate(found):
        o["id"] = f"P{o['period']}-{chr(65 + sum(1 for q in found[:i] if q['period'] == o['period']))}"
    return found


def verify(s, p, prm):
    d = prm[0]
    T = 2 * math.pi / prm[4]
    end, M = monodromy_dop853(s, p, prm)
    mu = np.linalg.eigvals(M)
    return {
        "s": s,
        "period": p,
        "mu": mu,
        "mu_max": float(mu[np.argmax(np.abs(mu))].real) if np.isrealobj(mu) or np.all(np.abs(mu.imag) < 1e-9) else float(np.abs(mu).max()),
        "type": classify(mu),
        "residual_rk4": float(np.linalg.norm(_map(s, p, N_SHOOT, prm) - s)),
        "residual_dop853": float(np.linalg.norm(end - s)),
        "det_M": float(np.linalg.det(M)),
        "det_expected": math.exp(-d * p * T),
    }
