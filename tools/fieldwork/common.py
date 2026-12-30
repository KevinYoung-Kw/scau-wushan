# SPDX-License-Identifier: MIT
"""五山实拍路线的公共约定、底图目录与本机候选查询（Python 3.10+）。"""

from __future__ import annotations

from collections import defaultdict
import csv
import functools
import json
import math
from pathlib import Path
import re

REPO_ROOT = Path(__file__).resolve().parents[2]
DISTRICTS = (
    ("center", "中心区"), ("south", "南区"), ("history", "历史建筑区"),
    ("huashan", "华山"), ("songshan", "嵩山"), ("taishan", "泰山"),
    ("qilin_north", "启林北"), ("yanshan", "燕山"), ("qilin_south", "启林南"),
    ("chashan", "茶山"),
)
DISTRICT_ID_TO_NAME = dict(DISTRICTS)
DISTRICT_NAME_TO_ID = {name: key for key, name in DISTRICTS}
VALID_DISTRICTS = frozenset(DISTRICT_ID_TO_NAME)
VALID_CAPTURE_MODES = {"walk", "bike", "fixed_pan", "mixed"}
VALID_SEGMENT_QUALITIES = {"day_clear", "backlight_shaky", "night"}
VALID_OVERALL_QUALITIES = VALID_SEGMENT_QUALITIES | {"mixed"}
VALID_REVIEW_STATUSES = {"unverified", "human_verified"}
VALID_TRACK_SOURCES = ("ai_draft", "gpx", "human_edit", "migrated_v1", "road_snapped")
VALID_CERTAINTIES = {"observed", "estimated", "unreadable"}
VALID_BASES = {"video_frame", "map", "visual_estimate", "occluded_or_dark"}
VALID_PERMANENCES = {"permanent", "temp"}
VALID_SIDES = {"left", "right", "front", "back", "inside"}
VALID_TIMES_OF_DAY = ("day", "night")
VALID_ROUTE_TIMES_OF_DAY = ("day", "night", "mixed")
VALID_RATINGS = ("excellent", "good", "fair", "poor")
RATING_RANK = {"excellent": 0, "good": 1, "fair": 2, "poor": 3, "uncovered": 4}
PRIMARY_HIGHWAYS = {
    "motorway", "motorway_link", "secondary", "tertiary",
    "tertiary_link", "unclassified", "residential",
}
SECONDARY_HIGHWAYS = {"living_street", "service"}
FOOT_HIGHWAYS = {"footway", "path", "steps", "cycleway"}
NIGHT_RESTRICTED_CATEGORIES = {"signage", "material", "railing_count", "tree_species"}
VALID_OBSERVATION_CATEGORIES = NIGHT_RESTRICTED_CATEGORIES | {
    "road_surface", "building_mass", "entrance", "elevation", "lighting",
    "greenery", "roadside_facility",
}
VALID_OBS_CATEGORIES = VALID_OBSERVATION_CATEGORIES
EXTERIOR_STATUS_ORDER = {"独立外模": 0, "通用楼体": 1, "待对号": 2, "未匹配": 3}
EXCLUDED_CONTEXT_HIGHWAYS = frozenset({
    "motorway", "motorway_link", "trunk", "trunk_link",
})
CONTEXT_ROAD_BBOX_PAD_M = 80.0
CONTEXT_ROAD_CONNECT_M = 15.0
NEARBY_ROAD_PAD_M = 500.0
TRACK_PAD_M = 800.0
GRAPH_MERGE_M = 2.5
GRAPH_CONNECT_M = 18.0
GRAPH_PORTAL_M = 0.5
CANDIDATE_SAMPLE_STEP_M = 40.0
VIDEO_ID_RE = re.compile(r"^vid-[0-9]{6}-[a-z0-9-]{2,40}$")
CAPTURED_MONTH_RE = re.compile(r"^[0-9]{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12][0-9]|3[01]))?$")

def extract_route_track(route: dict) -> list[dict]:
    """v2 只读顶层点列。v1 不按时间或位置去重，段界同秒点也各自保留。"""
    if route.get("schema_version", 2) == 2:
        return route.get("track", [])
    return [point for segment in route["segments"] for point in segment["anchors"]]


@functools.lru_cache(maxsize=1)
def campus_meta() -> dict:
    """单独校验轨迹、换算坐标时无需加载楼栋和进度表。"""
    return load_json_strict(REPO_ROOT / "src/campus/terrain74/inputs/geo/base.json")["meta"]


def looks_like_gps(xy) -> bool:
    x, y = xy
    return ((113 <= x < 114 and 23 <= y < 24)
            or (23 <= x < 24 and 113 <= y < 114))


def is_campus_xy(xy, meta=None, padding_m=TRACK_PAD_M) -> bool:
    """基于底图主 bbox 外扩，含校外接驳段。排除正反序广州经纬度。"""
    if not isinstance(xy, (list, tuple)) or len(xy) != 2:
        return False
    if any(type(n) not in (int, float) for n in xy):
        return False
    x, y = xy
    xmin, ymin, xmax, ymax = (meta or campus_meta())["bbox"]
    return (xmin - padding_m <= x <= xmax + padding_m
            and ymin - padding_m <= y <= ymax + padding_m and not looks_like_gps(xy))


def read_csv_utf8_sig(path) -> list[dict[str, str]]:
    with Path(path).open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream, strict=True))


def _finite_number(token: str) -> float:
    value = float(token)
    if not math.isfinite(value):
        raise ValueError(f"JSON 含非有限数字 {token}")
    return value


