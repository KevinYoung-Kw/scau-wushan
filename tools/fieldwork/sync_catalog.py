# SPDX-License-Identifier: MIT
"""同步本机校园实拍素材库的人类可读总台账与逐片 Markdown 侧记卡。"""

from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from datetime import datetime
import os
from pathlib import Path, PurePosixPath
import re
import stat
import sys
import time
from urllib.parse import quote

sys.path.insert(0, str(Path(__file__).resolve().parent))

import build
import common
import validate


VIDEO_EXTS = frozenset({".mp4", ".mov", ".mkv", ".avi", ".m4v"})
PHOTO_EXTS = frozenset({".jpg", ".jpeg", ".png", ".webp", ".heic"})
ROADS_ARCHIVE_DIR = "按道路整理（AI维护）"
SKIP_DIR_NAMES = frozenset({
    "__pycache__", "@eaDir", "$RECYCLE.BIN",
    ROADS_ARCHIVE_DIR, "网页预览素材包（AI维护）", "L2精抽档案（AI维护）",
})
GENERATED_MARKER_RE = re.compile(
    r"由\s*`?tools/fieldwork/sync_catalog\.py`?\s*(?:于\s*[^\n]*?)?自动(?:同步)?生成"
)
DOSSIER_VIDEO_RE = re.compile(r"(vid-[0-9]{6}-[a-z0-9-]{2,40})")

CAPTURE_MODE_LABELS = {
    "walk": "步行手持",
    "bike": "骑行",
    "fixed_pan": "定点环拍",
    "mixed": "混合拍摄",
}
TIME_OF_DAY_LABELS = {
    "day": "白天",
    "night": "夜景",
    "mixed": "日夜混合",
}
QUALITY_LABELS = {
    "day_clear": "白天清晰",
    "backlight_shaky": "逆光/晃动",
    "night": "夜景",
    "mixed": "混合画质",
}
RATING_LABELS = {
    "excellent": "很好",
    "good": "好",
    "fair": "中",
    "poor": "差",
}
DIRECTION_LABELS = {
    "forward": "顺向",
    "reverse": "逆向",
    "stationary": "原地",
}
REVIEW_STATUS_LABELS = {
    "unverified": "待人工核验",
    "human_verified": "已人工核验",
}
TRACK_SOURCE_LABELS = {
    "ai_draft": "AI 初标草稿",
    "gpx": "GPX 轨迹导入",
    "human_edit": "人工拖点编辑",
    "migrated_v1": "v1 锚点无损迁移",
}
ANOMALY_KIND_LABELS = {
    "EXPLICIT_BREAK": "显式断轨",
    "SAME_TIME_JUMP": "同秒异位",
    "TELEPORT_JUMP": "位置跳变",
    "OVERSPEED": "速度超限",
    "OUT_OF_BOUNDS": "坐标越界",
}
SIDE_LABELS = {
    "left": "左",
    "right": "右",
    "front": "前",
    "back": "后",
    "inside": "内",
}
OBS_CATEGORY_LABELS = {
    "road_surface": "路面铺装",
    "building_mass": "建筑体量",
    "entrance": "出入口",
    "elevation": "高差坡道",
    "lighting": "照明路灯",
    "greenery": "行道树/绿化",
    "roadside_facility": "路侧设施",
    "signage": "标识标牌",
    "material": "材质细部",
    "railing_count": "栏杆计数",
    "tree_species": "树种",
}


def _normalize_relpath(raw: str) -> str:
    text = str(raw).strip().replace("\\", "/")
    while text.startswith("./"):
        text = text[2:]
    text = text.lstrip("/")
    pure = PurePosixPath(text)
    if not text or pure.is_absolute() or ".." in pure.parts:
        raise ValueError(f"非法相对路径：{raw!r}")
    return pure.as_posix()


def _md_cell(text: str | None) -> str:
    if text is None:
        return "—"
    cleaned = re.sub(r"\s+", " ", str(text).strip())
    return cleaned.replace("|", "\\|") if cleaned else "—"


def _md_link(rel_posix: str) -> str:
    return quote(rel_posix, safe="/-._~")


def _format_size(num_bytes: int | None) -> str:
    if num_bytes is None or num_bytes < 0:
        return "—"
    if num_bytes >= 1024 ** 3:
        return f"{num_bytes / (1024 ** 3):.2f} GB"
    if num_bytes >= 1024 ** 2:
        return f"{num_bytes / (1024 ** 2):.1f} MB"
    if num_bytes >= 1024:
        return f"{num_bytes / 1024:.1f} KB"
    return f"{num_bytes} B"


def _format_duration(seconds: float | None) -> str:
    if seconds is None or seconds < 0:
        return "—"
    total = int(round(seconds))
    hours, rem = divmod(total, 3600)
    minutes, secs = divmod(rem, 60)
    if hours:
        return f"{hours}:{minutes:02d}:{secs:02d}"
    return f"{minutes:02d}:{secs:02d}"


def _format_mmss(seconds: float) -> str:
    total = max(0, int(round(seconds)))
    minutes, secs = divmod(total, 60)
    return f"{minutes:02d}:{secs:02d}"


def _format_mtime(ts: float | None) -> str:
    if ts is None:
        return "—"
    return datetime.fromtimestamp(ts).strftime("%Y-%m-%d %H:%M")


def _load_routes(routes_dir: Path) -> dict[str, dict]:
    routes: dict[str, dict] = {}
    if not routes_dir.is_dir():
        return routes
    for path in sorted(routes_dir.glob("*.json")):
        data = common.load_json_strict(path)
        if not isinstance(data, dict):
            continue
        video_id = data.get("video_id")
        if isinstance(video_id, str) and video_id.strip():
            routes[video_id.strip()] = data
    return routes


def _load_source_map(path: Path | None, explicit: bool) -> dict[str, str]:
    if path is None:
        return {}
    if not path.is_file():
        if explicit:
            raise FileNotFoundError(f"找不到映射文件：{path}")
        return {}
    data = common.load_json_strict(path)
    if not isinstance(data, dict):
        raise ValueError(f"映射文件根节点必须是对象：{path}")
    raw_map = data.get("mappings") if isinstance(data.get("mappings"), dict) else data
    mappings: dict[str, str] = {}
    for key, value in raw_map.items():
        if key == "schema_version":
            continue
        rel = _normalize_relpath(key)
        if isinstance(value, str) and value.strip():
            vid = value.strip()
        elif isinstance(value, dict) and isinstance(value.get("video_id"), str):
            vid = value["video_id"].strip()
        else:
            raise ValueError(f"映射项无效：{key!r} -> {value!r}")
        mappings[rel] = vid
    return mappings


def _safe_local_file(local_dir: Path, relpath: str | None) -> bool:
    if not relpath or not isinstance(relpath, str):
        return False
    try:
        candidate = (local_dir / _normalize_relpath(relpath)).resolve()
        candidate.relative_to(local_dir.resolve())
    except ValueError:
        return False
    return candidate.is_file()


