"""The physics itself is gated by verify_physics.py; these check the server and the controller harness."""
import numpy as np
from fastapi.testclient import TestClient

from server import app

c = TestClient(app)


def test_preset_carries_verified_orbits_and_policies():
    p = c.get("/api/preset/default").json()
    orbs = {o["id"]: o for o in p["orbits"]}
    assert p["default_target"] == "P1-C" and p["default_u_max"] == 0.03
    assert not orbs["P1-A"]["pyragas_admissible"] and orbs["P1-C"]["pyragas_admissible"]
    assert len(orbs["P1-C"]["samples"]) == 256 and len(orbs["P1-C"]["lqr_K"]) == 256
    assert max(orbs["P1-C"]["lqr_closed_loop_mu_abs"]) < 1
    w = p["sac_policies"]["SAC_CLEAN_0.03"]
    assert np.array(w["W1"]).shape == (32, 6) and np.array(w["W3"]).shape == (1, 32)


def test_upo_solve_matches_preset_and_responds_to_parameters():
    r = c.post("/api/upo/solve", json={}).json()
    assert {o["id"] for o in r["orbits"]} >= {"P1-A", "P1-B", "P1-C"}
    assert all(o["residual"] < 1e-10 for o in r["orbits"])
    assert all(abs(o["det_M"] - o["det_expected"]) < 1e-6 for o in r["orbits"])
    stable = c.post("/api/upo/solve", json={"g": 0.2}).json()["orbits"]
    assert any(o["type"] == "stable" for o in stable)


def test_compare_runs_every_controller():
    r = c.post("/api/benchmark/compare", json={"u_max": 0.03, "count": 100}).json()
    rows = r["controllers"]
    assert set(rows) >= {"NONE", "PYRAGAS", "LQR", "SAC_CLEAN"}
    assert rows["NONE"]["capture"] == 0 and rows["LQR"]["capture"] > 0.3
    assert rows["PYRAGAS"]["captured_on_partner"] >= 0