def load_json_strict(path):
    with Path(path).open(encoding="utf-8") as stream:
        return json.load(stream, parse_constant=_finite_number, parse_float=_finite_number)


def write_text_lf(path, text: str) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text.replace("\r\n", "\n").replace("\r", "\n"), encoding="utf-8", newline="\n")


def write_json_lf(path, data, indent=2) -> None:
    separators = (",", ":") if indent is None else None
    text = json.dumps(data, ensure_ascii=False, allow_nan=False, indent=indent, separators=separators)
    write_text_lf(path, text + "\n")


def wgs84_to_campus_xy(lon, lat, meta=None) -> tuple[float, float]:
    """单点仅供本机内存查候选，不能由此生成公开锚点或推断轨迹。"""
    meta = meta or campus_meta()
    lon0, lat0 = meta["origin"]
    mx, my = meta["metres_per_degree"]
    return (lon - lon0) * mx, (lat - lat0) * my


def campus_xy_to_wgs84(x, y, meta=None) -> tuple[float, float]:
    """仅用于本机换算。返回经度、纬度，禁止写入公开路书。"""
    meta = meta or campus_meta()
    lon0, lat0 = meta["origin"]
    mx, my = meta["metres_per_degree"]
    return lon0 + x / mx, lat0 + y / my


def quantize_xy_list(xy, decimals=1) -> list[list[float]]:
    return [[round(x, decimals), round(y, decimals)] for x, y in xy]


def format_timestamp(sec) -> str:
    """联系表时间标记 MM:SS，保留至多三位小数。"""
    if not math.isfinite(sec) or sec < 0:
        raise ValueError("秒数必须为非负有限数")
    minutes, rest = divmod(round(sec * 1000), 60000)
    seconds, ms = divmod(rest, 1000)
    return f"{minutes:02d}:{seconds:02d}.{ms:03d}".rstrip("0").rstrip(".")


def parse_timestamp(text: str) -> float:
    """接受秒数、MM:SS 或 HH:MM:SS，秒数可带小数。"""
    text = str(text).strip()
    if not re.fullmatch(r"(?:[0-9]+:){0,2}[0-9]+(?:\.[0-9]+)?", text):
        raise ValueError(f"时间格式错误 {text!r}")
    parts = text.split(":")
    seconds = float(parts[0])
    for component in parts[1:]:
        if float(component) >= 60:
            raise ValueError(f"时间分量超出范围 {text!r}")
        seconds = seconds * 60 + float(component)
    if not math.isfinite(seconds):
        raise ValueError("时间超出范围")
    return seconds


def classify_road_tier(highway: str, name: str, width_m: float) -> str:
    """按道路等级、正式路名与路宽划分 primary / secondary / foot 三档。"""
    has_name = bool(name) and name != "未命名"
    if (highway in PRIMARY_HIGHWAYS
            or (has_name and highway not in FOOT_HIGHWAYS)
            or width_m >= 6.0):
        return "primary"
    if highway in SECONDARY_HIGHWAYS:
        return "secondary"
    return "foot"


def infer_segment_time_of_day(segment: dict) -> str:
    """推导片段光照时段：显式 time_of_day 优先，否则 night 归夜景，其余归白天。"""
    tod = segment.get("time_of_day")
    if tod in VALID_TIMES_OF_DAY:
        return tod
    return "night" if segment.get("quality") == "night" else "day"


def infer_route_time_of_day(route: dict) -> str:
    """推导整条路线光照时段：显式 time_of_day 优先，否则按所有片段时段汇总。"""
    tod = route.get("time_of_day")
    if tod in VALID_ROUTE_TIMES_OF_DAY:
        return tod
    segments = route.get("segments") or []
    tods = {
        infer_segment_time_of_day(seg)
        for seg in segments
        if isinstance(seg, dict)
    }
    if tods == {"night"}:
        return "night"
    if tods == {"day"}:
        return "day"
    if len(tods) > 1:
        return "mixed"
    return "night" if route.get("overall_quality") == "night" else "day"


def infer_segment_rating(segment: dict) -> str:
    """推导片段五档评级：显式 rating 优先，否则按旧三态画质向后兼容映射。"""
    rating = segment.get("rating")
    if rating in VALID_RATINGS:
        return rating
    if segment.get("quality") == "day_clear":
        return "good"
    return "fair"


def infer_anchor_rating(anchor: dict, segment: dict) -> str:
    """推导锚点评级：显式 anchor['rating'] 优先，否则回退至所属片段评级。"""
    rating = anchor.get("rating")
    if rating in VALID_RATINGS:
        return rating
    return infer_segment_rating(segment)


def _index_csv(path, column, convert=str):
    rows = {}
    for row in read_csv_utf8_sig(path):
        key = convert(row[column])
        if not key or key in rows:
            raise ValueError(f"{path.name} 的{column}为空或重复 {key!r}")
        rows[key] = row
    return rows


def _road_level(line: dict) -> dict:
    tags = line.get("tags") or {}
    bridge = tags.get("bridge") not in (None, "no", "false", "0")
    tunnel = tags.get("tunnel") not in (None, "no", "false", "0")
    return {"bridge": bridge, "tunnel": tunnel,
            "layer": int(tags.get("layer", int(bridge) - int(tunnel)))}


