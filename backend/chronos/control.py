"""Control experiments on unstable periodic orbits.

Implemented and validated controllers: Pyragas delayed feedback and periodic (time-varying) LQR.
"""
import math
import numpy as np

from .kernels import rk4, controlled

CONTROLLERS = {
    "pyragas": {"label": "Pyragas delayed feedback", "available": True},
    "lqr": {"label": "Periodic LQR", "available": True},
    "mpc": {"label": "Nonlinear MPC", "available": False},
    "sac": {"label": "Soft Actor-Critic", "available": False},
}


def orbit_samples(s, p, n, prm):
    """States at every RK4 step along a period-p orbit starting from its phase-0 point s."""
    d, a, b, g, w = prm
    h = 2 * math.pi / w / n
    out = np.empty((n * p, 2))
    x, v = s
    for k in range(n * p):
        out[k] = x, v
        x, v = rk4(k * h, x, v, 0.0, h, d, a, b, g, w)
    return out


def periodic_lqr(orb, n, prm, q=(1.0, 1.0), r=0.1, max_sweeps=400, tol=1e-10, return_P=False):
    """Discrete periodic LQR about the orbit. A_k, B_k are the one-step RK4 linearisations
    (central differences) of the plant along the orbit; the periodic Riccati difference equation
    P_k = Q + A_k' P_{k+1} (A_k - B_k K_k),  K_k = (R + B_k' P_{k+1} B_k)^-1 B_k' P_{k+1} A_k
    is swept backward until P is periodic. Returns K (L, 2) and the closed-loop monodromy multipliers."""
    d, a, b, g, w = prm
    h = 2 * math.pi / w / n
    L = len(orb)
    A = np.empty((L, 2, 2)); B = np.empty((L, 2))
    eps = 1e-6
    for k in range(L):
        x, v = orb[k]
        t = k * h
        for j, (dx, dv) in enumerate(((eps, 0.0), (0.0, eps))):
            p1 = np.array(rk4(t, x + dx, v + dv, 0.0, h, d, a, b, g, w))
            m1 = np.array(rk4(t, x - dx, v - dv, 0.0, h, d, a, b, g, w))
            A[k, :, j] = (p1 - m1) / (2 * eps)
        p1 = np.array(rk4(t, x, v, eps, h, d, a, b, g, w))
        m1 = np.array(rk4(t, x, v, -eps, h, d, a, b, g, w))
        B[k] = (p1 - m1) / (2 * eps)
    Q = np.diag(q)
    P = Q.copy()
    K = np.zeros((L, 2))
    Ps = np.empty((L, 2, 2))  # cost-to-go P_k from step k, from the last sweep
    for sweep in range(max_sweeps):
        P_start = P.copy()
        for k in range(L - 1, -1, -1):
            Bk = B[k][:, None]
            S = r + (Bk.T @ P @ Bk).item()
            K[k] = (Bk.T @ P @ A[k]).ravel() / S
            P = Q + A[k].T @ P @ (A[k] - Bk @ K[k][None, :])
            P = (P + P.T) / 2
            Ps[k] = P
        if np.abs(P - P_start).max() < tol * max(1.0, np.abs(P).max()):
            break
    Mcl = np.eye(2)
    for k in range(L):
        Mcl = (A[k] - B[k][:, None] @ K[k][None, :]) @ Mcl
    if return_P:
        return K, np.linalg.eigvals(Mcl), sweep + 1, Ps
    return K, np.linalg.eigvals(Mcl), sweep + 1


def summarize(t, E, U, Ju, Um, on_t, eps, hold_T, T):
    """Metrics for each run, all defined on the sampled tracking error e(t) = ||x(t) - x*(t)||_2.
    success: e < eps for every sample in [t_s, t_end] with t_end - t_s >= hold_T * T.
    settling time: t_s - t_on (first time after which e stays below eps to the end).
    RMS error: sqrt(mean e^2) over [t_on, t_end].  effort: integral u^2 dt.  peak: max |u|."""
    out = []
    after = t >= on_t
    for i in range(E.shape[0]):
        e = E[i]
        above = np.nonzero(e >= eps)[0]
        first_ok = 0 if above.size == 0 else above[-1] + 1
        ts = t[first_ok] if first_ok < len(t) else math.inf
        ok = (t[-1] - ts) >= hold_T * T
        out.append({
            "success": bool(ok),
            "settling_time": float(max(0.0, ts - on_t)) if ok else None,
            "rms_error": float(np.sqrt(np.mean(e[after] ** 2))),
            "effort": float(Ju[i]),
            "peak_u": float(Um[i]),
        })
    return out


def wilson(k, n, z=1.96):
    if n == 0:
        return (0.0, 0.0)
    p = k / n
    c = (p + z * z / (2 * n)) / (1 + z * z / n)
    hw = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return (max(0.0, c - hw), min(1.0, c + hw))


def run(prm_plant, orb, p, n, ctrl, x0, v0, periods, on_period, stride, umax, sigma, seed,
        kp=1.3, K=None):
    d, a, b, g, w = prm_plant
    mode = {"none": 0, "pyragas": 1, "lqr": 2}[ctrl]
    Kt = K if K is not None else np.zeros((len(orb), 2))
    return controlled(np.asarray(x0, float), np.asarray(v0, float), periods, n, stride, on_period * n,
                      mode, kp, p, Kt, orb, umax, sigma, seed, d, a, b, g, w)