def _load_local_assets(local_dir: Path | None) -> dict:
    assets = {
        "manifest_videos": {},
        "l2_records": [],
        "l2_by_video": defaultdict(list),
    }
    if local_dir is None or not local_dir.is_dir():
        return assets

    manifest_path = local_dir / "manifest.local.json"
    if manifest_path.is_file():
        manifest = common.load_json_strict(manifest_path)
        videos = manifest.get("videos") if isinstance(manifest, dict) else None
        if isinstance(videos, dict):
            for vid, entry in videos.items():
                if not isinstance(entry, dict):
                    continue
                thumbs = entry.get("thumb_files")
                sheets = entry.get("contact_sheets")
                media_rel = entry.get("media_relpath")
                assets["manifest_videos"][vid] = {
                    "thumb_count": len(thumbs) if isinstance(thumbs, list) else 0,
                    "contact_sheet_count": len(sheets) if isinstance(sheets, list) else 0,
                    "media_relpath": media_rel if isinstance(media_rel, str) else None,
                    "has_proxy_video": _safe_local_file(local_dir, media_rel),
                    "duration_sec": entry.get("duration_sec")
                    if isinstance(entry.get("duration_sec"), (int, float))
                    else None,
                }

    l2_by_site: dict[str, dict] = {}
    frames_root = local_dir / "l2_frames"
    if frames_root.is_dir():
        for site_dir in sorted(p for p in frames_root.iterdir() if p.is_dir() and not p.name.startswith(".")):
            site_id = site_dir.name
            rec = l2_by_site.setdefault(site_id, {
                "site_id": site_id,
                "video_id": None,
                "start_sec": None,
                "end_sec": None,
                "frame_count": 0,
                "frames_dir_rel": f"l2_frames/{site_id}/",
                "has_dossier": False,
                "dossier_rel": None,
            })
            frames_json = site_dir / "frames.json"
            if frames_json.is_file():
                payload = common.load_json_strict(frames_json)
                if isinstance(payload, dict):
                    if isinstance(payload.get("video_id"), str):
                        rec["video_id"] = payload["video_id"]
                    if isinstance(payload.get("start_sec"), (int, float)):
                        rec["start_sec"] = float(payload["start_sec"])
                    if isinstance(payload.get("end_sec"), (int, float)):
                        rec["end_sec"] = float(payload["end_sec"])
                    if isinstance(payload.get("frame_count"), int):
                        rec["frame_count"] = payload["frame_count"]
                    elif isinstance(payload.get("frames"), list):
                        rec["frame_count"] = len(payload["frames"])
            if rec["frame_count"] == 0:
                rec["frame_count"] = sum(
                    1 for f in site_dir.iterdir()
                    if f.is_file() and f.suffix.lower() in PHOTO_EXTS
                )

    dossiers_root = local_dir / "l2_dossiers"
    if dossiers_root.is_dir():
        for md_path in sorted(p for p in dossiers_root.iterdir() if p.is_file() and p.suffix.lower() == ".md"):
            site_id = md_path.stem
            rec = l2_by_site.setdefault(site_id, {
                "site_id": site_id,
                "video_id": None,
                "start_sec": None,
                "end_sec": None,
                "frame_count": 0,
                "frames_dir_rel": None,
                "has_dossier": False,
                "dossier_rel": None,
            })
            rec["has_dossier"] = True
            rec["dossier_rel"] = f"l2_dossiers/{md_path.name}"
            if not rec["video_id"]:
                text = md_path.read_text(encoding="utf-8", errors="replace")
                match = DOSSIER_VIDEO_RE.search(text)
                if match:
                    rec["video_id"] = match.group(1)

    records = [l2_by_site[site_id] for site_id in sorted(l2_by_site)]
    assets["l2_records"] = records
    for rec in records:
        if rec["video_id"]:
            assets["l2_by_video"][rec["video_id"]].append(rec)
    return assets


def _scan_media_root(media_root: Path) -> tuple[list[dict], dict[str, int]]:
    if not media_root.is_dir():
        raise FileNotFoundError(f"素材库目录不存在：{media_root}")
    videos: list[dict] = []
    photo_counts: dict[str, int] = defaultdict(int)
    for current, dirnames, filenames in os.walk(media_root, followlinks=False):
        dirnames[:] = sorted(
            d for d in dirnames
            if not d.startswith(".") and d not in SKIP_DIR_NAMES
        )
        cur_path = Path(current)
        rel_dir_path = cur_path.relative_to(media_root)
        rel_dir = "." if str(rel_dir_path) == "." else rel_dir_path.as_posix()
        for name in sorted(filenames):
            if name.startswith("."):
                continue
            file_path = cur_path / name
            if file_path.is_symlink() or not file_path.is_file():
                continue
            ext = file_path.suffix.lower()
            if ext in VIDEO_EXTS:
                stat = file_path.stat()
                rel_posix = file_path.relative_to(media_root).as_posix()
                videos.append({
                    "path": file_path,
                    "rel_posix": rel_posix,
                    "rel_dir": rel_dir,
                    "name": name,
                    "stem": file_path.stem,
                    "ext_lower": ext.lstrip("."),
                    "size_bytes": stat.st_size,
                    "mtime": stat.st_mtime,
                })
            elif ext in PHOTO_EXTS:
                photo_counts[rel_dir] += 1
    videos.sort(key=lambda item: (item["rel_dir"], item["name"].casefold(), item["name"]))
    return videos, dict(photo_counts)


def _assign_sidecar_paths(videos: list[dict], media_root: Path, catalog_name: str) -> None:
    by_dir_stem: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for item in videos:
        by_dir_stem[(item["rel_dir"], item["stem"].casefold())].append(item)

    catalog_cf = catalog_name.casefold()
    used_names: dict[str, set[str]] = defaultdict(set)
    for item in videos:
        group = by_dir_stem[(item["rel_dir"], item["stem"].casefold())]
        default_name = f"{item['stem']}.md"
        needs_ext = len(group) > 1 or (
            item["rel_dir"] == "." and default_name.casefold() == catalog_cf
        )
        if needs_ext:
            candidate = f"{item['stem']}.{item['ext_lower']}.md"
            if candidate.casefold() in used_names[item["rel_dir"]]:
                raw_ext = item["path"].suffix.lstrip(".")
                candidate = f"{item['stem']}.{raw_ext}.md"
        else:
            candidate = default_name
        used_names[item["rel_dir"]].add(candidate.casefold())
        sidecar_path = item["path"].parent / candidate
        sidecar_rel = sidecar_path.relative_to(media_root).as_posix()
        item["sidecar_path"] = sidecar_path
        item["sidecar_rel"] = sidecar_rel
        item["sidecar_name"] = candidate


def _summarize_ratings(route: dict | None) -> tuple[Counter, str]:
    counts: Counter = Counter()
    if not route:
        return counts, "—"
    for seg in route.get("segments") or []:
        if isinstance(seg, dict):
            counts[common.infer_segment_rating(seg)] += 1
    parts = [
        f"{RATING_LABELS[key]}{counts[key]}"
        for key in common.VALID_RATINGS
        if counts.get(key)
    ]
    return counts, " / ".join(parts) if parts else "—"