def _load_roads(base, progress):
    rows = _index_csv(progress / "roads.csv", "底图道路编号", int)
    by_key, primary = {}, {}
    # 两个图层各自从 part=0 开始。先取校内主段，外围独有道路也有一个主段。
    for layer in ("roads", "context_roads"):
        for line in base[layer]:
            osm_id, part = line["id"], line["part"]
            if osm_id not in rows:
                continue
            row = rows[osm_id]
            key = f"{layer}:{osm_id}:{part}"
            if key in by_key:
                raise ValueError(f"重复道路折线 {key}")
            is_primary = osm_id not in primary
            raw_width = line.get("width_m", 0.0)
            width_m = round(float(0.0 if raw_width is None else raw_width), 1)
            name = row["底图路名"]
            highway = row["类型"]
            road = {
                "segment_key": key, "osm_id": osm_id, "part": part, "source_layer": layer,
                **_road_level(line),
                "primary_in_csv": is_primary,
                "scope": "primary" if is_primary else "context_extension",
                "name": name, "highway": highway,
                "width_m": width_m,
                "road_tier": classify_road_tier(highway, name, width_m),
                "district_id": DISTRICT_NAME_TO_ID[row["主责片区"]],
                "co_districts": [DISTRICT_NAME_TO_ID[s] for s in row["协同片区"].split("、") if s],
                "length_m": float(row["裁剪后线长米"]) if is_primary else line["length_m"],
                "todo": row["待办"], "xy": line["xy"],
            }
            by_key[key] = road
            if is_primary:
                primary[osm_id] = road
    missing = rows.keys() - primary.keys()
    if missing:
        raise ValueError(f"登记道路缺少底图折线 {sorted(missing)}")
    return by_key, primary


def _load_buildings(base, progress):
    exteriors = _index_csv(progress / "exteriors.csv", "编号")
    survey = _index_csv(progress / "buildings.csv", "编号")
    mismatch = exteriors.keys() ^ survey.keys()
    if mismatch:
        raise ValueError(f"外模与楼栋登记编号不一致 {sorted(mismatch)}")

    polygons = {}
    for shape in base["buildings"]:
        pid = shape["id"]
        if pid in polygons:
            raise ValueError(f"重复楼栋轮廓 {pid}")
        polygons[pid] = {
            "poly_id": pid, "registered": False, "building_ids": [], "worst_status": None,
            "district_id": None, "center": shape["center"], "xy": shape["xy"],
            "holes": shape["holes"],
        }

    index = {}
    unmapped = {key: [] for key in DISTRICT_ID_TO_NAME}
    for bid, row in exteriors.items():
        original = survey[bid]
        district = original["负责 Agent"]
        status = row["整校外模"]
        if DISTRICT_ID_TO_NAME[district] != row["片区"] or status not in EXTERIOR_STATUS_ORDER:
            raise ValueError(f"{bid} 的片区或外模状态不一致")
        ref = row["底图轮廓或候选"].strip()
        pid = int(ref) if ref else None
        index[bid] = {
            "id": bid, "name": row["主体名称"], "district_id": district,
            "district_name": row["片区"], "exterior_status": status,
            "version": row["独立外模依据版本"], "trial_note": row["12月19日试装记录"],
            "audit_note": row["本轮核对记录"], "next_step": original["证据与下一步"],
            "poly_id": pid,
        }
        if pid is None:
            unmapped[district].append(bid)
        elif pid in polygons:
            polygons[pid]["building_ids"].append(bid)
        else:
            raise ValueError(f"{bid} 引用了底图中缺失的轮廓 {pid}")

    for poly in polygons.values():
        ids = poly["building_ids"]
        if ids:
            poly["registered"] = True
            poly["district_id"] = index[ids[0]]["district_id"]
            statuses = (index[bid]["exterior_status"] for bid in ids)
            poly["worst_status"] = max(statuses, key=EXTERIOR_STATUS_ORDER.__getitem__)
    return index, list(polygons.values()), unmapped


def _near_any_point(point, points, radius: float) -> bool:
    px, py = point
    radius_sq = radius * radius
    return any((px - x) ** 2 + (py - y) ** 2 <= radius_sq for x, y in points)


def _extract_context_roads(base: dict, roads_by_id: dict,
                           roads_by_key: dict) -> list[dict]:
    """提取尚未进入 606 校道、位于包围盒外扩 80m 内且衔接校道的周边非高速连通路。"""
    xmin, ymin, xmax, ymax = base["meta"]["bbox"]
    pad = CONTEXT_ROAD_BBOX_PAD_M
    road_endpoints = []
    for road in roads_by_key.values():
        xy = road["xy"]
        if xy:
            road_endpoints.append((xy[0][0], xy[0][1]))
            road_endpoints.append((xy[-1][0], xy[-1][1]))
    result = []
    for line in base.get("context_roads", []):
        osm_id = line["id"]
        if osm_id in roads_by_id:
            continue
        highway = ((line.get("tags") or {}).get("highway") or "").strip()
        if highway in EXCLUDED_CONTEXT_HIGHWAYS:
            continue
        xy = line.get("xy") or []
        if len(xy) < 2:
            continue
        if not any(xmin - pad <= x <= xmax + pad and ymin - pad <= y <= ymax + pad
                   for x, y in xy):
            continue
        if not (_near_any_point(xy[0], road_endpoints, CONTEXT_ROAD_CONNECT_M)
                or _near_any_point(xy[-1], road_endpoints, CONTEXT_ROAD_CONNECT_M)):
            continue
        result.append({
            "osm_id": osm_id,
            "part": line["part"],
            "name": line.get("name", "") or "",
            "highway": highway,
            "xy": xy,
        })
    return result


