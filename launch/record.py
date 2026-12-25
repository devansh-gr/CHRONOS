"""Frame-stepped capture of the hero to a silent 1920x1080, 60 fps H.264 MP4.

The page's clock is replaced before any script loads (performance.now, Date.now, requestAnimationFrame, setTimeout,
setInterval, CSS animations and transitions). Time moves only when this script moves it, 1/60 s per frame, so a slow
machine takes longer to record but never drops a frame, and two runs step through the same times.

    cd frontend && npm run build && npx vite preview           # serve the built site on :4173 (the dev server hot-reloads mid-take)
    python3 launch/record.py                                   # http://localhost:4173/, 21 s -> launch/chronos_cut.mp4
    python3 launch/record.py --url https://devansh-gr.github.io/CHRONOS/ --seconds 21
    python3 launch/record.py --seconds 2 --out /tmp/test.mp4   # quick check

Needs Google Chrome, ffmpeg and the Python package `websockets`. The output has no audio track.
"""
import argparse
import asyncio
import base64
import json
import shutil
import subprocess
import tempfile
import time
import urllib.request
from pathlib import Path

import websockets

CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
GPU = ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]

CLOCK = r"""
(() => {
  const realRaf = window.requestAnimationFrame.bind(window), epoch = Date.now()
  let now = 0, id = 1, raf = new Map(), timers = new Map()
  performance.now = () => now
  Date.now = () => epoch + now
  window.requestAnimationFrame = f => { raf.set(id, f); return id++ }
  window.cancelAnimationFrame = i => { raf.delete(i) }
  const add = (f, ms, every, args) => { timers.set(id, { f, at: now + Math.max(0, +ms || 0), every, args }); return id++ }
  // zero-delay timers stay real, so libraries that use them to yield still make progress while the clock is frozen
  const realTimeout = window.setTimeout.bind(window), realClear = window.clearTimeout.bind(window)
  window.setTimeout = (f, ms, ...a) => typeof f === 'function' && ms > 0 ? -add(f, ms, 0, a) : realTimeout(f, 0, ...a)
  window.setInterval = (f, ms, ...a) => -add(f, ms, Math.max(1, ms), a)
  window.clearTimeout = window.clearInterval = i => { i < 0 ? timers.delete(-i) : realClear(i) }
  const seen = new WeakMap()
  window.__clock = {
    pending: () => raf.size,
    now: () => now,
    async step(ms) {
      now += ms
      for (const [i, t] of [...timers]) if (timers.has(i) && t.at <= now) { t.every ? (t.at += t.every) : timers.delete(i); t.f(...t.args) }
      const q = raf; raf = new Map()
      for (const f of q.values()) f(now)
      for (const a of document.getAnimations()) {   // CSS animations and transitions follow the same clock
        if (!seen.has(a)) { a.pause(); seen.set(a, now - ms) }
        const end = a.effect ? a.effect.getComputedTiming().endTime : Infinity
        const t = now - seen.get(a)
        t >= end ? a.finish() : (a.currentTime = t)
      }
      await new Promise(r => realRaf(() => realRaf(r)))   // let the browser present this state before the screenshot
    },
  }
})()
"""


