# SPDX-License-Identifier: MIT
"""编译五山实拍覆盖地图静态数据包，并可仅在 127.0.0.1 本地预览。"""

from __future__ import annotations

import argparse
import errno
import functools
import hmac
import http.server
import itertools
import json
import math
import os
import re
import secrets
import shutil
import socket
import sys
import tempfile
import threading
import urllib.parse
from collections import defaultdict
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import common
import render_daemon
import validate


COPYRIGHT = (
    "地图数据 © OpenStreetMap 贡献者（ODbL 1.0）｜"
    "补充轮廓参考 East Asian Buildings（CC BY 4.0，doi:10.5281/zenodo.8174931）"
)
GENERATED_FROM = "base.json + extension.json + districts/*.csv"
QUALITY_RANK = {"day_clear": 0, "backlight_shaky": 1, "night": 2}
DEFAULT_ROUTES_DIR = common.REPO_ROOT / "docs/progress/fieldwork/routes"
ROUTE_MAX_BODY_BYTES = 2_097_152
WRITE_LOCK = threading.Lock()
RATING_KEYS = ("excellent", "good", "fair", "poor", "uncovered")
RANGE_RE = re.compile(r"^(\d*)-(\d*)$")
ROUTE_TITLE_DATE_RE = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}(?=\s|$)")
BASELINE_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")
BASELINE_ALLOWED_EXTS = frozenset({".json", ".jpg", ".jpeg", ".png", ".webp", ".mp4"})
BASELINE_IMAGE_EXTS = frozenset({".jpg", ".jpeg", ".png", ".webp"})
BASELINE_SCAN_SKIP = frozenset({".git", "__pycache__", "pose_venv", ".venv", "venv"})
STREETVIEW_CACHE_NAME_RE = re.compile(r"^[a-f0-9]{16,64}\.jpg$")
STREETVIEW_MAX_BODY_BYTES = 16384
GZIP_ENCODING_RE = re.compile(r"\bgzip\b(?!\s*;\s*q=0(?:\.0+)?\b)", re.IGNORECASE)
ENGINE_FORBIDDEN_EXTS = frozenset({".part", ".tmp"})
ENGINE_MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json",
    ".txt": "text/plain; charset=utf-8",
    ".gz": "application/octet-stream",
    ".wasm": "application/wasm",
    ".glb": "model/gltf-binary",
    ".webm": "video/webm",
    ".mp4": "video/mp4",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".zip": "application/zip",
    ".csv": "text/csv; charset=utf-8",
    ".md": "text/plain; charset=utf-8",
}
BaselineDirs = str | Path | Sequence[str | Path] | None


def _quantize_holes(holes) -> list[list[list[float]]]:
    return [common.quantize_xy_list(ring, 1) for ring in holes or []]


def _quantize_point(point) -> list[float]:
    return [round(point[0], 1), round(point[1], 1)]


def _district_bboxes(catalog: dict) -> dict[str, list[float]]:
    polygons = {poly["poly_id"]: poly for poly in catalog["buildings_geo"]}
    result = {}
    for district in catalog["districts"]:
        district_id = district["id"]
        xs, ys = [], []
        for road in catalog["roads"]:
            if road["district_id"] != district_id:
                continue
            for x, y in road["xy"]:
                xs.append(x)
                ys.append(y)
        for building in catalog["buildings_index"].values():
            if (building["district_id"] != district_id
                    or building["poly_id"] is None):
                continue
            polygon = polygons.get(building["poly_id"])
            if polygon is None:
                continue
            for x, y in polygon["xy"]:
                xs.append(x)
                ys.append(y)
        if xs:
            result[district_id] = [
                round(min(xs), 1), round(min(ys), 1),
                round(max(xs), 1), round(max(ys), 1),
            ]
        else:
            result[district_id] = [0.0, 0.0, 0.0, 0.0]
    return result


def build_campus_map(catalog: dict) -> dict:
    bboxes = _district_bboxes(catalog)
    districts = []
    for district in catalog["districts"]:
        item = dict(district)
        item["bbox"] = bboxes[district["id"]]
        districts.append(item)
    roads = []
    for road in catalog["roads"]:
        roads.append({
            "segment_key": road["segment_key"],
            "osm_id": road["osm_id"],
            "part": road["part"],
            "source_layer": road["source_layer"],
            "layer": road["layer"],
            "bridge": road["bridge"],
            "tunnel": road["tunnel"],
            "primary_in_csv": road["primary_in_csv"],
            "name": road["name"],
            "highway": road["highway"],
            "district_id": road["district_id"],
            "co_districts": road["co_districts"],
            "scope": road["scope"],
            "length_m": road["length_m"],
            "width_m": road["width_m"],
            "road_tier": road["road_tier"],
            "todo": road["todo"],
            "xy": common.quantize_xy_list(road["xy"], 1),
        })
    counts = dict(catalog["counts"])
    counts["context_roads_nearby"] = len(catalog["context_roads_nearby"])
    buildings_geo = []
    for polygon in catalog["buildings_geo"]:
        buildings_geo.append({
            "poly_id": polygon["poly_id"],
            "registered": polygon["registered"],
            "building_ids": polygon["building_ids"],
            "worst_status": polygon["worst_status"],
            "district_id": polygon["district_id"],
            "center": _quantize_point(polygon["center"]),
            "xy": common.quantize_xy_list(polygon["xy"], 1),
            "holes": _quantize_holes(polygon["holes"]),
        })
    backdrop = {}
    for layer in ("boundary", "water", "sport", "plazas", "extension"):
        shapes = []
        for shape in catalog["backdrop"][layer]:
            shapes.append({
                "name": shape.get("name", ""),
                "kind": shape.get("kind", ""),
                "xy": common.quantize_xy_list(shape["xy"], 1),
                "holes": _quantize_holes(shape.get("holes", [])),
            })
        backdrop[layer] = shapes
    backdrop["context_roads"] = [
        {
            "osm_id": road["osm_id"],
            "part": road["part"],
            "name": road["name"],
            "highway": road["highway"],
            "xy": common.quantize_xy_list(road["xy"], 1),
        }
        for road in catalog["backdrop"].get("context_roads", [])
    ]
    return {
        "meta": {
            "bbox": catalog["meta"]["bbox"],
            "origin": catalog["meta"]["origin"],
            "metres_per_degree": catalog["meta"]["metres_per_degree"],
            "copyright": COPYRIGHT,
            "generated_from": GENERATED_FROM,
            "counts": counts,
        },
        "districts": districts,
        "roads": roads,
        "context_roads_nearby": [
            {**road, "xy": common.quantize_xy_list(road["xy"], 1)}
            for road in catalog["context_roads_nearby"]
        ],
        "buildings_geo": buildings_geo,
        "buildings_index": {
            building_id: dict(building)
            for building_id, building in catalog["buildings_index"].items()
        },
        "unmapped_buildings": {
            "all": catalog["unmapped_buildings"],
            "by_district": catalog["unmapped_by_district"],
        },
        "backdrop": backdrop,
    }


def _route_files(routes_path) -> list[Path]:
    path = Path(routes_path)
    if path.is_file():
        return [path]
    if path.is_dir():
        return sorted(path.glob("*.json"))
    return []


def _normalize_route(route: dict) -> dict:
    """带上 v1 的全部点注释，包内只维护一份几何。"""
    segments = []
    for source in route["segments"]:
        segment = dict(source)
        segment.pop("anchors", None)
        segment.pop("road", None)
        segment["time_of_day"] = common.infer_segment_time_of_day(source)
        segment["rating"] = common.infer_segment_rating(source)
        segments.append(segment)
    return {
        **route, "schema_version": 2, "edit_version": route.get("edit_version", 1),
        "time_of_day": common.infer_route_time_of_day(route),
        "track_source": route.get("track_source", "migrated_v1" if route["schema_version"] == 1
                                  else "ai_draft"),
        "track": common.extract_route_track(route), "segments": segments,
    }


MAX_LATERAL_M = 4.0
AMBIGUITY_M = 1.5
MIN_HEADING_COS = math.cos(math.radians(30))
MAX_STITCH_GAP_M = 18.0
GRID_M = 64
EPS = 1e-9


def _track_passes(track: list[dict], anomalies: list[dict]) -> list[dict]:
    # index 为断边终点。仅硬断轨（OUT_OF_BOUNDS、合法 dt>0 的 EXPLICIT_BREAK）切分 pass；
    # soft_warn（OVERSPEED/TELEPORT_JUMP/SPARSE_GAP/SAME_TIME_JUMP/FALSE_EXPLICIT_BREAK）不断轨。
    hard_anomalies = [
        a for a in anomalies
        if a.get("severity") == "hard_break"
        or ("severity" not in a and a.get("kind") in ("OUT_OF_BOUNDS", "EXPLICIT_BREAK"))
    ]
    breaks = {a["index"] for a in hard_anomalies}
    breaks.update(
        a["index"] + 1 for a in hard_anomalies if a.get("kind") == "OUT_OF_BOUNDS"
    )
    passes = []
    start, length, heading = 0, 0.0, None

    def finish(end):
        if length > EPS:
            passes.append({
                "pass_idx": len(passes), "start_idx": start, "end_idx": end,
                "t_start": track[start]["t_sec"],
                "t_end": track[end].get("t_end_sec", track[end]["t_sec"]),
                "length_m": round(length, 3),
            })

    for i, (a, b) in enumerate(itertools.pairwise(track), 1):
        t0 = a.get("t_end_sec", a["t_sec"])
        dt = b["t_sec"] - t0
        if i in breaks or (b.get("break_before") is True and dt > 0):
            finish(i - 1)
            start, length, heading = i, 0.0, None
            continue
        dx, dy = b["xy"][0] - a["xy"][0], b["xy"][1] - a["xy"][1]
        dist = math.hypot(dx, dy)
        if dist < EPS:
            continue  # 原地停留仍沿用进站航向，离站时可识别折返。
        if dt <= 0:
            length += dist
            continue
        if heading and (dx * heading[0] + dy * heading[1]) < -0.5 * dist - EPS:
            finish(i - 1)
            start, length = i - 1, 0.0
        heading = dx / dist, dy / dist
        length += dist
    finish(len(track) - 1)
    return passes