def line_in_buffer(line, bbox, pad: float) -> bool:
    """线段与外扩矩形相交，包括两个端点都在外面的穿越。"""
    for a, b in zip(line, line[1:]):
        lo, hi = 0.0, 1.0
        for axis in (0, 1):
            low, high = bbox[axis] - pad, bbox[axis + 2] + pad
            start, delta = a[axis], b[axis] - a[axis]
            if delta == 0:
                if not low <= start <= high:
                    break
            else:
                u, v = (low - start) / delta, (high - start) / delta
                lo, hi = max(lo, min(u, v)), min(hi, max(u, v))
                if lo > hi:
                    break
        else:
            return True
    return False


def _nearby_context_roads(base, by_key):
    """另供底图、吸附和候选使用，不增加登记道路分母。"""
    for line in base["context_roads"]:
        key = f"context_roads:{line['id']}:{line['part']}"
        if key in by_key or not line_in_buffer(line["xy"], base["meta"]["bbox"], NEARBY_ROAD_PAD_M):
            continue
        yield {
            "segment_key": key, "osm_id": line["id"], "part": line["part"],
            "name": line.get("name") or "", "highway": line.get("tags", {}).get("highway", ""),
            "xy": line["xy"], **_road_level(line),
        }


def load_campus_catalog(repo_root=REPO_ROOT) -> dict:
    """读取全精度目录。roads_by_id 只含主段，roads_by_key 可查全部折线。"""
    geo = Path(repo_root) / "src/campus/terrain74/inputs/geo"
    progress = Path(repo_root) / "docs/progress/districts"
    base = load_json_strict(geo / "base.json")
    extension = load_json_strict(geo / "extension.json")
    by_key, primary = _load_roads(base, progress)
    buildings, polygons, groups = _load_buildings(base, progress)
    unmapped = [bid for ids in groups.values() for bid in ids]
    registered = sum(poly["registered"] for poly in polygons)
    primary_tier_roads = [
        r for r in primary.values()
        if r["primary_in_csv"] and r["road_tier"] == "primary"
    ]
    counts = {
        "roads_logical": len(primary), "roads_segments": len(by_key),
        "roads_extensions": len(by_key) - len(primary),
        "primary_roads": len(primary_tier_roads),
        "primary_road_m": round(sum(r["length_m"] for r in primary_tier_roads), 1),
        "buildings_registered": len(buildings), "buildings_mapped": len(buildings) - len(unmapped),
        "buildings_polygons": registered, "buildings_unmapped": len(unmapped),
        "buildings_shared": sum(len(poly["building_ids"]) > 1 for poly in polygons),
        "buildings_background": len(polygons) - registered,
    }
    districts = []
    for key, name in DISTRICTS:
        roads = [r for r in primary.values() if r["district_id"] == key]
        dist_primary_roads = [
            r for r in roads if r["primary_in_csv"] and r["road_tier"] == "primary"
        ]
        blocks = [b for b in buildings.values() if b["district_id"] == key]
        districts.append({
            "id": key, "name": name, "total_roads": len(roads),
            "total_road_m": round(sum(r["length_m"] for r in roads), 1),
            "primary_roads": len(dist_primary_roads),
            "primary_road_m": round(sum(r["length_m"] for r in dist_primary_roads), 1),
            "total_buildings": len(blocks), "unmapped_buildings": len(groups[key]),
            "independent_buildings": sum(b["exterior_status"] == "独立外模" for b in blocks),
        })
    backdrop = {}
    for layer in ("boundary", "water", "sport", "plazas", "extension"):
        shapes = extension if layer == "extension" else base[layer]
        backdrop[layer] = [
            {k: shape[k] for k in ("name", "kind", "xy", "holes") if k in shape}
            for shape in shapes
        ]
    backdrop["context_roads"] = _extract_context_roads(base, primary, by_key)
    return {
        "meta": base["meta"], "counts": counts, "districts": districts,
        "roads": list(by_key.values()), "roads_by_key": by_key, "roads_by_id": primary,
        "context_roads_nearby": list(_nearby_context_roads(base, by_key)),
        "buildings_index": buildings, "buildings_geo": polygons,
        "unmapped_buildings": unmapped, "unmapped_by_district": groups, "backdrop": backdrop,
    }


def _near_line(point, line, radius):
    """测试到线段（含两个端点）的距离，避免漏掉经过查询圆的长路。"""
    x, y = point
    for (ax, ay), (bx, by) in zip(line, line[1:]):
        dx, dy = bx - ax, by - ay
        length_sq = dx * dx + dy * dy
        t = ((x - ax) * dx + (y - ay) * dy) / length_sq if length_sq else 0
        t = max(0, min(1, t))
        if math.hypot(x - ax - t * dx, y - ay - t * dy) <= radius:
            return True
    return False


def _project_point_on_segment(point, a, b) -> tuple[float, float, float, float]:
    """返回点到线段 AB 的投影参数 t∈[0,1]、投影点 (qx, qy) 与距离 dist。"""
    px, py = point
    ax, ay = a
    bx, by = b
    dx, dy = bx - ax, by - ay
    length_sq = dx * dx + dy * dy
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / length_sq)) if length_sq else 0.0
    qx, qy = ax + t * dx, ay + t * dy
    return t, qx, qy, math.hypot(px - qx, py - qy)


def _polyline_length(xy) -> float:
    return sum(math.hypot(bx - ax, by - ay) for (ax, ay), (bx, by) in zip(xy, xy[1:]))


