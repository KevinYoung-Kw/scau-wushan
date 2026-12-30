# SPDX-License-Identifier: MIT
"""五山两段式确定性路网连线引擎：沿 OSM 真实路网自动寻路、去抖加密与时间插值。"""

from __future__ import annotations

import argparse
from collections import defaultdict
import heapq
import math
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))

import common
import validate


ROAD_PREFER_FACTOR = 0.6
HIGHWAY_AVOID_FACTOR = 10.0
JITTER_MIN_M = 2.5
DENSIFY_TRIGGER_M = 25.0
DENSIFY_STEP_M = 20.0
DETOUR_RATIO_LIMIT = 3.0
DETOUR_MIN_STRAIGHT_M = 20.0
OVERLAP_TIME_TOL_SEC = 2.0
OVERLAP_DIST_TOL_M = 20.0
SAME_LOC_M = 3.0
EDGE_NODE_SNAP_M = 1.0
SNAP_WARN_M = 30.0
CERTAINTY_RANK = {"observed": 0, "estimated": 1, "unreadable": 2}
DEFAULT_ROAD_BASIS = (
    "src/campus/terrain74/inputs/geo/base.json + "
    "docs/progress/districts/roads.csv"
)


def _is_number(value) -> bool:
    return type(value) in (int, float) and math.isfinite(value)


def _clean_text(value) -> str | None:
    if isinstance(value, str):
        text = value.strip()
        if text:
            return text
    return None


def _round_t(value: float) -> float:
    return round(float(value), 1)


def _round_xy(xy) -> list[float]:
    return [round(float(xy[0]), 1), round(float(xy[1]), 1)]


def _parse_road_refs(items) -> tuple[set[str], set[int]]:
    seg_keys: set[str] = set()
    osm_ids: set[int] = set()
    if items is None:
        return seg_keys, osm_ids
    if not isinstance(items, (list, tuple, set)):
        items = [items]
    for item in items:
        if item is None:
            continue
        if isinstance(item, int) and not isinstance(item, bool):
            osm_ids.add(item)
        elif isinstance(item, str):
            token = item.strip()
            if not token:
                continue
            if token.isdigit():
                osm_ids.add(int(token))
            else:
                seg_keys.add(token)
    return seg_keys, osm_ids


def _waypoint_richness(wp: dict) -> tuple:
    cert = CERTAINTY_RANK.get(wp.get("certainty"), 3)
    return (
        1 if wp.get("node_id") else 0,
        1 if wp.get("road_key") else 0,
        1 if wp.get("locked") else 0,
        -cert,
        1 if _clean_text(wp.get("scenery_note")) else 0,
        1 if _clean_text(wp.get("label")) else 0,
        len(_clean_text(wp.get("scenery_note")) or ""),
        len(_clean_text(wp.get("label")) or ""),
        1 if wp.get("rating") in common.VALID_RATINGS else 0,
    )


def _merge_waypoint_pair(first: dict, second: dict) -> dict:
    """合并重复打卡点，优先保留信息更完整字段；绝不把后点 dt==0 的 break_before 提升到前段。"""
    keep_break = bool(first.get("break_before"))
    if _waypoint_richness(second) > _waypoint_richness(first):
        primary, secondary = second, first
    else:
        primary, secondary = first, second
    merged = dict(primary)
    for key in (
        "node_id", "road_key", "xy", "label", "scenery_note",
        "rating", "certainty", "off_road", "locked",
    ):
        if not merged.get(key) and secondary.get(key):
            merged[key] = secondary[key]
    via_a = merged.get("via_road_keys") or []
    via_b = secondary.get("via_road_keys") or []
    if via_a or via_b:
        combined = list(via_a)
        for item in via_b:
            if item not in combined:
                combined.append(item)
        merged["via_road_keys"] = combined
    end_a = merged.get("t_end_sec")
    end_b = secondary.get("t_end_sec")
    ends = [float(v) for v in (end_a, end_b) if _is_number(v)]
    if ends:
        max_end = max(ends)
        if max_end > float(merged["t_sec"]):
            merged["t_end_sec"] = max_end
    if keep_break:
        merged["break_before"] = True
    else:
        merged.pop("break_before", None)
    return merged


def _waypoints_overlap_match(a: dict, b: dict) -> bool:
    if a.get("node_id") and b.get("node_id") and a["node_id"] == b["node_id"]:
        return True
    if a.get("road_key") and b.get("road_key") and str(a["road_key"]) == str(b["road_key"]):
        return True
    xy_a, xy_b = a.get("xy"), b.get("xy")
    if (isinstance(xy_a, (list, tuple)) and len(xy_a) == 2
            and isinstance(xy_b, (list, tuple)) and len(xy_b) == 2):
        return math.hypot(float(xy_a[0]) - float(xy_b[0]),
                          float(xy_a[1]) - float(xy_b[1])) <= OVERLAP_DIST_TOL_M
    return False


def _merge_segment_details(target: dict, source: dict) -> None:
    seen_b = {
        (b.get("building_id"), b.get("side"))
        for b in target.get("visible_buildings") or []
        if isinstance(b, dict)
    }
    for b in source.get("visible_buildings") or []:
        if isinstance(b, dict) and (b.get("building_id"), b.get("side")) not in seen_b:
            target.setdefault("visible_buildings", []).append(b)
            seen_b.add((b.get("building_id"), b.get("side")))
    seen_o = {
        (o.get("category"), o.get("t_sec"), o.get("detail"))
        for o in target.get("observations") or []
        if isinstance(o, dict)
    }
    for o in source.get("observations") or []:
        if isinstance(o, dict) and (o.get("category"), o.get("t_sec"), o.get("detail")) not in seen_o:
            target.setdefault("observations", []).append(o)
            seen_o.add((o.get("category"), o.get("t_sec"), o.get("detail")))


