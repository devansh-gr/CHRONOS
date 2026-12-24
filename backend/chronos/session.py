"""Real-time CHRONOS session: branched timelines, controllers, event detection, deterministic replay."""
import math
import numpy as np

from .duffing import Params, rk4

NB = 8              # timelines: prime + 7 variants
NEXUS = 0.1         # distance from prime that counts as a split
LOCK_TOL = 1e-3     # error to target that counts as on-orbit
LOCK_HOLD = 5       # periods it must hold
LOG_STATE = {"branch", "intervene", "controller", "target", "kp", "kf", "umax", "eps"}


class Session:
    def __init__(self, p: Params, orbits, cloud, rng=None):
        self.p, self.orbits, self.cloud = p, orbits, cloud
        self.rng = rng or np.random.default_rng()
        self.cfg = {"controller": "pyr", "target": "A", "kp": 1.3, "kf": 2.0, "umax": 0.3, "eps": 1e-6}
        self.reset()

    # ---- lifecycle -------------------------------------------------------
    def reset(self, start=None):
        if start is None:
            start = self.cloud[self.rng.integers(len(self.cloud))]
        self.start = np.array(start, dtype=float)
        self.start_cfg = dict(self.cfg)
        self.log, self.replay_queue = [], []
        self._boot()
        self.branch(log=False)

    def replay(self):
        """Rerun from the same start, re-applying every logged command at the step it happened."""
        queue = list(self.log)
        self.cfg = dict(self.start_cfg)
        self._boot()
        self.branch(log=False)
        self.log, self.replay_queue = [], queue

    def _boot(self):
        n = self.p.n
        self.k = 0
        self.born = 0
        self.X = np.full(NB, self.start[0])
        self.V = np.full(NB, self.start[1])
        self.HV = np.zeros((n, NB))
        self.on = False
        self.ghost = None
        self.Ju = 0.0
        self.u = np.zeros(NB)
        self.lam_pair = np.array([[*self.start], [self.start[0] + 1e-8, self.start[1]]])
        self.lam_hist = []
        self.events = []
        self._clear_flags()

    def _clear_flags(self):
        self.nex_at = np.full(NB, -1)
        self.lock_at = np.full(NB, -1)
        self.run = np.zeros(NB, dtype=int)
        self.err = np.ones(NB)
        self.div_k = self.k

    # ---- commands --------------------------------------------------------
    def apply(self, cmd, log=True):
        kind, val = cmd.get("type"), cmd.get("value")
        if kind == "branch":
            if val is not None:
                self.cfg["eps"] = float(val)
            self.branch(log=False)
        elif kind == "intervene":
            self.on = bool(val) and self.cfg["controller"] != "none"
            self.ghost = np.array([self.X[0], self.V[0]]) if self.on else None
            if self.on:
                self.events.append({"type": "intervene", "k": self.k})
        elif kind == "controller":
            self.cfg["controller"] = val
            if val == "none":
                self.on, self.ghost = False, None
        elif kind == "target":
            self.cfg["target"] = val
            self.run[:] = 0
            self.lock_at[:] = -1
        elif kind in ("kp", "kf", "umax", "eps"):
            self.cfg[kind] = float(val)
        else:
            return
        if log and kind in LOG_STATE:
            self.log.append((self.k, cmd))

    def branch(self, log=True):
        eps = self.cfg["eps"]
        th = 2 * math.pi * np.arange(NB) / (NB - 1)
        x0, v0 = self.X[0], self.V[0]
        self.X = x0 + np.where(np.arange(NB) == 0, 0, eps * np.cos(th))
        self.V = v0 + np.where(np.arange(NB) == 0, 0, eps * np.sin(th))
        self.HV[:] = self.HV[:, :1]  # variants share the prime's past, so delayed feedback is valid at once
        self._clear_flags()
        self.events.append({"type": "branch", "k": self.k})

    # ---- dynamics --------------------------------------------------------
    def control(self):
        if not self.on:
            return np.zeros(NB)
        c, n = self.cfg["controller"], self.p.n
        if c == "pyr":
            if self.k - n < self.born:
                return np.zeros(NB)
            u = self.cfg["kp"] * (self.HV[self.k % n] - self.V)
        elif c == "fb":
            r = self.orbits[self.cfg["target"]]["samples"][self.k % n]
            kf = self.cfg["kf"]
            u = -kf * (self.X - r[0]) - kf / 2 * (self.V - r[1])
        else:
            return np.zeros(NB)
        m = self.cfg["umax"]
        return np.clip(u, -m, m)

    def step(self):
        p, n, k = self.p, self.p.n, self.k
        while self.replay_queue and self.replay_queue[0][0] <= k:
            self.apply(self.replay_queue.pop(0)[1])
        u = self.control()
        self.u = u
        self.Ju += u[0] ** 2 * p.h
        self.HV[k % n] = self.V
        self.X, self.V = rk4(p, k, self.X, self.V, u)
        if self.ghost is not None:
            self.ghost = np.array(rk4(p, k, *self.ghost))
        lp = self.lam_pair
        lp[:, 0], lp[:, 1] = rk4(p, k, lp[:, 0], lp[:, 1])
        self.k = k + 1
        self._detect()
        if self.k % n == 0:
            d = lp[1] - lp[0]
            r = float(np.hypot(*d))
            self.lam_hist = (self.lam_hist + [math.log(r / 1e-8)])[-300:]
            lp[1] = lp[0] + d / r * 1e-8

    def _detect(self):
        n, k = self.p.n, self.k
        r = self.orbits[self.cfg["target"]]["samples"][k % n]
        self.err = np.hypot(self.X - r[0], self.V - r[1])
        dp = np.hypot(self.X - self.X[0], self.V - self.V[0])
        for i in range(1, NB):
            if self.nex_at[i] < 0 and dp[i] > NEXUS:
                self.nex_at[i] = k
                self.events.append({"type": "nexus", "k": k, "i": i, "x": float(self.X[i]), "v": float(self.V[i])})
        active = self.on and self.cfg["controller"] != "none"
        for i in range(NB):
            if active and self.err[i] < LOCK_TOL:
                self.run[i] += 1
                if self.run[i] >= LOCK_HOLD * n and self.lock_at[i] < 0:
                    self.lock_at[i] = k
                    self.events.append({"type": "lock", "k": k, "i": i})
            elif self.err[i] > 1e-2:
                if self.lock_at[i] >= 0:
                    self.events.append({"type": "unlock", "k": k, "i": i})
                self.run[i], self.lock_at[i] = 0, -1

    # ---- readouts --------------------------------------------------------
    def lyapunov(self):
        if len(self.lam_hist) < 5:
            return None
        return float(np.mean(self.lam_hist) / self.p.T)

    def other_orbit_lock(self):
        """True when the prime sits on the orbit that was NOT targeted (delayed feedback can do this)."""
        other = "B" if self.cfg["target"] == "A" else "A"
        r = self.orbits[other]["samples"][self.k % self.p.n]
        return bool(np.hypot(self.X[0] - r[0], self.V[0] - r[1]) < LOCK_TOL)

    def metrics(self):
        return {
            "k": self.k,
            "periods": self.k / self.p.n,
            "lyapunov": self.lyapunov(),
            "nexus": int((self.nex_at >= 0).sum()),
            "locked": int((self.lock_at >= 0).sum()),
            "u_now": float(abs(self.u[0])),
            "Ju": self.Ju,
            "err": self.err.tolist(),
            "nex_at": self.nex_at.tolist(),
            "lock_at": self.lock_at.tolist(),
            "on": self.on,
            "other_lock": self.other_orbit_lock() if self.on else False,
            "replaying": bool(self.replay_queue),
            "cfg": self.cfg,
        }

    def take_events(self):
        ev, self.events = self.events, []
        return ev