def _polyline_point_at(xy, target_dist: float) -> list[float]:
    if not xy:
        return [0.0, 0.0]
    if len(xy) == 1 or target_dist <= 0.0:
        return [round(float(xy[0][0]), 1), round(float(xy[0][1]), 1)]
    acc = 0.0
    for (ax, ay), (bx, by) in zip(xy, xy[1:]):
        seg = math.hypot(bx - ax, by - ay)
        if seg > 0.0 and acc + seg >= target_dist:
            u = (target_dist - acc) / seg
            return [round(ax + u * (bx - ax), 1), round(ay + u * (by - ay), 1)]
        acc += seg
    return [round(float(xy[-1][0]), 1), round(float(xy[-1][1]), 1)]


def _sample_polyline_xy(xy, step_m: float = CANDIDATE_SAMPLE_STEP_M) -> list[list[float]]:
    """按约 step_m 间距稀疏采样折线，保留首尾，坐标四舍五入至 1 位小数。"""
    if not xy:
        return []
    total = _polyline_length(xy)
    start = [round(float(xy[0][0]), 1), round(float(xy[0][1]), 1)]
    if len(xy) == 1 or total <= 0.0:
        return [start]
    end = [round(float(xy[-1][0]), 1), round(float(xy[-1][1]), 1)]
    count = max(1, int(round(total / step_m)))
    samples = [start]
    for i in range(1, count):
        samples.append(_polyline_point_at(xy, total * i / count))
    samples.append(end)
    return samples


def _road_geometry_summary(xy) -> dict:
    total = _polyline_length(xy)
    start = [round(float(xy[0][0]), 1), round(float(xy[0][1]), 1)] if xy else [0.0, 0.0]
    end = [round(float(xy[-1][0]), 1), round(float(xy[-1][1]), 1)] if xy else [0.0, 0.0]
    return {
        "length_m": round(total, 1),
        "start_xy": start,
        "end_xy": end,
        "mid_xy": _polyline_point_at(xy, total * 0.5),
        "sample_xy": _sample_polyline_xy(xy, CANDIDATE_SAMPLE_STEP_M),
    }


