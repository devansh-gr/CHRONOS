"""Portrait (4:5) looping clip of the hero machine, same recipe as clip_thread.mp4. Run it when the hero is finished.

It records one take with the frozen clock from record.py. The hero opens settled, so the script presses "Start over" first and records from there:
chaos, both sides caught, a hold, then a real press on the shake button that is never released. The clip opens inside that shake, cuts to the start of the take after 1.5 s, and ends where it opened, so it loops.
The script finds the moments by reading the percentages on the page, frame by frame, and saves them next to the video as .log.json.

    cd frontend && npm run build && npx vite preview      # the built site on :4173; the dev server can reload in the middle of a take
    python3 launch/clip_machine.py --size 360x450 --out /tmp/test.mp4      # quick check, look at it first
    python3 launch/clip_machine.py                                         # -> launch/clip_machine.mp4

Check --button and --hide against the finished hero. Hidden things become transparent, so the button can still be pressed.
"""
import argparse
import asyncio
import json
import os
import subprocess
import tempfile
from pathlib import Path

from record import Page

HERE, FPS = Path(__file__).resolve().parent, 60


async def play(p, a, frame=None):
    """Step the page to `a.fall + a.open` seconds after the press. Returns the percentages of every frame and the frame of the press."""
    await p.open(a.url, f"document.querySelector('canvas') && document.querySelectorAll({json.dumps(a.pct)}).length >= 2")
    css = json.dumps(a.hide + "{opacity:0!important}" if a.hide else "")
    await p.js(f"document.head.appendChild(Object.assign(document.createElement('style'), {{textContent: {css}}})) && 1")
    read = f"[...document.querySelectorAll({json.dumps(a.pct)})].slice(0, 2).map(e => parseInt(e.getAttribute('aria-label') || e.textContent))"

    async def click(find, kinds):
        x, y = await p.js(f"(r => [r.x + r.width / 2, r.y + r.height / 2])({find}.getBoundingClientRect())")
        for kind in ("mouseMoved", *kinds):
            await p.call("Input.dispatchMouseEvent", {"type": kind, "x": x, "y": y, "button": "none" if kind == "mouseMoved" else "left", "clickCount": 1})

    for _ in range(20 * FPS):                                              # the hero solves its opening first; then go back to the chaos
        await p.step(1000 / FPS)
        if min(v or 0 for v in await p.js(read)) >= 95:
            break
    await click(f"[...document.querySelectorAll('#hero button')].find(b => b.textContent.trim() === {json.dumps(a.restart)})", ("mousePressed", "mouseReleased"))
    for _ in range(5 * FPS):
        await p.step(1000 / FPS)
        if await p.js(read) == [0, 0]:
            break
    else:
        raise SystemExit("the page never went back to 0% after the restart press")
    log, press, held = [], None, 0
    while press is None or len(log) < press + round((a.fall + a.open) * FPS):
        await p.step(1000 / FPS)
        log.append(await p.js(read))
        if frame:
            frame(await p.shot())
        held = held + 1 if min(log[-1]) >= a.level else 0
        if press is None and held >= a.hold * FPS:
            await click(f"document.querySelector({json.dumps(a.button)})", ("mousePressed",))
            press = len(log)
        if press is None and len(log) > 60 * FPS:
            raise SystemExit(f"both sides never held {a.level}% for {a.hold} s; last values {log[-1]}")
    return log, press


async def main(a):
    w, h = a.size
    raw = tempfile.mktemp(suffix=".mkv")
    ff = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "image2pipe", "-c:v", "png", "-framerate", str(FPS), "-i", "-",
                           "-c:v", "libx264rgb", "-preset", "ultrafast", "-qp", "0", raw], stdin=subprocess.PIPE)
    async with Page(9333 + a.port, a.view, round(a.view * h / w) + a.crop, w / a.view) as p:
        log, press = await play(p, a, ff.stdin.write)
        print("page errors:", p.errors[:3] or "none")
    ff.stdin.close()
    if ff.wait():
        raise SystemExit("ffmpeg failed")
    end, cut = len(log), len(log) - round(a.open * FPS)                    # the clip plays [cut, end) and then [start, cut)
    start = max(round(a.skip * FPS), end - round(a.longest * FPS))
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", raw, "-an", "-filter_complex",
                    f"[0]crop={w}:{h}:0:0,split[a][b];[a]trim=start_frame={cut}:end_frame={end},setpts=PTS-STARTPTS[x];[b]trim=start_frame={start}:end_frame={cut},setpts=PTS-STARTPTS[y];"
                    f"[x][y]concat,scale={w}:{h}:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv420p",
                    "-c:v", "libx264", "-preset", "slow", "-crf", str(a.crf), "-maxrate", "18M", "-bufsize", "36M", "-colorspace", "bt709",
                    "-bsf:v", "h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1", "-movflags", "+faststart", a.out], check=True)
    os.remove(raw)
    shown = log[cut:end] + log[start:cut]
    Path(a.out).with_suffix(".log.json").write_text(json.dumps(shown))
    print(f"wrote {a.out}: {len(shown) / FPS:.1f} s, opens at {shown[0]}, cuts to {log[start]}, press at {log[press - 1]}, ends at {shown[-1]}")
    if max(log[start]) > 0:
        print(f"WARNING: the take starts at {log[start]}, not at 0%. Raise --longest or lower --fall.")


def options(doc, out):
    ap = argparse.ArgumentParser(description=doc, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--url", default="http://localhost:4173/")
    ap.add_argument("--out", default=str(out))
    ap.add_argument("--pct", default="#hero .pct", help="CSS selector of the two percentages, AI alone first")
    ap.add_argument("--button", default="#hero button.solid", help="CSS selector of the hold-to-shake button")
    ap.add_argument("--restart", default="Start over", help="words on the button that goes back to the chaos")
    ap.add_argument("--hide", default=".pause, #hero .hero-act button, #hero .hero-names button[aria-pressed=false]", help="CSS selector list to make transparent")
    ap.add_argument("--hold", type=float, default=0.7, help="seconds both sides stay at --level or more before the shake")
    ap.add_argument("--level", type=int, default=100, help="percentage, as shown on the page, that both sides must reach before the shake")
    ap.add_argument("--fall", type=float, default=5.4, help="seconds of shake before the opening frame")
    ap.add_argument("--open", type=float, default=1.5, help="seconds of shake shown first")
    ap.add_argument("--port", type=int, default=90)
    return ap


if __name__ == "__main__":
    ap = options(__doc__, HERE / "clip_machine.mp4")
    ap.add_argument("--size", type=lambda s: tuple(map(int, s.split("x"))), default=(1080, 1350))
    ap.add_argument("--view", type=int, default=520, help="page width in CSS pixels; smaller makes everything larger in the frame")
    ap.add_argument("--crop", type=int, default=56, help="CSS pixels cut off the bottom, where the hidden buttons are")
    ap.add_argument("--skip", type=float, default=0.3, help="seconds dropped from the start of the take")
    ap.add_argument("--longest", type=float, default=17.5, help="longest clip in seconds; a longer take loses its first moments")
    ap.add_argument("--crf", type=int, default=17)
    asyncio.run(main(ap.parse_args()))