def _compile_route_metrics(routes: list[dict], catalog: dict) -> tuple[dict[str, dict], dict]:
    """调用 build.py 几何投影与 validate.py 物理体检，提取每条视频的轨迹与自动覆盖统计。"""
    if not routes:
        empty_bundle = build.build_routes_bundle([], catalog)
        return {}, empty_bundle["stats"]

    bundle = build.build_routes_bundle(routes, catalog)
    index = build._RoadIndex([*catalog["roads"], *catalog["context_roads_nearby"]])
    official_ids = set(catalog["roads_by_id"])
    by_vid: dict[str, dict] = {}

    for norm_route in bundle["routes"]:
        vid = norm_route["video_id"]
        track = norm_route.get("track") or []
        anomalies = norm_route.get("physics_anomalies") or []
        passes = norm_route.get("passes") or []
        matched = norm_route.get("matched_roads") or []
        ambiguous = norm_route.get("ambiguous_matches") or []

        roads_named: list[str] = []
        roads_seen: set[str] = set()
        road_osm_ids: set[int] = set()
        road_seg_keys: set[str] = set()
        context_seg_keys: set[str] = set()
        context_named: list[str] = []
        context_seen: set[str] = set()
        refs_by_key: dict[str, list[dict]] = defaultdict(list)

        for ref in matched:
            seg_key = ref["segment_key"]
            osm_id = ref["osm_id"]
            refs_by_key[seg_key].append(ref)
            rname = str(ref.get("name") or "").strip()
            if osm_id in official_ids:
                road_osm_ids.add(osm_id)
                road_seg_keys.add(seg_key)
                official_name = str(catalog["roads_by_id"][osm_id].get("name") or rname).strip()
                if official_name and official_name != "未命名" and official_name not in roads_seen:
                    roads_seen.add(official_name)
                    roads_named.append(official_name)
            else:
                context_seg_keys.add(seg_key)
                if rname and rname != "未命名" and rname not in context_seen:
                    context_seen.add(rname)
                    context_named.append(rname)

        campus_covered_m = round(sum(
            build._union_length(refs, index.lengths[key])
            for key, refs in refs_by_key.items()
            if key in road_seg_keys and key in index.lengths
        ), 1)
        context_covered_m = round(sum(
            build._union_length(refs, index.lengths[key])
            for key, refs in refs_by_key.items()
            if key in context_seg_keys and key in index.lengths
        ), 1)

        buildings: list[tuple[str, str]] = []
        buildings_seen: set[str] = set()
        for seg in norm_route.get("segments") or []:
            if not isinstance(seg, dict):
                continue
            for bld in seg.get("visible_buildings") or []:
                if not isinstance(bld, dict):
                    continue
                bid = str(bld.get("building_id") or "").strip()
                bname = str(bld.get("name") or bid).strip()
                bkey = bid or bname
                if bkey and bkey not in buildings_seen:
                    buildings_seen.add(bkey)
                    buildings.append((bid, bname))

        kind_counts = Counter(a["kind"] for a in anomalies)
        by_vid[vid] = {
            "normalized": norm_route,
            "track": track,
            "track_points": len(track),
            "locked_points": sum(1 for p in track if p.get("locked")),
            "passes": passes,
            "pass_count": len(passes),
            "track_length_m": round(sum(p["length_m"] for p in passes), 1),
            "physics_anomalies": anomalies,
            "anomaly_count": len(anomalies),
            "anomaly_kinds": kind_counts,
            "ambiguous_count": len(ambiguous),
            "matched_roads": matched,
            "roads_named": roads_named,
            "road_osm_ids": road_osm_ids,
            "road_seg_keys": road_seg_keys,
            "campus_covered_m": campus_covered_m,
            "context_seg_keys": context_seg_keys,
            "context_named": context_named,
            "context_covered_m": context_covered_m,
            "buildings": buildings,
            "has_offroad": not matched and bool(track),
        }

    return by_vid, bundle["stats"]


def _empty_metrics() -> dict:
    return {
        "normalized": None,
        "track": [],
        "track_points": 0,
        "locked_points": 0,
        "passes": [],
        "pass_count": 0,
        "track_length_m": 0.0,
        "physics_anomalies": [],
        "anomaly_count": 0,
        "anomaly_kinds": Counter(),
        "ambiguous_count": 0,
        "matched_roads": [],
        "roads_named": [],
        "road_osm_ids": set(),
        "road_seg_keys": set(),
        "campus_covered_m": 0.0,
        "context_seg_keys": set(),
        "context_named": [],
        "context_covered_m": 0.0,
        "buildings": [],
        "has_offroad": False,
    }


def _format_anomaly_badge(metrics: dict, has_route: bool) -> str:
    if not has_route:
        return "—"
    total = metrics["anomaly_count"]
    if total == 0:
        return "🟢 0 处"
    kinds: Counter = metrics["anomaly_kinds"]
    parts = [
        f"{ANOMALY_KIND_LABELS.get(k, k)}{c}"
        for k, c in kinds.items()
    ]
    return f"🔴 {total} 处（{'/'.join(parts)}）"


def _short_coverage_summary(metrics: dict, has_route: bool) -> str:
    if not has_route:
        return "待入库建档"
    pieces: list[str] = []
    roads = metrics["roads_named"]
    osm_count = len(metrics["road_osm_ids"])
    if roads:
        shown = "、".join(roads[:4])
        if len(roads) > 4:
            shown += f" 等{len(roads)}路"
        pieces.append(f"校道 {osm_count} 条（{metrics['campus_covered_m']:.1f} m：{shown}）")
    elif osm_count:
        pieces.append(f"未命名校道 {osm_count} 条（{metrics['campus_covered_m']:.1f} m）")

    ctx_count = len(metrics["context_seg_keys"])
    if ctx_count:
        ctx_names = "、".join(metrics["context_named"][:2])
        ctx_suffix = f"：{ctx_names}" if ctx_names else ""
        pieces.append(f"校外接驳 {ctx_count} 段（{metrics['context_covered_m']:.1f} m{ctx_suffix}）")

    if not osm_count and not ctx_count and metrics["has_offroad"]:
        pieces.append("场内/室内轨迹")

    blds = [name for _, name in metrics["buildings"]]
    if blds:
        shown = "、".join(blds[:3])
        if len(blds) > 3:
            shown += f" 等{len(blds)}栋"
        pieces.append(f"建筑：{shown}")
    return "；".join(pieces) if pieces else "—"


def _classify_entry(exists: bool, route: dict | None) -> tuple[str, str]:
    if not exists:
        return "missing", "⚠️ 原片缺失"
    if route is None:
        return "unindexed", "🆕 待入库"
    if route.get("review_status") == "human_verified":
        return "verified", "✅ 已人工核验 (`human_verified`)"
    return "l1_unverified", "✅ 已标 L1（待人工核验 `unverified`）"


