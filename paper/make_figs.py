"""Builds every figure data file, results table and quoted number in chronos_note.tex from
backend/exported_artifacts/*.json. Figure 1 also calls the engine to recompute the attractor section
and the Riccati ellipsoid from the exported parameters and orbit samples.

    cd paper && ../backend/.venv/bin/python make_figs.py && tectonic chronos_note.tex
    ../backend/.venv/bin/python make_figs.py --png      # also Figures 1 and 2 as 300 DPI images in launch/

It also writes the numbers shown on the web page to frontend/src/results.json.
"""
import json
import math
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
BACK = HERE.parent / "backend"
sys.path.insert(0, str(BACK))
from benchmark import hybrid_tables  # noqa: E402
from chronos.kernels import section  # noqa: E402

ART, GEN = BACK / "exported_artifacts", HERE / "gen"
GEN.mkdir(exist_ok=True)
phys = json.loads((ART / "physics_default.json").read_text())
bench = json.loads((ART / "benchmark_summary.json").read_text())
CTRL = [("NONE", "No control"), ("PYRAGAS", "Pyragas"), ("LQR", "Periodic LQR"), ("SAC_CLEAN", "SAC (clean)"),
        ("SAC_ROBUST", "SAC (robust)"), ("HYBRID", "Hybrid")]
SHORT = {"PYRAGAS": "Pyr", "LQR": "Lqr", "SAC_CLEAN": "Sac", "SAC_ROBUST": "Rob", "HYBRID": "Hyb"}
SIG = {0.0: "Zero", 0.01: "One", 0.02: "Two"}
rows = {(r["u_max"], r["sigma"]): r["controllers"] for r in bench["results"]}
orb = {o["id"]: o for o in phys["orbits"]}
pct = lambda v: f"{100 * v:.1f}"


def sci(v, digits=1):
    m, e = f"{v:.{digits}e}".split("e")
    return rf"{m}\times 10^{{{int(e)}}}"


def write(name, text):
    (GEN / name).write_text(text)


# quoted numbers
M = {}
for s, sn in SIG.items():
    for c, cn in SHORT.items():
        M[f"cap{cn}{sn}"] = pct(rows[0.03, s][c]["capture"])
        M[f"eff{cn}{sn}"] = f"{rows[0.03, s][c]['mean_effort']:.3f}"
        if c != "PYRAGAS":
            M[f"late{cn}{sn}"] = pct(bench["curves_40T"]["by_sigma"][str(s)][c]["locked"][-1])
            M[f"mid{cn}{sn}"] = pct(bench["curves_40T"]["by_sigma"][str(s)][c]["locked"][24])
    M[f"gapLqr{sn}"] = f"{100 * (rows[0.03, s]['HYBRID']['capture'] - rows[0.03, s]['LQR']['capture']):.1f}"
z = rows[0.03, 0.0]
M["gapSacZero"] = f"{100 * (z['HYBRID']['capture'] - z['SAC_CLEAN']['capture']):.1f}"
M["capSacBigMin"] = pct(min(rows[0.15, s]["SAC_CLEAN"]["capture"] for s in SIG))
M["ratioSac"] = f"{z['SAC_CLEAN']['mean_effort'] / z['HYBRID']['mean_effort']:.1f}"
M["ratioLqr"] = f"{z['LQR']['mean_effort'] / z['HYBRID']['mean_effort']:.1f}"
M["lqrSmallR"] = pct(z["LQR"]["tuning"]["R=0.1"])
M["lqrSmallOne"] = pct(rows[0.03, 0.01]["LQR"]["tuning"]["R=0.1"])
assert [rows[0.03, s]["LQR"]["R"] for s in SIG] == [10.0, 10.0, 0.1]  # stated in the text
M["effMax"] = f"{0.03 ** 2 * bench['horizon_T'] * phys['T']:.3f}"
M["partner"] = str(rows[0.15, 0.0]["PYRAGAS"]["captured_on_partner"])
M["capPyrBig"] = pct(rows[0.15, 0.0]["PYRAGAS"]["capture"])
L = phys["lyapunov"]["gamma_0.50"]
M["lyap"], M["lyapSe"] = f"{L['mean']:.4f}", f"{L['se']:.4f}"
M["rkErr"], M["rkOrder"] = sci(phys["integrator"]["one_period_error"]), f"{phys['integrator']['observed_order']:.2f}"
C, B, A = orb["P1-C"], orb["P1-B"], orb["P1-A"]
M["orbX"], M["orbV"] = (f"{q:.6f}" for q in C["s"])
M["muOne"], M["muTwo"] = (f"{q:.4f}" for q in C["mu"])
M["muA"] = f"{A['mu'][0]:.2f}"
M["maxRes"] = sci(max(o["residual"] for o in phys["orbits"]))
M["maxResDop"] = sci(max(o["residual_dop853"] for o in phys["orbits"]))
M["maxDet"] = sci(max(abs(o["det_M"] / o["det_expected"] - 1) for o in phys["orbits"]))
assert len(phys["orbits"]) == 7  # "Seven" is spelled out in the text
M["period"] = f"{phys['T']:.4f}"
H = bench["hybrid"]["0.03"]
tie = [round(1000 * sum(H["validation"][f"R=0.1,r={r}"]["captures"])) for r in (0.2, 0.25)]
assert tie[0] == tie[1]  # exact tie, broken by grid order in tune_hybrid
M["tieCount"] = str(tie[0])
M["hybR"], M["hybr"], M["hybrx"] = str(H["R"]), str(H["r"]), str(H["r_exit"])

