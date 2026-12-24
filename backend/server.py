"""CHRONOS engine API (Milestone 3).

    GET  /api/preset/default    verified parameters, UPOs (Floquet data, samples, periodic LQR tables),
                                bifurcation diagram, SAC policies, benchmark summary
    POST /api/upo/solve         UPOs + Floquet + periodic LQR for user parameters
    POST /api/benchmark/compare head-to-head controller benchmark at (u_max, sigma, seed)

    uvicorn server:app --host 127.0.0.1 --port 8765
    python server.py --export ../frontend/public/preset_default.json   # static fallback for frontend-only deploys
"""
import json
import sys
import threading
from functools import lru_cache
from pathlib import Path

import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

import benchmark
from chronos import kernels as K
from chronos.control import periodic_lqr
from chronos.torch_env import attractor_states
from chronos.upo import solve

ART = Path(__file__).parent / "exported_artifacts"
N = 256
POLICIES = {"SAC_CLEAN_0.15": "sac_policy_p1.json", "SAC_CLEAN_0.03": "sac_policy_p1_umax0.03_clean.json",
            "SAC_ROBUST_0.03": "sac_policy_p1_umax0.03_robust.json"}
LOCK = threading.Lock()  # numba's workqueue threading layer aborts on concurrent parallel kernels

app = FastAPI(title="CHRONOS engine")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


def _read(name):
    p = ART / name
    return json.loads(p.read_text()) if p.exists() else None


@lru_cache(maxsize=1)
def preset():
    phys = _read("physics_default.json")
    if phys is None:
        raise RuntimeError("run verify_physics.py first")
    pols = {}
    for key, name in POLICIES.items():
        w = _read(name)
        if w:
            w.pop("training", None)
            pols[key] = w
    bench = _read("benchmark_summary.json")
    prm = tuple(phys["params"][k] for k in "dabgw")
    tgt = next(o for o in phys["orbits"] if o["id"] == "P1-C")
    hybrid = None
    if bench and bench.get("hybrid"):
        hybrid = {"target": "P1-C", "by_u_max": {u: {k: h[k] for k in ("R", "r", "r_exit")} for u, h in bench["hybrid"].items()}, "tables": {}}
        for R in {h["R"] for h in bench["hybrid"].values()}:
            Kt, _, _, P = periodic_lqr(np.array(tgt["samples"]), N, prm, q=(1.0, 1.0), r=R, tol=1e-8, max_sweeps=2000, return_P=True)
            P = P / np.linalg.eigvalsh(P).mean()
            hybrid["tables"][str(R)] = {"K": np.round(Kt, 9).tolist(), "P": np.round(np.stack((P[:, 0, 0], P[:, 0, 1], P[:, 1, 1]), 1), 9).tolist()}
    section = K.section(0.1, 0.0, 0, 200, 3000, N, *prm)
    return {**phys, "default_target": "P1-C", "default_u_max": 0.03, "sac_policies": pols, "hybrid": hybrid,
            "attractor_section_phase0": np.round(section, 4).tolist(), "benchmark": bench}


class System(BaseModel):
    d: float = Field(0.30, gt=0, le=2)
    a: float = Field(-1.0, ge=-5, le=5)
    b: float = Field(1.0, gt=0, le=5)
    g: float = Field(0.50, ge=0, le=2)
    w: float = Field(1.20, gt=0.2, le=4)
    lqr_r: float = Field(10.0, gt=0, le=1000)

    def prm(self):
        return self.d, self.a, self.b, self.g, self.w


class Compare(BaseModel):
    u_max: float = Field(0.03, gt=0, le=0.5)
    sigma: float = Field(0.0, ge=0, le=0.1)
    seed: int = 7
    count: int = Field(500, ge=50, le=1000)


@app.get("/api/preset/default")
def get_preset():
    return preset()


@app.post("/api/upo/solve")
def upo_solve(q: System):
    with LOCK:
        orbs = solve(q.prm(), N, r=q.lqr_r)
    if not orbs:
        raise HTTPException(404, "no period-1 or period-2 orbits found for these parameters")
    return {"params": q.model_dump(), "steps_per_period": N, "orbits": orbs}


@app.post("/api/benchmark/compare")
def compare(q: Compare):
    p = preset()
    prm = tuple(p["params"][k] for k in "dabgw")
    orbs = {o["id"]: o for o in p["orbits"]}
    import torch
    with LOCK:
        ics = attractor_states(prm, q.count, N, seed=benchmark.IC_SEED)
        sac = {"SAC_CLEAN": ART / POLICIES["SAC_CLEAN_0.15" if abs(q.u_max - 0.15) < 1e-9 else "SAC_CLEAN_0.03"]}
        if abs(q.u_max - 0.03) < 1e-9:
            sac["SAC_ROBUST"] = ART / POLICIES["SAC_ROBUST_0.03"]
        rows = benchmark.compare(prm, N, np.array(orbs["P1-C"]["samples"]),
                                 torch.tensor(orbs["P1-B"]["samples"], dtype=torch.float64), q.u_max, q.sigma, q.seed, sac, ics)
    note = None if abs(q.u_max - 0.03) < 1e-9 or abs(q.u_max - 0.15) < 1e-9 else \
        "SAC policies were trained at u_max 0.03 and 0.15; at other caps the u_max = 0.03 policy is rescaled, which is off-distribution"
    return {"request": q.model_dump(), "target": "P1-C", "horizon_T": benchmark.PERIODS, "hold_T": benchmark.HOLD,
            "controllers": rows, "note": note}


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--export":
        out = Path(sys.argv[2])
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(preset()))
        print(f"wrote {out} ({out.stat().st_size / 1e6:.1f} MB)")
