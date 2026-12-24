"""Forced Duffing oscillator: x'' + d x' + a x + b x^3 = g cos(w t) + u."""
from dataclasses import dataclass
import math
import numpy as np


@dataclass(frozen=True)
class Params:
    d: float = 0.3
    a: float = -1.0
    b: float = 1.0
    g: float = 0.5
    w: float = 1.2
    n: int = 200  # RK4 steps per forcing period

    @property
    def T(self):
        return 2 * math.pi / self.w

    @property
    def h(self):
        return self.T / self.n


def rhs(p, t, x, v, u=0.0):
    return v, -p.d * v - p.a * x - p.b * x**3 + p.g * np.cos(p.w * t) + u


def rk4(p, k, x, v, u=0.0):
    """One fixed RK4 step from t = k*h. Works on scalars or arrays; u is held over the step."""
    h, t = p.h, k * p.h
    k1x, k1v = rhs(p, t, x, v, u)
    k2x, k2v = rhs(p, t + h / 2, x + h / 2 * k1x, v + h / 2 * k1v, u)
    k3x, k3v = rhs(p, t + h / 2, x + h / 2 * k2x, v + h / 2 * k2v, u)
    k4x, k4v = rhs(p, t + h, x + h * k3x, v + h * k3v, u)
    return (x + h / 6 * (k1x + 2 * k2x + 2 * k3x + k4x),
            v + h / 6 * (k1v + 2 * k2v + 2 * k3v + k4v))


def poincare(p, s, periods=1):
    """Stroboscopic map: state at phase 0 -> state one (or more) forcing periods later."""
    x, v = s
    for k in range(p.n * periods):
        x, v = rk4(p, k, x, v)
    return np.array([x, v])


def orbit_samples(p, s):
    """The n states along one period starting from phase-0 state s."""
    out = np.empty((p.n, 2))
    x, v = s
    for k in range(p.n):
        out[k] = x, v
        x, v = rk4(p, k, x, v)
    return out


def attractor_cloud(p, walkers=40, periods=36, transient=40, seed=0):
    """Poincare section of the free system: many walkers in parallel, one point per period after a transient."""
    rng = np.random.default_rng(seed)
    x, v = rng.uniform(-1.5, 1.5, walkers), rng.uniform(-1, 1, walkers)
    pts = []
    for i in range(transient + periods):
        x, v = poincare(p, (x, v))
        if i >= transient:
            pts.append(np.stack([x, v], axis=1))
    return np.concatenate(pts)
