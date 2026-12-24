"""CHRONOS API: static system data over HTTP, live simulation over one WebSocket per client."""
import asyncio
import json
import time

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from chronos.duffing import Params, attractor_cloud
from chronos.orbits import orbits as find_orbits
from chronos.session import Session, NB

FPS = 30          # frames sent per second
STRIDE = 2        # send every 2nd RK4 step

P = Params()
ORBITS = find_orbits(P)
CLOUD = attractor_cloud(P)

app = FastAPI(title="CHRONOS")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@app.get("/api/system")
def system():
    return {
        "params": {"d": P.d, "a": P.a, "b": P.b, "g": P.g, "w": P.w, "n": P.n, "T": P.T, "h": P.h},
        "branches": NB,
        "stride": STRIDE,
        "orbits": {
            name: {
                "seed": o["s"].tolist(),
                "mu": [complex(m).real for m in o["mu"]],
                "samples": o["samples"].round(6).tolist(),
            }
            for name, o in ORBITS.items()
        },
        "cloud": CLOUD.round(5).tolist(),
    }


@app.websocket("/ws")
async def ws(sock: WebSocket):
    await sock.accept()
    s = Session(P, ORBITS, CLOUD)
    state = {"speed": 1.5, "paused": False}

    async def receive():
        while True:
            cmd = json.loads(await sock.receive_text())
            t = cmd.get("type")
            if t == "speed":
                state["speed"] = float(cmd["value"])
            elif t == "pause":
                state["paused"] = bool(cmd["value"])
            elif t == "reset":
                s.reset()
            elif t == "replay":
                s.replay()
            else:
                s.apply(cmd)

    async def stream():
        carry, last = 0.0, time.perf_counter()
        while True:
            await asyncio.sleep(1 / FPS)
            now = time.perf_counter()
            dt, last = min(0.2, now - last), now
            xs, vs, gs, ks = [], [], [], []
            if not state["paused"]:
                carry += dt * state["speed"] * P.n
                steps = int(carry)
                carry -= steps
                for _ in range(steps):
                    s.step()
                    if s.k % STRIDE == 0:
                        ks.append(s.k)
                        xs.append(s.X.round(6).tolist())
                        vs.append(s.V.round(6).tolist())
                        gs.append(None if s.ghost is None else s.ghost.round(6).tolist())
            await sock.send_text(json.dumps({
                "type": "frame", "ks": ks, "x": xs, "v": vs, "ghost": gs,
                "events": s.take_events(), "m": s.metrics(),
            }))

    tasks = [asyncio.create_task(receive()), asyncio.create_task(stream())]
    try:
        await asyncio.wait(tasks, return_when=asyncio.FIRST_EXCEPTION)
    except WebSocketDisconnect:
        pass
    finally:
        for t in tasks:
            t.cancel()
