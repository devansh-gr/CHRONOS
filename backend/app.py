"""CHRONOS API. Every number the frontend shows is computed here."""
import math
import threading
from functools import lru_cache, wraps

import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from scipy.integrate import solve_ivp

from chronos import kernels as K
from chronos.orbits import find_orbits
from chronos.control import CONTROLLERS, orbit_samples, periodic_lqr, run, summarize, wilson

N = 200  # RK4 steps per forcing period, used by every analysis

app = FastAPI(title="CHRONOS")
LOCK = threading.Lock()


def serial(f):
    """numba's workqueue layer aborts on concurrent parallel kernels; FastAPI runs sync endpoints on a thread
    pool, so numerical endpoints take turns. Each call already uses every core through prange."""
    @wraps(f)
    def g(*a, **k):
        with LOCK:
            return f(*a, **k)
    return g
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


class System(BaseModel):
    d: float = Field(0.3, gt=0, le=2)
    a: float = Field(-1.0, ge=-5, le=5)
    b: float = Field(1.0, ge=0, le=5)
    g: float = Field(0.5, ge=0, le=3)
    w: float = Field(1.2, gt=0.1, le=5)

    def tup(self):
        return (self.d, self.a, self.b, self.g, self.w)

    @property
    def T(self):
        return 2 * math.pi / self.w


def r6(a):
    return np.round(np.asarray(a, dtype=float), 6).tolist()


# ---- integrator validation (computed once at startup) ----------------------------------------
def _validate():
    prm = System().tup()
    d, a, b, g, w = prm
    T = 2 * math.pi / w
    f = lambda t, y: [y[1], -d * y[1] - a * y[0] - b * y[0] ** 3 + g * math.cos(w * t)]
    rng = np.random.default_rng(0)
    errs, errs2 = [], []
    for x0, v0 in rng.uniform([-1.5, -1], [1.5, 1], (6, 2)):
        ref = solve_ivp(f, (0, T), [x0, v0], method="DOP853", rtol=1e-13, atol=1e-14).y[:, -1]
        errs.append(np.linalg.norm(np.array(K.stroboscopic(x0, v0, 1, N, *prm)) - ref))
        errs2.append(np.linalg.norm(np.array(K.stroboscopic(x0, v0, 1, 2 * N, *prm)) - ref))
    return {"method": "classical RK4, fixed step h = T/200",
            "reference": "DOP853, rtol 1e-13",
            "one_period_error_max": float(max(errs)),
            "one_period_error_max_h_half": float(max(errs2)),
            "observed_order": float(math.log2(max(errs) / max(errs2)))}


VALIDATION = _validate()


@app.get("/api/meta")
def meta():
    return {"defaults": System().model_dump(), "steps_per_period": N, "integrator": VALIDATION,
            "controllers": CONTROLLERS}


# ---- phase space ------------------------------------------------------------------------------
class SimReq(BaseModel):
    system: System = System()
    x0: float = 0.1
    v0: float = 0.0
    count: int = Field(6, ge=1, le=16)
    eps: float = Field(1e-6, gt=0, le=0.5)
    periods: int = Field(60, ge=2, le=400)


