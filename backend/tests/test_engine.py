import math
import numpy as np
from scipy.integrate import solve_ivp

from chronos.duffing import Params, poincare, rk4
from chronos.orbits import orbits
from chronos.session import Session, NB

P = Params()
ORB = orbits(P)


def test_rk4_matches_dop853_over_one_period():
    f = lambda t, y: [y[1], -P.d * y[1] - P.a * y[0] - P.b * y[0] ** 3 + P.g * math.cos(P.w * t)]
    ref = solve_ivp(f, (0, P.T), [0.3, 0.1], method="DOP853", rtol=1e-12, atol=1e-12).y[:, -1]
    assert np.allclose(poincare(P, (0.3, 0.1)), ref, atol=1e-6)


def test_orbits_are_fixed_points_with_expected_multipliers():
    for o in ORB.values():
        assert np.linalg.norm(poincare(P, o["s"]) - o["s"]) < 1e-10
        # Liouville: product of multipliers = exp(-d T)
        assert abs(np.prod(o["mu"]).real - math.exp(-P.d * P.T)) < 1e-4
    muA = max(ORB["A"]["mu"], key=abs).real
    muB = max(ORB["B"]["mu"], key=abs).real
    assert -6.4 < muA < -6.0 and 70 < muB < 80


def run(ctl, target, periods, seed=1):
    cloud = np.array([[0.3, 0.1]])
    s = Session(P, ORB, cloud, rng=np.random.default_rng(seed))
    s.apply({"type": "controller", "value": ctl})
    s.apply({"type": "target", "value": target})
    s.apply({"type": "intervene", "value": True})
    for _ in range(periods * P.n):
        s.step()
    return s


def test_free_system_is_chaotic():
    s = Session(P, ORB, np.array([[0.3, 0.1]]))
    for _ in range(150 * P.n):
        s.step()
    assert s.lyapunov() > 0.05
    assert (s.nex_at >= 0).sum() == NB - 1


def test_state_feedback_locks_both_orbits():
    for t in "AB":
        s = run("fb", t, 60)
        assert (s.lock_at >= 0).sum() == NB


def test_pyragas_locks_A_and_cannot_hold_B():
    a = run("pyr", "A", 150)
    assert (a.lock_at >= 0).sum() == NB and abs(a.u[0]) < 1e-8
    b = run("pyr", "B", 150)
    assert (b.lock_at >= 0).sum() == 0


def test_replay_is_deterministic():
    s = Session(P, ORB, np.array([[0.3, 0.1]]))
    for _ in range(3 * P.n):
        s.step()
    s.apply({"type": "intervene", "value": True})
    for _ in range(5 * P.n):
        s.step()
    first = (s.X.copy(), s.V.copy(), s.k)
    s.replay()
    for _ in range(first[2]):
        s.step()
    assert np.array_equal(s.X, first[0]) and np.array_equal(s.V, first[1])