def build_road_graph(
    catalog: dict,
    *,
    merge_m: float = GRAPH_MERGE_M,
    connect_m: float = GRAPH_CONNECT_M,
) -> dict:
    """从校内及周边路网构建纯标准库拓扑图（含同层并点、T 字口分割与跨路口虚拟衔接边）。"""
    roads_by_key: dict[str, dict] = {}
    for road in list(catalog.get("roads") or []) + list(catalog.get("context_roads_nearby") or []):
        key = road.get("segment_key")
        if key and key not in roads_by_key:
            roads_by_key[key] = road

    ordered_roads: list[tuple[dict, list[tuple[float, float]]]] = []
    for key in sorted(roads_by_key):
        road = roads_by_key[key]
        cleaned: list[tuple[float, float]] = []
        for point in road.get("xy") or []:
            pt = (float(point[0]), float(point[1]))
            if not cleaned or math.hypot(pt[0] - cleaned[-1][0], pt[1] - cleaned[-1][1]) > 1e-6:
                cleaned.append(pt)
        if len(cleaned) >= 2:
            ordered_roads.append((road, cleaned))

    # 1. 同层顶点聚类（端点优先入簇，避免长曲线链式坍缩）
    raw_nodes: list[dict] = []
    node_grid: dict[tuple[int, int, int], list[int]] = defaultdict(list)

    def get_or_create_node(x: float, y: float, layer: int, is_endpoint: bool) -> int:
        gx = int(math.floor(x / merge_m)) if merge_m > 0 else 0
        gy = int(math.floor(y / merge_m)) if merge_m > 0 else 0
        best_id = None
        best_dist = merge_m + 1.0
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for nid in node_grid.get((layer, gx + dx, gy + dy), ()):
                    nx, ny = raw_nodes[nid]["xy"]
                    d = math.hypot(x - nx, y - ny)
                    if d <= merge_m and d < best_dist:
                        best_dist = d
                        best_id = nid
        if best_id is not None:
            if is_endpoint:
                raw_nodes[best_id]["is_endpoint"] = True
            return best_id
        nid = len(raw_nodes)
        raw_nodes.append({
            "xy": (x, y),
            "layer": layer,
            "is_endpoint": is_endpoint,
            "roads": set(),
        })
        node_grid[(layer, gx, gy)].append(nid)
        return nid

    for road, pts in ordered_roads:
        layer = int(road.get("layer", 0))
        get_or_create_node(pts[0][0], pts[0][1], layer, True)
        get_or_create_node(pts[-1][0], pts[-1][1], layer, True)

    road_seqs: list[tuple[dict, list[int]]] = []
    for road, pts in ordered_roads:
        sk = road["segment_key"]
        layer = int(road.get("layer", 0))
        seq: list[int] = []
        last_idx = len(pts) - 1
        for i, (x, y) in enumerate(pts):
            nid = get_or_create_node(x, y, layer, i == 0 or i == last_idx)
            raw_nodes[nid]["roads"].add(sk)
            if not seq or seq[-1] != nid:
                seq.append(nid)
        if len(seq) >= 2:
            road_seqs.append((road, seq))

    # 2. 为 T 字口投影分割与跨路口虚拟衔接边建立分段空间格网
    seg_cell = max(connect_m, 20.0)
    seg_grid: dict[tuple[int, int, int], list[tuple[int, int]]] = defaultdict(list)
    road_node_sets: dict[str, set[int]] = {}
    for r_idx, (road, seq) in enumerate(road_seqs):
        sk = road["segment_key"]
        layer = int(road.get("layer", 0))
        road_node_sets[sk] = set(seq)
        for s_idx in range(len(seq) - 1):
            ax, ay = raw_nodes[seq[s_idx]]["xy"]
            bx, by = raw_nodes[seq[s_idx + 1]]["xy"]
            x0 = int(math.floor(min(ax, bx) / seg_cell))
            x1 = int(math.floor(max(ax, bx) / seg_cell))
            y0 = int(math.floor(min(ay, by) / seg_cell))
            y1 = int(math.floor(max(ay, by) / seg_cell))
            for gx in range(x0, x1 + 1):
                for gy in range(y0, y1 + 1):
                    seg_grid[(layer, gx, gy)].append((r_idx, s_idx))

    splits: dict[tuple[int, int], list[tuple[float, float, float, int]]] = defaultdict(list)
    connector_pairs: set[tuple[int, int]] = set()
    for r_idx, (road, seq) in enumerate(road_seqs):
        layer = int(road.get("layer", 0))
        hw = road.get("highway") or ""
        is_excl = hw in EXCLUDED_CONTEXT_HIGHWAYS
        for u in (seq[0], seq[-1]):
            px, py = raw_nodes[u]["xy"]
            gx = int(math.floor(px / seg_cell))
            gy = int(math.floor(py / seg_cell))
            seen_segs: set[tuple[int, int]] = set()
            best_by_road: dict[int, tuple[float, int, float, float, float, int, int]] = {}
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for tr_idx, ts_idx in seg_grid.get((layer, gx + dx, gy + dy), ()):
                        if tr_idx == r_idx or (tr_idx, ts_idx) in seen_segs:
                            continue
                        seen_segs.add((tr_idx, ts_idx))
                        troad, tseq = road_seqs[tr_idx]
                        if u in road_node_sets[troad["segment_key"]]:
                            continue
                        thw = troad.get("highway") or ""
                        if (thw in EXCLUDED_CONTEXT_HIGHWAYS) != is_excl:
                            continue
                        su, sv = tseq[ts_idx], tseq[ts_idx + 1]
                        t, qx, qy, dist = _project_point_on_segment(
                            (px, py), raw_nodes[su]["xy"], raw_nodes[sv]["xy"]
                        )
                        if dist <= connect_m:
                            prev = best_by_road.get(tr_idx)
                            if prev is None or dist < prev[0]:
                                best_by_road[tr_idx] = (dist, ts_idx, t, qx, qy, su, sv)
            for tr_idx, (dist, ts_idx, t, qx, qy, su, sv) in best_by_road.items():
                su_xy = raw_nodes[su]["xy"]
                sv_xy = raw_nodes[sv]["xy"]
                if math.hypot(qx - su_xy[0], qy - su_xy[1]) <= merge_m:
                    if u != su:
                        connector_pairs.add((min(u, su), max(u, su)))
                elif math.hypot(qx - sv_xy[0], qy - sv_xy[1]) <= merge_m:
                    if u != sv:
                        connector_pairs.add((min(u, sv), max(u, sv)))
                else:
                    splits[(tr_idx, ts_idx)].append((t, qx, qy, u))

    # 3. 应用 T 字口分割并生成真实道路边
    raw_edges: list[dict] = []
    real_edge_pairs: set[tuple[int, int]] = set()
    final_road_nodes: dict[str, list[int]] = {}
    real_degree: dict[int, int] = defaultdict(int)
    connector_touch: set[int] = set()

    def add_real_edge(u: int, v: int, road: dict) -> None:
        if u == v:
            return
        ux, uy = raw_nodes[u]["xy"]
        vx, vy = raw_nodes[v]["xy"]
        length = math.hypot(vx - ux, vy - uy)
        if length <= 1e-6:
            return
        sk = road["segment_key"]
        raw_nodes[u]["roads"].add(sk)
        raw_nodes[v]["roads"].add(sk)
        raw_edges.append({
            "u": u,
            "v": v,
            "length_m": length,
            "weight": length,
            "segment_key": sk,
            "osm_id": road.get("osm_id"),
            "road_name": road.get("name") or "",
            "highway": road.get("highway") or "",
            "layer": int(road.get("layer", 0)),
            "is_connector": False,
            "is_portal": False,
        })
        real_edge_pairs.add((min(u, v), max(u, v)))
        real_degree[u] += 1
        real_degree[v] += 1

    for r_idx, (road, seq) in enumerate(road_seqs):
        sk = road["segment_key"]
        layer = int(road.get("layer", 0))
        expanded: list[int] = [seq[0]]
        for s_idx in range(len(seq) - 1):
            su, sv = seq[s_idx], seq[s_idx + 1]
            req_list = splits.get((r_idx, s_idx))
            if not req_list:
                add_real_edge(su, sv, road)
                if expanded[-1] != sv:
                    expanded.append(sv)
                continue
            req_list.sort(key=lambda item: (item[0], item[3]))
            prev_n = su
            for _, qx, qy, src_u in req_list:
                prev_xy = raw_nodes[prev_n]["xy"]
                sv_xy = raw_nodes[sv]["xy"]
                if math.hypot(qx - prev_xy[0], qy - prev_xy[1]) <= merge_m:
                    target_n = prev_n
                elif math.hypot(qx - sv_xy[0], qy - sv_xy[1]) <= merge_m:
                    target_n = sv
                else:
                    target_n = get_or_create_node(qx, qy, layer, False)
                    raw_nodes[target_n]["roads"].add(sk)
                    if target_n != prev_n and target_n != sv:
                        add_real_edge(prev_n, target_n, road)
                        if expanded[-1] != target_n:
                            expanded.append(target_n)
                        prev_n = target_n
                if src_u != target_n:
                    connector_pairs.add((min(src_u, target_n), max(src_u, target_n)))
            add_real_edge(prev_n, sv, road)
            if expanded[-1] != sv:
                expanded.append(sv)
        final_road_nodes[sk] = expanded

    # 4. 添加跨层桥头/隧洞口精确衔接边（仅限至少一端为道路端点且距离 <= 0.5 m）
    portal_grid: dict[tuple[int, int], list[int]] = defaultdict(list)
    for nid, item in enumerate(raw_nodes):
        gx = int(math.floor(item["xy"][0] / 1.0))
        gy = int(math.floor(item["xy"][1] / 1.0))
        portal_grid[(gx, gy)].append(nid)
    portal_pairs: set[tuple[int, int]] = set()
    for nid, item in enumerate(raw_nodes):
        if not item["is_endpoint"]:
            continue
        px, py = item["xy"]
        layer = item["layer"]
        gx, gy = int(math.floor(px / 1.0)), int(math.floor(py / 1.0))
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for other in portal_grid.get((gx + dx, gy + dy), ()):
                    if other == nid or raw_nodes[other]["layer"] == layer:
                        continue
                    ox, oy = raw_nodes[other]["xy"]
                    d = math.hypot(px - ox, py - oy)
                    if d <= GRAPH_PORTAL_M:
                        pair = (min(nid, other), max(nid, other))
                        if pair not in portal_pairs:
                            portal_pairs.add(pair)
                            raw_edges.append({
                                "u": pair[0],
                                "v": pair[1],
                                "length_m": d,
                                "weight": max(d, 0.05),
                                "segment_key": None,
                                "osm_id": None,
                                "road_name": "",
                                "highway": "",
                                "layer": min(layer, raw_nodes[other]["layer"]),
                                "is_connector": False,
                                "is_portal": True,
                            })

    # 5. 添加虚拟路口衔接边（is_connector=True，权重 dist * 1.4 + 2.0）
    for u, v in sorted(connector_pairs):
        if u == v or (u, v) in real_edge_pairs or (u, v) in portal_pairs:
            continue
        ux, uy = raw_nodes[u]["xy"]
        vx, vy = raw_nodes[v]["xy"]
        dist = math.hypot(vx - ux, vy - uy)
        if dist > connect_m + merge_m:
            continue
        raw_edges.append({
            "u": u,
            "v": v,
            "length_m": dist,
            "weight": dist * 1.4 + 2.0,
            "segment_key": None,
            "osm_id": None,
            "road_name": "",
            "highway": "",
            "layer": raw_nodes[u]["layer"],
            "is_connector": True,
            "is_portal": False,
        })
        connector_touch.add(u)
        connector_touch.add(v)

    # 6. 分配稳定规范节点编号（真实路口/端点 N001..，折线中间点 V0001..）
    total_degree: dict[int, int] = defaultdict(int)
    for edge in raw_edges:
        if not edge["is_portal"]:
            total_degree[edge["u"]] += 1
            total_degree[edge["v"]] += 1

    intersection_indices: list[int] = []
    vertex_indices: list[int] = []
    for nid, item in enumerate(raw_nodes):
        if not item["roads"]:
            continue
        is_inter = (
            item["is_endpoint"]
            or len(item["roads"]) >= 2
            or real_degree[nid] >= 3
            or nid in connector_touch
        )
        if is_inter:
            intersection_indices.append(nid)
        else:
            vertex_indices.append(nid)

    def _node_sort_key(nid: int):
        item = raw_nodes[nid]
        first_road = min(item["roads"]) if item["roads"] else ""
        return (round(item["xy"][0], 1), round(item["xy"][1], 1), item["layer"], first_road)

    intersection_indices.sort(key=_node_sort_key)
    vertex_indices.sort(key=_node_sort_key)

    id_map: dict[int, str] = {}
    for idx, nid in enumerate(intersection_indices, 1):
        id_map[nid] = f"N{idx:03d}"
    for idx, nid in enumerate(vertex_indices, 1):
        id_map[nid] = f"V{idx:04d}"

    nodes: dict[str, dict] = {}
    intersections: list[dict] = []
    intersections_by_id: dict[str, dict] = {}

    for nid, node_id in id_map.items():
        item = raw_nodes[nid]
        road_keys = sorted(item["roads"])
        road_entries = [
            {
                "segment_key": sk,
                "road_name": (roads_by_key[sk].get("name") or "") if sk in roads_by_key else "",
            }
            for sk in road_keys
        ]
        deg = total_degree[nid]
        x, y = item["xy"]
        node_rec = {
            "node_id": node_id,
            "xy": [x, y],
            "layer": item["layer"],
            "degree": deg,
            "is_endpoint": item["is_endpoint"],
            "roads": road_keys,
            "road_names": sorted({
                entry["road_name"] for entry in road_entries
                if entry["road_name"] and entry["road_name"] != "未命名"
            }),
        }
        nodes[node_id] = node_rec
        if node_id.startswith("N"):
            inter_rec = {
                "node_id": node_id,
                "xy": [round(x, 1), round(y, 1)],
                "layer": item["layer"],
                "degree": deg,
                "is_endpoint": item["is_endpoint"],
                "roads": road_entries,
            }
            intersections.append(inter_rec)
            intersections_by_id[node_id] = inter_rec

    adj: dict[str, list[dict]] = {node_id: [] for node_id in nodes}
    edges: list[dict] = []
    for edge in raw_edges:
        u_id = id_map.get(edge["u"])
        v_id = id_map.get(edge["v"])
        if u_id is None or v_id is None or u_id == v_id:
            continue
        u_xy = nodes[u_id]["xy"]
        v_xy = nodes[v_id]["xy"]
        rec = {
            "u": u_id,
            "v": v_id,
            "length_m": edge["length_m"],
            "weight": edge["weight"],
            "segment_key": edge["segment_key"],
            "osm_id": edge["osm_id"],
            "road_name": edge["road_name"],
            "highway": edge["highway"],
            "layer": edge["layer"],
            "is_connector": edge["is_connector"],
            "is_portal": edge["is_portal"],
            "xy": [list(u_xy), list(v_xy)],
        }
        edges.append(rec)
        adj[u_id].append({
            "to": v_id,
            "length_m": edge["length_m"],
            "weight": edge["weight"],
            "segment_key": edge["segment_key"],
            "osm_id": edge["osm_id"],
            "road_name": edge["road_name"],
            "highway": edge["highway"],
            "layer": edge["layer"],
            "is_connector": edge["is_connector"],
            "is_portal": edge["is_portal"],
            "xy": [list(u_xy), list(v_xy)],
        })
        adj[v_id].append({
            "to": u_id,
            "length_m": edge["length_m"],
            "weight": edge["weight"],
            "segment_key": edge["segment_key"],
            "osm_id": edge["osm_id"],
            "road_name": edge["road_name"],
            "highway": edge["highway"],
            "layer": edge["layer"],
            "is_connector": edge["is_connector"],
            "is_portal": edge["is_portal"],
            "xy": [list(v_xy), list(u_xy)],
        })

    road_nodes = {
        sk: [id_map[nid] for nid in seq if nid in id_map]
        for sk, seq in final_road_nodes.items()
    }
    return {
        "nodes": nodes,
        "adj": adj,
        "edges": edges,
        "roads_by_key": roads_by_key,
        "road_nodes": road_nodes,
        "intersections": intersections,
        "intersections_by_id": intersections_by_id,
    }