def _build_entries(
    scanned_videos: list[dict],
    source_map: dict[str, str],
    routes: dict[str, dict],
    local_assets: dict,
    catalog: dict,
) -> tuple[list[dict], dict]:
    entries: list[dict] = []
    matched_map_keys: set[str] = set()
    casefold_map: dict[str, list[str]] = defaultdict(list)
    for map_key in source_map:
        casefold_map[map_key.casefold()].append(map_key)

    existing_routes_by_id: dict[str, dict] = {}
    all_referenced_routes: dict[str, dict] = {}

    raw_items: list[tuple[bool, dict]] = []
    for vid_file in scanned_videos:
        rel = vid_file["rel_posix"]
        map_key = None
        if rel in source_map:
            map_key = rel
        elif len(casefold_map.get(rel.casefold(), ())) == 1:
            map_key = casefold_map[rel.casefold()][0]
        video_id = source_map[map_key] if map_key else None
        if map_key:
            matched_map_keys.add(map_key)
        route = routes.get(video_id) if video_id else None
        if video_id and route:
            existing_routes_by_id[video_id] = route
            all_referenced_routes[video_id] = route
        raw_items.append((True, {**vid_file, "video_id": video_id, "route": route}))

    for map_key in sorted(source_map):
        if map_key in matched_map_keys:
            continue
        pure = PurePosixPath(map_key)
        rel_dir = "." if str(pure.parent) == "." else pure.parent.as_posix()
        video_id = source_map[map_key]
        route = routes.get(video_id)
        if video_id and route:
            all_referenced_routes[video_id] = route
        raw_items.append((False, {
            "rel_posix": map_key,
            "rel_dir": rel_dir,
            "name": pure.name,
            "stem": pure.stem,
            "size_bytes": None,
            "mtime": None,
            "sidecar_path": None,
            "sidecar_rel": None,
            "sidecar_name": None,
            "video_id": video_id,
            "route": route,
        }))

    _, existing_bundle_stats = _compile_route_metrics(
        list(existing_routes_by_id.values()), catalog
    )
    metrics_by_vid, _ = _compile_route_metrics(
        list(all_referenced_routes.values()), catalog
    )

    for exists, info in raw_items:
        video_id = info["video_id"]
        route = info["route"]
        manifest_entry = local_assets["manifest_videos"].get(video_id) if video_id else None
        l2_list = list(local_assets["l2_by_video"].get(video_id, ())) if video_id else []
        status_code, status_label = _classify_entry(exists, route)
        rating_counts, rating_summary = _summarize_ratings(route)
        metrics = metrics_by_vid.get(video_id, _empty_metrics()) if (video_id and route) else _empty_metrics()
        duration = None
        if route and isinstance(route.get("duration_sec"), (int, float)):
            duration = float(route["duration_sec"])
        elif manifest_entry and manifest_entry.get("duration_sec") is not None:
            duration = float(manifest_entry["duration_sec"])

        entries.append({
            "exists": exists,
            "rel_posix": info["rel_posix"],
            "rel_dir": info["rel_dir"],
            "name": info["name"],
            "stem": info["stem"],
            "size_bytes": info["size_bytes"],
            "mtime": info["mtime"],
            "sidecar_path": info["sidecar_path"],
            "sidecar_rel": info["sidecar_rel"],
            "sidecar_name": info["sidecar_name"],
            "video_id": video_id,
            "route": route,
            "review_status": route.get("review_status") if route else None,
            "manifest": manifest_entry,
            "l2_records": l2_list,
            "status_code": status_code,
            "status_label": status_label,
            "duration_sec": duration,
            "rating_counts": rating_counts,
            "rating_summary": rating_summary,
            "metrics": metrics,
            "anomaly_count": metrics["anomaly_count"],
        })

    entries.sort(key=lambda item: (item["rel_dir"], item["name"].casefold(), item["name"]))
    return entries, existing_bundle_stats


def _format_mode_and_tod(route: dict | None) -> str:
    if not route:
        return "—"
    mode = CAPTURE_MODE_LABELS.get(route.get("capture_mode", ""), route.get("capture_mode", "—"))
    tod = TIME_OF_DAY_LABELS.get(common.infer_route_time_of_day(route), "—")
    return f"{mode} · {tod}"


def _format_districts(route: dict | None) -> str:
    if not route:
        return "—"
    names = [
        common.DISTRICT_ID_TO_NAME.get(d, d)
        for d in (route.get("districts") or [])
    ]
    return "、".join(names) if names else "—"


def _format_local_assets_summary(entry: dict) -> str:
    manifest = entry["manifest"]
    l2_records = entry["l2_records"]
    parts: list[str] = []
    if manifest:
        parts.append(f"缩略图 {manifest['thumb_count']} 张")
        parts.append(f"九宫格 {manifest['contact_sheet_count']} 张")
        if manifest["has_proxy_video"]:
            parts.append(f"代理视频已生成（`{manifest['media_relpath']}`）")
        elif manifest["media_relpath"]:
            parts.append("代理视频未就绪")
        else:
            parts.append("无代理视频")
    else:
        parts.append("未检测到 L1 本地辅助资产")

    if l2_records:
        l2_items = []
        for rec in l2_records:
            detail = f"{rec['frame_count']} 帧"
            if rec["has_dossier"]:
                detail += "，含建档笔记"
            l2_items.append(f"`{rec['site_id']}`（{detail}）")
        parts.append("关联 L2：" + "、".join(l2_items))
    else:
        parts.append("关联 L2：无")
    return "；".join(parts)


def _segment_display_label(seg: dict) -> str:
    label = str(seg.get("label") or "").strip()
    if label:
        return label
    road = seg.get("road")
    if isinstance(road, dict):
        rname = str(road.get("road_name") or "").strip()
        osm_id = road.get("osm_id")
        if not rname or rname == "未命名":
            rname = f"未命名道路 #{osm_id}" if osm_id is not None else "未命名道路"
        direction = DIRECTION_LABELS.get(road.get("direction", ""), str(road.get("direction") or ""))
        return f"{rname}（{direction}）" if direction else rname
    return "场内 / 语义观察分段"