def _cells(a, b, pad=0):
    for x in range(math.floor((min(a[0], b[0]) - pad) / GRID_M),
                   math.floor((max(a[0], b[0]) + pad) / GRID_M) + 1):
        for y in range(math.floor((min(a[1], b[1]) - pad) / GRID_M),
                       math.floor((max(a[1], b[1]) + pad) / GRID_M) + 1):
            yield x, y


@dataclass(frozen=True)
class _RoadEdge:
    key: str
    x: float
    y: float
    dx: float  # 单位向量
    dy: float
    arc: float
    length: float


class _RoadIndex:
    def __init__(self, roads):
        self.roads = {}
        self.lengths = {}
        self.grid = defaultdict(list)
        for road in roads.values() if isinstance(roads, dict) else roads:
            key = road["segment_key"]
            self.roads[key] = road
            arc = 0.0
            for a, b in itertools.pairwise(road["xy"]):
                length = math.dist(a, b)
                if length <= EPS:
                    continue
                edge = _RoadEdge(key, *a, (b[0] - a[0]) / length, (b[1] - a[1]) / length,
                                 arc, length)
                for cell in _cells(a, b, MAX_LATERAL_M):
                    self.grid[cell].append(edge)
                arc += length
            self.lengths[key] = arc

    def nearby(self, a, b):
        return dict.fromkeys(edge for cell in _cells(a, b) for edge in self.grid.get(cell, ()))


@dataclass(frozen=True)
class _Projection:
    key: str
    lo: float  # 轨迹边上的有效参数范围 [lo, hi]
    hi: float
    arc: float  # 投影里程 arc + along * u
    along: float
    lateral: float  # 有符号横距 lateral + cross * u
    cross: float


def _project(a, b, edge):
    """解析裁切到道路边的正交投影带，不给端点人工延伸覆盖。"""
    x, y = a[0] - edge.x, a[1] - edge.y
    dx, dy = b[0] - a[0], b[1] - a[1]
    along = dx * edge.dx + dy * edge.dy
    if abs(along) < EPS or abs(along) + EPS < math.hypot(dx, dy) * MIN_HEADING_COS:
        return None
    start = x * edge.dx + y * edge.dy
    lateral = y * edge.dx - x * edge.dy
    cross = dy * edge.dx - dx * edge.dy
    lo, hi = sorted((-start / along, (edge.length - start) / along))
    lo, hi = max(0, lo), min(1, hi)
    if abs(cross) <= EPS:
        if abs(lateral) > MAX_LATERAL_M + EPS:
            return None
    else:
        left, right = sorted(((-MAX_LATERAL_M - lateral) / cross, (MAX_LATERAL_M - lateral) / cross))
        lo, hi = max(lo, left), min(hi, right)
    if hi - lo > EPS:
        return _Projection(edge.key, lo, hi, edge.arc + start, along, lateral, cross)
    return None


def _cuts(candidates, segments, t0, dt):
    # 分割点包含道路端点、画质切换和 |横距 A|-|横距 B| 经过 0、±1.5 m 的位置。
    cuts = {u for c in candidates for u in (c.lo, c.hi)}
    for seg in segments:
        for t in (seg["t_start"], seg["t_end"]):
            if t0 < t < t0 + dt:
                cuts.add((t - t0) / dt)
    for a, b in itertools.combinations(candidates, 2):
        lo, hi = max(a.lo, b.lo), min(a.hi, b.hi)
        if hi <= lo:
            continue
        for sign in (1, -1):
            slope = a.cross - sign * b.cross
            if abs(slope) < EPS:
                continue
            for target in (0, -AMBIGUITY_M, AMBIGUITY_M):
                u = (target - a.lateral + sign * b.lateral) / slope
                if lo < u < hi:
                    cuts.add(u)
    return sorted(cuts)


def _road_layer(road):
    if road.get("tunnel"):
        return min(-1, road.get("layer", 0))
    if road.get("bridge"):
        return max(1, road.get("layer", 0))
    return road.get("layer", 0)


def _choose_projection(candidates, mid, roads, label):
    # 无高程的点不能单凭较小的平面距离消除桥上、桥下的歧义。
    below = re.search(r"桥下|涵洞|隧道|下穿|地下通道", label)
    above = re.search(r"桥面|桥上|上跨|高架上", label)
    ranked = []
    for c in candidates:
        if not c.lo <= mid <= c.hi:
            continue
        layer = _road_layer(roads[c.key])
        if (below and layer > 0) or (above and layer <= 0):
            continue
        ranked.append((abs(c.lateral + mid * c.cross), layer, c))
    if not ranked:
        return None, []
    ranked.sort(key=lambda r: (r[0], r[2].key))
    distance, layer, best = ranked[0]
    alternatives = sorted({c.key for d, level, c in ranked[1:] if c.key != best.key
                           and (d - distance < AMBIGUITY_M
                                or (_road_layer(roads[c.key]) != layer
                                    and not below and not above))})
    return best, [best.key, *alternatives] if alternatives else []


def _indoor(route, segment, point):
    label = segment.get("label", "") + point.get("label", "")
    if re.search(r"室内|馆内|楼内|室内环拍|indoor", label, re.I):
        return True
    if re.search(r"室外|外景|户外", label):
        return False
    if "heyuan" in route.get("video_id", ""):
        # 荷园既有多层室内巡览，又有室外绕行，优先看本段标注。
        return not re.search(r"室外|广场|环道|人行道|步道|草坡", segment.get("permanent_summary", ""))
    return bool(re.search(r"纯室内|室内环拍|indoor", route.get("title", "") + route.get("video_id", ""), re.I)
                or re.search(r"室内巡览|室内环拍|纯室内", segment.get("permanent_summary", "")))


def _interval_union(ranges):
    result = []
    for lo, hi in sorted(ranges):
        if result and lo <= result[-1][1] + EPS:
            result[-1][1] = max(result[-1][1], hi)
        else:
            result.append([lo, hi])
    return result


def _union_length(refs, length):
    intervals = _interval_union((r["u0"], r["u1"]) for r in refs)
    return sum(b - a for a, b in intervals) * length


def _add_match(refs, ref):
    # 仅合并同一趟时间、空间均连续，画质和方向一致的相邻微段。
    if refs:
        prev = refs[-1]
        forward = ref["direction"] == "forward"
        gap = ref["u0"] - prev["u1"] if forward else prev["u0"] - ref["u1"]
        if (abs(gap) < EPS and abs(prev["t_end"] - ref["t_start"]) < EPS
                and all(prev[k] == ref[k] for k in
                        ("direction", "seg_idx", "rating", "quality", "time_of_day",
                         "review_status"))):
            prev["t_end"] = ref["t_end"]
            prev["u1" if forward else "u0"] = ref["u1" if forward else "u0"]
            return
    refs.append(ref)


def _detoured_to_other_road(grouped, key, t_lo, t_hi, index) -> bool:
    if t_hi <= t_lo + EPS:
        return False
    for other_key, other_refs in grouped.items():
        if other_key == key:
            continue
        other_len = index.lengths[other_key]
        for ref in other_refs:
            ov_lo = max(t_lo, ref["t_start"])
            ov_hi = min(t_hi, ref["t_end"])
            if ov_hi <= ov_lo + EPS:
                continue
            ref_dt = ref["t_end"] - ref["t_start"]
            frac = (ov_hi - ov_lo) / ref_dt if ref_dt > EPS else 1.0
            if (ref["u1"] - ref["u0"]) * other_len * frac > 2.0:
                return True
    return False


def _trip_gap_travel(track, trip, t_lo, t_hi, route, segments, fallback) -> tuple[float, bool]:
    path_m = 0.0
    for i in range(trip["start_idx"], trip["end_idx"]):
        a, b = track[i], track[i + 1]
        t0 = a.get("t_end_sec", a["t_sec"])
        t1 = b["t_sec"]
        if t1 < t_lo - EPS or t0 > t_hi + EPS:
            continue
        dist = math.dist(a["xy"], b["xy"])
        dt = t1 - t0
        if dt <= EPS:
            if t_lo - EPS <= t0 <= t_hi + EPS:
                path_m += dist
            continue
        ov_lo = max(t_lo, t0)
        ov_hi = min(t_hi, t1)
        if ov_hi <= ov_lo + EPS:
            continue
        path_m += dist * ((ov_hi - ov_lo) / dt)
        mid_t = (ov_lo + ov_hi) / 2
        seg = next((s for s in reversed(segments)
                    if s["t_start"] <= mid_t <= s["t_end"]), fallback)
        if _indoor(route, seg, a):
            return path_m, True
    return path_m, False


def _stitch_trip_road_refs(grouped, key, refs, length, track, trip, route, segments, fallback, index):
    """缝合同趟同路 <= 18 m 且无偏离它路/绕行的极短路口或弯道过渡缝隙。"""
    if len(refs) < 2:
        return [dict(ref) for ref in refs]
    stitched = [dict(refs[0])]
    for raw_curr in refs[1:]:
        curr = dict(raw_curr)
        prev = stitched[-1]
        if prev["direction"] == curr["direction"] and curr["t_start"] >= prev["t_end"] - EPS:
            forward = prev["direction"] == "forward"
            gap_u = (curr["u0"] - prev["u1"]) if forward else (prev["u0"] - curr["u1"])
            gap_m = gap_u * length
            if 0 < gap_m <= MAX_STITCH_GAP_M + EPS:
                if not _detoured_to_other_road(grouped, key, prev["t_end"], curr["t_start"], index):
                    path_m, has_indoor = _trip_gap_travel(
                        track, trip, prev["t_end"], curr["t_start"], route, segments, fallback
                    )
                    if not has_indoor and path_m <= max(gap_m * 1.8, gap_m + 12.0) + EPS:
                        if all(prev[k] == curr[k] for k in
                               ("seg_idx", "rating", "quality", "time_of_day", "review_status")):
                            prev["t_end"] = curr["t_end"]
                            prev["u1" if forward else "u0"] = curr["u1" if forward else "u0"]
                            continue
                        u_mid = (
                            (prev["u1"] + curr["u0"]) / 2
                            if forward else (curr["u1"] + prev["u0"]) / 2
                        )
                        t_mid = (prev["t_end"] + curr["t_start"]) / 2
                        prev["t_end"] = t_mid
                        curr["t_start"] = t_mid
                        if forward:
                            prev["u1"] = u_mid
                            curr["u0"] = u_mid
                        else:
                            prev["u0"] = u_mid
                            curr["u1"] = u_mid
        stitched.append(curr)
    return stitched


