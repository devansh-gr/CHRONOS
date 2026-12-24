"""Compiled RK4 kernels for the forced Duffing oscillator.

x'' + d x' + a x + b x^3 = g cos(w t) + u.  Time is k*h with h = (2*pi/w)/n, so step k = 0 is forcing phase 0
and every multiple of n is the same forcing phase.
"""
import math
import numpy as np
from numba import njit, prange


@njit(cache=True, fastmath=False)
def acc(t, x, v, u, d, a, b, g, w):
    return -d * v - a * x - b * x * x * x + g * math.cos(w * t) + u


@njit(cache=True)
def rk4(t, x, v, u, h, d, a, b, g, w):
    k1x = v
    k1v = acc(t, x, v, u, d, a, b, g, w)
    k2x = v + 0.5 * h * k1v
    k2v = acc(t + 0.5 * h, x + 0.5 * h * k1x, v + 0.5 * h * k1v, u, d, a, b, g, w)
    k3x = v + 0.5 * h * k2v
    k3v = acc(t + 0.5 * h, x + 0.5 * h * k2x, v + 0.5 * h * k2v, u, d, a, b, g, w)
    k4x = v + h * k3v
    k4v = acc(t + h, x + h * k3x, v + h * k3v, u, d, a, b, g, w)
    return (x + h / 6 * (k1x + 2 * k2x + 2 * k3x + k4x),
            v + h / 6 * (k1v + 2 * k2v + 2 * k3v + k4v))


@njit(cache=True)
def rk4_tangent(t, x, v, p, q, h, d, a, b, g, w):
    """RK4 on the state and one tangent vector (p, q) of the linearised flow."""
    def f(t, x, v, p, q):
        return v, acc(t, x, v, 0.0, d, a, b, g, w), q, (-a - 3 * b * x * x) * p - d * q
    a1, b1, c1, d1 = f(t, x, v, p, q)
    a2, b2, c2, d2 = f(t + h / 2, x + h / 2 * a1, v + h / 2 * b1, p + h / 2 * c1, q + h / 2 * d1)
    a3, b3, c3, d3 = f(t + h / 2, x + h / 2 * a2, v + h / 2 * b2, p + h / 2 * c2, q + h / 2 * d2)
    a4, b4, c4, d4 = f(t + h, x + h * a3, v + h * b3, p + h * c3, q + h * d3)
    return (x + h / 6 * (a1 + 2 * a2 + 2 * a3 + a4), v + h / 6 * (b1 + 2 * b2 + 2 * b3 + b4),
            p + h / 6 * (c1 + 2 * c2 + 2 * c3 + c4), q + h / 6 * (d1 + 2 * d2 + 2 * d3 + d4))


@njit(cache=True)
def stroboscopic(x, v, periods, n, d, a, b, g, w):
    """Map a phase-0 state forward by an integer number of forcing periods."""
    h = 2 * math.pi / w / n
    for k in range(periods * n):
        x, v = rk4(k * h, x, v, 0.0, h, d, a, b, g, w)
    return x, v