def _render_sidecar(entry: dict, catalog_name: str, generated_date: str) -> str:
    rel_dir = entry["rel_dir"]
    depth = 0 if rel_dir == "." else len(PurePosixPath(rel_dir).parts)
    back_rel = ("../" * depth) + catalog_name
    back_link = _md_link(back_rel)

    route = entry["route"]
    metrics = entry["metrics"]
    video_id = entry["video_id"]
    dir_label = "素材库根目录" if rel_dir == "." else f"`{rel_dir}/`"

    lines = [
        f"[← 返回{catalog_name[:-3] if catalog_name.endswith('.md') else catalog_name}]({back_link})",
        "",
        f"# {entry['stem']}",
        "",
        f"> 本文档由 `tools/fieldwork/sync_catalog.py` 于 {generated_date} 自动同步生成（不改原片、不进 Git）。",
        "",
        "## 基本档案",
        "",
        "| 项目 | 内容 |",
        "| --- | --- |",
        f"| 原视频名 | `{_md_cell(entry['name'])}`（位于 {dir_label}） |",
        f"| 文件体积 | {_format_size(entry['size_bytes'])} |",
        f"| 最后修改时间 | {_format_mtime(entry['mtime'])} |",
        f"| 处理状态 | {entry['status_label']} |",
        f"| 路书 ID | {f'`{video_id}`' if video_id else '未分配'} |",
        f"| 路线标题 | {_md_cell(route.get('title')) if route else '—'} |",
        f"| 覆盖片区 | {_format_districts(route)} |",
        f"| 视频时长 | {_format_duration(entry['duration_sec'])} |",
    ]

    if route:
        mode = CAPTURE_MODE_LABELS.get(route.get("capture_mode", ""), str(route.get("capture_mode") or "—"))
        tod = TIME_OF_DAY_LABELS.get(common.infer_route_time_of_day(route), "—")
        qual = QUALITY_LABELS.get(route.get("overall_quality", ""), str(route.get("overall_quality") or "—"))
        qual_text = f"{tod} · {qual}"
        if entry["rating_summary"] != "—":
            qual_text += f"（分段评级：{entry['rating_summary']}）"
        raw_rev = str(route.get("review_status") or "unverified")
        rev_cn = REVIEW_STATUS_LABELS.get(raw_rev, raw_rev)
        review_text = f"{rev_cn}（`{raw_rev}`）"
        schema_ver = route.get("schema_version", 2)
        track_src = str(route.get("track_source") or ("migrated_v1" if schema_ver == 1 else "ai_draft"))
        src_label = TRACK_SOURCE_LABELS.get(track_src, track_src)
        edit_ver = route.get("edit_version", 1)
        track_meta = (
            f"Schema v{schema_ver}（{src_label}，`edit_version={edit_ver}`）· "
            f"轨迹锚点 {metrics['track_points']} 个（锁定 {metrics['locked_points']} 个，"
            f"有效行进 {metrics['pass_count']} 趟 / {metrics['track_length_m']:.1f} m）"
        )
        red_text = _format_anomaly_badge(metrics, True)
        cov_bits = [
            f"登记校道 {len(metrics['road_osm_ids'])} 条（{len(metrics['road_seg_keys'])} 段 / 净覆盖 {metrics['campus_covered_m']:.1f} m）"
        ]
        if metrics["context_seg_keys"]:
            cov_bits.append(
                f"校外接驳路 {len(metrics['context_seg_keys'])} 段（净覆盖 {metrics['context_covered_m']:.1f} m）"
            )
        cov_bits.append(f"可见登记建筑 {len(metrics['buildings'])} 栋")
        cov_detail = "、".join(cov_bits)
    else:
        mode = "—"
        qual_text = "—"
        review_text = "尚未入库"
        track_meta = "—"
        red_text = "—"
        cov_detail = "—"

    lines.extend([
        f"| 拍摄方式 | {_md_cell(mode)} |",
        f"| 日夜与综合画质 | {_md_cell(qual_text)} |",
        f"| 人工复核状态 (`review_status`) | {_md_cell(review_text)} |",
        f"| 轨迹点列概览 (`track`) | {_md_cell(track_meta)} |",
        f"| 物理异常红点数 | {_md_cell(red_text)} |",
        f"| 自动匹配覆盖 (`build.py`) | {_md_cell(cov_detail)} |",
        f"| 本机辅助资产 | {_md_cell(_format_local_assets_summary(entry))} |",
        "",
    ])

    if not route:
        lines.extend([
            "## 待入库提醒",
            "",
            "该视频尚未在公开 L1 路书目录与本机映射表中完成建档。可按以下流程入库：",
            "",
            "1. 运行 L1 预处理抽九宫格与候选清单：",
            "",
            "```sh",
            'python3 -I tools/fieldwork/extract_l1.py --input "<原视频路径>" --video-id vid-YYYYMM-片区-简名-01 --title "片区 · 路线标题" --districts <片区ID> --local-dir "<本地工作目录>"',
            "```",
            "",
            "2. 在 `<本地工作目录>/source_map.local.json` 中登记本视频的相对路径与 `video_id`，并在 `docs/progress/fieldwork/routes/` 完成脱敏 L1 路书。",
            "3. 重新运行 `tools/fieldwork/sync_catalog.py` 刷新总台账与本侧记卡。",
            "",
        ])
        return "\n".join(lines)

    matched_roads = metrics["matched_roads"]
    lines.extend([
        "## 自动匹配道路覆盖（`build.py` 轨迹投影）",
        "",
    ])
    if matched_roads:
        lines.extend([
            "| 趟次 | 时间窗 | 匹配道路与几何主键 | 行进方向 | 投影里程 | 画质评级 |",
            "| ---: | --- | --- | --- | ---: | --- |",
        ])
        for ref in matched_roads:
            tspan = f"{_format_mmss(float(ref['t_start']))}–{_format_mmss(float(ref['t_end']))}"
            rname = str(ref.get("name") or "").strip()
            if not rname or rname == "未命名":
                rname = f"未命名道路 #{ref['osm_id']}"
            scope_tag = "校外接驳" if str(ref["segment_key"]).startswith("context_roads:") and ref["osm_id"] not in metrics["road_osm_ids"] else "登记校道"
            road_col = f"{rname}（`{ref['segment_key']}` · {scope_tag}）"
            d_label = DIRECTION_LABELS.get(ref.get("direction", ""), str(ref.get("direction") or "—"))
            r_label = RATING_LABELS.get(ref.get("rating", ""), str(ref.get("rating") or "—"))
            lines.append(
                f"| {ref['pass_idx'] + 1} | {tspan} | {_md_cell(road_col)} | "
                f"{_md_cell(d_label)} | {float(ref['length_m']):.1f} m | {_md_cell(r_label)} |"
            )
    else:
        lines.append("- 当前轨迹属于场内、室内巡览或定点环拍，未产生长度达标的道路中心线正交投影。")

    anomalies = metrics["physics_anomalies"]
    if anomalies:
        lines.extend([
            "",
            "## 物理异常红点明细（待网页拖点核验）",
            "",
            "| 轨迹点索引 | 时间区间 | 异常类别 | 距离 / 速度 | 详细说明 |",
            "| ---: | --- | --- | --- | --- |",
        ])
        for issue in anomalies:
            kind_cn = ANOMALY_KIND_LABELS.get(issue["kind"], issue["kind"])
            t_col = f"{issue['t0']}–{issue['t1']} s"
            dist_val = f"{issue['dist_m']:.1f} m" if issue.get("dist_m") is not None else "—"
            spd_val = f"{issue['speed_mps']:.1f} m/s" if issue.get("speed_mps") is not None else "同秒"
            lines.append(
                f"| `track[{issue['index']}]` | {t_col} | {kind_cn}（`{issue['kind']}`） | "
                f"{dist_val} / {spd_val} | {_md_cell(issue.get('message'))} |"
            )

    segments = [seg for seg in (route.get("segments") or []) if isinstance(seg, dict)]
    route_tod = common.infer_route_time_of_day(route)

    lines.extend([
        "",
        "## 语义观察分段与时间轴",
        "",
        "| 段号 | 起止时间 | 分段语义标签 | 画质评级 | 可见主要建筑 | 永久构造简述 |",
        "| ---: | --- | --- | --- | --- | --- |",
    ])

    observed_by_cat: dict[str, list[str]] = defaultdict(list)
    unreadable_notes: list[str] = []
    poor_segments: list[str] = []
    estimated_buildings: list[str] = []
    seen_est_bld: set[str] = set()

    for idx, seg in enumerate(segments):
        seg_idx = seg.get("seg_idx", idx)
        t_start = float(seg.get("t_start", 0.0))
        t_end = float(seg.get("t_end", t_start))
        time_span = f"{_format_mmss(t_start)}–{_format_mmss(t_end)}"
        seg_label = _segment_display_label(seg)

        rating_key = common.infer_segment_rating(seg)
        rating_text = RATING_LABELS.get(rating_key, rating_key)
        seg_tod = common.infer_segment_time_of_day(seg)
        if route_tod == "mixed":
            rating_text = f"{rating_text}（{TIME_OF_DAY_LABELS.get(seg_tod, seg_tod)}）"
        if rating_key == "poor":
            poor_segments.append(f"第 {seg_idx} 段（{time_span}，{seg_label}）")

        bld_labels: list[str] = []
        for bld in seg.get("visible_buildings") or []:
            if not isinstance(bld, dict):
                continue
            bname = str(bld.get("name") or bld.get("building_id") or "").strip()
            if not bname:
                continue
            side = SIDE_LABELS.get(bld.get("side", ""), "")
            cert = bld.get("certainty")
            tags = [t for t in (side, "估" if cert == "estimated" else ("待辨" if cert == "unreadable" else "")) if t]
            bld_labels.append(f"{bname}（{'·'.join(tags)}）" if tags else bname)
            if cert == "estimated":
                bid = str(bld.get("building_id") or bname)
                if bid not in seen_est_bld:
                    seen_est_bld.add(bid)
                    estimated_buildings.append(f"{bname}（`{bid}`）")
        bld_text = "、".join(bld_labels) if bld_labels else "—"
        summary_text = str(seg.get("permanent_summary") or "—")

        lines.append(
            f"| {seg_idx} | {time_span} | {_md_cell(seg_label)} | "
            f"{_md_cell(rating_text)} | {_md_cell(bld_text)} | {_md_cell(summary_text)} |"
        )

        for obs in seg.get("observations") or []:
            if not isinstance(obs, dict):
                continue
            cat = str(obs.get("category") or "other")
            cat_label = OBS_CATEGORY_LABELS.get(cat, cat)
            detail = str(obs.get("detail") or "").strip()
            if not detail:
                continue
            certainty = obs.get("certainty")
            perm_tag = " `[临时]`" if obs.get("permanence") == "temp" else ""
            if certainty == "observed":
                t_val = obs.get("t_sec")
                t_prefix = f"[{_format_mmss(float(t_val))}] " if isinstance(t_val, (int, float)) else f"[第{seg_idx}段] "
                observed_by_cat[cat_label].append(f"{t_prefix}{detail}{perm_tag}")
            elif certainty == "unreadable":
                unreadable_notes.append(f"第 {seg_idx} 段（{time_span} · {cat_label}）：{detail}")

    lines.extend(["", "## 实拍重点与待核提醒", ""])
    lines.append("### 关键实拍观察（`observed`）")
    lines.append("")
    if observed_by_cat:
        for cat_label, items in observed_by_cat.items():
            lines.append(f"- **{cat_label}**")
            for item in items:
                lines.append(f"  - {item}")
    else:
        lines.append("- 暂无已确认的 `observed` 细项记录。")

    lines.extend(["", "### 待核与待补拍提醒", ""])
    has_alert = False
    if anomalies:
        has_alert = True
        lines.append(
            f"- **轨迹物理异常红点（共 {len(anomalies)} 处）**：请在实拍地图网页打开本视频对照联系表/原片拖点消除红点后再锁定 `human_verified`。"
        )
    if unreadable_notes:
        has_alert = True
        lines.append("- **无法辨认 / 建议补拍项（`unreadable`）**")
        for note in unreadable_notes:
            lines.append(f"  - {note}")
    if poor_segments:
        has_alert = True
        lines.append(f"- **画质较差路段（评级 `差`）**：{'；'.join(poor_segments)}")
    if route_tod == "night":
        has_alert = True
        lines.append("- **夜景受限提醒**：本片为夜景拍摄，标牌文字、立面材质与树种细节须以白天补拍为准。")
    if estimated_buildings:
        has_alert = True
        lines.append(f"- **待进一步核实楼栋（`estimated`）**：{'、'.join(estimated_buildings)}")
    if not has_alert:
        lines.append("- 当前无明确待补拍项与轨迹红点；人工抽查核验后可将路书状态更新为 `human_verified`。")

    lines.append("")
    return "\n".join(lines)