# results tables
def table(umax, name):
    out = []
    for s in SIG:
        for i, (c, label) in enumerate(CTRL):
            r = rows[umax, s].get(c)
            if r is None or c == "NONE":
                continue
            best = max(v["capture"] for v in rows[umax, s].values() if v)
            cap = pct(r["capture"])
            cap = rf"\textbf{{{cap}}}" if r["capture"] == best else cap
            ts = "n/a" if r["median_settle_T"] is None else f"{r['median_settle_T']:.2f}"
            setting = {"PYRAGAS": lambda: f"$K={r['gain']:g}$" if r["capture"] else "none effective",
                       "LQR": lambda: f"$R={r['R']:g}$",
                       "HYBRID": lambda: f"$R={r['R']:g},\\ r={r['r']:g}$"}.get(c, lambda: "")()
            head = f"{s:g}" if c == "PYRAGAS" else ""
            out.append(f"{head} & {label} & {cap} & [{100 * r['ci95'][0]:.1f}, {100 * r['ci95'][1]:.1f}] & {ts} & {r['mean_effort']:.4f} & {r['rmse']:.3f} & {setting} \\\\")
        out.append(r"\midrule" if s != 0.02 else "")
    write(name, "\n".join(out))


table(0.03, "table_main.tex")
write("table_large.tex", "\n".join(
    f"{lab} & " + " & ".join(f"{pct(rows[0.15, s][c]['capture'])}" for s in SIG) + " & " +
    " & ".join(f"{rows[0.15, s][c]['mean_effort']:.3f}" for s in SIG) + r" \\"
    for c, lab in CTRL if rows[0.15, 0.0].get(c) and c != "NONE"))
rs = (0.1, 0.15, 0.2, 0.25, 0.3)
write("table_tune.tex", "\n".join(
    f"{R:g} & " + " & ".join((rf"\textbf{{{pct(H['validation'][f'R={R},r={r}']['mean'])}}}" if (R, r) == (H["R"], H["r"]) else
                              pct(H["validation"][f"R={R},r={r}"]["mean"])) for r in rs) + r" \\" for R in (0.1, 1.0, 10.0)))

# 40 T curves
for s, sn in SIG.items():
    c = bench["curves_40T"]["by_sigma"][str(s)]
    write(f"curve_{sn}.dat", "T " + " ".join(SHORT[k] for k in c) + "\n" + "\n".join(
        f"{i + 1} " + " ".join(f"{100 * c[k]['locked'][i]:.2f}" for k in c) for i in range(bench["curves_40T"]["periods"])))

# effort bars
write("effort.dat", "sigma " + " ".join(SHORT[c] for c in SHORT) + "\n" + "\n".join(
    f"{i} " + " ".join(f"{rows[0.03, s][c]['mean_effort']:.5f}" for c in SHORT) for i, s in enumerate(SIG)))

# phase plane
p = phys["params"]
prm, n = (p["d"], p["a"], p["b"], p["g"], p["w"]), phys["steps_per_period"]
sec = section(0.1, 0.0, 0, 200, 3000, n, *prm)
write("section.dat", "x v\n" + "\n".join(f"{x:.4f} {v:.4f}" for x, v in sec))
for k in ("P1-B", "P1-C"):
    S = orb[k]["samples"]
    write(f"orbit_{k[-1]}.dat", "x v\n" + "\n".join(f"{x:.5f} {v:.5f}" for x, v in S[::2] + S[:1]))