def match_track_to_roads(route: dict, roads, anomalies: list[dict]) -> dict:
    """逐趟投影。返回 passes、matched_roads（每个连续区间一项）和 ambiguous_matches。"""
    track = common.extract_route_track(route)
    passes = _track_passes(track, anomalies)
    matched, ambiguous = [], []
    result = {"passes": passes, "matched_roads": matched, "ambiguous_matches": ambiguous}
    if route.get("capture_mode") == "fixed_pan" or not passes:
        return result
    index = roads if isinstance(roads, _RoadIndex) else _RoadIndex(roads)
    segments = route.get("segments", [])
    fallback = {"quality": route.get("overall_quality", "day_clear"), "seg_idx": None}
    if fallback["quality"] == "mixed":
        fallback["quality"] = "backlight_shaky"
    for trip in passes:
        grouped = defaultdict(list)
        for i in range(trip["start_idx"], trip["end_idx"]):
            a, b = track[i], track[i + 1]
            t0 = a.get("t_end_sec", a["t_sec"])
            dt = b["t_sec"] - t0
            if dt <= 0 or a["xy"] == b["xy"]:
                continue
            candidates = [p for edge in index.nearby(a["xy"], b["xy"])
                          if (p := _project(a["xy"], b["xy"], edge)) is not None]
            if not candidates:
                continue
            for lo, hi in itertools.pairwise(_cuts(candidates, segments, t0, dt)):
                if hi - lo <= EPS:
                    continue
                mid = (lo + hi) / 2
                segment = next((s for s in reversed(segments)
                                if s["t_start"] <= t0 + mid * dt <= s["t_end"]), fallback)
                if _indoor(route, segment, a):
                    continue
                label = segment.get("label", "") + a.get("label", "")
                best, conflicts = _choose_projection(candidates, mid, index.roads, label)
                if best is None:
                    continue
                timing = {
                    "video_id": route["video_id"], "pass_idx": trip["pass_idx"],
                    "t_start": t0 + lo * dt, "t_end": t0 + hi * dt,
                }
                if conflicts:
                    ambiguous.append({**timing, "ambiguous": True, "index": i + 1,
                                      "segment_keys": conflicts})
                    continue
                key = best.key
                road = index.roads[key]
                length = index.lengths[key]
                u0, u1 = sorted((best.arc + u * best.along) / length for u in (lo, hi))
                _add_match(grouped[key], {
                    **timing, "segment_key": key, "osm_id": road["osm_id"],
                "name": road.get("name", ""), "seg_idx": segment.get("seg_idx"),
                    "bridge": road.get("bridge", False), "tunnel": road.get("tunnel", False),
                    "layer": road.get("layer", 0),
                    "quality": segment["quality"], "time_of_day": common.infer_segment_time_of_day(segment),
                    "rating": common.infer_anchor_rating(a, segment),
                    "direction": "forward" if best.along > 0 else "reverse",
                    "review_status": route.get("review_status", "unverified"),
                    "u0": max(0.0, u0), "u1": min(1.0, u1),
                })
        for key, refs in grouped.items():
            length = index.lengths[key]
            if _union_length(refs, length) + EPS < min(12.0, length * 0.70):
                continue
            stitched_refs = _stitch_trip_road_refs(
                grouped, key, refs, length, track, trip, route, segments, fallback, index
            )
            for ref in stitched_refs:
                ref["length_m"] = round((ref["u1"] - ref["u0"]) * length, 3)
                for field in ("u0", "u1", "t_start", "t_end"):
                    ref[field] = round(ref[field], 7)
                matched.append(ref)
    matched.sort(key=lambda r: (r["pass_idx"], r["t_start"], r["segment_key"]))
    return result


def _directions(refs):
    values = {r["direction"] for r in refs}
    return "both" if len(values) == 2 else next(iter(values), None)


def _quality(refs):
    if not refs:
        return "uncovered"
    return "day_clear" if any(r["quality"] == "day_clear" for r in refs) else "needs_reshoot"


def _rating_key(ref):
    return (common.RATING_RANK[ref["rating"]], QUALITY_RANK[ref["quality"]],
            ref["video_id"], ref["t_start"])


def _ref_summary(refs):
    refs = sorted(refs, key=_rating_key)
    return {"status": _quality(refs), "directions": _directions(refs),
            "best_rating": refs[0]["rating"] if refs else "uncovered", "route_refs": refs}


def _coverage(refs):
    return {**_ref_summary(refs), "by_time": {
        tod: _ref_summary([r for r in refs if r["time_of_day"] == tod])
        for tod in common.VALID_TIMES_OF_DAY
    }}


def _coverage_intervals(refs):
    """按重合区间选最佳来源，同时保留双向并集及交集，不跨未拍空隙。"""
    events = defaultdict(list)
    for i, ref in enumerate(refs):
        events[ref["u0"]].append((i, True))
        events[ref["u1"]].append((i, False))
    active = {}
    for lo, hi in itertools.pairwise(sorted(events)):
        for i, start in events[lo]:
            if start:
                active[i] = refs[i]
            else:
                active.pop(i, None)
        if not active:
            continue
        best = min(active.values(), key=_rating_key)
        yield {"u0": lo, "u1": hi, "status": _quality(active.values()),
               "directions": _directions(active.values()),
               **{k: best[k] for k in ("rating", "video_id", "pass_idx", "seg_idx", "t_start", "t_end")}}


def _road_coverage(routes, index):
    refs_by_key = defaultdict(list)
    refs_by_osm = defaultdict(list)
    by_segment, by_osm, spans, passes = {}, {}, {}, {}
    for route in routes:
        for ref in route["matched_roads"]:
            refs_by_key[ref["segment_key"]].append(ref)
            refs_by_osm[str(ref["osm_id"])].append(ref)
    for key, road in index.roads.items():
        osm_id = str(road["osm_id"])
        if osm_id not in by_osm:
            by_osm[osm_id] = {
                **_coverage(refs_by_osm[osm_id]), "segment_keys": [],
                "covered_m": 0.0, "both_m": 0.0,
            }
        summary = by_osm[osm_id]
        refs = refs_by_key[key]
        cov = by_segment[key] = _coverage(refs)
        cov["intervals"] = list(_coverage_intervals(refs))
        length = index.lengths[key]
        cov["covered_m"] = round(_union_length(refs, length), 3)
        cov["both_m"] = round(sum((r["u1"] - r["u0"]) * length for r in cov["intervals"]
                                  if r["directions"] == "both"), 3)
        if not refs:
            continue
        summary["segment_keys"].append(key)
        for metric in ("covered_m", "both_m"):
            summary[metric] = round(summary[metric] + cov[metric], 3)
        spans[key], passes[key] = {}, {}
        for tod, bucket in cov["by_time"].items():
            group = bucket["route_refs"]
            spans[key][tod] = list(_coverage_intervals(group))
            passes[key][tod] = [
                {**ref, "pass_id": f"{ref['video_id']}#{ref['pass_idx']}",
                 "spans": [{k: ref[k] for k in ("u0", "u1", "t_start", "t_end", "rating")}]}
                for ref in group
            ]
    return by_osm, by_segment, spans, passes


def _building_coverage(routes, catalog):
    refs = defaultdict(list)
    for route in routes:
        for segment in route["segments"]:
            for building in segment["visible_buildings"]:
                refs[building["building_id"]].append({
                    "video_id": route["video_id"], "direction": "stationary",
                    **{k: segment[k] for k in ("seg_idx", "t_start", "t_end", "quality",
                                              "time_of_day", "rating", "review_status")},
                })
    result = {}
    for bid in catalog["buildings_index"]:
        cov = _coverage(refs[bid])
        cov["best_quality"] = cov["status"] if refs[bid] else "none"
        result[bid] = cov
    return result


def _build_time_stats(tod: str, road_coverage: dict, building_coverage: dict,
                      catalog: dict, by_segment: dict, index: _RoadIndex) -> dict:
    roads_by_rating = {key: 0 for key in RATING_KEYS}
    primary_by_rating = {key: 0 for key in RATING_KEYS}
    buildings_by_rating = {key: 0 for key in RATING_KEYS}
    roads_covered_m = sum(
        _union_length(cov["by_time"][tod]["route_refs"], index.lengths[key])
        for key, cov in by_segment.items() if index.roads[key].get("primary_in_csv"))
    primary_total = 0
    for osm_id, road in catalog["roads_by_id"].items():
        rating = road_coverage[str(osm_id)]["by_time"][tod]["best_rating"]
        roads_by_rating[rating] += 1
        if road["primary_in_csv"] and road["road_tier"] == "primary":
            primary_total += 1
            primary_by_rating[rating] += 1
    for building_id in catalog["buildings_index"]:
        b_rating = building_coverage[building_id]["by_time"][tod]["best_rating"]
        buildings_by_rating[b_rating] += 1
    roads_total = len(catalog["roads_by_id"])
    buildings_total = len(catalog["buildings_index"])
    return {
        "roads_covered": roads_total - roads_by_rating["uncovered"],
        "roads_covered_m": round(roads_covered_m, 1),
        "roads_by_rating": roads_by_rating,
        "primary_roads_total": primary_total,
        "primary_roads_covered": primary_total - primary_by_rating["uncovered"],
        "primary_roads_by_rating": primary_by_rating,
        "buildings_covered": buildings_total - buildings_by_rating["uncovered"],
        "buildings_by_rating": buildings_by_rating,
    }