def _render_catalog(
    entries: list[dict],
    bundle_stats: dict,
    photo_counts: dict[str, int],
    local_assets: dict,
    catalog_name: str,
    generated_date: str,
) -> str:
    existing_entries = [e for e in entries if e["exists"]]
    missing_entries = [e for e in entries if not e["exists"]]

    verified_count = sum(1 for e in existing_entries if e["status_code"] == "verified")
    l1_unverified_count = sum(1 for e in existing_entries if e["status_code"] == "l1_unverified")
    indexed_count = verified_count + l1_unverified_count
    unindexed_count = sum(1 for e in existing_entries if e["status_code"] == "unindexed")

    tod_counts: Counter = Counter()
    all_districts: set[str] = set()
    all_road_ids: set[int] = set()
    all_seg_keys: set[str] = set()
    all_ctx_keys: set[str] = set()
    all_buildings: set[str] = set()
    total_track_points = 0
    total_red_points = 0
    videos_with_red_points = 0
    total_duration = 0.0
    duration_known = 0
    total_bytes = sum(e["size_bytes"] or 0 for e in existing_entries)

    for entry in existing_entries:
        if entry["duration_sec"] is not None:
            total_duration += entry["duration_sec"]
            duration_known += 1
        route = entry["route"]
        if route:
            metrics = entry["metrics"]
            tod_counts[common.infer_route_time_of_day(route)] += 1
            all_districts.update(route.get("districts") or [])
            all_road_ids.update(metrics["road_osm_ids"])
            all_seg_keys.update(metrics["road_seg_keys"])
            all_ctx_keys.update(metrics["context_seg_keys"])
            all_buildings.update(bid for bid, _ in metrics["buildings"] if bid)
            total_track_points += metrics["track_points"]
            total_red_points += metrics["anomaly_count"]
            if metrics["anomaly_count"] > 0:
                videos_with_red_points += 1

    district_names = [
        common.DISTRICT_ID_TO_NAME[d]
        for d, _ in common.DISTRICTS
        if d in all_districts
    ]
    total_photos = sum(photo_counts.values())
    roads_total = bundle_stats.get("roads_total", 606)
    roads_covered_m = bundle_stats.get("roads_covered_m", 0.0)
    ctx_covered_m = bundle_stats.get("context_roads_covered_m", 0.0)
    clean_indexed = indexed_count - videos_with_red_points

    cov_summary_line = (
        f"登记校道 {len(all_road_ids)} / {roads_total} 条"
        f"（{len(all_seg_keys)} 个折线段，净覆盖 {roads_covered_m:.1f} m）"
    )
    if all_ctx_keys:
        cov_summary_line += f"；校外接驳路 {len(all_ctx_keys)} 段（净覆盖 {ctx_covered_m:.1f} m）"
    cov_summary_line += f"；可见登记建筑 {len(all_buildings)} 栋"

    lines = [
        "# 校园实拍视频索引与状态总览",
        "",
        f"> 本文档由 `tools/fieldwork/sync_catalog.py` 于 **{generated_date}** 自动同步生成。",
        "> 同步工具只写本总台账与各视频旁的 `.md` 侧记卡（并按白名单安全清理已废弃的按道路自动生成稿），**绝不修改、移动或重命名任何原视频与照片文件**；本机生成的台账与侧记卡**不进 Git 仓库**。",
        "",
        "## 概览汇总",
        "",
        "| 指标 | 统计 |",
        "| --- | --- |",
        f"| 实盘原视频总数 | {len(existing_entries)} 条"
        + (f"（另有 {len(missing_entries)} 条已映射但原片缺失）" if missing_entries else "")
        + " |",
        f"| L1 建档与核验状态 (`review_status`) | 已标 L1：{indexed_count} 条（已人工核验 `human_verified` {verified_count} 条 / 待人工核验 `unverified` {l1_unverified_count} 条）；待入库新片：{unindexed_count} 条 |",
        f"| 轨迹锚点与物理异常红点 | 顶层 `track` 锚点共 {total_track_points} 个；物理异常红点共 **{total_red_points}** 处（涉及 {videos_with_red_points} 条视频，零红点平顺 {clean_indexed} 条） |",
        f"| 白天 / 夜景分布 | 白天 {tod_counts['day']} 条 / 夜景 {tod_counts['night']} 条"
        + (f" / 日夜混合 {tod_counts['mixed']} 条" if tod_counts["mixed"] else "")
        + " |",
        f"| 总时长与体积 | {_format_duration(total_duration) if duration_known else '—'}（已统计 {duration_known} 条）/ {_format_size(total_bytes)} |",
        f"| 覆盖片区 | {len(district_names)} 个片区（{'、'.join(district_names) if district_names else '暂无'}） |",
        f"| 自动匹配覆盖统计 (`build.py`) | {cov_summary_line} |",
        f"| 同库实拍照片 | {total_photos} 张"
        + (
            "（" + "、".join(
                f"{'根目录' if d == '.' else d} {c} 张"
                for d, c in sorted(photo_counts.items())
            ) + "）"
            if photo_counts else ""
        )
        + " |",
        "",
        "## 本地 L2 精抽档案清单",
        "",
    ]

    l2_records = local_assets["l2_records"]
    if l2_records:
        lines.extend([
            "| 站点编号 | 关联视频 ID | 时间窗 | 高清帧数 | 建档笔记 | 帧目录 |",
            "| --- | --- | --- | ---: | --- | --- |",
        ])
        for rec in l2_records:
            if rec["start_sec"] is not None and rec["end_sec"] is not None:
                window = f"{_format_mmss(rec['start_sec'])}–{_format_mmss(rec['end_sec'])}"
            else:
                window = "—"
            dossier_txt = f"`{rec['dossier_rel']}`" if rec["has_dossier"] else "未生成"
            frames_txt = f"`{rec['frames_dir_rel']}`" if rec["frames_dir_rel"] else "—"
            vid_txt = f"`{rec['video_id']}`" if rec["video_id"] else "—"
            lines.append(
                f"| `{_md_cell(rec['site_id'])}` | {vid_txt} | {window} | "
                f"{rec['frame_count']} | {dossier_txt} | {frames_txt} |"
            )
    else:
        lines.append("当前未检测到本地 L2 精抽档案（可用 `tools/fieldwork/extract_l2.py` 按需抽取高清帧与建档模板）。")

    lines.extend(["", "## 分目录视频台账", ""])

    grouped: dict[str, list[dict]] = defaultdict(list)
    for entry in entries:
        grouped[entry["rel_dir"]].append(entry)

    all_dirs = sorted(set(grouped) | set(photo_counts), key=lambda d: ("" if d == "." else d))
    for rel_dir in all_dirs:
        dir_entries = grouped.get(rel_dir, [])
        p_count = photo_counts.get(rel_dir, 0)
        heading = "根目录" if rel_dir == "." else f"{rel_dir}/"
        lines.append(f"### {heading}")
        lines.append("")
        meta_bits = []
        if dir_entries:
            present = sum(1 for e in dir_entries if e["exists"])
            miss = len(dir_entries) - present
            bit = f"视频 {present} 条"
            if miss:
                bit += f"（缺失 {miss} 条）"
            meta_bits.append(bit)
        if p_count:
            meta_bits.append(f"实拍照片 {p_count} 张")
        lines.append("本目录含：" + "、".join(meta_bits) + "。")
        lines.append("")
        if not dir_entries:
            continue
        lines.extend([
            "| 原视频名 | 核验状态 (`review_status`) | 物理异常红点 | 侧记卡 | 路书 ID | 时长 / 大小 | 方式与日夜 | 画质分布 | 自动匹配覆盖道路与主要建筑 |",
            "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
        ])
        for entry in dir_entries:
            sidecar_cell = (
                f"[查看侧记]({_md_link(entry['sidecar_rel'])})"
                if entry["sidecar_rel"] else "—"
            )
            vid_cell = f"`{entry['video_id']}`" if entry["video_id"] else "—"
            dur_size = f"{_format_duration(entry['duration_sec'])} / {_format_size(entry['size_bytes'])}"
            mode_tod = _format_mode_and_tod(entry["route"])
            has_route = entry["route"] is not None
            red_cell = _format_anomaly_badge(entry["metrics"], has_route)
            cov_text = _short_coverage_summary(entry["metrics"], has_route)
            lines.append(
                f"| `{_md_cell(entry['name'])}` | {entry['status_label']} | {_md_cell(red_cell)} | "
                f"{sidecar_cell} | {vid_cell} | {dur_size} | {_md_cell(mode_tod)} | "
                f"{_md_cell(entry['rating_summary'])} | {_md_cell(cov_text)} |"
            )
        lines.append("")

    lines.extend([
        "## 刷新命令",
        "",
        "在仓库根目录运行以下命令即可按最新路书与本机素材增量刷新总台账与侧记卡（不改动原片）：",
        "",
        "```sh",
        f'python3 -I tools/fieldwork/sync_catalog.py --media-root "<素材库目录>" --local-dir "<本地工作目录>" --catalog-name "{catalog_name}"',
        "```",
        "",
    ])
    return "\n".join(lines)


