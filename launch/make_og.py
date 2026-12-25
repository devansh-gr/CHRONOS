"""Social card: one real 1200x630 frame of the hero, saved to frontend/public/og.png.

Uses the frozen clock from record.py, so the same arguments give the same moment of the run.

    python3 launch/make_og.py                                  # http://localhost:4173/ at 13.5 s (during the shake)
    python3 launch/make_og.py --at 13.5 --hide ".h-mini"          # hide controls that crowd a small card

index.html needs these tags for the card to show (absolute URL, X does not resolve relative ones):
    <meta property="og:title" content="Can AI tame chaos with 6% of the force shaking it?" />
    <meta property="og:image" content="https://devansh-gr.github.io/CHRONOS/og.png" />
    <meta property="og:url" content="https://devansh-gr.github.io/CHRONOS/" />
    <meta name="twitter:card" content="summary_large_image" />
"""
import argparse
import asyncio
import json
from pathlib import Path

from record import Page

OUT = Path(__file__).resolve().parent.parent / "frontend/public/og.png"


async def main(a):
    async with Page(9333 + a.port, 1200, 630) as p:
        await p.open(a.url, a.ready)
        if a.hide:
            css = json.dumps(a.hide + "{visibility:hidden!important}")
            await p.js(f"document.head.appendChild(Object.assign(document.createElement('style'), {{textContent: {css}}})) && 1")
        for _ in range(round(a.at * 60)):
            await p.step(1000 / 60)
        Path(a.out).write_bytes(await p.shot())
        print(f"wrote {a.out} at t = {a.at} s, page errors: {p.errors[:3] or 'none'}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--url", default="http://localhost:4173/")
    ap.add_argument("--at", type=float, default=13.5)
    ap.add_argument("--hide", default="", help="CSS selector list to hide")
    ap.add_argument("--out", default=str(OUT))
    ap.add_argument("--ready", default="document.querySelector('canvas')")
    ap.add_argument("--port", type=int, default=83)
    asyncio.run(main(ap.parse_args()))
