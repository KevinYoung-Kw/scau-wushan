# SPDX-License-Identifier: GPL-3.0-only
"""Audit authored plots, omissions and overlaps (Python 3.10+, Shapely 2).

An optional local OSM XML extract is checked independently by way ID.
The fixed and runtime tables share a survey. Their agreement measures
transfer consistency, not absolute geodetic or satellite accuracy.
"""

import argparse
import json
import xml.etree.ElementTree as ET
from pathlib import Path

import shapely as sh
from footprints import REPO, profiles
from shapely.geometry import shape

BASE = REPO / "src/campus/terrain74/inputs"


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def ground(rings):
    # Authoring uses +Y north, engine uses +Z south, both in metres.
    shell, *holes = [[(x, -z) for x, z in row] for row in rings]
    return sh.Polygon(shell, holes)


def compare_ways(file, boundary, buildings):
    tree = ET.parse(file)
    nodes = {
        n.get("id"): (
            (float(n.get("lon")) - 113.353) * 102400,
            (float(n.get("lat")) - 23.16) * 110750,
        )
        for n in tree.iter("node")
    }
    changed, new, missing_nodes = [], [], []
    count = 0
    for way in tree.iter("way"):
        if way.find("tag[@k='building']") is None:
            continue
        key = way.get("id")
        ids = [n.get("ref") for n in way.iter("nd")]
        if len(ids) < 4 or ids[0] != ids[-1]:
            continue
        if not all(k in nodes for k in ids):
            missing_nodes.append(key)
            continue
        p = sh.Polygon([nodes[k] for k in ids])
        if not boundary.contains(p.centroid):
            continue
        count += 1
        if key not in buildings:
            new.append(key)
        elif p.hausdorff_distance(buildings[key]) > 0.05:
            changed.append(key)
    return {
        "closed_building_ways_in_boundary": count,
        "outline_change_over_5cm": changed,
        "new_way_ids": new,
        "incomplete_in_extract": missing_nodes,
    }


def audit(osm=None):
    geo = read(BASE / "geo/base.json")
    plots = read(REPO / "engine/content/campus/plots.json")
    blocks = {
        str(k): shape(json.loads(text))
        for k, _, text, *_ in read(BASE / "terrain74/blocks.json")
    }
    placed = {
        p["key"]: sh.union_all([ground(rings) for rings in p["shape"]]) for p in plots
    }
    if len(placed) != len(plots):
        raise ValueError("Nonunique plot ID")
    for p in plots:
        x, _, z = p["p"]
        footprint = placed[p["key"]]
        if not (
            footprint.is_valid
            and footprint.covers(sh.Point(x, -z))
            and p["model"]
            and p["contacts"]
        ):
            raise ValueError(f"Review plot {p['key']}")
    deviations = [
        placed[k].hausdorff_distance(blocks[k]) for k in placed.keys() & blocks.keys()
    ]
    keys = list(placed)
    spatial = sh.STRtree(list(placed.values()))
    conflicts = []
    for i, (k, a) in enumerate(placed.items()):
        for j in spatial.query(a, predicate="intersects"):
            if j <= i:
                continue
            b = placed[keys[j]]
            area = (a & b).area
            if area > 1:
                conflicts.append(
                    [k, keys[j], round(area, 3), round(area / min(a.area, b.area), 3)]
                )
    annexes = {q["key"]: ground([q["ring"]]) for q in profiles()}
    buildings, aliases, attached = {}, {}, {}
    for row in geo["buildings"]:
        key = str(row["id"])
        source = sh.Polygon(row["xy"], row.get("holes"))
        buildings[key] = source
        if key in placed:
            if placed[key].hausdorff_distance(source) > 0.02:
                raise ValueError(f"Outline override {key}")
        elif key in annexes:
            q = annexes[key]
            attached[key] = round((q & source).area / (q | source).area, 5)
        elif str(row.get("omit_duplicate_of")) in placed:
            aliases[key] = str(row["omit_duplicate_of"])
        else:
            raise ValueError(f"Unaccounted OSM building {key}")
    result = {
        "registered_plots": len(plots),
        "shared_block_keys": len(deviations),
        "maximum_transfer_error_m": round(max(deviations), 7),
        "model_only_keys": sorted(placed.keys() - blocks.keys()),
        "overlap_above_1m2_key_key_m2_share": conflicts,
        "osm_buildings": len(buildings),
        "osm_direct_matches": len(buildings.keys() & placed.keys()),
        "documented_omissions": aliases,
        "hall_intersection_over_union": attached,
        "supplementary_profiles": len(annexes),
    }
    if osm:
        boundary = sh.union_all(
            [sh.Polygon(p["xy"], p.get("holes")).buffer(0) for p in geo["boundary"]]
        )
        result["extract"] = compare_ways(osm, boundary, buildings)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--osm", type=Path)
    print(json.dumps(audit(parser.parse_args().osm), indent=2, ensure_ascii=False))