def _merge_segments(raw_segments: list[tuple[int, dict]], duration: float) -> list[dict]:
    if not raw_segments:
        return []
    ordered = sorted(
        raw_segments,
        key=lambda pair: (float(pair[1].get("t_start", 0.0)),
                          float(pair[1].get("t_end", duration)),
                          pair[0]),
    )
    merged: list[tuple[int, dict]] = []
    for slice_idx, seg in ordered:
        clean = {k: v for k, v in seg.items() if k not in ("road", "anchors")}
        clean["visible_buildings"] = list(clean.get("visible_buildings") or [])
        clean["observations"] = list(clean.get("observations") or [])
        t_start = max(0.0, float(clean.get("t_start", 0.0)))
        t_end = min(duration, float(clean.get("t_end", duration)))
        if t_end <= t_start:
            continue
        clean["t_start"] = _round_t(t_start)
        clean["t_end"] = _round_t(t_end)
        if clean["t_end"] <= clean["t_start"]:
            continue
        if merged and merged[-1][0] != slice_idx:
            prev_seg = merged[-1][1]
            overlap = min(prev_seg["t_end"], clean["t_end"]) - max(prev_seg["t_start"], clean["t_start"])
            span = min(prev_seg["t_end"] - prev_seg["t_start"], clean["t_end"] - clean["t_start"])
            if span > 0 and overlap / span >= 0.8:
                # 跨切片重复段：合并可见建筑与观察，保留更详尽摘要
                prev_seg["t_start"] = min(prev_seg["t_start"], clean["t_start"])
                prev_seg["t_end"] = max(prev_seg["t_end"], clean["t_end"])
                if len(clean.get("permanent_summary") or "") > len(prev_seg.get("permanent_summary") or ""):
                    prev_seg["permanent_summary"] = clean["permanent_summary"]
                if not prev_seg.get("label") and clean.get("label"):
                    prev_seg["label"] = clean["label"]
                _merge_segment_details(prev_seg, clean)
                continue
        if merged:
            prev_seg = merged[-1][1]
            if clean["t_start"] < prev_seg["t_end"]:
                if clean["t_end"] <= prev_seg["t_end"]:
                    _merge_segment_details(prev_seg, clean)
                    continue
                trim_at = prev_seg["t_end"]
                clean["t_start"] = trim_at
                if clean["observations"]:
                    kept_obs = []
                    moved_obs = []
                    for item in clean["observations"]:
                        if (isinstance(item, dict)
                                and _is_number(item.get("t_sec"))
                                and prev_seg["t_start"] <= float(item["t_sec"]) < trim_at):
                            moved_obs.append(item)
                        else:
                            kept_obs.append(item)
                    if moved_obs:
                        _merge_segment_details(prev_seg, {"observations": moved_obs})
                        clean["observations"] = kept_obs
        merged.append((slice_idx, clean))

    normalized: list[dict] = []
    for idx, (_, seg) in enumerate(merged):
        quality = seg.get("quality")
        if quality not in common.VALID_SEGMENT_QUALITIES:
            quality = "day_clear"
        tod = "night" if quality == "night" else "day"
        night_degraded = True if quality in ("night", "backlight_shaky") else bool(seg.get("night_degraded", False))
        rating = seg.get("rating") if seg.get("rating") in common.VALID_RATINGS else common.infer_segment_rating({"quality": quality})
        item = {
            "seg_idx": idx,
            "t_start": seg["t_start"],
            "t_end": seg["t_end"],
            "time_of_day": tod,
            "quality": quality,
            "rating": rating,
            "night_degraded": night_degraded,
            "visible_buildings": list(seg.get("visible_buildings") or []),
            "permanent_summary": str(seg.get("permanent_summary") or "")[:200],
            "observations": list(seg.get("observations") or []),
            "review_status": seg.get("review_status") if seg.get("review_status") in common.VALID_REVIEW_STATUSES else "unverified",
        }
        label = _clean_text(seg.get("label"))
        if label:
            item["label"] = label
        normalized.append(item)
    return normalized