def find_nearby_candidates(
    catalog,
    xy=None,
    radius_m=350.0,
    districts=None,
    include_geometry: bool = False,
) -> dict:
    """取主责/协同片区与半径候选的并集。未定位楼可按片区命中，结果不含原始经纬度。"""
    selected = {districts} if isinstance(districts, str) else set(districts or ())
    if not selected <= VALID_DISTRICTS:
        raise ValueError(f"未知片区 {sorted(selected - VALID_DISTRICTS)}")
    if not math.isfinite(radius_m) or radius_m < 0:
        raise ValueError("搜索半径必须为非负有限数")
    all_items = not selected and xy is None
    roads, buildings = [], []
    selected_road_keys: set[str] = set()
    for road in catalog["roads"]:
        if (all_items or road["district_id"] in selected or selected.intersection(road["co_districts"])
                or (xy is not None and _near_line(xy, road["xy"], radius_m))):
            item = {
                "osm_id": road["osm_id"], "part": road["part"], "segment_key": road["segment_key"],
                "road_name": road["name"], "district_id": road["district_id"],
            }
            if include_geometry:
                item.update(_road_geometry_summary(road["xy"]))
            roads.append(item)
            selected_road_keys.add(road["segment_key"])
    poly_centers = {}
    if include_geometry:
        for poly in catalog.get("buildings_geo", []):
            center = poly.get("center")
            if center and len(center) == 2:
                poly_centers[poly["poly_id"]] = [round(float(center[0]), 1), round(float(center[1]), 1)]
    nearby = set()
    if xy is not None:
        for poly in catalog["buildings_geo"]:
            if poly["registered"] and (math.dist(xy, poly["center"]) <= radius_m
                                       or _near_line(xy, poly["xy"], radius_m)):
                nearby.update(poly["building_ids"])
    for bid, building in catalog["buildings_index"].items():
        if all_items or building["district_id"] in selected or bid in nearby:
            item = {
                "building_id": bid, "name": building["name"], "district_id": building["district_id"],
            }
            if include_geometry:
                pid = building.get("poly_id")
                if pid is not None and pid in poly_centers:
                    item["center_xy"] = poly_centers[pid]
            buildings.append(item)
    # 片区候选按各自的包围盒外扩，单点定位独立加取附近 500 m 道路。
    boxes = []
    for district in sorted(selected):
        points = [p for road in catalog["roads"] if road["district_id"] == district
                  for p in road["xy"]]
        if points:
            xs, ys = zip(*points)
            boxes.append((min(xs), min(ys), max(xs), max(ys)))
    context = []
    for road in catalog.get("context_roads_nearby", []):
        if (all_items or (xy is not None and _near_line(xy, road["xy"], NEARBY_ROAD_PAD_M))
                or any(line_in_buffer(road["xy"], box, NEARBY_ROAD_PAD_M) for box in boxes)):
            item = {k: v for k, v in road.items() if k != "xy"}
            if include_geometry:
                item.update(_road_geometry_summary(road["xy"]))
            context.append(item)
            selected_road_keys.add(road["segment_key"])
    result = {"roads": roads, "buildings": buildings, "context_roads": context}
    if include_geometry:
        graph = build_road_graph(catalog)
        intersections = [
            inter for inter in graph["intersections"]
            if any(r["segment_key"] in selected_road_keys for r in inter["roads"])
            and (inter["degree"] >= 2 or inter["is_endpoint"])
        ]
        result["intersections"] = intersections
    return result