def build_routes_bundle(routes: list[dict], catalog: dict) -> dict:
    normalized_routes = [_normalize_route(route) for route in routes]
    index = _RoadIndex([*catalog["roads"], *catalog["context_roads_nearby"]])
    for route in normalized_routes:
        anomalies = route["physics_anomalies"] = validate.analyze_track_physics(route)
        route.update(match_track_to_roads(route, index, anomalies))
    road_coverage, by_segment, road_spans, road_passes = _road_coverage(normalized_routes, index)
    building_coverage = _building_coverage(normalized_routes, catalog)
    roads_total = len(catalog["roads_by_id"])
    primary_keys = [key for key, road in index.roads.items() if road.get("primary_in_csv")]
    context_keys = [key for key in index.roads if key not in set(primary_keys)]
    roads_total_m = round(sum(index.lengths[key] for key in primary_keys), 1)
    official_ids = {str(osm_id) for osm_id in catalog["roads_by_id"]}
    day_clear_ids = [
        osm_id for osm_id, coverage in road_coverage.items()
        if osm_id in official_ids and coverage["status"] == "day_clear"
    ]
    needs_reshoot_ids = [
        osm_id for osm_id, coverage in road_coverage.items()
        if osm_id in official_ids and coverage["status"] == "needs_reshoot"
    ]
    uncovered_ids = [
        osm_id for osm_id, coverage in road_coverage.items()
        if osm_id in official_ids and coverage["status"] == "uncovered"
    ]
    lengths = defaultdict(float)
    directions = defaultdict(float)
    for key, cov in by_segment.items():
        for interval in cov["intervals"]:
            distance = (interval["u1"] - interval["u0"]) * index.lengths[key]
            if key in primary_keys:
                lengths[interval["status"]] += distance
                directions[interval["directions"]] += distance
    union = sum(directions.values())
    both = directions["both"]
    all_anomalies = [a for r in normalized_routes for a in r["physics_anomalies"]]
    stats = {
        "route_count": len(routes),
        "physics_anomalies": len(all_anomalies),
        "hard_breaks": sum(1 for a in all_anomalies if a.get("severity") == "hard_break"),
        "soft_warnings": sum(1 for a in all_anomalies if a.get("severity") == "soft_warn"),
        "ambiguous_matches": sum(len(r["ambiguous_matches"]) for r in normalized_routes),
        "roads_total": roads_total,
        "roads_total_m": roads_total_m,
        "road_segments_total": len(index.roads),
        "context_roads_total": len(context_keys),
        "context_roads_covered": sum(bool(by_segment[key]["route_refs"]) for key in context_keys),
        "context_roads_covered_m": round(sum(
            _union_length(by_segment[key]["route_refs"], index.lengths[key])
            for key in context_keys), 1),
        "roads_covered": roads_total - len(uncovered_ids),
        "roads_covered_m": round(union, 1),
        "symmetry": {
            "forward_m": round(directions["forward"] + both, 1),
            "reverse_m": round(directions["reverse"] + both, 1),
            "both_m": round(both, 1), "union_m": round(union, 1),
            "ratio": round(both / union, 5) if union else 0.0,
        },
        "roads_day_clear": len(day_clear_ids),
        "roads_day_clear_m": round(lengths["day_clear"], 1),
        "roads_needs_reshoot": len(needs_reshoot_ids),
        "roads_needs_reshoot_m": round(lengths["needs_reshoot"], 1),
        "roads_uncovered": len(uncovered_ids),
        "buildings_total": len(catalog["buildings_index"]),
        "buildings_day_clear": sum(
            1 for coverage in building_coverage.values()
            if coverage["best_quality"] == "day_clear"),
        "buildings_needs_reshoot": sum(
            1 for coverage in building_coverage.values()
            if coverage["best_quality"] == "needs_reshoot"),
        "priority_gap_buildings": sum(
            1 for building_id, building in catalog["buildings_index"].items()
            if building["exterior_status"] != "独立外模"
            and building_coverage[building_id]["best_quality"] != "day_clear"),
        "priority_gap_roads": len(uncovered_ids),
        "by_time": {
            tod: _build_time_stats(tod, road_coverage, building_coverage, catalog, by_segment, index)
            for tod in common.VALID_TIMES_OF_DAY
        },
    }
    return {
        "schema_version": 2,
        "route_count": len(normalized_routes),
        "summary": stats,
        "stats": stats,
        "routes": normalized_routes,
        "road_coverage": road_coverage,
        "road_coverage_by_segment": by_segment,
        "road_spans": road_spans,
        "road_passes": road_passes,
        "building_coverage": building_coverage,
    }


def _copy_web(web_dir, out_dir) -> int:
    web_dir = Path(web_dir)
    out_dir = Path(out_dir)
    if not web_dir.is_dir():
        return 0
    copied = 0
    for source in sorted(web_dir.rglob("*")):
        if not source.is_file():
            continue
        target = out_dir / source.relative_to(web_dir)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, target)
        copied += 1
    return copied


def _ordered_routes(route_files) -> list[dict]:
    routes = [common.load_json_strict(path) for path in route_files]
    routes.sort(key=lambda route: route["video_id"])
    routes.sort(
        key=lambda route: route["title"][:10] if ROUTE_TITLE_DATE_RE.match(route["title"]) else "",
        reverse=True,
    )
    return routes


def build_site(routes_path, web_dir, out_dir) -> int:
    catalog = common.load_campus_catalog()
    errors, warnings = validate.validate_routes_dir(routes_path, catalog)
    for message in warnings:
        print(f"WARNING {message}")
    if errors:
        for message in errors:
            print(f"ERROR {message}", file=sys.stderr)
        print(f"构建中止：{len(errors)} 个路书错误", file=sys.stderr)
        return 1
    routes = _ordered_routes(_route_files(routes_path))
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    copied = _copy_web(web_dir, out_dir)
    data_dir = out_dir / "data"
    data_dir.mkdir(parents=True, exist_ok=True)
    campus_map = build_campus_map(catalog)
    map_path = data_dir / "campus_map.min.json"
    common.write_json_lf(map_path, campus_map, indent=None)
    bundle = build_routes_bundle(routes, catalog)
    bundle_path = data_dir / "routes.bundle.json"
    common.write_json_lf(bundle_path, bundle, indent=None)
    print(f"路书：{len(routes)} 条")
    print(f"静态资源：{copied} 个")
    print(f"地图：{map_path}（{map_path.stat().st_size} 字节）")
    print(f"路书包：{bundle_path}（{bundle_path.stat().st_size} 字节）")
    return 0


def _normalize_relpath(raw_relpath) -> str | None:
    if not isinstance(raw_relpath, str) or not raw_relpath:
        return None
    if ":" in raw_relpath or "\\" in raw_relpath or "\x00" in raw_relpath:
        return None
    if raw_relpath.startswith("/") or raw_relpath.endswith("/"):
        return None
    parts = raw_relpath.split("/")
    if any(not part or part in {".", ".."} for part in parts):
        return None
    return "/".join(parts)


def _is_finite_nonneg(value) -> bool:
    return (isinstance(value, (int, float)) and not isinstance(value, bool)
            and math.isfinite(value) and value >= 0)


def _parse_byte_range(range_header: str, total: int) -> tuple[int, int] | None:
    if total <= 0:
        return None
    spec = range_header.strip()
    if not spec.startswith("bytes="):
        return None
    byte_spec = spec[6:].strip()
    if "," in byte_spec:
        return None
    matched = RANGE_RE.match(byte_spec)
    if not matched:
        return None
    first, last = matched.group(1), matched.group(2)
    if not first and not last:
        return None
    if not first:
        suffix = int(last)
        if suffix <= 0:
            return None
        length = min(suffix, total)
        return total - length, total - 1
    start = int(first)
    if start >= total:
        return None
    if not last:
        return start, total - 1
    end = int(last)
    if start > end:
        return None
    return start, min(end, total - 1)


def _is_safe_path(target: Path, root: Path) -> bool:
    try:
        base = Path(root)
        base_resolved = base.resolve()
        rel = target.relative_to(base)
        current = base
        if current.is_symlink() or getattr(current, "is_junction", lambda: False)():
            return False
        for part in rel.parts:
            current = current / part
            if current.is_symlink() or getattr(current, "is_junction", lambda: False)():
                return False
        return target.resolve().is_relative_to(base_resolved)
    except (OSError, RuntimeError, ValueError):
        return False


def _load_local_manifest(local_dir: Path | None) -> tuple[dict, set[str]] | None:
    if local_dir is None or not local_dir.is_dir():
        return None
    manifest_path = local_dir / "manifest.local.json"
    if not _is_safe_path(manifest_path, root=local_dir):
        return None
    if not manifest_path.is_file():
        return None
    try:
        raw = common.load_json_strict(manifest_path)
    except Exception:
        return None
    if (not isinstance(raw, dict)
            or raw.get("schema_version") != 1
            or not isinstance(raw.get("videos"), dict)):
        return None
    safe_videos = {}
    whitelist: set[str] = set()
    for vid, entry in raw["videos"].items():
        if not isinstance(vid, str) or not vid or not isinstance(entry, dict):
            return None
        media_raw = entry.get("media_relpath")
        if media_raw is None:
            media_relpath = None
        else:
            media_relpath = _normalize_relpath(media_raw)
            if media_relpath is None:
                return None
            whitelist.add(media_relpath)
        raw_thumbs = entry.get("thumb_files", [])
        if not isinstance(raw_thumbs, list):
            return None
        safe_thumbs = []
        for frame in raw_thumbs:
            if not isinstance(frame, dict):
                return None
            t_sec = frame.get("t_sec")
            rel = _normalize_relpath(frame.get("relpath"))
            if not _is_finite_nonneg(t_sec) or rel is None:
                return None
            whitelist.add(rel)
            safe_thumbs.append({"t_sec": t_sec, "relpath": rel})
        safe_thumbs.sort(key=lambda item: item["t_sec"])
        interval = entry.get("thumb_interval_sec")
        if interval is not None and (not _is_finite_nonneg(interval) or interval <= 0):
            return None
        duration = entry.get("duration_sec")
        if duration is not None and (not _is_finite_nonneg(duration) or duration <= 0):
            return None
        safe_videos[vid] = {
            "media_relpath": media_relpath,
            "thumb_interval_sec": interval,
            "thumb_files": safe_thumbs,
            "duration_sec": duration,
        }
    return {"schema_version": 1, "videos": safe_videos}, whitelist