def merge_inputs(payloads: list[dict]) -> dict:
    """合并单文件或多切片语义打卡 JSON，排序并在重叠时间窗内自动去重衔接。"""
    if not payloads:
        raise ValueError("至少需要一个输入 JSON 文件")
    meta: dict = {}
    districts: list[str] = []
    durations: list[float] = []
    qualities: set[str] = set()
    tods: set[str] = set()
    raw_waypoints: list[tuple[int, int, dict]] = []
    raw_segments: list[tuple[int, dict]] = []

    for slice_idx, payload in enumerate(payloads):
        if not isinstance(payload, dict):
            raise ValueError(f"输入切片 #{slice_idx} 根必须是对象")
        vid = payload.get("video_id")
        if vid:
            if "video_id" in meta and meta["video_id"] != vid:
                raise ValueError(f"多切片 video_id 不一致：{meta['video_id']} vs {vid}")
            meta["video_id"] = vid
        for key in ("title", "captured_month", "capture_mode", "gps_anchor_note", "sources_and_license"):
            if key not in meta and payload.get(key):
                meta[key] = payload[key]
        if _is_number(payload.get("duration_sec")) and payload["duration_sec"] > 0:
            durations.append(float(payload["duration_sec"]))
        for d in payload.get("districts") or []:
            if d not in districts:
                districts.append(d)
        if payload.get("overall_quality") in common.VALID_OVERALL_QUALITIES:
            qualities.add(payload["overall_quality"])
        if payload.get("time_of_day") in common.VALID_ROUTE_TIMES_OF_DAY:
            tods.add(payload["time_of_day"])
        for wp_idx, wp in enumerate(payload.get("waypoints") or []):
            if not isinstance(wp, dict):
                raise ValueError(f"切片 #{slice_idx} 的 waypoints[{wp_idx}] 必须是对象")
            if not _is_number(wp.get("t_sec")) or float(wp["t_sec"]) < 0:
                raise ValueError(f"切片 #{slice_idx} 的 waypoints[{wp_idx}] 缺少合法 t_sec")
            raw_waypoints.append((slice_idx, wp_idx, dict(wp)))
        for seg in payload.get("segments") or []:
            if isinstance(seg, dict):
                raw_segments.append((slice_idx, dict(seg)))

    if not raw_waypoints:
        raise ValueError("输入中缺少非空 waypoints 列表")

    raw_waypoints.sort(key=lambda item: (float(item[2]["t_sec"]), item[0], item[1]))
    merged_wps: list[tuple[int, dict]] = []
    for slice_idx, _, wp in raw_waypoints:
        wp["t_sec"] = _round_t(wp["t_sec"])
        if _is_number(wp.get("t_end_sec")):
            end_r = _round_t(wp["t_end_sec"])
            if end_r > wp["t_sec"]:
                wp["t_end_sec"] = end_r
            else:
                wp.pop("t_end_sec", None)
        if merged_wps:
            prev_slice, prev_wp = merged_wps[-1]
            dt_diff = abs(wp["t_sec"] - prev_wp["t_sec"])
            if dt_diff <= 1e-6:
                merged_wps[-1] = (prev_slice, _merge_waypoint_pair(prev_wp, wp))
                continue
            if prev_slice != slice_idx and dt_diff <= OVERLAP_TIME_TOL_SEC and _waypoints_overlap_match(prev_wp, wp):
                merged_wps[-1] = (prev_slice, _merge_waypoint_pair(prev_wp, wp))
                continue
        merged_wps.append((slice_idx, wp))

    waypoints = [wp for _, wp in merged_wps]
    max_wp_t = max(
        max(wp["t_sec"], wp.get("t_end_sec", wp["t_sec"])) for wp in waypoints
    )
    max_seg_t = max((float(seg.get("t_end", 0.0)) for _, seg in raw_segments), default=0.0)
    duration = max(0.1, _round_t(max(durations + [max_wp_t, max_seg_t, 0.1])))
    segments = _merge_segments(raw_segments, duration)

    if not segments:
        q = next(iter(qualities)) if len(qualities) == 1 and next(iter(qualities)) in common.VALID_SEGMENT_QUALITIES else "day_clear"
        tod = "night" if q == "night" else "day"
        segments = [{
            "seg_idx": 0,
            "t_start": 0.0,
            "t_end": duration,
            "time_of_day": tod,
            "quality": q,
            "rating": common.infer_segment_rating({"quality": q}),
            "night_degraded": q in ("night", "backlight_shaky"),
            "visible_buildings": [],
            "permanent_summary": "待补：本段永久主构造。",
            "observations": [],
            "review_status": "unverified",
        }]

    seg_tods = {common.infer_segment_time_of_day(s) for s in segments}
    if len(seg_tods) > 1:
        route_tod = "mixed"
    elif seg_tods:
        route_tod = next(iter(seg_tods))
    elif len(tods) == 1:
        route_tod = next(iter(tods))
    else:
        route_tod = "day"

    seg_quals = {s["quality"] for s in segments}
    if len(seg_quals) > 1:
        overall_quality = "mixed"
    elif seg_quals:
        overall_quality = next(iter(seg_quals))
    elif len(qualities) == 1:
        overall_quality = next(iter(qualities))
    else:
        overall_quality = "day_clear"

    return {
        "video_id": meta.get("video_id", "vid-202612-unnamed-01"),
        "title": meta.get("title", "五山校园实拍路网连线路线"),
        "captured_month": meta.get("captured_month", "2026-12"),
        "duration_sec": duration,
        "districts": districts,
        "capture_mode": meta.get("capture_mode", "walk"),
        "time_of_day": route_tod,
        "overall_quality": overall_quality,
        "gps_anchor_note": meta.get(
            "gps_anchor_note",
            "本路书不含原始经纬度；轨迹由语义路口打卡经校园 OSM 真实路网确定性寻路与弧长插值生成。",
        ),
        "sources_and_license": meta.get(
            "sources_and_license",
            {"road_basis": DEFAULT_ROAD_BASIS, "license": "CC-BY-4.0"},
        ),
        "waypoints": waypoints,
        "segments": segments,
    }


def _index_real_edges(graph: dict):
    real_edges: list[dict] = []
    by_seg_key: dict[str, list[dict]] = defaultdict(list)
    by_osm_id: dict[int, list[dict]] = defaultdict(list)
    for edge in graph["edges"]:
        if edge["is_connector"] or edge.get("is_portal") or not edge.get("segment_key"):
            continue
        real_edges.append(edge)
        by_seg_key[edge["segment_key"]].append(edge)
        if edge.get("osm_id") is not None:
            by_osm_id[int(edge["osm_id"])].append(edge)
    return real_edges, by_seg_key, by_osm_id


def _project_onto_edges(xy, edges: list[dict]) -> tuple[dict, float, tuple[float, float], float] | None:
    best = None
    px, py = float(xy[0]), float(xy[1])
    for edge in edges:
        a, b = edge["xy"][0], edge["xy"][1]
        t, qx, qy, dist = common._project_point_on_segment((px, py), a, b)
        if best is None or dist < best[3]:
            best = (edge, t, (qx, qy), dist)
    return best


def _edge_projection_to_pos(edge: dict, t: float, qxy: tuple[float, float],
                            dist: float, method: str, graph: dict) -> dict:
    u_id, v_id = edge["u"], edge["v"]
    u_xy = graph["nodes"][u_id]["xy"]
    v_xy = graph["nodes"][v_id]["xy"]
    if math.hypot(qxy[0] - u_xy[0], qxy[1] - u_xy[1]) <= EDGE_NODE_SNAP_M:
        return {
            "kind": "node",
            "node_id": u_id,
            "xy": (float(u_xy[0]), float(u_xy[1])),
            "segment_key": edge["segment_key"],
            "osm_id": edge.get("osm_id"),
            "snap_dist_m": round(dist, 2),
            "method": method,
        }
    if math.hypot(qxy[0] - v_xy[0], qxy[1] - v_xy[1]) <= EDGE_NODE_SNAP_M:
        return {
            "kind": "node",
            "node_id": v_id,
            "xy": (float(v_xy[0]), float(v_xy[1])),
            "segment_key": edge["segment_key"],
            "osm_id": edge.get("osm_id"),
            "snap_dist_m": round(dist, 2),
            "method": method,
        }
    return {
        "kind": "edge",
        "edge": edge,
        "u": u_id,
        "v": v_id,
        "edge_t": t,
        "xy": (float(qxy[0]), float(qxy[1])),
        "segment_key": edge["segment_key"],
        "osm_id": edge.get("osm_id"),
        "snap_dist_m": round(dist, 2),
        "method": method,
    }


