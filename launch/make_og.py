"""Share image: one real 1200x630 frame of the hero, the same moment that opens clip_machine.mp4 (deep in the shake).

    python3 launch/make_og.py                             # http://localhost:4173/ -> frontend/public/og.png
    python3 launch/make_og.py --out /tmp/og.png           # look first

index.html needs og:title, og:image, og:url (absolute URLs, X does not resolve relative ones) and twitter:card = summary_large_image.
"""
import asyncio
from pathlib import Path

from clip_machine import HERE, options, play
from record import Page


async def main(a):
    a.open = 0
    async with Page(9333 + a.port, 1200, 630) as p:
        log, _ = await play(p, a)
        Path(a.out).write_bytes(await p.shot())
        print(f"wrote {a.out}, percentages {log[-1]}, page errors: {p.errors[:3] or 'none'}")


if __name__ == "__main__":
    ap = options(__doc__, HERE.parent / "frontend/public/og.png")
    ap.set_defaults(hide=".pause, #hero .hero-act, #hero .hero-names button[aria-pressed=false]")
    asyncio.run(main(ap.parse_args()))