def _parse_baseline_pack(pack_dir: Path) -> dict | None:
    if not pack_dir.is_dir():
        return None
    if pack_dir.is_symlink() or getattr(pack_dir, "is_junction", lambda: False)():
        return None
    manifest_path = pack_dir / "baseline_manifest.json"
    if not _is_safe_path(manifest_path, root=pack_dir):
        return None
    if not manifest_path.is_file():
        return None
    try:
        raw = common.load_json_strict(manifest_path)
    except Exception:
        return None
    if not isinstance(raw, dict) or raw.get("schema_version") != 1:
        return None
    baseline_id = raw.get("baseline_id")
    if not isinstance(baseline_id, str) or not BASELINE_ID_RE.fullmatch(baseline_id):
        return None
    raw_frames = raw.get("frames")
    if not isinstance(raw_frames, list):
        return None

    whitelist: set[str] = set()
    video_rel = None
    raw_video = raw.get("video_compare_relpath")
    if raw_video is not None and raw_video != "":
        norm = _normalize_relpath(raw_video)
        if norm is None or Path(norm).suffix.lower() != ".mp4":
            return None
        video_rel = norm
        whitelist.add(norm)

    gaps_rel = None
    raw_gaps = raw.get("gaps_relpath")
    if raw_gaps is not None and raw_gaps != "":
        norm = _normalize_relpath(raw_gaps)
        if norm is None or Path(norm).suffix.lower() != ".json":
            return None
        gaps_rel = norm
        whitelist.add(norm)
    else:
        default_gaps = pack_dir / "gaps.json"
        if _is_safe_path(default_gaps, root=pack_dir) and default_gaps.is_file():
            gaps_rel = "gaps.json"
            whitelist.add("gaps.json")

    safe_frames = []
    for frame in raw_frames:
        if not isinstance(frame, dict):
            return None
        t_sec = frame.get("t_sec")
        if not _is_finite_nonneg(t_sec):
            return None
        item: dict = {"t_sec": t_sec}
        for key in ("real_relpath", "render_relpath", "pair_relpath"):
            raw_path = frame.get(key)
            if raw_path is None or raw_path == "":
                item[key] = None
                continue
            norm = _normalize_relpath(raw_path)
            if norm is None or Path(norm).suffix.lower() not in BASELINE_IMAGE_EXTS:
                return None
            whitelist.add(norm)
            item[key] = norm
        xy = frame.get("xy")
        if (isinstance(xy, list) and len(xy) == 2
                and all(isinstance(v, (int, float)) and not isinstance(v, bool)
                        and math.isfinite(v) for v in xy)):
            item["xy"] = [xy[0], xy[1]]
        else:
            item["xy"] = None
        for num_key in ("z", "yaw_deg", "pitch_deg"):
            val = frame.get(num_key)
            if (isinstance(val, (int, float)) and not isinstance(val, bool)
                    and math.isfinite(val)):
                item[num_key] = val
            else:
                item[num_key] = None
        for str_key in ("pose_source", "pose_confidence", "label"):
            val = frame.get(str_key)
            item[str_key] = val if isinstance(val, str) else ""
        safe_frames.append(item)
    safe_frames.sort(key=lambda entry: entry["t_sec"])

    raw_cam = raw.get("camera_model")
    camera_model = {}
    if isinstance(raw_cam, dict):
        for cam_key in ("focal_mm", "sensor_width_mm", "height_m"):
            val = raw_cam.get(cam_key)
            if (isinstance(val, (int, float)) and not isinstance(val, bool)
                    and math.isfinite(val) and val > 0):
                camera_model[cam_key] = val

    t_start = raw.get("t_start")
    t_end = raw.get("t_end")
    fps = raw.get("fps")
    if not _is_finite_nonneg(t_start):
        t_start = safe_frames[0]["t_sec"] if safe_frames else 0
    if not _is_finite_nonneg(t_end):
        t_end = safe_frames[-1]["t_sec"] if safe_frames else t_start
    if not (_is_finite_nonneg(fps) and fps > 0):
        fps = 1

    manifest_clean = {
        "schema_version": 1,
        "baseline_id": baseline_id,
        "video_id": raw.get("video_id") if isinstance(raw.get("video_id"), str) else "",
        "title": raw.get("title") if isinstance(raw.get("title"), str) else baseline_id,
        "t_start": t_start,
        "t_end": t_end,
        "fps": fps,
        "camera_model": camera_model,
        "video_compare_relpath": video_rel,
        "gaps_relpath": gaps_rel,
        "frames": safe_frames,
    }
    has_video = False
    if video_rel:
        v_target = pack_dir.joinpath(*video_rel.split("/"))
        has_video = _is_safe_path(v_target, root=pack_dir) and v_target.is_file()
    has_gaps = False
    if gaps_rel:
        g_target = pack_dir.joinpath(*gaps_rel.split("/"))
        has_gaps = _is_safe_path(g_target, root=pack_dir) and g_target.is_file()
    return {
        "baseline_id": baseline_id,
        "dir": pack_dir,
        "manifest": manifest_clean,
        "whitelist": whitelist,
        "summary": {
            "baseline_id": baseline_id,
            "title": manifest_clean["title"],
            "video_id": manifest_clean["video_id"],
            "t_start": manifest_clean["t_start"],
            "t_end": manifest_clean["t_end"],
            "fps": manifest_clean["fps"],
            "frame_count": len(safe_frames),
            "has_video": has_video,
            "has_gaps": has_gaps,
            "manifest_url": f"/_local/baseline/{baseline_id}/baseline_manifest.json",
        },
    }


def _baseline_pack_dirs(root: Path, directory: Path, depth: int) -> Iterator[Path]:
    if not _is_safe_path(directory, root):
        return
    try:
        if not directory.is_dir():
            return
        if (directory / "baseline_manifest.json").is_file():
            yield directory
            return
        if depth == 0:
            return
        children = sorted(directory.iterdir(), key=lambda path: path.name)
    except OSError:
        return
    for child in children:
        if child.name.casefold() not in BASELINE_SCAN_SKIP:
            yield from _baseline_pack_dirs(root, child, depth - 1)


def discover_baseline_packs(baseline_dir: BaselineDirs) -> dict[str, dict]:
    """按目录的传入顺序挂载，同一个 ID 保留首次通过校验的包。"""
    if baseline_dir is None:
        return {}
    directories = (baseline_dir,) if isinstance(baseline_dir, (str, Path)) else baseline_dir
    packs: dict[str, dict] = {}
    for directory in directories:
        if directory == "":
            continue
        root = Path(directory)
        for pack_dir in _baseline_pack_dirs(root, root, depth=2):
            pack = _parse_baseline_pack(pack_dir)
            if pack is not None:
                packs.setdefault(pack["baseline_id"], pack)
    return packs


def _is_engine_dir_available(engine_dir: Path | None) -> bool:
    if engine_dir is None or not engine_dir.is_dir():
        return False
    index_path = engine_dir / "index.html"
    return _is_safe_path(index_path, root=engine_dir) and index_path.is_file()


def _count_streetview_cache(cache_dir: Path | None) -> int:
    if cache_dir is None or not cache_dir.is_dir():
        return 0
    if not _is_safe_path(cache_dir, root=cache_dir):
        return 0
    try:
        return sum(
            1 for item in cache_dir.iterdir()
            if STREETVIEW_CACHE_NAME_RE.fullmatch(item.name)
            and _is_safe_path(item, root=cache_dir)
            and item.is_file()
        )
    except OSError:
        return 0


def _reject_json_constant(token: str):
    raise ValueError(f"JSON 不允许非常规数值：{token}")


def _parse_json_float(token: str):
    value = float(token)
    if not math.isfinite(value):
        raise ValueError(f"JSON 数值超出范围：{token}")
    return value