def _road_midpoint(edges: list[dict], graph: dict) -> tuple[dict, float, tuple[float, float]]:
    total = sum(e["length_m"] for e in edges)
    half = total * 0.5
    acc = 0.0
    for edge in edges:
        seg = edge["length_m"]
        if acc + seg >= half and seg > 0:
            t = (half - acc) / seg
            ax, ay = edge["xy"][0]
            bx, by = edge["xy"][1]
            return edge, t, (ax + t * (bx - ax), ay + t * (by - ay))
        acc += seg
    edge = edges[0]
    ax, ay = edge["xy"][0]
    bx, by = edge["xy"][1]
    return edge, 0.5, ((ax + bx) * 0.5, (ay + by) * 0.5)


def resolve_waypoint(
    wp: dict,
    graph: dict,
    real_edges: list[dict],
    by_seg_key: dict[str, list[dict]],
    by_osm_id: dict[int, list[dict]],
    warnings: list[str],
) -> dict:
    """将单个 waypoint 解析为精确图位置（优先 node_id -> road_key -> xy），off_road 保留原坐标。"""
    t_sec = wp["t_sec"]
    raw_xy = wp.get("xy")
    has_xy = (
        isinstance(raw_xy, (list, tuple))
        and len(raw_xy) == 2
        and _is_number(raw_xy[0])
        and _is_number(raw_xy[1])
    )
    if has_xy and common.looks_like_gps(raw_xy):
        raise ValueError(f"waypoint t={t_sec}s 的 xy 疑似原始经纬度，禁止写入")

    if wp.get("off_road"):
        if has_xy:
            xy = (float(raw_xy[0]), float(raw_xy[1]))
        elif wp.get("node_id") and wp["node_id"] in graph["nodes"]:
            xy = tuple(graph["nodes"][wp["node_id"]]["xy"])
        else:
            raise ValueError(f"off_road waypoint t={t_sec}s 必须提供校内 xy 坐标")
        return {
            "kind": "off_road",
            "node_id": None,
            "xy": xy,
            "segment_key": None,
            "osm_id": None,
            "snap_dist_m": 0.0,
            "method": "off_road",
        }

    # 1. 优先 node_id
    node_id = wp.get("node_id")
    if isinstance(node_id, str) and node_id.strip():
        nid = node_id.strip()
        if nid in graph["nodes"]:
            node = graph["nodes"][nid]
            nxy = (float(node["xy"][0]), float(node["xy"][1]))
            snap_dist = math.hypot(float(raw_xy[0]) - nxy[0], float(raw_xy[1]) - nxy[1]) if has_xy else 0.0
            if snap_dist > SNAP_WARN_M:
                warnings.append(
                    f"waypoint t={t_sec}s: node_id={nid} 与参考 xy 偏离 {snap_dist:.1f} m"
                )
            return {
                "kind": "node",
                "node_id": nid,
                "xy": nxy,
                "segment_key": node["roads"][0] if node["roads"] else None,
                "osm_id": None,
                "snap_dist_m": round(snap_dist, 2),
                "method": "node_id",
            }
        warnings.append(f"waypoint t={t_sec}s: 未找到 node_id={nid!r}，回退到 road_key/xy 解析")

    # 2. 其次 road_key（支持 segment_key 或 osm_id）
    road_key = wp.get("road_key")
    if road_key is not None and str(road_key).strip():
        seg_keys, osm_ids = _parse_road_refs(road_key)
        matched_edges: list[dict] = []
        for sk in seg_keys:
            matched_edges.extend(by_seg_key.get(sk, ()))
        for oid in osm_ids:
            matched_edges.extend(by_osm_id.get(oid, ()))
        if matched_edges:
            if has_xy:
                hit = _project_onto_edges(raw_xy, matched_edges)
                assert hit is not None
                edge, t, qxy, dist = hit
                if dist > SNAP_WARN_M:
                    warnings.append(
                        f"waypoint t={t_sec}s: 投影至 road_key={road_key} 偏离 {dist:.1f} m"
                    )
                return _edge_projection_to_pos(edge, t, qxy, dist, "road_key", graph)
            edge, t, qxy = _road_midpoint(matched_edges, graph)
            return _edge_projection_to_pos(edge, t, qxy, 0.0, "road_key_midpoint", graph)
        warnings.append(f"waypoint t={t_sec}s: 未找到 road_key={road_key!r}，回退到 xy 最近路投影")

    # 3. 最后 xy 最近路投影
    if has_xy:
        via_segs, via_osms = _parse_road_refs(wp.get("via_road_keys"))
        if via_segs or via_osms:
            preferred = [
                e for e in real_edges
                if e["segment_key"] in via_segs or e.get("osm_id") in via_osms
            ]
            if preferred:
                hit = _project_onto_edges(raw_xy, preferred)
                if hit is not None and hit[3] <= 15.0:
                    edge, t, qxy, dist = hit
                    return _edge_projection_to_pos(edge, t, qxy, dist, "xy_via", graph)
        normal_edges = [
            e for e in real_edges
            if e.get("highway") not in common.EXCLUDED_CONTEXT_HIGHWAYS
        ]
        hit = _project_onto_edges(raw_xy, normal_edges or real_edges)
        if hit is not None and hit[3] > 50.0 and len(normal_edges) < len(real_edges):
            all_hit = _project_onto_edges(raw_xy, real_edges)
            if all_hit is not None and all_hit[3] < hit[3]:
                hit = all_hit
        if hit is not None:
            edge, t, qxy, dist = hit
            if dist > SNAP_WARN_M:
                warnings.append(
                    f"waypoint t={t_sec}s: xy 最近路吸附偏离 {dist:.1f} m（道路 {edge['segment_key']}）"
                )
            return _edge_projection_to_pos(edge, t, qxy, dist, "xy", graph)

    raise ValueError(f"waypoint t={t_sec}s 缺少可用的 node_id / road_key / xy 定位信息")


def _edge_weight(edge: dict, via_segs: set[str], via_osms: set[int]) -> float:
    base = edge["weight"]
    if not edge["is_connector"] and not edge.get("is_portal"):
        if edge.get("segment_key") in via_segs or edge.get("osm_id") in via_osms:
            return base * ROAD_PREFER_FACTOR
        if edge.get("highway") in common.EXCLUDED_CONTEXT_HIGHWAYS:
            return base * HIGHWAY_AVOID_FACTOR
    return base