_, P = hybrid_tables(np.array(C["samples"]), n, prm, H["R"])
th = np.linspace(0, 2 * math.pi, 121)
axes = []
for k in range(n):
    lam, V = np.linalg.eigh(P[k])
    axes.append((H["r"] / math.sqrt(lam[1]), H["r"] / math.sqrt(lam[0])))
    if k % 32 == 0:
        for tag, r in (("in", H["r"]), ("out", H["r_exit"])):
            e = V @ (np.stack((np.cos(th), np.sin(th))) * (r / np.sqrt(lam))[:, None])
            write(f"ell_{tag}_{k}.dat", "x v ex ev\n" + "\n".join(
                f"{C['samples'][k][0] + a:.5f} {C['samples'][k][1] + b:.5f} {a:.5f} {b:.5f}" for a, b in e.T))
axes = np.array(axes)
M["axMinLo"], M["axMinHi"] = f"{axes[:, 0].min():.2f}", f"{axes[:, 0].max():.2f}"
M["axMaxLo"], M["axMaxHi"] = f"{axes[:, 1].min():.2f}", f"{axes[:, 1].max():.2f}"

write("numbers.tex", "\n".join(rf"\newcommand{{\{k}}}{{\ensuremath{{{v}}}}}" for k, v in M.items())
      + "\n" + rf"\newcommand{{\orbXraw}}{{{C['s'][0]:.6f}}}\newcommand{{\orbVraw}}{{{C['s'][1]:.6f}}}")
print(f"wrote {len(list(GEN.iterdir()))} files to {GEN}")

# the web page: Table 2 and the 40 T curves
page = {"table": [{"sigma": s, "rows": [
    {"id": c, "name": label, "capture": pct(r["capture"]), "ci": [f"{100 * q:.1f}" for q in r["ci95"]],
     "settling": "n/a" if r["median_settle_T"] is None else f"{r['median_settle_T']:.2f}", "effort": f"{r['mean_effort']:.4f}", "rmse": f"{r['rmse']:.3f}",
     "setting": {"PYRAGAS": lambda: f"K = {r['gain']:g}" if r["capture"] else "none effective", "LQR": lambda: f"R = {r['R']:g}",
                 "HYBRID": lambda: f"R = {r['R']:g}, r = {r['r']:g}"}.get(c, lambda: "")()}
    for c, label in CTRL if c != "NONE" for r in [rows[0.03, s][c]]]} for s in SIG],
    "curves": [{"sigma": s, **{c: [round(100 * q, 1) for q in bench["curves_40T"]["by_sigma"][str(s)][c]["locked"]]
                               for c in ("HYBRID", "SAC_CLEAN", "SAC_ROBUST", "LQR")}} for s in SIG]}
(HERE.parent / "frontend/src/results.json").write_text(json.dumps(page))

# Figures 1 and 2 on their own, cut from the note so they cannot drift from it
if "--png" in sys.argv:
    tex = (HERE / "chronos_note.tex").read_text()
    colours = "\n".join(q for q in tex.splitlines() if q.startswith(r"\definecolor"))
    head = (r"\documentclass[varwidth=21cm,border=16pt]{standalone}\usepackage[T1]{fontenc}\usepackage{lmodern,amsmath,pgfplots,xcolor}"
            r"\pgfplotsset{compat=1.17}\usepgfplotslibrary{groupplots}" + colours + r"\input{gen/numbers.tex}\begin{document}\centering ")
    for label, name in (("fig:plane", "fig1_phase"), ("fig:curves", "fig2_curves")):
        body = tex[:tex.index(rf"\label{{{label}}}")].rsplit(r"\begin{figure}[t]", 1)[1].split(r"\caption{")[0].replace(r"\centering", "", 1)
        if name == "fig2_curves":
            body = body.replace("height=4.9cm", "height=7.6cm")  # taller than in the note, to fill a feed image
        src = HERE / f"_{name}.tex"
        src.write_text(head + body + r"\end{document}")
        with tempfile.TemporaryDirectory() as tmp:
            subprocess.run(["tectonic", "-o", tmp, str(src)], cwd=HERE, check=True, capture_output=True)
            subprocess.run(["pdftoppm", "-png", "-r", "300", "-singlefile", f"{tmp}/_{name}.pdf", str(HERE.parent / "launch" / name)], check=True)
        src.unlink()
        print(f"wrote launch/{name}.png")
