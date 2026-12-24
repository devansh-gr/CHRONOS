"""Vectorised forced-Duffing plant in torch, shared by SAC training and the controller benchmark, so every
controller sees the same integrator: RK4 with h = T/n, u held constant over each step, optional process noise
sigma*sqrt(h)*N(0,1) on the velocity after each step (Euler-Maruyama). t = k*h, so k = 0 is forcing phase 0."""
import math

import numpy as np
import torch

REPEAT = 8  # RK4 steps per SAC decision (decision interval T/32)
CAPTURE_TOL = 0.05


def rk4(t, x, v, u, h, d, a, b, g, w):
    def f(t, x, v):
        return v, -d * v - a * x - b * x ** 3 + g * torch.cos(w * t) + u
    k1x, k1v = f(t, x, v)
    k2x, k2v = f(t + h / 2, x + h / 2 * k1x, v + h / 2 * k1v)
    k3x, k3v = f(t + h / 2, x + h / 2 * k2x, v + h / 2 * k2v)
    k4x, k4v = f(t + h, x + h * k3x, v + h * k3v)
    return x + h / 6 * (k1x + 2 * k2x + 2 * k3x + k4x), v + h / 6 * (k1v + 2 * k2v + 2 * k3v + k4v)


class Duffing:
    def __init__(self, prm, orbit, n, umax, sigma=0.0, dtype=torch.float32, seed=0):
        self.d, self.a, self.b, self.g, self.w = prm
        self.n, self.umax, self.sigma = n, umax, sigma
        self.T = 2 * math.pi / self.w
        self.h = self.T / n
        self.orb = torch.as_tensor(np.asarray(orbit), dtype=dtype)  # (n*p, 2) target samples from phase 0
        self.L = len(orbit)
        self.dtype = dtype
        self.gen = torch.Generator().manual_seed(seed)

    def reset(self, x0, v0):
        self.x = torch.as_tensor(x0, dtype=self.dtype).clone()
        self.v = torch.as_tensor(v0, dtype=self.dtype).clone()
        self.k = 0

    def error(self):
        tgt = self.orb[self.k % self.L]
        return torch.stack((self.x - tgt[0], self.v - tgt[1]), -1)

    def obs(self):
        phi = torch.full_like(self.x, (self.k % self.n) * 2 * math.pi / self.n)
        e = self.error()
        return torch.stack((self.x, self.v, torch.sin(phi), torch.cos(phi), e[:, 0], e[:, 1]), -1)

    def step(self, u):
        """One RK4 step with u already clipped to +-umax by the caller."""
        t = torch.tensor(self.k * self.h, dtype=self.dtype)
        self.x, self.v = rk4(t, self.x, self.v, u, self.h, self.d, self.a, self.b, self.g, self.w)
        if torch.is_tensor(self.sigma) or self.sigma > 0:  # scalar, or one sigma per trajectory
            self.v = self.v + self.sigma * math.sqrt(self.h) * torch.randn(self.x.shape, generator=self.gen, dtype=self.dtype)
        self.k += 1


def attractor_states(prm, count, n, seed, transient=200):
    """Initial states drawn from the chaotic attractor on the phase-0 section."""
    from .kernels import section
    rng = np.random.default_rng(seed)
    x0, v0 = rng.uniform(-1, 1, 2)
    pts = section(x0, v0, 0, transient, count * 4, n, *prm)
    return pts[rng.choice(len(pts), count, replace=False)]