def shortest_road_path(
    pos_a: dict,
    pos_b: dict,
    graph: dict,
    *,
    via_segs: set[str] | None = None,
    via_osms: set[int] | None = None,
) -> list[tuple[float, float]] | None:
    """在路网图上运行加权 Dijkstra 最短路，返回从 pos_a 到 pos_b 的精确折线点列。"""
    ax, ay = pos_a["xy"]
    bx, by = pos_b["xy"]
    if math.hypot(bx - ax, by - ay) <= 0.5:
        return [(ax, ay), (bx, by)]

    if (pos_a["kind"] == "edge" and pos_b["kind"] == "edge"
            and pos_a["edge"] is pos_b["edge"]):
        return [(ax, ay), (bx, by)]

    via_segs = via_segs or set()
    via_osms = via_osms or set()
    nodes = graph["nodes"]
    adj = graph["adj"]

    DST = "__DST__"
    dist_map: dict[str, float] = {}
    prev_map: dict[str, str | None] = {}
    heap: list[tuple[float, str]] = []

    if pos_a["kind"] == "node":
        start_id = pos_a["node_id"]
        dist_map[start_id] = 0.0
        prev_map[start_id] = None
        heapq.heappush(heap, (0.0, start_id))
    else:
        edge_a = pos_a["edge"]
        factor_a = ROAD_PREFER_FACTOR if (
            edge_a["segment_key"] in via_segs or edge_a.get("osm_id") in via_osms
        ) else 1.0
        for end_id in (pos_a["u"], pos_a["v"]):
            ex, ey = nodes[end_id]["xy"]
            w = math.hypot(ex - ax, ey - ay) * factor_a
            if end_id not in dist_map or w < dist_map[end_id]:
                dist_map[end_id] = w
                prev_map[end_id] = None
                heapq.heappush(heap, (w, end_id))

    target_edges: dict[str, float] = {}
    if pos_b["kind"] == "node":
        target_edges[pos_b["node_id"]] = 0.0
    else:
        edge_b = pos_b["edge"]
        factor_b = ROAD_PREFER_FACTOR if (
            edge_b["segment_key"] in via_segs or edge_b.get("osm_id") in via_osms
        ) else 1.0
        for end_id in (pos_b["u"], pos_b["v"]):
            ex, ey = nodes[end_id]["xy"]
            target_edges[end_id] = math.hypot(bx - ex, by - ey) * factor_b

    while heap:
        cost, u = heapq.heappop(heap)
        if cost > dist_map.get(u, math.inf):
            continue
        if u == DST:
            break
        if u in target_edges:
            dst_cost = cost + target_edges[u]
            if dst_cost < dist_map.get(DST, math.inf):
                dist_map[DST] = dst_cost
                prev_map[DST] = u
                heapq.heappush(heap, (dst_cost, DST))
        for edge in adj.get(u, ()):
            v = edge["to"]
            new_cost = cost + _edge_weight(edge, via_segs, via_osms)
            if new_cost < dist_map.get(v, math.inf):
                dist_map[v] = new_cost
                prev_map[v] = u
                heapq.heappush(heap, (new_cost, v))

    if DST not in prev_map:
        return None

    node_chain: list[str] = []
    cur = prev_map[DST]
    while cur is not None:
        node_chain.append(cur)
        cur = prev_map.get(cur)
    node_chain.reverse()

    points: list[tuple[float, float]] = [(ax, ay)]
    for nid in node_chain:
        nx, ny = nodes[nid]["xy"]
        if math.hypot(nx - points[-1][0], ny - points[-1][1]) > 1e-4:
            points.append((float(nx), float(ny)))
    if math.hypot(bx - points[-1][0], by - points[-1][1]) > 1e-4:
        points.append((bx, by))
    elif len(points) == 1:
        points.append((bx, by))
    return points


def _clean_and_densify_polyline(
    points: list[tuple[float, float]],
    *,
    jitter_min_m: float = JITTER_MIN_M,
    densify_trigger_m: float = DENSIFY_TRIGGER_M,
    densify_step_m: float = DENSIFY_STEP_M,
) -> list[tuple[float, float]]:
    """去掉 <2.5 m 冗余抖动点，并将 >25 m 直段按 ~20 m 等距加密插点（确保相邻点距 <=30 m）。"""
    if len(points) <= 1:
        return list(points)
    start, end = points[0], points[-1]
    cleaned: list[tuple[float, float]] = [start]
    for pt in points[1:-1]:
        if (math.hypot(pt[0] - cleaned[-1][0], pt[1] - cleaned[-1][1]) >= jitter_min_m
                and math.hypot(pt[0] - end[0], pt[1] - end[1]) >= jitter_min_m):
            cleaned.append(pt)
    if math.hypot(end[0] - cleaned[-1][0], end[1] - cleaned[-1][1]) > 1e-6 or len(cleaned) == 1:
        cleaned.append(end)

    densified: list[tuple[float, float]] = [cleaned[0]]
    for a, b in zip(cleaned, cleaned[1:]):
        dist = math.hypot(b[0] - a[0], b[1] - a[1])
        if dist > densify_trigger_m:
            n = max(2, int(math.ceil(dist / densify_step_m)))
            for i in range(1, n):
                u = i / n
                densified.append((a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1])))
        densified.append(b)
    return densified


def _select_interior_points(points: list[tuple[float, float]], max_interior: int) -> list[tuple[float, float]]:
    """当时间窗极短导致 0.1s 槽位不足时，按折线拐点重要度保留最多 max_interior 个中间点。"""
    if max_interior <= 0:
        return [points[0], points[-1]]
    if len(points) - 2 <= max_interior:
        return points
    keep = {0, len(points) - 1}
    # 逐次选择对当前已选折线偏离最大的真实拐点
    while len(keep) - 2 < max_interior:
        ordered = sorted(keep)
        best_idx = None
        best_score = -1.0
        for s, e in zip(ordered, ordered[1:]):
            if e - s < 2:
                continue
            a, b = points[s], points[e]
            for i in range(s + 1, e):
                _, _, _, d = common._project_point_on_segment(points[i], a, b)
                # 折线全直时改按段长居中度打分，尽量保持均匀分布
                seg_len = math.hypot(b[0] - a[0], b[1] - a[1])
                score = d + 1e-4 * min(
                    math.hypot(points[i][0] - a[0], points[i][1] - a[1]),
                    math.hypot(points[i][0] - b[0], points[i][1] - b[1]),
                ) + 1e-6 * seg_len
                if score > best_score:
                    best_score = score
                    best_idx = i
        if best_idx is None:
            break
        keep.add(best_idx)
    return [points[i] for i in sorted(keep)]


