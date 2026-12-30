# SPDX-License-Identifier: GPL-3.0-only
"""Recover the public Building 4 annex profiles left out of the campus map."""

import argparse
import ast
import json
import math
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]
CLOCK = REPO / "src/campus/clocktower.py"
OUT = REPO / "engine/src/content/campusAnnexes.json"
HOST = "campus.plot.205495146"


def profiles():
    # Parse declarations without importing Blender or executing the source.
    source = CLOCK.read_text(encoding="utf-8")
    table = {}
    for node in ast.parse(source).body:
        if isinstance(node, ast.Assign):
            name = getattr(node.targets[0], "id", "")
            if name in {"CLOCK", "EAB", "HALLS"}:
                table[name] = ast.literal_eval(node.value)
    halls = table["HALLS"]
    if list(halls) != [205495149, 205495154, 205495143] or not all(
        term in source
        for term in (
            "n=72;step=tau/n",
            "(base,.042)",
            "rr=4.328-u*1.73;half=.058+",
        )
    ):
        raise ValueError("Review the new hall profiles in clocktower.py")
    for name, (key, (x, y, a, b, _)) in zip("西中东", halls.items(), strict=True):
        # The upper edge of the concrete plinth is 42 mm outside the roof.
        ring = []
        for i in range(72):
            t = math.tau * i / 72
            ring.append(
                [
                    round(x + (a + 0.042) * math.cos(t), 3),
                    round(-y - (b + 0.042) * math.sin(t), 3),
                ]
            )
        yield {
            "key": str(key),
            "host": HOST,
            "name": "教四" + name + "圆厅",
            "source": "src/campus/clocktower.py#room",
            "ring": ring,
        }
    x, y = table["CLOCK"]
    ring = []
    for i in range(4):
        t = math.tau * i / 4
        for side in (-0.058, 0.058):
            ring.append(
                [
                    round(x + 4.328 * math.sin(t) + side * math.cos(t), 3),
                    round(-y + 4.328 * math.cos(t) - side * math.sin(t), 3),
                ]
            )
    yield {
        "key": table["EAB"],
        "host": HOST,
        "name": "泰山钟楼",
        "source": "src/campus/clocktower.py#tower",
        "ring": ring,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    data = list(profiles())
    if args.write:
        text = ",\n".join(
            json.dumps(q, separators=(",", ":"), ensure_ascii=False) for q in data
        )
        OUT.write_text("[\n" + text + "\n]\n", encoding="utf-8")
    if data != json.loads(OUT.read_text(encoding="utf-8")):
        raise ValueError("Rebuild the campus annex footprints with --write")
    print(len(data), "annex profiles verified")
