#!/usr/bin/env python3
"""Run the offline gameplay benchmark from native/ and compare with a saved run."""
import argparse
import itertools
import json
import os
from pathlib import Path
import statistics
import subprocess
import tempfile


MAPS = ("bhop_eazy", "bhop_arcane_v1", "bhop_thoughts_css")
LOOKS = ("source", "potato", "cinematic")
PARTIES = ("solo", "ghost", "room")
METRICS = ("report", "fps", "mean", "p99", "p999", "max", "load", "peak")
DEFAULT_BINARY = "apps/native/build/bunnyhop-native-gameplay-benchmark"


def scenes(suite):
    if suite == "rates":
        for rate, limit in itertools.product((125, 1000, 2000, 4000, 8000), (60, 144, 240, 360, 0)):
            yield MAPS[0], "source", 1080, "solo", rate, limit
    elif suite == "full":
        for name, look, height, party in itertools.product(MAPS, LOOKS, (1080, 1440), PARTIES):
            yield name, look, height, party, 1000, 0
    else:
        for name in MAPS:
            yield name, "source", 1080, "solo", 1000, 0


def specification(scene, maps, output, frames):
    name, look, height, party, rate, limit = scene
    graphics = {"graphicsPreset": look}
    if look == "potato":
        graphics = dict(graphicsPotato=True, graphicsAntialias=False, graphicsAnisotropy=1,
                        graphicsWaterReflections=False, graphicsPrecipitation="off")
    return dict(path=str(maps / (name + ".bsp")), out=str(output), width=height * 16 // 9, height=height,
                warmup=100, frames=frames, mouseHz=rate, fpsLimit=limit, graphics=graphics, followMouse=True,
                panels=False, ghosts={"solo": 0, "ghost": 1, "room": 15}[party], solidActors=party == "room")


def measure(binary, spec):
    output = Path(spec["out"])
    source = output.with_suffix(".spec")
    source.write_text(json.dumps(spec))
    output.unlink(missing_ok=True)
    process = subprocess.run([binary, source], capture_output=True, text=True, timeout=90)
    if process.returncode:
        raise SystemExit(process.stderr[-2000:] or f"Benchmark exited with {process.returncode}")
    data = json.loads(output.read_text())
    frame = data["frame"]
    if len(data["framesMs"]) != spec["frames"] or not data.get("measuredReports"):
        raise SystemExit("Missing frames or reports. Rebuild the gameplay benchmark or increase --frames.")
    return dict(report=data["reportToSwap"]["p50Ms"], fps=frame["fps"], mean=frame["meanMs"],
                p99=frame["p99Ms"], p999=frame["p999Ms"], max=frame["maxMs"], load=data["loadMs"],
                peak=data["peakMiB"], worst=data["worstFrameMs"], phases=data["phases"],
                pump=data["reportToPump"], swap=data["reportToSwap"], reports=data["measuredReports"],
                gpu=data["gpu"], driver=data["driver"], presenter=data["presenter"],
                example=data.get("exampleReport"), worstIndex=data["worstFrameIndex"])


def show(current, previous):
    print("Synthetic report to swap return (p50), frame times and load in ms. Peak resident memory in MiB.")
    print("Medians by scene. Previous row uses the last saved results.")
    for label, table in (("Current", current), ("Previous", previous)):
        if table:
            rows = next(iter(table.values()))
            print(f"{label} ({len(rows)} runs)  {rows[0]['gpu']}  {rows[0]['driver']}")
    print(f"{'Scene':50s} " + " ".join(f"{key:>8s}" for key in METRICS))
    for name, runs in current.items():
        for label, rows in ((name, runs), ("previous", previous.get(name))):
            if rows:
                values = [statistics.median(run[key] for run in rows) for key in METRICS]
                print(f"{label:50s} " + " ".join(f"{value:8.2f}" for value in values))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("maps", type=Path)
    parser.add_argument("save", type=Path, help="Compare with this JSON file, then replace it on success")
    parser.add_argument("--binary", type=Path, default=Path(DEFAULT_BINARY))
    parser.add_argument("--suite", choices=("main", "full", "rates"), default="main")
    parser.add_argument("--runs", type=int, default=3)
    parser.add_argument("--frames", type=int, help="Measured frames per run, default 2000 or about 2 s for rates")
    args = parser.parse_args()
    if args.runs < 1 or (args.frames is not None and not 1 <= args.frames <= 100000):
        parser.error("Specify positive runs and 1 to 100000 frames")
    previous = json.loads(args.save.read_text()) if args.save.exists() else {}
    cases = list(scenes(args.suite))
    if previous and set(previous) != {"-".join(map(str, scene)) for scene in cases}:
        parser.error("Saved scenes differ. Use a separate file for each suite.")
    current = {}
    with tempfile.TemporaryDirectory() as folder:
        for index in range(args.runs):
            for scene in cases:
                frames = args.frames or (2 * (scene[-1] or 500) if args.suite == "rates" else 2000)
                spec = specification(scene, args.maps, Path(folder) / "frames.json", frames)
                name = "-".join(map(str, scene))
                print(f"Run {index + 1} {name}", flush=True)
                load = os.getloadavg()[0] if hasattr(os, "getloadavg") else None
                run = measure(args.binary.resolve(), spec)
                current.setdefault(name, []).append(dict(run, frames=frames, systemLoad=load))
            cases.reverse()
    show(current, previous)
    args.save.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", dir=args.save.parent, delete=False) as pending:
        json.dump(current, pending, indent=2)
        pending.write("\n")
    Path(pending.name).replace(args.save)


if __name__ == "__main__":
    main()