@app.post("/api/simulate")
@serial
def simulate(q: SimReq):
    """count trajectories: the reference (x0, v0) plus count-1 states on a circle of radius eps around it."""
    th = 2 * np.pi * np.arange(q.count - 1) / max(1, q.count - 1)
    x0 = np.concatenate(([q.x0], q.x0 + q.eps * np.cos(th)))
    v0 = np.concatenate(([q.v0], q.v0 + q.eps * np.sin(th)))
    stride = max(1, N * q.periods // 4000)
    X, V = K.trajectories(x0, v0, q.periods, N, stride, *q.system.tup())
    t = np.arange(X.shape[1]) * stride * q.system.T / N
    per = N // stride if N % stride == 0 else None
    sep = np.hypot(X - X[0], V - V[0])[1:]
    return {
        "t": r6(t), "x": r6(X), "v": r6(V), "x0": r6(x0), "v0": r6(v0),
        "section_index_step": per,  # every per-th sample lies on the phase-0 section
        "log10_sep": np.round(np.log10(np.maximum(sep, 1e-16)), 4).tolist(),
    }


class SectionReq(BaseModel):
    system: System = System()
    x0: float = 0.1
    v0: float = 0.0
    phase_deg: float = Field(0.0, ge=0, lt=360)
    transient: int = Field(100, ge=0, le=2000)
    count: int = Field(4000, ge=10, le=20000)


@app.post("/api/section")
@serial
def section(q: SectionReq):
    j = int(round(q.phase_deg / 360 * N)) % N
    P = K.section(q.x0, q.v0, j, q.transient, q.count, N, *q.system.tup())
    return {"phase_deg": j * 360 / N, "x": r6(P[:, 0]), "v": r6(P[:, 1])}


# ---- Lyapunov exponent ------------------------------------------------------------------------
class LyapReq(BaseModel):
    system: System = System()
    runs: int = Field(4, ge=2, le=8)
    periods: int = Field(10000, ge=200, le=50000)
    transient: int = Field(200, ge=0, le=5000)


@app.post("/api/lyapunov")
@serial
def lyapunov(q: LyapReq):
    """Benettin estimate from `runs` independent initial states. Uncertainty: standard error of the
    final estimates across runs, and of 10 equal time blocks within each run (block averaging)."""
    rng = np.random.default_rng(1)
    ics = rng.uniform([-1.2, -0.8], [1.2, 0.8], (q.runs, 2))
    curves, finals, blocks = [], [], []
    T = q.system.T
    for x0, v0 in ics:
        run_ = K.benettin(x0, v0, q.transient, q.periods, N, *q.system.tup())
        finals.append(run_[-1])
        cum = run_ * T * np.arange(1, q.periods + 1)  # sum of log growth up to each period
        edges = np.linspace(0, q.periods, 11).astype(int)
        blocks += [(cum[e1 - 1] - (cum[e0 - 1] if e0 else 0)) / ((e1 - e0) * T) for e0, e1 in zip(edges[:-1], edges[1:])]
        idx = np.unique(np.geomspace(1, q.periods, 400).astype(int)) - 1
        curves.append({"period": (idx + 1).tolist(), "lam": np.round(run_[idx], 6).tolist()})
    half = K.benettin(*ics[0], q.transient, q.periods, 2 * N, *q.system.tup())[-1]
    finals = np.array(finals); blocks = np.array(blocks)
    return {
        "method": "Benettin: variational equation integrated with the trajectory, tangent vector renormalised every forcing period",
        "runs": q.runs, "periods": q.periods, "time_per_run": q.periods * T, "renorm_interval": T,
        "curves": curves, "finals": finals.round(6).tolist(),
        "mean": float(finals.mean()), "se_runs": float(finals.std(ddof=1) / math.sqrt(q.runs)),
        "se_blocks": float(blocks.std(ddof=1) / math.sqrt(blocks.size)),
        "h_half_check": float(half),
    }


# ---- bifurcation ------------------------------------------------------------------------------
class BifReq(BaseModel):
    system: System = System()
    gmin: float = Field(0.20, ge=0, le=3)
    gmax: float = Field(0.65, ge=0, le=3)
    count: int = Field(600, ge=20, le=2000)
    transient: int = Field(300, ge=20, le=3000)
    record: int = Field(120, ge=10, le=600)
    x0: float = 0.1
    v0: float = 0.0


@app.post("/api/bifurcation")
@serial
def bifurcation(q: BifReq):
    if q.gmax <= q.gmin:
        raise HTTPException(400, "gmax must exceed gmin")
    s = q.system
    G = np.linspace(q.gmin, q.gmax, q.count)
    P, L = K.bifurcation(G, q.x0, q.v0, q.transient, q.record, N, s.d, s.a, s.b, s.w)
    return {"gamma": r6(G), "x": np.round(P, 5).tolist(), "lam": np.round(L, 5).tolist(),
            "transient": q.transient, "record": q.record}


# ---- periodic orbits --------------------------------------------------------------------------
@lru_cache(maxsize=32)
def _orbits(prm):
    out = []
    for o in find_orbits(prm):
        samples = orbit_samples(o["s"], o["period"], N, prm)
        out.append({**o, "samples": samples})
    return out


def _orbit_json(o):
    mu = np.asarray(o["mu"], dtype=complex)
    return {
        "id": o["id"], "period": o["period"], "s": r6(o["s"]), "type": o["type"],
        "mu": [[float(m.real), float(m.imag)] for m in mu], "mu_max": o["mu_max"],
        "residual_rk4": o["residual_rk4"], "residual_dop853": o["residual_dop853"],
        "det_M": o["det_M"], "det_expected": o["det_expected"],
        "path": r6(o["samples"]),
        "pyragas_note": "odd-number limitation: one real multiplier > 1, delayed feedback cannot stabilize"
        if o["type"] == "saddle" else None,
    }


@app.post("/api/orbits")
@serial
def orbits(s: System = System()):
    return {"orbits": [_orbit_json(o) for o in _orbits(s.tup())]}


# ---- control experiment -----------------------------------------------------------------------
class ExpReq(BaseModel):
    system: System = System()
    orbit: str = "P1-B"
    controller: str = "pyragas"
    kp: float = Field(1.3, ge=0, le=10)
    q_pos: float = Field(1.0, gt=0, le=100)
    q_vel: float = Field(1.0, gt=0, le=100)
    r: float = Field(0.1, gt=0, le=100)
    umax: float = Field(0.3, gt=0, le=5)
    sigma: float = Field(0.0, ge=0, le=0.5)
    mismatch: float = Field(0.0, ge=-0.5, le=0.5)  # plant forcing amplitude = g * (1 + mismatch)
    x0: float = 0.3
    v0: float = 0.1
    periods: int = Field(200, ge=20, le=1000)
    on_period: int = Field(5, ge=1, le=200)
    eps: float = Field(0.02, gt=0, le=1)
    hold: int = Field(20, ge=1, le=200)
    seed: int = 7


def _setup(q):
    if not CONTROLLERS.get(q.controller, {}).get("available"):
        raise HTTPException(400, f"controller '{q.controller}' is not implemented")
    prm = q.system.tup()
    orb = next((o for o in _orbits(prm) if o["id"] == q.orbit), None)
    if orb is None:
        raise HTTPException(404, f"orbit {q.orbit} not found for these parameters")
    Kt, mcl, sweeps = (None, None, None)
    if q.controller == "lqr":
        Kt, mcl, sweeps = periodic_lqr(orb["samples"], N, prm, q=(q.q_pos, q.q_vel), r=q.r)
    plant = (q.system.d, q.system.a, q.system.b, q.system.g * (1 + q.mismatch), q.system.w)
    return prm, plant, orb, Kt, mcl, sweeps


def _landed(sec, prm, eps):
    """Id of the periodic orbit whose phase-0 points hold the last 10 section samples within eps, if any.
    Delayed feedback is model-free and may settle on an orbit other than the requested target."""
    tail = np.column_stack([sec["x"][-10:], sec["v"][-10:]])
    for o in _orbits(prm):
        pts = o["samples"][:: N]
        if len(tail) == 10 and all(np.min(np.linalg.norm(pts - z, axis=1)) < eps for z in tail):
            return o["id"]
    return None


@app.post("/api/experiment")
@serial
def experiment(q: ExpReq):
    prm, plant, orb, Kt, mcl, sweeps = _setup(q)
    T, p = q.system.T, orb["period"]
    need = max(1, N * q.periods // 6000)
    stride = next(dv for dv in (1, 2, 4, 5, 8, 10, 20, 25, 40, 50) if dv >= need)  # divides N: section samples exist
    common = dict(prm_plant=plant, orb=orb["samples"], p=p, n=N, x0=[q.x0], v0=[q.v0], periods=q.periods,
                  on_period=q.on_period, stride=stride, umax=q.umax, sigma=q.sigma, seed=q.seed, kp=q.kp, K=Kt)
    res = {}
    for name, ctrl in (("uncontrolled", "none"), ("controlled", q.controller)):
        X, V, U, E, Ju, Um = run(ctrl=ctrl, **common)
        t = (np.arange(E.shape[1]) + 1) * stride * T / N
        m = summarize(t, E, U, Ju, Um, q.on_period * T, q.eps, q.hold, T)[0]
        sec = np.nonzero(((np.arange(E.shape[1]) + 1) * stride) % N == 0)[0]
        res[name] = {"x": r6(X[0]), "v": r6(V[0]), "u": r6(U[0]), "e": r6(E[0]), "metrics": m,
                     "section": {"x": r6(X[0, sec]), "v": r6(V[0, sec]), "t": r6((sec + 1) * stride * T / N)}}
    res["converged_to"] = _landed(res["controlled"]["section"], prm, q.eps)
    res["t"] = r6(t)
    res["t_on"] = q.on_period * T
    res["target"] = {"id": orb["id"], "path": r6(orb["samples"][::2]), "type": orb["type"], "period": p}
    res["lqr"] = None if mcl is None else {"closed_loop_mu_abs": [float(f"{m:.3g}") for m in np.abs(mcl)], "sweeps": sweeps,
                                           "gain_peak": float(np.abs(Kt).max())}
    return res


class RobReq(ExpReq):
    sweep: str = "sigma"  # "sigma" or "mismatch"
    levels: list[float] = [0.0, 0.001, 0.003, 0.01, 0.03]
    trials: int = Field(40, ge=5, le=200)


@app.post("/api/robustness")
@serial
def robustness(q: RobReq):
    """Success probability over `trials` initial states drawn from the free system's attractor (phase-0
    section), at each level of measurement noise sigma or forcing-amplitude mismatch."""
    if q.sweep not in ("sigma", "mismatch"):
        raise HTTPException(400, "sweep must be sigma or mismatch")
    T = q.system.T
    pts = K.section(0.1, 0.0, 0, 100, 2000, N, *q.system.tup())
    pick = np.random.default_rng(q.seed).choice(len(pts), q.trials, replace=False)
    x0, v0 = pts[pick, 0], pts[pick, 1]
    rows = []
    for lev in q.levels:
        qq = q.model_copy(update={q.sweep: lev})
        prm, plant, orb, Kt, _, _ = _setup(qq)
        stride = N // 10
        X, V, U, E, Ju, Um = run(plant, orb["samples"], orb["period"], N, q.controller, x0, v0, q.periods,
                                 q.on_period, stride, q.umax, qq.sigma, q.seed, kp=q.kp, K=Kt)
        t = (np.arange(E.shape[1]) + 1) * stride * T / N
        ms = summarize(t, E, U, Ju, Um, q.on_period * T, q.eps, q.hold, T)
        k = sum(m["success"] for m in ms)
        st = [m["settling_time"] for m in ms if m["success"]]
        rows.append({"level": lev, "success": k, "trials": q.trials, "ci95": wilson(k, q.trials),
                     "median_settling": float(np.median(st)) if st else None,
                     "mean_rms": float(np.mean([m["rms_error"] for m in ms])),
                     "mean_effort": float(np.mean([m["effort"] for m in ms]))})
    return {"sweep": q.sweep, "rows": rows}