def _has_generated_marker(md_path: Path) -> bool:
    try:
        with md_path.open(encoding="utf-8", errors="replace") as stream:
            head_lines = [stream.readline() for _ in range(20)]
    except OSError:
        return False
    return bool(GENERATED_MARKER_RE.search("".join(head_lines)))


def _cleanup_road_archive_dir(
    root_path: Path,
    dry_run: bool,
    actions: Counter,
    written_files: list[str],
) -> tuple[list[str], bool]:
    """白名单安全清理按道路整理目录：仅删除带本脚本自动生成标记的顶层 .md，空目录再移除。"""
    road_archive_dir = root_path / ROADS_ARCHIVE_DIR
    deleted_files: list[str] = []
    removed_dir = False

    if (not road_archive_dir.exists()
            or not road_archive_dir.is_dir()
            or road_archive_dir.is_symlink()
            or getattr(road_archive_dir, "is_junction", lambda: False)()):
        return deleted_files, removed_dir

    archive_resolved = road_archive_dir.resolve()
    if archive_resolved != (root_path / ROADS_ARCHIVE_DIR).resolve():
        raise RuntimeError(f"安全护栏拦截异常道路档案目录：{road_archive_dir}")

    kept_entries = 0
    for existing in sorted(road_archive_dir.iterdir()):
        if existing.is_symlink() or getattr(existing, "is_junction", lambda: False)():
            kept_entries += 1
            continue
        if not existing.is_file() or existing.suffix.lower() != ".md":
            kept_entries += 1
            continue
        if existing.parent.resolve() != archive_resolved:
            raise RuntimeError(f"安全护栏拦截跨目录删除：{existing}")
        if not _has_generated_marker(existing):
            kept_entries += 1
            continue

        actions["delete"] += 1
        rel_str = existing.resolve().relative_to(root_path).as_posix()
        deleted_files.append(rel_str)
        written_files.append(f"DELETE: {rel_str}")
        if not dry_run:
            existing.unlink()

    if kept_entries == 0:
        rel_dir_str = archive_resolved.relative_to(root_path).as_posix()
        if dry_run:
            removed_dir = True
            written_files.append(f"RMDIR: {rel_dir_str}")
        elif not any(road_archive_dir.iterdir()):
            for attempt in range(8):
                try:
                    os.chmod(road_archive_dir, stat.S_IWRITE)
                    road_archive_dir.rmdir()
                    removed_dir = True
                    written_files.append(f"RMDIR: {rel_dir_str}")
                    break
                except OSError:
                    if attempt == 7 or any(road_archive_dir.iterdir()):
                        break
                    time.sleep(0.15)

    return deleted_files, removed_dir