class _LocalHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".css": "text/css; charset=utf-8",
        ".html": "text/html; charset=utf-8",
        ".jpeg": "image/jpeg",
        ".jpg": "image/jpeg",
        ".js": "text/javascript; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".mjs": "text/javascript; charset=utf-8",
        ".mov": "video/quicktime",
        ".mp4": "video/mp4",
        ".png": "image/png",
        ".svg": "image/svg+xml",
        ".webm": "video/webm",
        ".webp": "image/webp",
    }

    def __init__(self, *args, local_dir=None, baseline_dir: BaselineDirs = None,
                 engine_dir=None, streetview_daemon=None, streetview_cache=None,
                 routes_dir=None, editor_enabled=False, edit_token=None, edit_versions=None,
                 **kwargs):
        self.local_dir = Path(local_dir) if local_dir else None
        self.baseline_dir = baseline_dir
        self.engine_dir = Path(engine_dir) if engine_dir else None
        self.streetview_daemon = streetview_daemon
        if streetview_cache:
            self.streetview_cache = Path(streetview_cache)
        elif streetview_daemon is not None and getattr(streetview_daemon, "cache_dir", None):
            self.streetview_cache = Path(streetview_daemon.cache_dir)
        else:
            self.streetview_cache = None
        self.routes_dir = Path(routes_dir) if routes_dir else DEFAULT_ROUTES_DIR
        self.editor_enabled = bool(editor_enabled)
        self.edit_token = edit_token
        self.edit_versions = edit_versions or {}
        self.route_allowlist = set(self.edit_versions)
        super().__init__(*args, **kwargs)

    def _raw_url_path(self) -> str:
        return urllib.parse.unquote(urllib.parse.urlsplit(self.path).path)

    def _is_local_route(self) -> bool:
        raw_path = self._raw_url_path()
        return raw_path == "/__local__" or raw_path.startswith("/__local__/")

    def _is_engine_route(self) -> bool:
        raw_path = self._raw_url_path()
        return raw_path == "/_local/engine" or raw_path.startswith("/_local/engine/")

    def _is_streetview_route(self) -> bool:
        raw_path = self._raw_url_path()
        return raw_path == "/_local/streetview" or raw_path.startswith("/_local/streetview/")

    def _is_baseline_route(self) -> bool:
        raw_path = self._raw_url_path()
        return raw_path == "/_local" or raw_path.startswith("/_local/")

    def _send_json_bytes(self, payload: dict, send_body: bool, status: int = 200) -> None:
        body = json.dumps(
            payload, ensure_ascii=False, allow_nan=False, separators=(",", ":")
        ).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if send_body:
            self.wfile.write(body)

    def _send_method_not_allowed(self, allow: str, send_body: bool) -> None:
        body = b"Method Not Allowed"
        self.send_response(405, "Method Not Allowed")
        self.send_header("Allow", allow)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if send_body:
            self.wfile.write(body)

    def _read_json_body(self, max_bytes: int = STREETVIEW_MAX_BODY_BYTES) -> tuple[dict | None, int | None, str | None]:
        if self.headers.get("Transfer-Encoding"):
            return None, 411, "不支持分块请求体"
        raw_len = self.headers.get("Content-Length")
        if raw_len is None:
            return None, 411, "缺少 Content-Length"
        try:
            length = int(raw_len.strip())
        except ValueError:
            return None, 400, "无效的 Content-Length"
        if length < 0:
            return None, 400, "无效的 Content-Length"
        if length > max_bytes:
            return None, 413, "请求体过大"
        if length == 0:
            return {}, None, None
        raw = self.rfile.read(length)
        if not raw:
            return {}, None, None
        try:
            parsed = json.loads(
                raw.decode("utf-8"), parse_constant=_reject_json_constant,
                parse_float=_parse_json_float,
            )
        except (UnicodeDecodeError, ValueError):
            return None, 400, "请求体须为合法 UTF-8 JSON"
        if not isinstance(parsed, dict):
            return None, 400, "请求体须为 JSON 对象"
        return parsed, None, None

    def _valid_editor_host(self):
        allowed = {f"127.0.0.1:{self.server.server_port}",
                   f"localhost:{self.server.server_port}"}
        return self.headers.get("Host", "").lower() in allowed

    def _valid_editor_request(self):
        if not self._valid_editor_host():
            return False
        origin = self.headers.get("Origin")
        if origin:
            try:
                parsed = urllib.parse.urlsplit(origin)
                username = parsed.username
            except ValueError:
                return False
            if (parsed.scheme != "http"
                    or parsed.netloc.lower() != self.headers.get("Host", "").lower()
                    or parsed.netloc.lower() not in {
                    f"127.0.0.1:{self.server.server_port}",
                    f"localhost:{self.server.server_port}"}
                    or parsed.path or parsed.query or parsed.fragment or username):
                return False
        supplied = self.headers.get("X-Fieldwork-Token", "")
        return bool(self.editor_enabled and self.edit_token and
                    hmac.compare_digest(supplied, self.edit_token))

    def _editor_config(self, send_body):
        if not self._valid_editor_host():
            self._send_json_bytes({"error": "invalid_host"}, send_body, status=403)
            return
        versions = dict(self.edit_versions) if self.editor_enabled else {}
        self._send_json_bytes({
            "editable": bool(self.editor_enabled),
            "token": self.edit_token if self.editor_enabled else None,
            "routes_count": len(self.route_allowlist) if self.editor_enabled else 0,
            "edit_versions": versions,
        }, send_body)

    def _save_route(self):
        if not self._valid_editor_request():
            self._send_json_bytes({"error": "forbidden"}, True, status=403)
            return
        data, status, message = self._read_json_body(ROUTE_MAX_BODY_BYTES)
        if status:
            self._send_json_bytes({"error": message}, True, status=status)
            return
        video_id = data.get("video_id")
        if (not isinstance(video_id, str) or not common.VIDEO_ID_RE.fullmatch(video_id)
                or "/" in video_id or "\\" in video_id or video_id not in self.route_allowlist):
            self._send_json_bytes({"error": "unknown_video_id"}, True, status=403)
            return
        target = self.routes_dir / f"{video_id}.json"
        if (target.is_symlink() or not target.is_file()
                or not _is_safe_path(target, self.routes_dir)):
            self._send_json_bytes({"error": "unsafe_route_path"}, True, status=403)
            return
        expected = data.pop("expected_edit_version", None)
        confirm = data.pop("confirm_verified", False)
        if not isinstance(confirm, bool):
            self._send_json_bytes({"error": "confirm_verified must be boolean"}, True, status=400)
            return
        verified = data.get("review_status") == "human_verified"
        if verified and confirm is not True:
            self._send_json_bytes({"error": "confirm_verified_required"}, True, status=422)
            return
        with WRITE_LOCK:
            current_version = self.edit_versions.get(video_id, 1)
            if not isinstance(expected, int) or isinstance(expected, bool) or expected != current_version:
                self._send_json_bytes({"error": "edit_version_conflict",
                                       "current_edit_version": current_version}, True, status=409)
                return
            if "schema_version" not in data:
                self._send_json_bytes({"error": "route_validation_failed",
                                       "errors": ["schema_version: 缺少版本号"]}, True, status=422)
                return
            initial_errors, initial_warnings = validate.validate_route(data)
            if initial_errors:
                self._send_json_bytes({"error": "route_validation_failed", "errors": initial_errors,
                                       "warnings": initial_warnings}, True, status=422)
                return
            if data.get("schema_version") == 1:
                data = _normalize_route(data)
            if (target.is_symlink() or not target.is_file()
                    or not _is_safe_path(target, self.routes_dir)):
                self._send_json_bytes({"error": "unsafe_route_path"}, True, status=403)
                return
            data["edit_version"] = current_version + 1
            errors, warnings = validate.validate_route(
                data, strict_physics=verified)
            if errors:
                self._send_json_bytes({"error": "route_validation_failed", "errors": errors,
                                       "warnings": warnings}, True, status=422)
                return
            try:
                original = target.read_bytes()
                backup = target.with_name(f".{target.name}.backup")
                if backup.is_symlink() or not _is_safe_path(backup, self.routes_dir):
                    raise OSError("unsafe backup path")
                with backup.open("wb") as stream:
                    stream.write(original)
                    stream.flush()
                    os.fsync(stream.fileno())
                temp_path = target.with_name(f".{target.name}.{secrets.token_hex(8)}.tmp")
                raw = (json.dumps(data, ensure_ascii=False, allow_nan=False, indent=2) + "\n").encode("utf-8")
                try:
                    with temp_path.open("xb") as stream:
                        stream.write(raw)
                        stream.flush()
                        os.fsync(stream.fileno())
                    os.replace(temp_path, target)
                    if build_site(self.routes_dir, common.REPO_ROOT / "tools/fieldwork/web",
                                  self.directory) != 0:
                        raise RuntimeError("bundle rebuild failed")
                except Exception:
                    if temp_path.exists() and not temp_path.is_symlink():
                        temp_path.unlink()
                    rollback = target.with_name(f".{target.name}.{secrets.token_hex(8)}.rollback")
                    with rollback.open("xb") as stream:
                        stream.write(original)
                        stream.flush()
                        os.fsync(stream.fileno())
                    os.replace(rollback, target)
                    try:
                        build_site(self.routes_dir, common.REPO_ROOT / "tools/fieldwork/web",
                                   self.directory)
                    except Exception:
                        pass
                    raise
                self.edit_versions[video_id] = data["edit_version"]
                self._send_json_bytes({
                    "ok": True, "video_id": video_id, "edit_version": data["edit_version"],
                    "review_status": data["review_status"],
                    "physics_anomalies": validate.analyze_track_physics(data),
                    "bundle_rebuilt": True,
                }, True)
            except Exception as exc:
                self._send_json_bytes({"error": "save_failed", "message": str(exc)}, True,
                                       status=500)

    def _serve_file_with_range(
        self,
        target: Path,
        send_body: bool,
        content_type: str | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> None:
        ctype = content_type or self.guess_type(str(target))
        try:
            stream = target.open("rb")
        except OSError:
            self.send_error(404, "Not Found")
            return
        with stream:
            total = os.fstat(stream.fileno()).st_size
            range_header = self.headers.get("Range")
            if range_header is None:
                start, end = 0, total - 1
                length = total
                self.send_response(200)
            else:
                parsed = _parse_byte_range(range_header, total)
                if parsed is None:
                    self.send_response(416, "Range Not Satisfiable")
                    self.send_header("Content-Range", f"bytes */{total}")
                    self.send_header("Accept-Ranges", "bytes")
                    self.send_header("Cache-Control", "no-store")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                start, end = parsed
                length = end - start + 1
                self.send_response(206, "Partial Content")
                self.send_header("Content-Range", f"bytes {start}-{end}/{total}")
            self.send_header("Content-Type", ctype)
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Length", str(length))
            self.send_header("Cache-Control", "no-store")
            if extra_headers:
                for key, value in extra_headers.items():
                    self.send_header(key, value)
            self.end_headers()
            if not send_body or length <= 0:
                return
            if start > 0:
                stream.seek(start)
            remaining = length
            while remaining > 0:
                chunk = stream.read(min(65536, remaining))
                if not chunk:
                    break
                self.wfile.write(chunk)
                remaining -= len(chunk)

    def _serve_engine(self, send_body: bool) -> None:
        raw_path = self._raw_url_path()
        if (self.engine_dir is None or not self.engine_dir.is_dir()
                or "\\" in raw_path or "\x00" in raw_path):
            self.send_error(404, "Not Found")
            return
        prefix = "/_local/engine/"
        if not raw_path.startswith(prefix):
            self.send_error(404, "Not Found")
            return
        rel = raw_path[len(prefix):]
        if not rel or rel.endswith("/"):
            rel = rel + "index.html"
        relpath = _normalize_relpath(rel)
        if relpath is None:
            self.send_error(404, "Not Found")
            return
        target = self.engine_dir.joinpath(*relpath.split("/"))
        suffix = target.suffix.lower()
        if (suffix in ENGINE_FORBIDDEN_EXTS
                or not _is_safe_path(target, root=self.engine_dir)
                or not target.is_file()):
            self.send_error(404, "Not Found")
            return
        ctype = ENGINE_MIME.get(suffix, "application/octet-stream")
        accept_encoding = self.headers.get("Accept-Encoding", "")
        gz_target = target.with_name(target.name + ".gz")
        zipped = (
            self.headers.get("Range") is None
            and suffix != ".gz"
            and bool(GZIP_ENCODING_RE.search(accept_encoding))
            and _is_safe_path(gz_target, root=self.engine_dir)
            and gz_target.is_file()
        )
        if zipped:
            try:
                stream = gz_target.open("rb")
            except OSError:
                self.send_error(404, "Not Found")
                return
            with stream:
                total = os.fstat(stream.fileno()).st_size
                self.send_response(200)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Encoding", "gzip")
                self.send_header("X-Content-Type-Options", "nosniff")
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Vary", "Accept-Encoding")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(total))
                self.end_headers()
                if send_body and total > 0:
                    while True:
                        chunk = stream.read(65536)
                        if not chunk:
                            break
                        self.wfile.write(chunk)
            return
        self._serve_file_with_range(
            target,
            send_body,
            content_type=ctype,
            extra_headers={
                "X-Content-Type-Options": "nosniff",
                "Vary": "Accept-Encoding",
            },
        )

    def _streetview_status_payload(self, daemon_status: dict | None = None) -> dict:
        engine_ok = _is_engine_dir_available(self.engine_dir)
        if self.streetview_daemon is not None:
            st = daemon_status if daemon_status is not None else self.streetview_daemon.status()
            available = bool(st.get("available"))
            state = st.get("state", "disabled")
            device = st.get("device")
            error = st.get("error")
            cache_count = int(st.get("cache_count", 0))
            stage = st.get("stage", state)
            stage_label = st.get("stage_label")
            progress = st.get("progress", 1.0 if state == "ready" else 0.0)
            elapsed_sec = st.get("elapsed_sec", 0.0)
            eta_sec = st.get("eta_sec")
            sample = st.get("sample")
            total_samples = st.get("total_samples")
            first_frame_done = bool(st.get("first_frame_done", False))
            overlay_enabled = bool(st.get("overlay_enabled", False))
            overlay_count = int(st.get("overlay_count", 0))
            overlay_fingerprint = st.get("overlay_fingerprint")
        else:
            available = False
            state = "disabled"
            device = None
            error = "未配置校园 Blender 底本"
            cache_count = _count_streetview_cache(self.streetview_cache)
            stage = "disabled"
            stage_label = error
            progress = 0.0
            elapsed_sec = 0.0
            eta_sec = None
            sample = None
            total_samples = None
            first_frame_done = False
            overlay_enabled = False
            overlay_count = 0
            overlay_fingerprint = None
        return {
            "engine_available": engine_ok,
            "engine_url": "/_local/engine/index.html" if engine_ok else None,
            "blender_available": available,
            "blender_state": state,
            "blender_device": device,
            "blender_error": error,
            "available": available,
            "state": state,
            "device": device,
            "error": error,
            "cache_count": cache_count,
            "stage": stage,
            "stage_label": stage_label,
            "progress": progress,
            "elapsed_sec": elapsed_sec,
            "eta_sec": eta_sec,
            "sample": sample,
            "total_samples": total_samples,
            "first_frame_done": first_frame_done,
            "overlay_enabled": overlay_enabled,
            "overlay_count": overlay_count,
            "overlay_fingerprint": overlay_fingerprint,
        }

    def _serve_streetview_get(self, send_body: bool) -> None:
        raw_path = self._raw_url_path()
        if "\\" in raw_path or "\x00" in raw_path:
            self.send_error(404, "Not Found")
            return
        if raw_path == "/_local/streetview/status":
            self._send_json_bytes(self._streetview_status_payload(), send_body)
            return
        if raw_path in {
            "/_local/streetview/warmup",
            "/_local/streetview/render",
            "/_local/streetview/stop",
        }:
            self._send_method_not_allowed("POST", send_body)
            return
        cache_prefix = "/_local/streetview/cache/"
        if raw_path.startswith(cache_prefix):
            filename = raw_path[len(cache_prefix):]
            if (self.streetview_cache is None
                    or "/" in filename
                    or not STREETVIEW_CACHE_NAME_RE.fullmatch(filename)):
                self.send_error(404, "Not Found")
                return
            target = self.streetview_cache / filename
            if (not _is_safe_path(target, root=self.streetview_cache)
                    or not target.is_file()):
                self.send_error(404, "Not Found")
                return
            self._serve_file_with_range(
                target,
                send_body,
                content_type="image/jpeg",
                extra_headers={"X-Content-Type-Options": "nosniff"},
            )
            return
        self.send_error(404, "Not Found")

    def _serve_streetview_post(self) -> None:
        raw_path = self._raw_url_path()
        if "\\" in raw_path or "\x00" in raw_path:
            self.send_error(404, "Not Found")
            return
        if (raw_path == "/_local/streetview/status"
                or raw_path.startswith("/_local/streetview/cache/")):
            self._send_method_not_allowed("GET, HEAD", send_body=True)
            return
        if raw_path not in {
            "/_local/streetview/warmup",
            "/_local/streetview/render",
            "/_local/streetview/stop",
        }:
            self.send_error(404, "Not Found")
            return
        body, err_status, err_msg = self._read_json_body(STREETVIEW_MAX_BODY_BYTES)
        if err_status is not None:
            self._send_json_bytes(
                {"ok": False, "error": err_msg}, send_body=True, status=err_status
            )
            return
        if raw_path == "/_local/streetview/stop":
            if self.streetview_daemon is None:
                payload = self._streetview_status_payload()
                payload["ok"] = True
                self._send_json_bytes(payload, send_body=True)
                return
            st = self.streetview_daemon.stop()
            payload = self._streetview_status_payload(st)
            payload["ok"] = True
            self._send_json_bytes(payload, send_body=True)
            return
        if raw_path == "/_local/streetview/warmup":
            if self.streetview_daemon is None:
                payload = self._streetview_status_payload()
                payload["ok"] = False
                self._send_json_bytes(payload, send_body=True)
                return
            st = self.streetview_daemon.warmup()
            payload = self._streetview_status_payload(st)
            payload["ok"] = bool(st.get("available"))
            self._send_json_bytes(payload, send_body=True)
            return
        try:
            validated = render_daemon.validate_render_params(body)
        except ValueError as exc:
            self._send_json_bytes(
                {"ok": False, "error": str(exc)}, send_body=True, status=400
            )
            return
        pose = {
            "x": validated["x"],
            "y": validated["y"],
            "yaw_deg": validated["yaw_deg"],
            "pitch_deg": validated["pitch_deg"],
            "fov_deg": validated["fov_deg"],
            "eye_height": validated["eye_height"],
            "time_of_day": validated["time_of_day"],
        }
        force = bool(validated["force"])
        if self.streetview_daemon is None:
            self._send_json_bytes({
                "ok": False,
                "key": None,
                "image_url": None,
                "cached": False,
                "superseded": False,
                "elapsed_ms": 0,
                "device": None,
                "pose": pose,
                "error": "未配置校园 Blender 底本",
            }, send_body=True)
            return
        result = self.streetview_daemon.render(validated, force=force)
        ok = bool(result.get("ok"))
        key = result.get("key")
        image_url = (
            f"/_local/streetview/cache/{key}.jpg"
            if ok and isinstance(key, str) and STREETVIEW_CACHE_NAME_RE.fullmatch(f"{key}.jpg")
            else None
        )
        out_pose = dict(pose)
        for extra_key in ("z", "ground_z", "ground_object"):
            if result.get(extra_key) is not None:
                out_pose[extra_key] = result[extra_key]
        self._send_json_bytes({
            "ok": ok,
            "key": key,
            "image_url": image_url,
            "cached": bool(result.get("cached", False)),
            "superseded": bool(result.get("superseded", False)),
            "elapsed_ms": result.get("elapsed_ms"),
            "device": result.get("device"),
            "pose": out_pose,
            "error": result.get("error"),
        }, send_body=True)

    def _serve_baseline(self, send_body: bool) -> None:
        raw_path = self._raw_url_path()
        if "\\" in raw_path or "\x00" in raw_path:
            self.send_error(404, "Not Found")
            return
        if raw_path == "/_local/baseline/status.json":
            packs = discover_baseline_packs(self.baseline_dir)
            payload = {
                "schema_version": 1,
                "enabled": bool(packs),
                "packs": [pack["summary"] for pack in packs.values()],
            }
            self._send_json_bytes(payload, send_body)
            return
        prefix = "/_local/baseline/"
        if not raw_path.startswith(prefix):
            self.send_error(404, "Not Found")
            return
        rest = raw_path[len(prefix):]
        if "/" not in rest:
            self.send_error(404, "Not Found")
            return
        pack_id, raw_rel = rest.split("/", 1)
        if not BASELINE_ID_RE.fullmatch(pack_id):
            self.send_error(404, "Not Found")
            return
        relpath = _normalize_relpath(raw_rel)
        if relpath is None:
            self.send_error(404, "Not Found")
            return
        if Path(relpath).suffix.lower() not in BASELINE_ALLOWED_EXTS:
            self.send_error(404, "Not Found")
            return
        pack = discover_baseline_packs(self.baseline_dir).get(pack_id)
        if pack is None:
            self.send_error(404, "Not Found")
            return
        if relpath == "baseline_manifest.json":
            self._send_json_bytes(pack["manifest"], send_body)
            return
        if relpath not in pack["whitelist"]:
            self.send_error(404, "Not Found")
            return
        target = pack["dir"].joinpath(*relpath.split("/"))
        if (not _is_safe_path(target, root=pack["dir"])
                or not target.is_file()):
            self.send_error(404, "Not Found")
            return
        self._serve_file_with_range(target, send_body)

    def _serve_local(self, send_body: bool) -> None:
        raw_path = self._raw_url_path()
        if "\\" in raw_path or "\x00" in raw_path:
            self.send_error(404, "Not Found")
            return
        if raw_path == "/__local__/manifest.json":
            loaded = _load_local_manifest(self.local_dir)
            if loaded is None:
                self.send_error(404, "Not Found")
                return
            payload, _ = loaded
            self._send_json_bytes(payload, send_body)
            return
        if raw_path.startswith("/__local__/media/"):
            relpath = _normalize_relpath(raw_path[len("/__local__/media/"):])
            if relpath is None:
                self.send_error(404, "Not Found")
                return
            loaded = _load_local_manifest(self.local_dir)
            if loaded is None:
                self.send_error(404, "Not Found")
                return
            _, whitelist = loaded
            if relpath not in whitelist or self.local_dir is None:
                self.send_error(404, "Not Found")
                return
            target = self.local_dir.joinpath(*relpath.split("/"))
            if (not _is_safe_path(target, root=self.local_dir)
                    or not target.is_file()):
                self.send_error(404, "Not Found")
                return
            self._serve_file_with_range(target, send_body)
            return
        self.send_error(404, "Not Found")

    def do_GET(self):
        try:
            if self._raw_url_path() == "/api/editor-config":
                self._editor_config(send_body=True)
                return
            if self._is_local_route():
                self._serve_local(send_body=True)
                return
            if self._is_engine_route():
                self._serve_engine(send_body=True)
                return
            if self._is_streetview_route():
                self._serve_streetview_get(send_body=True)
                return
            if self._is_baseline_route():
                self._serve_baseline(send_body=True)
                return
            super().do_GET()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            return

    def do_HEAD(self):
        try:
            if self._is_local_route():
                self._serve_local(send_body=False)
                return
            if self._is_engine_route():
                self._serve_engine(send_body=False)
                return
            if self._is_streetview_route():
                self._serve_streetview_get(send_body=False)
                return
            if self._is_baseline_route():
                self._serve_baseline(send_body=False)
                return
            super().do_HEAD()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            return

    def do_POST(self):
        try:
            if self._raw_url_path() == "/api/save-route":
                self._save_route()
                return
            if self._is_streetview_route():
                self._serve_streetview_post()
                return
            self._send_method_not_allowed("GET, HEAD, POST", send_body=True)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            return

    def list_directory(self, path):
        self.send_error(404, "Not Found")
        return None

    def send_head(self):
        raw_path = self._raw_url_path()
        if ("\\" in raw_path or "\x00" in raw_path
                or raw_path == "/__local__" or raw_path.startswith("/__local__/")
                or raw_path == "/_local" or raw_path.startswith("/_local/")
                or any(part in {".", ".."} for part in raw_path.split("/"))):
            self.send_error(404, "Not Found")
            return None
        target = Path(self.translate_path(self.path))
        if not _is_safe_path(target, Path(self.directory)):
            self.send_error(404, "Not Found")
            return None
        if target.is_dir():
            for name in getattr(self, "index_pages", ("index.html", "index.htm")):
                candidate = target / name
                if candidate.is_symlink() or not _is_safe_path(candidate, Path(self.directory)):
                    self.send_error(404, "Not Found")
                    return None
                if candidate.is_file():
                    return super().send_head()
            return self.list_directory(str(target))
        return super().send_head()

    def log_message(self, fmt, *args):
        print(f"[serve] {self.address_string()} {fmt % args}")


class _LocalHTTPServer(http.server.ThreadingHTTPServer):
    allow_reuse_address = os.name != "nt"
    daemon_threads = True

    def __init__(self, server_address, RequestHandlerClass, bind_and_activate=True,
                 streetview_daemon=None):
        self.streetview_daemon = streetview_daemon
        super().__init__(server_address, RequestHandlerClass, bind_and_activate)

    def server_bind(self) -> None:
        if os.name == "nt" and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

    def server_close(self) -> None:
        try:
            super().server_close()
        finally:
            if self.streetview_daemon is not None:
                self.streetview_daemon.close()


def _resolve_streetview_cache(out_dir, local_dir=None, streetview_cache=None) -> Path | None:
    if streetview_cache is not None:
        return Path(streetview_cache) if streetview_cache != "" else None
    if local_dir:
        return Path(local_dir) / "streetview_renders"
    return Path(out_dir).resolve().parent / "streetview_renders"


def _editor_versions(routes_dir):
    versions = {}
    root = Path(routes_dir)
    if root.is_symlink() or not root.is_dir():
        return versions
    for path in root.glob("*.json"):
        if path.is_symlink() or not path.is_file() or not _is_safe_path(path, root):
            continue
        try:
            route = common.load_json_strict(path)
            video_id = route.get("video_id") if isinstance(route, dict) else None
            if (path.stem == video_id and isinstance(video_id, str)
                    and common.VIDEO_ID_RE.fullmatch(video_id)):
                version = route.get("edit_version", 1)
                if isinstance(version, int) and not isinstance(version, bool) and version > 0:
                    versions[video_id] = version
        except (OSError, ValueError, TypeError):
            continue
    return versions


def _serve(out_dir, port: int, local_dir=None, baseline_dir: BaselineDirs = None,
           engine_dir=None, blend_file=None, blender_exe=None,
           streetview_cache=None, routes_dir=DEFAULT_ROUTES_DIR, no_edit=False,
           engine_overlay_dir=None) -> int:
    if not 0 < port < 65536:
        print("ERROR 端口必须在 1–65535", file=sys.stderr)
        return 1
    loaded = _load_local_manifest(Path(local_dir)) if local_dir else None
    packs = discover_baseline_packs(baseline_dir)
    engine_path = Path(engine_dir) if engine_dir else None
    cache_path = _resolve_streetview_cache(
        out_dir, local_dir=local_dir, streetview_cache=streetview_cache)
    blend_path = Path(blend_file) if blend_file else None
    blender_path = blender_exe if blender_exe else None
    overlay_path = Path(engine_overlay_dir) if engine_overlay_dir else None
    routes_path = Path(routes_dir) if routes_dir else DEFAULT_ROUTES_DIR
    versions = _editor_versions(routes_path) if not no_edit else {}
    editable = bool(not no_edit and routes_path.is_dir()
                    and not routes_path.is_symlink())
    edit_token = secrets.token_hex(32) if editable else None
    daemon = None
    if blend_path is not None and cache_path is not None:
        daemon = render_daemon.StreetviewRenderDaemon(
            blend_path,
            cache_path,
            blender_exe=blender_path,
            engine_overlay_dir=overlay_path,
        )
    handler = functools.partial(
        _LocalHandler, directory=str(Path(out_dir).resolve()), local_dir=local_dir,
        baseline_dir=baseline_dir, engine_dir=engine_path,
        streetview_daemon=daemon, streetview_cache=cache_path,
        routes_dir=routes_path, editor_enabled=editable, edit_token=edit_token,
        edit_versions=versions)
    try:
        server = _LocalHTTPServer(("127.0.0.1", port), handler, streetview_daemon=daemon)
    except OSError as exc:
        if daemon is not None:
            daemon.close()
        if exc.errno == errno.EADDRINUSE or getattr(exc, "winerror", None) in {10013, 10048}:
            print(f"端口 {port} 已被占用或保留。请先关闭旧预览窗口，或改用其他端口。",
                  file=sys.stderr)
        else:
            print(f"无法监听本地端口 {port}（{exc}）。请尝试改用其他端口。",
                  file=sys.stderr)
        return 1
    try:
        with server:
            print(f"本地预览  http://127.0.0.1:{port}/")
            if loaded is None:
                print("本地路线素材：未挂载")
            else:
                print(f"本地路线素材：已挂载 {len(loaded[0]['videos'])} 条路线的素材索引")
            print(f"3D 同机位对比：已挂载 {len(packs)} 个包", flush=True)
            for index, pack in enumerate(packs.values(), 1):
                print(f"  {index}. {pack['summary']['title']}", flush=True)
            if _is_engine_dir_available(engine_path):
                print("实时 3D 校园引擎：已挂载 /_local/engine/", flush=True)
            else:
                print("实时 3D 校园引擎：未挂载", flush=True)
            if daemon is not None:
                st = daemon.status()
                if st["available"]:
                    overlay_note = (
                        f"，热装增量模型 {st['overlay_count']} 个"
                        if st.get("overlay_enabled") else "，未启用增量热装"
                    )
                    print(
                        f"本机 Cycles 街景渲染：就绪（已有 {st['cache_count']} 张缓存{overlay_note}）",
                        flush=True,
                    )
                else:
                    print(f"本机 Cycles 街景渲染：不可用（{st['error']}）", flush=True)
            else:
                print("本机 Cycles 街景渲染：未配置底本", flush=True)
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                pass
    finally:
        if daemon is not None:
            daemon.close()
    return 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="编译五山实拍覆盖地图静态站点")
    parser.add_argument(
        "--routes",
        default=str(common.REPO_ROOT / "docs/progress/fieldwork/routes"),
        help="公开 L1 路书文件或目录",
    )
    parser.add_argument(
        "--web-dir", default=str(common.REPO_ROOT / "tools/fieldwork/web"),
        help="纯静态前端源码目录",
    )
    parser.add_argument(
        "--out", default=str(common.REPO_ROOT / ".wushan-parts/fieldwork"),
        help="构建输出目录",
    )
    parser.add_argument("--serve", type=int, default=None, metavar="PORT",
                        help="构建后仅在 127.0.0.1 启动本地预览")
    parser.add_argument(
        "--local-dir", default=None,
        help="本机私密素材目录（仅 --serve 时只读提供 /__local__/ 白名单媒体流，不写入构建目录）",
    )
    parser.add_argument("--routes-dir", default=str(DEFAULT_ROUTES_DIR),
                        help="本机安全保存 API 的既有路书目录")
    parser.add_argument("--no-edit", action="store_true", help="禁用本机路书编辑 API")
    parser.add_argument(
        "--baseline-dir", action="append", default=[],
        help="本机 3D 同机位对比包目录或其父目录，可按默认展示顺序重复传入（仅 --serve 时只读挂载）",
    )
    parser.add_argument(
        "--engine-dir", default=None,
        help="已构建的 3D 校园引擎静态目录（仅 --serve 时只读挂载 /_local/engine/；传空字符串禁用自动探测）",
    )
    parser.add_argument(
        "--blend-file", default=None,
        help="整校校园 .blend 底本路径（仅 --serve 时按需启用本机 Cycles 街景渲染）",
    )
    parser.add_argument(
        "--blender", default=None,
        help="显式指定 Blender 可执行文件路径（默认自动探测 PATH 与标准安装目录）",
    )
    parser.add_argument(
        "--streetview-cache", default=None,
        help="Cycles 街景渲染缓存目录（默认 <local-dir>/streetview_renders 或构建目录同级缓存目录；传空字符串禁用）",
    )
    parser.add_argument(
        "--engine-overlay-dir", default=None,
        help="engine 源码目录（含 public/models 与 content/authoring，用于 Cycles 按需热装增量静态模型；未传且启用 --blend-file 时自动探测，传空字符串禁用）",
    )
    args = parser.parse_args(argv)
    code = build_site(args.routes, args.web_dir, args.out)
    if code or args.serve is None:
        return code
    engine_dir = args.engine_dir
    if engine_dir is None:
        default_engine = common.REPO_ROOT / "engine/dist"
        if _is_engine_dir_available(default_engine):
            engine_dir = default_engine
    elif engine_dir == "":
        engine_dir = None
    engine_overlay_dir = args.engine_overlay_dir
    if engine_overlay_dir is None and args.blend_file:
        default_overlay = common.REPO_ROOT / "engine"
        if (
            (default_overlay / "public" / "models").is_dir()
            and (default_overlay / "content" / "authoring").is_dir()
        ):
            engine_overlay_dir = default_overlay
    elif engine_overlay_dir == "":
        engine_overlay_dir = None
    return _serve(
        args.out,
        args.serve,
        local_dir=args.local_dir,
        baseline_dir=args.baseline_dir,
        engine_dir=engine_dir,
        blend_file=args.blend_file or None,
        blender_exe=args.blender or None,
        streetview_cache=args.streetview_cache,
        routes_dir=args.routes_dir,
        no_edit=args.no_edit,
        engine_overlay_dir=engine_overlay_dir,
    )


if __name__ == "__main__":
    raise SystemExit(main())