class Page:
    """One headless Chrome tab with the frozen clock installed."""

    def __init__(self, port, width, height, scale=1.0):
        self.port, self.size, self.scale, self.n, self.errors = port, (width, height), scale, 0, []

    async def __aenter__(self):
        self.dir = tempfile.mkdtemp(prefix="chronos-rec-")
        self.proc = subprocess.Popen([CHROME, "--headless=new", *GPU, f"--remote-debugging-port={self.port}",
                                      f"--window-size={self.size[0]},{self.size[1]}", "--hide-scrollbars", "--mute-audio",
                                      "--force-color-profile=srgb", f"--user-data-dir={self.dir}", "about:blank"],
                                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(100):
            try:
                tabs = json.load(urllib.request.urlopen(f"http://127.0.0.1:{self.port}/json"))
                url = next(t for t in tabs if t["type"] == "page")["webSocketDebuggerUrl"]
                break
            except Exception:
                await asyncio.sleep(0.1)
        else:
            self.proc.kill()
            raise SystemExit("Chrome did not start")
        self.ws = await websockets.connect(url, max_size=200_000_000)
        await self.call("Runtime.enable")
        await self.call("Page.enable")
        await self.call("Emulation.setDeviceMetricsOverride", {"width": self.size[0], "height": self.size[1],
                                                               "deviceScaleFactor": self.scale, "mobile": False})
        await self.call("Page.addScriptToEvaluateOnNewDocument", {"source": CLOCK})
        return self

    async def __aexit__(self, *_):
        await self.ws.close()
        self.proc.kill()
        self.proc.wait()
        shutil.rmtree(self.dir, ignore_errors=True)

    async def call(self, method, params=None):
        self.n += 1
        me = self.n
        await self.ws.send(json.dumps({"id": me, "method": method, "params": params or {}}))
        while True:
            r = json.loads(await self.ws.recv())
            if r.get("method") == "Runtime.exceptionThrown":
                d = r["params"]["exceptionDetails"]
                self.errors.append(d.get("exception", {}).get("description") or d.get("text", ""))
            if r.get("method") == "Runtime.consoleAPICalled" and r["params"]["type"] == "error":
                self.errors.append(" ".join(str(a.get("value", a.get("description", ""))) for a in r["params"]["args"]))
            if r.get("id") == me:
                if "error" in r:
                    raise RuntimeError(f"{method}: {r['error']}")
                return r["result"]

    async def js(self, expr):
        r = await self.call("Runtime.evaluate", {"expression": expr, "awaitPromise": True, "returnByValue": True})
        if "exceptionDetails" in r:
            raise RuntimeError(r["exceptionDetails"].get("exception", {}).get("description", "script error"))
        return r["result"].get("value")

    async def open(self, url, ready, timeout=30):
        await self.call("Page.navigate", {"url": url})
        t0 = time.time()
        while time.time() - t0 < timeout:
            if await self.js(f"!!(window.__clock && window.__clock.pending() && document.fonts.status === 'loaded' && ({ready}))"):
                return
            await asyncio.sleep(0.2)
        raise SystemExit(f"page never became ready: {self.errors[:3] or 'no animation frame was requested'}")

    async def step(self, ms):
        await self.js(f"window.__clock.step({ms})")

    async def shot(self):
        r = await self.call("Page.captureScreenshot", {"format": "png", "optimizeForSpeed": True})
        return base64.b64decode(r["data"])


async def record(a):
    frames = round(a.seconds * a.fps)
    w, h = a.size
    ff = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "image2pipe", "-c:v", "png", "-framerate", str(a.fps), "-i", "-",
                           "-an", "-vf", f"scale={w}:{h}:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv420p",
                           "-c:v", "libx264", "-preset", "slow", "-crf", str(a.crf), "-maxrate", "24M", "-bufsize", "48M",
                           "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
                           "-bsf:v", "h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1",
                           "-movflags", "+faststart", a.out], stdin=subprocess.PIPE)
    async with Page(9333 + a.port, w, h, a.scale) as p:
        await p.open(a.url, a.ready)
        if a.start_js:
            await p.js(a.start_js)
        t0 = time.time()
        for i in range(frames):
            await p.step(1000 / a.fps)
            ff.stdin.write(await p.shot())
            if i % (5 * a.fps) == 0:
                print(f"frame {i}/{frames}, {time.time() - t0:.0f} s", flush=True)
        if a.log_js:
            Path(a.out).with_suffix(".log.json").write_text(json.dumps(await p.js(a.log_js)))
        ff.stdin.close()
        if ff.wait():
            raise SystemExit("ffmpeg failed")
        print(f"wrote {a.out}: {frames} frames in {time.time() - t0:.0f} s, page errors: {p.errors[:3] or 'none'}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--url", default="http://localhost:4173/")
    ap.add_argument("--out", default="launch/chronos_cut.mp4")
    ap.add_argument("--seconds", type=float, default=21)
    ap.add_argument("--fps", type=int, default=60)
    ap.add_argument("--size", type=lambda s: tuple(map(int, s.split("x"))), default=(1920, 1080))
    ap.add_argument("--scale", type=float, default=1.0, help="device scale factor; 2 renders at 4K and downsamples")
    ap.add_argument("--crf", type=int, default=15)
    ap.add_argument("--ready", default="document.querySelector('canvas')", help="JS that is truthy once the hero can start")
    ap.add_argument("--start-js", help="optional JS to run on the ready page before frame 0")
    ap.add_argument("--log-js", help="optional JS evaluated after the last frame; its value is saved next to the video as .log.json")
    ap.add_argument("--port", type=int, default=80)
    a = ap.parse_args()
    if not shutil.which("ffmpeg"):
        raise SystemExit("ffmpeg is not installed, so no video can be written")
    asyncio.run(record(a))