@njit(cache=True, parallel=True)
def trajectories(x0, v0, periods, n, stride, d, a, b, g, w):
    """Free trajectories from m initial states at t = 0. Returns X, V of shape (m, periods*n//stride + 1)."""
    m, steps = x0.size, periods * n
    h = 2 * math.pi / w / n
    out = steps // stride + 1
    X = np.empty((m, out))
    V = np.empty((m, out))
    for i in prange(m):
        x, v = x0[i], v0[i]
        X[i, 0], V[i, 0] = x, v
        for k in range(steps):
            x, v = rk4(k * h, x, v, 0.0, h, d, a, b, g, w)
            if (k + 1) % stride == 0:
                X[i, (k + 1) // stride], V[i, (k + 1) // stride] = x, v
    return X, V


@njit(cache=True)
def section(x0, v0, phase_j, transient, count, n, d, a, b, g, w):
    """Poincare section at forcing phase 2*pi*phase_j/n: one state per period after a transient."""
    h = 2 * math.pi / w / n
    x, v = x0, v0
    P = np.empty((count, 2))
    total = (transient + count) * n + phase_j
    c = 0
    for k in range(total):
        x, v = rk4(k * h, x, v, 0.0, h, d, a, b, g, w)
        kk = k + 1
        if kk >= transient * n + phase_j and (kk - phase_j) % n == 0 and c < count:
            P[c, 0], P[c, 1] = x, v
            c += 1
    return P[:c]


@njit(cache=True)
def benettin(x0, v0, transient, periods, n, d, a, b, g, w):
    """Largest Lyapunov exponent by the Benettin method: integrate the variational equation alongside the
    trajectory and renormalise the tangent vector once per forcing period. Returns the running estimate
    lambda(t_k) after each period, in units of 1/time."""
    h = 2 * math.pi / w / n
    T = 2 * math.pi / w
    x, v = x0, v0
    k = 0
    for _ in range(transient * n):
        x, v = rk4(k * h, x, v, 0.0, h, d, a, b, g, w)
        k += 1
    p, q = 1.0, 0.0
    s = 0.0
    run = np.empty(periods)
    for j in range(periods):
        for _ in range(n):
            x, v, p, q = rk4_tangent(k * h, x, v, p, q, h, d, a, b, g, w)
            k += 1
        r = math.sqrt(p * p + q * q)
        s += math.log(r)
        p, q = p / r, q / r
        run[j] = s / ((j + 1) * T)
    return run


@njit(cache=True, parallel=True)
def bifurcation(gammas, x0, v0, transient, record, n, d, a, b, w):
    """For each forcing amplitude: discard a transient, record x on the phase-0 section, and estimate the
    largest Lyapunov exponent over the recorded periods. Every amplitude starts from the same (x0, v0)."""
    m = gammas.size
    P = np.empty((m, record))
    L = np.empty(m)
    T = 2 * math.pi / w
    h = T / n
    for i in prange(m):
        g = gammas[i]
        x, v = x0, v0
        k = 0
        for _ in range(transient * n):
            x, v = rk4(k * h, x, v, 0.0, h, d, a, b, g, w)
            k += 1
        p, q, s = 1.0, 0.0, 0.0
        for j in range(record):
            for _ in range(n):
                x, v, p, q = rk4_tangent(k * h, x, v, p, q, h, d, a, b, g, w)
                k += 1
            r = math.sqrt(p * p + q * q)
            s += math.log(r)
            p, q = p / r, q / r
            P[i, j] = x
        L[i] = s / (record * T)
    return P, L


@njit(cache=True, parallel=True)
def controlled(x0, v0, periods, n, stride, on_k, mode, kp, delay, Kt, orb, umax, sigma, seed,
               d, a, b, g, w):
    """Closed-loop runs, one per initial state, all in parallel.

    mode 0: u = 0.  mode 1: Pyragas, u = kp * (v_meas(t - delay*T) - v_meas(t)).
    mode 2: periodic LQR, u = -K_k . (x_meas - x*_k), with gains Kt[k mod (n*delay)] along the target.
    Measurement noise: x_meas = x + sigma*N(0,1) on both components, independently per step.
    u is held over each RK4 step and clipped to [-umax, umax]. The control is active from step on_k.
    Returns X, V, U, E (tracking error ||x - x*||) sampled every `stride` steps, plus per-run
    integral of u^2 and max |u| over the whole run.
    """
    m, steps = x0.size, periods * n
    h = 2 * math.pi / w / n
    out = steps // stride
    X = np.empty((m, out)); V = np.empty((m, out)); U = np.empty((m, out)); E = np.empty((m, out))
    Ju = np.zeros(m); Um = np.zeros(m)
    L = orb.shape[0]  # samples along the target orbit (n * delay)
    for i in prange(m):
        np.random.seed(seed + i)
        x, v = x0[i], v0[i]
        hist = np.zeros(L)
        for k in range(steps):
            xm = x + sigma * np.random.randn()
            vm = v + sigma * np.random.randn()
            j = k % L
            u = 0.0
            if k >= on_k:
                if mode == 1 and k >= L:
                    u = kp * (hist[j] - vm)
                elif mode == 2:
                    u = -(Kt[j, 0] * (xm - orb[j, 0]) + Kt[j, 1] * (vm - orb[j, 1]))
                u = min(umax, max(-umax, u))
            hist[j] = vm
            x, v = rk4(k * h, x, v, u, h, d, a, b, g, w)
            Ju[i] += u * u * h
            Um[i] = max(Um[i], abs(u))
            if (k + 1) % stride == 0:
                c = (k + 1) // stride - 1
                jj = (k + 1) % L
                X[i, c], V[i, c], U[i, c] = x, v, u
                E[i, c] = math.sqrt((x - orb[jj, 0]) ** 2 + (v - orb[jj, 1]) ** 2)
    return X, V, U, E, Ju, Um