def _interpolate_segment_points(
    points: list[tuple[float, float]],
    t_start: float,
    t_end: float,
) -> list[dict]:
    """按累计弧长在 (t_start, t_end) 间平滑单调分配 1 位小数时间戳，杜绝 dt==0 异位点。"""
    if len(points) <= 2:
        return []
    t0 = _round_t(t_start)
    t1 = _round_t(t_end)
    dt = t1 - t0
    if dt <= 0.1 + 1e-9:
        return []
    max_slots = int(round(dt * 10)) - 1
    if max_slots <= 0:
        return []
    selected = _select_interior_points(points, max_slots)
    if len(selected) <= 2:
        return []

    cum = [0.0]
    for a, b in zip(selected, selected[1:]):
        cum.append(cum[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    total = cum[-1]
    if total <= 1e-6:
        return []

    # 按 0.1s 整数刻分配严格递增时间戳：t0_tick < tick_1 < ... < tick_m < t1_tick
    t0_tick = int(round(t0 * 10))
    t1_tick = int(round(t1 * 10))
    m = len(selected) - 2
    ticks = [
        int(round(t0_tick + (t1_tick - t0_tick) * (cum[i] / total)))
        for i in range(1, m + 1)
    ]
    for i in range(m):
        min_tick = t0_tick + 1 if i == 0 else ticks[i - 1] + 1
        if ticks[i] < min_tick:
            ticks[i] = min_tick
    for i in range(m - 1, -1, -1):
        max_tick = t1_tick - 1 if i == m - 1 else ticks[i + 1] - 1
        if ticks[i] > max_tick:
            ticks[i] = max_tick

    result: list[dict] = []
    for pt, tick in zip(selected[1:-1], ticks):
        result.append({
            "t_sec": round(tick / 10.0, 1),
            "xy": _round_xy(pt),
        })
    return result


def _format_waypoint_point(wp: dict, xy: tuple[float, float], *,
                           allow_break: bool) -> dict:
    point: dict = {
        "t_sec": _round_t(wp["t_sec"]),
        "xy": _round_xy(xy),
    }
    if _is_number(wp.get("t_end_sec")):
        t_end = _round_t(wp["t_end_sec"])
        if t_end > point["t_sec"]:
            point["t_end_sec"] = t_end
    label = _clean_text(wp.get("label"))
    if label:
        point["label"] = label
    if wp.get("certainty") in common.VALID_CERTAINTIES:
        point["certainty"] = wp["certainty"]
    if wp.get("rating") in common.VALID_RATINGS:
        point["rating"] = wp["rating"]
    scenery = _clean_text(wp.get("scenery_note"))
    if scenery:
        point["scenery_note"] = scenery[:120]
    if "locked" in wp and isinstance(wp["locked"], bool):
        point["locked"] = wp["locked"]
    if allow_break and wp.get("break_before") is True:
        point["break_before"] = True
    return point


def _point_richness(pt: dict) -> tuple:
    cert = CERTAINTY_RANK.get(pt.get("certainty"), 3)
    return (
        1 if pt.get("locked") else 0,
        -cert,
        1 if pt.get("scenery_note") else 0,
        1 if pt.get("label") else 0,
        len(pt.get("scenery_note") or ""),
        len(pt.get("label") or ""),
        1 if pt.get("rating") else 0,
    )


def _dedup_same_time_track(track: list[dict], warnings: list[str]) -> list[dict]:
    """清理 t_sec 精确重复的同位点（保留信息更全的一条），并杜绝 dt==0 的 break_before。"""
    cleaned: list[dict] = []
    for pt in track:
        if not cleaned:
            pt.pop("break_before", None)
            cleaned.append(pt)
            continue
        prev = cleaned[-1]
        prev_leave = prev.get("t_end_sec", prev["t_sec"])
        dt = pt["t_sec"] - prev_leave
        dist = math.hypot(pt["xy"][0] - prev["xy"][0], pt["xy"][1] - prev["xy"][1])
        if dt <= 1e-9:
            if pt.get("break_before"):
                pt.pop("break_before", None)
                warnings.append(
                    f"track t={pt['t_sec']}s: 检测到 dt==0 的 break_before，已自动移除"
                )
            if abs(pt["t_sec"] - prev["t_sec"]) <= 1e-9 and dist <= SAME_LOC_M:
                # 同秒同位重复点：保留信息更全的一条
                if _point_richness(pt) > _point_richness(prev):
                    merged = dict(pt)
                    for key in ("label", "scenery_note", "rating", "certainty", "locked", "t_end_sec"):
                        if key not in merged and key in prev:
                            merged[key] = prev[key]
                    if prev.get("break_before"):
                        merged["break_before"] = True
                    cleaned[-1] = merged
                else:
                    for key in ("label", "scenery_note", "rating", "certainty", "locked", "t_end_sec"):
                        if key not in prev and key in pt:
                            prev[key] = pt[key]
                continue
        cleaned.append(pt)
    return cleaned


def _summarize_physics(route: dict, catalog: dict, warnings: list[str],
                       waypoint_snaps: list[dict], disconnected: list[dict],
                       detours: list[dict]) -> dict:
    track = route["track"]
    mode = route.get("capture_mode", "mixed")
    speed_limit = validate.SPEED_LIMITS.get(mode, 15.0)
    total_len = 0.0
    max_step = 0.0
    max_speed = 0.0
    for a, b in zip(track, track[1:]):
        if b.get("break_before"):
            continue
        dist = math.hypot(b["xy"][0] - a["xy"][0], b["xy"][1] - a["xy"][1])
        t0 = a.get("t_end_sec", a["t_sec"])
        dt = b["t_sec"] - t0
        total_len += dist
        if dist > max_step:
            max_step = dist
        if dt > 0:
            spd = dist / dt
            if spd > max_speed:
                max_speed = spd
    anomalies = validate.analyze_track_physics(route)
    overspeed_count = sum(1 for a in anomalies if a["kind"] in ("OVERSPEED", "TELEPORT_JUMP"))
    val_errors, val_warnings = validate.validate_route(route, catalog)
    max_snap = max((s["snap_dist_m"] for s in waypoint_snaps), default=0.0)
    return {
        "video_id": route["video_id"],
        "capture_mode": mode,
        "waypoint_count": len(waypoint_snaps),
        "point_count": len(track),
        "total_length_m": round(total_len, 1),
        "max_step_m": round(max_step, 1),
        "max_speed_mps": round(max_speed, 2),
        "speed_limit_mps": speed_limit,
        "has_overspeed": overspeed_count > 0,
        "overspeed_count": overspeed_count,
        "has_disconnected": bool(disconnected),
        "disconnected_segments": disconnected,
        "detour_fallbacks": detours,
        "max_snap_dist_m": round(max_snap, 2),
        "waypoint_snaps": waypoint_snaps,
        "physics_anomalies": anomalies,
        "validation_errors": val_errors,
        "validation_warnings": val_warnings,
        "warnings": warnings,
    }


def snap_route(
    payload: dict,
    catalog: dict | None = None,
    graph: dict | None = None,
) -> tuple[dict, dict]:
    """执行确定性路网吸附、寻路连线、去抖加密与时间插值，返回 (route_v2, report)。"""
    catalog = catalog if catalog is not None else common.load_campus_catalog()
    graph = graph if graph is not None else common.build_road_graph(catalog)
    merged = merge_inputs([payload]) if "waypoints" in payload else payload
    waypoints = merged["waypoints"]
    real_edges, by_seg_key, by_osm_id = _index_real_edges(graph)
    warnings: list[str] = []
    disconnected: list[dict] = []
    detours: list[dict] = []

    # 1. 解析每个 waypoint 的精确坐标与图位置
    resolved: list[tuple[dict, dict]] = []
    waypoint_snaps: list[dict] = []
    for wp in waypoints:
        pos = resolve_waypoint(wp, graph, real_edges, by_seg_key, by_osm_id, warnings)
        resolved.append((wp, pos))
        waypoint_snaps.append({
            "t_sec": wp["t_sec"],
            "method": pos["method"],
            "snap_dist_m": pos["snap_dist_m"],
            "node_id": pos.get("node_id"),
            "segment_key": pos.get("segment_key"),
            "xy": _round_xy(pos["xy"]),
        })

    # 修正停留时间 t_end_sec 不越过下一个 waypoint 的 t_sec
    for idx in range(len(resolved) - 1):
        wp_cur = resolved[idx][0]
        wp_nxt = resolved[idx + 1][0]
        if _is_number(wp_cur.get("t_end_sec")) and wp_cur["t_end_sec"] > wp_nxt["t_sec"]:
            warnings.append(
                f"waypoint t={wp_cur['t_sec']}s 的 t_end_sec={wp_cur['t_end_sec']}s 晚于下一点 "
                f"{wp_nxt['t_sec']}s，已裁切至 {wp_nxt['t_sec']}s"
            )
            if wp_nxt["t_sec"] > wp_cur["t_sec"]:
                wp_cur["t_end_sec"] = wp_nxt["t_sec"]
            else:
                wp_cur.pop("t_end_sec", None)

    # 2. 逐段连线（在路走 Dijkstra，off_road 保留原折线，真跳剪断开）
    track: list[dict] = []
    first_wp, first_pos = resolved[0]
    track.append(_format_waypoint_point(first_wp, first_pos["xy"], allow_break=False))

    for idx in range(len(resolved) - 1):
        wp_a, pos_a = resolved[idx]
        wp_b, pos_b = resolved[idx + 1]
        t_leave = float(wp_a.get("t_end_sec", wp_a["t_sec"]))
        t_arrive = float(wp_b["t_sec"])
        dt = t_arrive - t_leave

        if wp_b.get("break_before") is True:
            if dt > 1e-9:
                track.append(_format_waypoint_point(wp_b, pos_b["xy"], allow_break=True))
                continue
            warnings.append(
                f"waypoint t={wp_b['t_sec']}s 请求 break_before 但 dt==0，已禁止输出 dt==0 断轨"
            )

        straight_m = math.hypot(pos_b["xy"][0] - pos_a["xy"][0],
                                pos_b["xy"][1] - pos_a["xy"][1])

        if pos_a["kind"] == "off_road" or pos_b["kind"] == "off_road":
            poly = _clean_and_densify_polyline([pos_a["xy"], pos_b["xy"]])
            track.extend(_interpolate_segment_points(poly, t_leave, t_arrive))
            track.append(_format_waypoint_point(wp_b, pos_b["xy"], allow_break=False))
            continue

        via_segs, via_osms = _parse_road_refs(wp_b.get("via_road_keys"))
        b_segs, b_osms = _parse_road_refs(wp_b.get("road_key"))
        via_segs |= b_segs
        via_osms |= b_osms
        has_explicit_via = bool(wp_b.get("via_road_keys"))

        raw_path = shortest_road_path(
            pos_a, pos_b, graph, via_segs=via_segs, via_osms=via_osms
        )
        if raw_path is None:
            msg = (
                f"段 {t_leave:.1f}–{t_arrive:.1f}s 路网无连通路径"
                f"（直线 {straight_m:.1f} m），已安全回退为直线平滑插值"
            )
            warnings.append(msg)
            disconnected.append({
                "t_start": t_leave,
                "t_end": t_arrive,
                "straight_m": round(straight_m, 1),
                "from_xy": _round_xy(pos_a["xy"]),
                "to_xy": _round_xy(pos_b["xy"]),
            })
            poly = _clean_and_densify_polyline([pos_a["xy"], pos_b["xy"]])
        else:
            path_len = common._polyline_length(raw_path)
            if straight_m >= DETOUR_MIN_STRAIGHT_M and path_len > straight_m * DETOUR_RATIO_LIMIT:
                ratio = path_len / straight_m
                if not has_explicit_via:
                    msg = (
                        f"段 {t_leave:.1f}–{t_arrive:.1f}s 寻路长 {path_len:.1f} m "
                        f"（直线 {straight_m:.1f} m 的 {ratio:.1f} 倍 > 3.0 倍），"
                        "已安全回退为直线平滑插值（如确需绕行请补充中间打卡点或 via_road_keys）"
                    )
                    warnings.append(msg)
                    detours.append({
                        "t_start": t_leave,
                        "t_end": t_arrive,
                        "path_m": round(path_len, 1),
                        "straight_m": round(straight_m, 1),
                        "ratio": round(ratio, 2),
                        "fallback": True,
                    })
                    poly = _clean_and_densify_polyline([pos_a["xy"], pos_b["xy"]])
                else:
                    warnings.append(
                        f"段 {t_leave:.1f}–{t_arrive:.1f}s 按 via_road_keys 寻路长 {path_len:.1f} m "
                        f"（直线 {straight_m:.1f} m 的 {ratio:.1f} 倍），请人工复核是否合理绕行"
                    )
                    detours.append({
                        "t_start": t_leave,
                        "t_end": t_arrive,
                        "path_m": round(path_len, 1),
                        "straight_m": round(straight_m, 1),
                        "ratio": round(ratio, 2),
                        "fallback": False,
                    })
                    poly = _clean_and_densify_polyline(raw_path)
            else:
                poly = _clean_and_densify_polyline(raw_path)

        track.extend(_interpolate_segment_points(poly, t_leave, t_arrive))
        track.append(_format_waypoint_point(wp_b, pos_b["xy"], allow_break=False))

    track = _dedup_same_time_track(track, warnings)

    # 3. 组装严格 Schema v2 输出（自动补齐 districts 若输入未填）
    districts = list(merged.get("districts") or [])
    if not districts:
        inferred = []
        for snap in waypoint_snaps:
            sk = snap.get("segment_key")
            road = catalog["roads_by_key"].get(sk) if sk else None
            if road and road["district_id"] not in inferred:
                inferred.append(road["district_id"])
        districts = inferred or ["center"]

    duration_sec = max(
        0.1,
        _round_t(max(
            float(merged["duration_sec"]),
            max(pt.get("t_end_sec", pt["t_sec"]) for pt in track),
        )),
    )
    route_v2 = {
        "schema_version": 2,
        "edit_version": 1,
        "track_source": "road_snapped",
        "video_id": merged["video_id"],
        "title": merged["title"],
        "captured_month": merged["captured_month"],
        "duration_sec": duration_sec,
        "districts": districts,
        "capture_mode": merged["capture_mode"],
        "time_of_day": merged["time_of_day"],
        "overall_quality": merged["overall_quality"],
        "review_status": "unverified",
        "gps_anchor_note": merged["gps_anchor_note"],
        "track": track,
        "segments": merged["segments"],
        "sources_and_license": {
            "road_basis": (merged.get("sources_and_license") or {}).get("road_basis") or DEFAULT_ROAD_BASIS,
            "license": "CC-BY-4.0",
        },
    }
    report = _summarize_physics(route_v2, catalog, warnings, waypoint_snaps, disconnected, detours)
    return route_v2, report


def _print_summary(report: dict, out_path: Path, *, verbose: bool = False) -> None:
    print(f"已输出 Schema v2 路网连线路书：{out_path}")
    print(
        f"汇总：{report['video_id']}｜总长 {report['total_length_m']:.1f} m｜"
        f"打卡 {report['waypoint_count']} 点 → 轨迹 {report['point_count']} 点｜"
        f"最大点距 {report['max_step_m']:.1f} m｜"
        f"最大速度 {report['max_speed_mps']:.2f} m/s（限速 {report['speed_limit_mps']:.1f} m/s）"
    )
    overspeed_label = f"是（{report['overspeed_count']} 处）" if report["has_overspeed"] else "否"
    disconn_label = f"是（{len(report['disconnected_segments'])} 段）" if report["has_disconnected"] else "否"
    print(
        f"自检：超速={overspeed_label}｜未连通段={disconn_label}｜"
        f"最大吸附偏离={report['max_snap_dist_m']:.1f} m｜"
        f"Schema错误={len(report['validation_errors'])}"
    )
    for msg in report["warnings"]:
        print(f"WARN {msg}", file=sys.stderr)
    for err in report["validation_errors"]:
        print(f"ERROR {err}", file=sys.stderr)
    if verbose:
        print("--- 打卡点吸附明细 ---")
        for snap in report["waypoint_snaps"]:
            ref = snap["node_id"] or snap["segment_key"] or "off_road"
            print(
                f"  t={snap['t_sec']:>6.1f}s  [{snap['method']:<16s}]  "
                f"ref={ref:<24s}  offset={snap['snap_dist_m']:>5.1f}m  xy={snap['xy']}"
            )
        if report["physics_anomalies"]:
            print("--- 物理异常明细 ---")
            for item in report["physics_anomalies"]:
                print(
                    f"  track[{item['index']}] {item['kind']} "
                    f"({item['t0']}–{item['t1']}s): {item['message']}"
                )


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(
        description="五山两段式确定性路网连线引擎（语义打卡 -> Schema v2 轨迹）"
    )
    parser.add_argument(
        "--inputs", nargs="+", required=True,
        help="一个或多个语义打卡 JSON 文件（支持多切片按时间排序与重叠去重）",
    )
    parser.add_argument(
        "--out", required=True,
        help="输出 Schema v2 路书 JSON 路径",
    )
    parser.add_argument(
        "--report", action="store_true",
        help="打印详细打卡吸附偏离、绕行/断连告警与物理自检报告",
    )
    args = parser.parse_args(argv)
    try:
        payloads = [common.load_json_strict(Path(p)) for p in args.inputs]
        merged = merge_inputs(payloads)
        catalog = common.load_campus_catalog()
        route_v2, report = snap_route(merged, catalog=catalog)
        out_path = Path(args.out)
        common.write_json_lf(out_path, route_v2)
        _print_summary(report, out_path, verbose=args.report)
        return 0
    except Exception as exc:
        print(f"错误：{exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
