"""Checks that every quantity the UI presents is what it claims to be."""
import math
import numpy as np
from fastapi.testclient import TestClient

from app import app, VALIDATION, N
from chronos import kernels as K
from chronos.orbits import find_orbits

PRM = (0.3, -1.0, 1.0, 0.5, 1.2)
T = 2 * math.pi / 1.2
c = TestClient(app)


def test_rk4_is_fourth_order_and_accurate():
    assert VALIDATION["one_period_error_max"] < 1e-5
    assert 3.6 < VALIDATION["observed_order"] < 4.4


def test_default_regime_is_chaotic():
    r = c.post("/api/lyapunov", json={"periods": 6000, "runs": 4}).json()
    assert r["mean"] - 3 * r["se_runs"] > 0.05            # positive with margin, from 4 independent runs
    assert abs(r["h_half_check"] - r["mean"]) < 0.03      # step halving does not move the estimate


def test_stable_regime_has_negative_exponent():
    r = c.post("/api/lyapunov", json={"system": {"g": 0.2}, "periods": 2000, "runs": 2}).json()
    assert r["mean"] < 0


def test_orbits_satisfy_liouville_and_are_fixed_points():
    orbs = find_orbits(PRM)
    assert {o["id"] for o in orbs} >= {"P1-A", "P1-B", "P1-C"}
    for o in orbs:
        assert o["residual_rk4"] < 1e-9 and o["residual_dop853"] < 1e-5
        assert abs(o["det_M"] - o["det_expected"]) < 1e-5


def test_symmetric_partner_is_found():
    from chronos.orbits import _mirror
    orbs = {o["id"]: o for o in find_orbits(PRM)}
    b, cc = orbs["P1-B"], orbs["P1-C"]
    assert np.linalg.norm(_mirror(cc["s"], PRM) - b["s"]) < 1e-6
    assert np.allclose(np.sort(b["mu"].real), np.sort(cc["mu"].real), atol=1e-6)


def run(ctrl, orbit, **kw):
    body = {"controller": ctrl, "orbit": orbit, "periods": 150, **kw}
    return c.post("/api/experiment", json=body).json()


def test_pyragas_flip_orbit_succeeds_and_goes_silent():
    r = run("pyragas", "P1-C")
    m = r["controlled"]["metrics"]
    assert m["success"] and not r["uncontrolled"]["metrics"]["success"] and r["converged_to"] == "P1-C"
    assert max(abs(u) for u in r["controlled"]["u"][-200:]) < 1e-6


def test_pyragas_reports_landing_on_partner():
    r = run("pyragas", "P1-C", x0=0.1, v0=0.0, periods=200)
    assert not r["controlled"]["metrics"]["success"] and r["converged_to"] == "P1-B"


def test_pyragas_cannot_hold_saddle():
    assert not run("pyragas", "P1-A")["controlled"]["metrics"]["success"]


def test_periodic_lqr_stabilizes_both_period1_orbits():
    for o in ("P1-A", "P1-B", "P1-C"):
        r = run("lqr", o)
        assert r["controlled"]["metrics"]["success"]
        assert max(r["lqr"]["closed_loop_mu_abs"]) < 1


def test_unimplemented_controllers_are_refused():
    assert c.post("/api/experiment", json={"controller": "sac"}).status_code == 400


def test_robustness_returns_ci():
    r = c.post("/api/robustness", json={"controller": "lqr", "orbit": "P1-B", "levels": [0.0], "trials": 10,
                                        "periods": 100}).json()
    row = r["rows"][0]
    assert row["ci95"][0] <= row["success"] / row["trials"] <= row["ci95"][1]


def test_bifurcation_shape():
    r = c.post("/api/bifurcation", json={"count": 40, "transient": 100, "record": 30}).json()
    assert len(r["gamma"]) == 40 and len(r["x"][0]) == 30
