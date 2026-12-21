#!/usr/bin/env python3
"""Measures one run of the client on Linux: when it was ready, and memory, CPU, GPU and wakeups of the game and its
menu processes in each stretch of a budget script (--budget-script).

    measure.py --game bunnyhop-native --data DIR --out result.json steps/session.txt

A stretch is the time between two marks, `mark NAME` and `mark end`. Memory is read at its end, the rest over it.
"""
import argparse
import json
import os
import subprocess
import sys
import time

TICK = os.sysconf("SC_CLK_TCK")


def children(root):
    """The game and everything it started, by pid."""
    parents = {}
    for pid in filter(str.isdigit, os.listdir("/proc")):
        try:
            with open(f"/proc/{pid}/stat") as stat:
                parents.setdefault(int(stat.read().rsplit(")", 1)[1].split()[1]), []).append(int(pid))
        except OSError:
            pass
    found, queue = [], [root]
    while queue:
        pid = queue.pop()
        found.append(pid)
        queue += parents.get(pid, [])
    return found


def gpu(pid):
    """GPU engine time in ns and memory in KiB, from the driver's per-client counters."""
    clients = {}
    try:
        fds = os.listdir(f"/proc/{pid}/fdinfo")
    except OSError:
        return 0, 0
    for fd in fds:
        try:
            with open(f"/proc/{pid}/fdinfo/{fd}") as info:
                fields = dict(line.split(":", 1) for line in info if ":" in line)
        except OSError:
            continue
        client = fields.get("drm-client-id")
        if client:
            clients[client.strip()] = fields
    busy = memory = 0
    for fields in clients.values():
        for key, value in fields.items():
            if key.startswith("drm-engine-") and not key.startswith("drm-engine-capacity"):
                busy += int(value.split()[0])
            elif key in ("drm-memory-vram", "drm-memory-gtt"):
                memory += int(value.split()[0])
    return busy, memory


def sample(pid):
    out = {}
    try:
        with open(f"/proc/{pid}/comm") as comm:
            out["name"] = comm.read().strip()
        with open(f"/proc/{pid}/stat") as stat:
            fields = stat.read().rsplit(")", 1)[1].split()
        out["cpu"] = (int(fields[11]) + int(fields[12])) / TICK
        with open(f"/proc/{pid}/smaps_rollup") as rollup:
            memory = dict(line.split(":", 1) for line in rollup if ":" in line)
        kib = lambda key: int(memory[key].split()[0])
        out["pss"] = kib("Pss")
        out["private"] = kib("Private_Clean") + kib("Private_Dirty")
        wakeups = {}
        for thread in os.listdir(f"/proc/{pid}/task"):
            try:
                with open(f"/proc/{pid}/task/{thread}/status") as status:
                    wakeups[thread] = sum(int(line.split()[1]) for line in status if line.startswith("voluntary_ctxt"))
            except OSError:
                pass
        out["wakeups"] = wakeups
        out["gpu_ns"], out["gpu_kib"] = gpu(pid)
    except (OSError, KeyError, IndexError, ValueError):
        return None
    return out


def stretch(before, after, seconds):
    rows = {}
    for pid, now in after.items():
        then = before.get(pid, {"cpu": 0, "gpu_ns": 0, "wakeups": {}})
        row = rows.setdefault(now["name"], dict.fromkeys(("pss", "private", "gpu_mem", "cpu", "gpu", "wakeups"), 0))
        row["pss"] += now["pss"] / 1024
        row["private"] += now["private"] / 1024
        row["gpu_mem"] += now["gpu_kib"] / 1024
        row["cpu"] += (now["cpu"] - then["cpu"]) / seconds * 100
        row["gpu"] += (now["gpu_ns"] - then["gpu_ns"]) / 1e9 / seconds * 100
        # A thread that ended in between is left out; one that started counts from zero.
        woken = sum(count - then["wakeups"].get(thread, 0) for thread, count in now["wakeups"].items())
        row["wakeups"] += woken / seconds
    return {name: {key: round(value, 1) for key, value in row.items()} for name, row in rows.items()}


def forget_files(paths):
    """Drops the page cache of everything the start reads, for a cold start without root."""
    for root in paths:
        single = [(os.path.dirname(root), [], [os.path.basename(root)])]
        for folder, _, names in os.walk(root) if os.path.isdir(root) else single:
            for name in names:
                try:
                    fd = os.open(os.path.join(folder, name), os.O_RDONLY)
                    os.fsync(fd)
                    os.posix_fadvise(fd, 0, 0, os.POSIX_FADV_DONTNEED)
                    os.close(fd)
                except OSError:
                    pass


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("script")
    parser.add_argument("--game", required=True)
    parser.add_argument("--data", required=True, help="XDG_DATA_HOME of the run")
    parser.add_argument("--out", required=True)
    parser.add_argument("--timeout", type=float, default=240)
    parser.add_argument("--cold", nargs="*", default=None, help="files and folders to drop from the page cache first")
    parser.add_argument("extra", nargs="*", help="more arguments for the game, after --")
    options = parser.parse_args()
    marks = options.out + ".marks"
    if os.path.exists(marks):
        os.remove(marks)
    if options.cold:
        forget_files(options.cold)
    environment = dict(os.environ, XDG_DATA_HOME=options.data, XDG_CACHE_HOME=options.data + "/cache")
    log = open(options.out + ".log", "w")
    started = time.time()
    game = subprocess.Popen(
        [options.game, "--budget-script", options.script, marks, *options.extra],
        env=environment, stdout=log, stderr=log, cwd=os.path.dirname(os.path.abspath(options.game)))
    result = {"steps": [], "stretches": {}}
    seen, open_name, open_at, open_frames, before = 0, None, 0, 0, {}
    while game.poll() is None and time.time() - started < options.timeout:
        time.sleep(0.02)
        lines = open(marks).read().splitlines() if os.path.exists(marks) else []
        for line in lines[seen:]:
            at, frames, longest, step = line.split(" ", 3)
            result["steps"].append([round(int(at) - started * 1000), float(longest), step])
            if step.startswith("mark "):
                now = time.time()
                after = {pid: row for pid in children(game.pid) if (row := sample(pid))}
                if open_name:
                    result["stretches"][open_name] = {
                        "fps": round((int(frames) - open_frames) / (now - open_at), 1),
                        "processes": stretch(before, after, now - open_at)}
                open_name = None if step == "mark end" else step[5:]
                open_at, before, open_frames = now, after, int(frames)
        seen = len(lines)
    if game.poll() is None:
        game.kill()
        result["timeout"] = True
    result["exit"] = game.wait()
    with open(options.out, "w") as out:
        json.dump(result, out, indent=1)
    previous = 0
    for at, longest, step in result["steps"]:
        print(f"{at:8d} ms  +{at - previous:6d}  longest frame {longest:7.1f} ms  {step}")
        previous = at
    for name, measured in result["stretches"].items():
        rows = measured["processes"]
        print(f"\n{name}: {measured['fps']} frames/s")
        print(f"  {'process':18}{'PSS MB':>9}{'private':>9}{'GPU MB':>9}{'CPU %':>8}{'GPU %':>8}{'wakes/s':>9}")
        for process, row in sorted(rows.items(), key=lambda entry: -entry[1]["pss"]):
            print(f"  {process:18}" + "".join(f"{row[key]:>{width}}" for key, width in (
                ("pss", 9), ("private", 9), ("gpu_mem", 9), ("cpu", 8), ("gpu", 8), ("wakeups", 9))))
    return 0 if not result["exit"] and "timeout" not in result else 1


if __name__ == "__main__":
    sys.exit(main())