def _plan_write(path: Path, content: str) -> str:
    normalized = content.replace("\r\n", "\n").replace("\r", "\n")
    if not path.exists():
        return "create"
    existing = path.read_text(encoding="utf-8", errors="replace").replace("\r\n", "\n").replace("\r", "\n")
    return "unchanged" if existing == normalized else "update"


def sync_catalog(
    media_root: Path | str,
    routes_dir: Path | str = common.REPO_ROOT / "docs/progress/fieldwork/routes",
    local_dir: Path | str | None = None,
    source_map_path: Path | str | None = None,
    catalog_name: str = "视频索引与状态总览.md",
    dry_run: bool = False,
    generated_date: str | None = None,
) -> dict:
    root_path = Path(media_root).resolve()
    routes_path = Path(routes_dir)
    local_path = Path(local_dir) if local_dir else None
    if not catalog_name or "/" in catalog_name or "\\" in catalog_name or not catalog_name.lower().endswith(".md"):
        raise ValueError("--catalog-name 必须是位于素材库根目录的 .md 文件名")

    explicit_map = source_map_path is not None
    if explicit_map:
        map_path = Path(source_map_path)
    elif local_path is not None:
        map_path = local_path / "source_map.local.json"
    else:
        map_path = None

    date_str = generated_date or datetime.now().strftime("%Y-%m-%d")
    routes = _load_routes(routes_path)
    source_map = _load_source_map(map_path, explicit=explicit_map)
    local_assets = _load_local_assets(local_path)
    scanned_videos, photo_counts = _scan_media_root(root_path)
    _assign_sidecar_paths(scanned_videos, root_path, catalog_name)
    catalog = common.load_campus_catalog()
    entries, bundle_stats = _build_entries(
        scanned_videos, source_map, routes, local_assets, catalog
    )

    planned: list[tuple[Path, str, str]] = []
    catalog_path = root_path / catalog_name
    catalog_text = _render_catalog(
        entries, bundle_stats, photo_counts, local_assets, catalog_name, date_str
    )
    planned.append((catalog_path, catalog_text, _plan_write(catalog_path, catalog_text)))

    for entry in entries:
        if not entry["exists"] or entry["sidecar_path"] is None:
            continue
        sidecar_path: Path = entry["sidecar_path"]
        sidecar_text = _render_sidecar(entry, catalog_name, date_str)
        planned.append((sidecar_path, sidecar_text, _plan_write(sidecar_path, sidecar_text)))

    actions: Counter = Counter()
    written_files: list[str] = []
    for target, text, action in planned:
        resolved = target.resolve()
        resolved.relative_to(root_path)
        if resolved.suffix.lower() != ".md":
            raise RuntimeError(f"安全护栏拦截非 Markdown 写入：{resolved}")
        actions[action] += 1
        rel_str = resolved.relative_to(root_path).as_posix()
        written_files.append(f"{action.upper()}: {rel_str}")
        if not dry_run and action in {"create", "update"}:
            common.write_text_lf(resolved, text)

    deleted_files, removed_road_dir = _cleanup_road_archive_dir(
        root_path, dry_run, actions, written_files
    )

    sidecar_total = sum(1 for e in entries if e["exists"] and e["sidecar_path"] is not None)
    physics_anomaly_total = sum(
        e["anomaly_count"] for e in entries if e["exists"] and e["route"] is not None
    )
    return {
        "dry_run": dry_run,
        "catalog_path": catalog_path,
        "video_total": sum(1 for e in entries if e["exists"]),
        "missing_total": sum(1 for e in entries if not e["exists"]),
        "indexed_total": sum(1 for e in entries if e["exists"] and e["route"] is not None),
        "verified_total": sum(1 for e in entries if e["status_code"] == "verified"),
        "unindexed_total": sum(1 for e in entries if e["status_code"] == "unindexed"),
        "photo_total": sum(photo_counts.values()),
        "sidecar_total": sidecar_total,
        "physics_anomaly_total": physics_anomaly_total,
        "deleted_total": len(deleted_files),
        "deleted_files": deleted_files,
        "removed_road_archive_dir": removed_road_dir,
        "actions": dict(actions),
        "planned_files": written_files,
        "entries": entries,
    }


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(
        description="同步本机校园实拍素材库总台账与逐片 Markdown 侧记卡（不改动原片）"
    )
    parser.add_argument("--media-root", required=True, help="本机原片素材库目录")
    parser.add_argument(
        "--routes",
        default=str(common.REPO_ROOT / "docs/progress/fieldwork/routes"),
        help="公开 L1 路书目录（默认 docs/progress/fieldwork/routes）",
    )
    parser.add_argument(
        "--local-dir",
        default=None,
        help="本机工作目录（自动读取 source_map.local.json、manifest.local.json 及 l2_*）",
    )
    parser.add_argument(
        "--source-map",
        default=None,
        help="显式指定原片与 video_id 映射 JSON（覆盖 <local-dir>/source_map.local.json）",
    )
    parser.add_argument(
        "--catalog-name",
        default="视频索引与状态总览.md",
        help="根目录总台账文件名（默认 视频索引与状态总览.md）",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="仅预览将生成、更新或白名单清理的 .md 文件与统计，不写盘",
    )
    args = parser.parse_args(argv)
    try:
        result = sync_catalog(
            media_root=args.media_root,
            routes_dir=args.routes,
            local_dir=args.local_dir,
            source_map_path=args.source_map,
            catalog_name=args.catalog_name,
            dry_run=args.dry_run,
        )
        prefix = "[DRY-RUN] " if result["dry_run"] else ""
        print(
            f"{prefix}扫描原片 {result['video_total']} 条"
            f"（已标 L1 {result['indexed_total']}，已核验 {result['verified_total']}，"
            f"待入库 {result['unindexed_total']}，原片缺失 {result['missing_total']}），"
            f"物理异常红点 {result['physics_anomaly_total']} 处，"
            f"实拍照片 {result['photo_total']} 张。"
        )
        acts = result["actions"]
        print(
            f"{prefix}总台账 1 份 + 侧记卡 {result['sidecar_total']} 份："
            f"新建 {acts.get('create', 0)}，更新 {acts.get('update', 0)}，"
            f"无变化 {acts.get('unchanged', 0)}，白名单清理旧道路稿 {acts.get('delete', 0)}。"
        )
        for line in result["planned_files"]:
            print(f"  {line}")
        return 0
    except Exception as exc:
        print(f"错误：{exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
