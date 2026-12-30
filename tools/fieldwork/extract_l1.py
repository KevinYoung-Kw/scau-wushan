# SPDX-License-Identifier: MIT
"""五山 L1 轻量预处理：ffprobe 元信息、抽帧、九宫格联系表与本机候选清单。"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import os
import re
import shutil
import statistics
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import common


ISO6709_RE = re.compile(
    r"^\s*([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)"
    r"([+-]\d+(?:\.\d+)?)?\s*\/?\s*$")
PAIR_RE = re.compile(
    r"^\s*([+-]?\d+(?:\.\d+)?)\s*[,; ]\s*([+-]?\d+(?:\.\d+)?)\s*$")
def _number_text(value: float) -> str:
    return f"{value:.6g}"


def _find_tool(name: str, explicit, candidates) -> Path:
    if explicit:
        path = Path(explicit)
        if not path.is_file():
            raise FileNotFoundError(f"{name} 不存在：{path}")
        return path
    found = shutil.which(name)
    if found:
        return Path(found)
    for candidate in candidates:
        path = Path(candidate)
        if path.is_file():
            return path
    raise FileNotFoundError(
        f"未找到 {name}，请安装 ffmpeg 或用 --{name} 指定可执行文件")


def _run(command) -> subprocess.CompletedProcess:
    return subprocess.run(
        [str(item) for item in command],
        capture_output=True, text=True, encoding="utf-8", errors="replace")


def _probe(ffprobe, input_path) -> dict:
    result = _run([
        ffprobe, "-v", "error", "-print_format", "json",
        "-show_format", "-show_streams", input_path,
    ])
    if result.returncode != 0:
        raise RuntimeError(f"ffprobe 读取失败：{result.stderr.strip()}")
    try:
        return json.loads(result.stdout)
    except json.JSONDecodeError as exc:
        raise RuntimeError(f"ffprobe 输出无法解析：{exc}") from exc


def _video_stream(info: dict) -> dict:
    for stream in info.get("streams", []):
        if stream.get("codec_type") != "video":
            continue
        if stream.get("disposition", {}).get("attached_pic") == 1:
            continue
        return stream
    raise RuntimeError("视频中没有可用的画面流")


def _duration(info: dict, stream: dict) -> float:
    for raw in (info.get("format", {}).get("duration"), stream.get("duration")):
        try:
            value = float(raw)
        except (TypeError, ValueError):
            continue
        if math.isfinite(value) and value > 0:
            return value
    raise RuntimeError("无法读取视频时长")


def _tag_sources(info: dict, stream: dict) -> list[dict]:
    sources = [info.get("format", {}).get("tags", {})]
    for item in info.get("streams", []):
        sources.append(item.get("tags", {}))
    if stream.get("tags"):
        sources.append(stream["tags"])
    return [source for source in sources if isinstance(source, dict)]


def _captured_month(info: dict, stream: dict, input_path: Path) -> str:
    for tags in _tag_sources(info, stream):
        for key in ("creation_time", "com.apple.quicktime.creationdate", "date"):
            value = tags.get(key)
            if not isinstance(value, str):
                continue
            matched = re.match(r"([0-9]{4})-([0-9]{2})", value)
            if matched and 1 <= int(matched.group(2)) <= 12:
                return f"{matched.group(1)}-{matched.group(2)}"
    matched = re.search(r"VID_([0-9]{4})([0-9]{2})[0-9]{2}_", input_path.name)
    if matched and 1 <= int(matched.group(2)) <= 12:
        return f"{matched.group(1)}-{matched.group(2)}"
    return dt.datetime.fromtimestamp(input_path.stat().st_mtime).strftime("%Y-%m")


def _parse_location(text: str):
    text = text.strip()
    matched = ISO6709_RE.match(text)
    if matched:
        first = float(matched.group(1))
        second = float(matched.group(2))
    else:
        matched = PAIR_RE.match(text)
        if not matched:
            return None
        first = float(matched.group(1))
        second = float(matched.group(2))
    if abs(first) <= 90 and abs(second) <= 180:
        lat, lon = first, second
    elif abs(second) <= 90 and abs(first) <= 180:
        lat, lon = second, first
    else:
        return None
    if lat == 0 or lon == 0:
        return None
    return lat, lon


def _gps_from_probe(info: dict, stream: dict):
    for tags in _tag_sources(info, stream):
        for key, value in tags.items():
            lowered = str(key).lower()
            if "location" not in lowered and "gps" not in lowered:
                continue
            if isinstance(value, str):
                parsed = _parse_location(value)
                if parsed:
                    return parsed
    return None


def _creation_time(info: dict, stream: dict):
    for tags in _tag_sources(info, stream):
        for key in ("creation_time", "com.apple.quicktime.creationdate", "date"):
            raw = tags.get(key)
            if not isinstance(raw, str):
                continue
            try:
                value = dt.datetime.fromisoformat(raw.replace("Z", "+00:00"))
                if value.tzinfo is None:
                    value = value.replace(tzinfo=dt.timezone.utc)
                return value.astimezone(dt.timezone.utc)
            except ValueError:
                continue
    return None


def _perpendicular_distance(point, start, end):
    dx, dy = end[0] - start[0], end[1] - start[1]
    length_sq = dx * dx + dy * dy
    if not length_sq:
        return math.dist(point, start)
    u = max(0.0, min(1.0, ((point[0] - start[0]) * dx +
                          (point[1] - start[1]) * dy) / length_sq))
    return math.dist(point, (start[0] + u * dx, start[1] + u * dy))


def _gcj02_forward(lon, lat):
    """GCJ-02 偏移估算，仅作 WGS84 输入的火星坐标侦测。"""
    a, ee = 6378245.0, 0.00669342162296594323
    x, y = lon - 105.0, lat - 35.0
    dlat = (-100 + 2*x + 3*y + .2*y*y + .1*x*y + .2*math.sqrt(abs(x))
            + (20*math.sin(6*x*math.pi)+20*math.sin(2*x*math.pi))*2/3
            + (20*math.sin(y*math.pi)+40*math.sin(y/3*math.pi))*2/3
            + (160*math.sin(y/12*math.pi)+320*math.sin(y*math.pi/30))*2/3)
    dlon = (300 + x + 2*y + .1*x*x + .1*x*y + .1*math.sqrt(abs(x))
            + (20*math.sin(6*x*math.pi)+20*math.sin(2*x*math.pi))*2/3
            + (20*math.sin(x*math.pi)+40*math.sin(x/3*math.pi))*2/3
            + (150*math.sin(x/12*math.pi)+300*math.sin(x/30*math.pi))*2/3)
    rad = lat * math.pi / 180
    magic = 1 - ee * math.sin(rad) ** 2
    root = math.sqrt(magic)
    dlat = dlat * 180 / ((a * (1 - ee) / (magic * root)) * math.pi)
    dlon = dlon * 180 / (a / root * math.cos(rad) * math.pi)
    return lon + dlon, lat + dlat


def _gcj02_inverse(lon, lat):
    guess_lon, guess_lat = lon, lat
    for _ in range(8):
        forward_lon, forward_lat = _gcj02_forward(guess_lon, guess_lat)
        guess_lon += lon - forward_lon
        guess_lat += lat - forward_lat
    return guess_lon, guess_lat


def _douglas_peucker(points, tolerance=2.5):
    keep = {0, len(points) - 1}
    keep.update(i for i, point in enumerate(points) if point["locked"])
    boundaries = sorted(keep)
    stack = list(zip(boundaries, boundaries[1:]))
    while stack:
        start, end = stack.pop()
        if end - start < 2:
            continue
        peak, index = max(
            ((_perpendicular_distance(points[i]["xy"], points[start]["xy"],
                                     points[end]["xy"]), i)
             for i in range(start + 1, end)), default=(0.0, None))
        if peak > tolerance:
            keep.add(index)
            stack.extend(((start, index), (index, end)))
    return [points[i] for i in sorted(keep)]


def _gpx_points(path: Path):
    points = []
    for item in ET.parse(path).getroot().iter():
        if item.tag.rsplit("}", 1)[-1] != "trkpt":
            continue
        try:
            lat, lon = float(item.attrib["lat"]), float(item.attrib["lon"])
        except (KeyError, ValueError) as exc:
            raise ValueError("GPX 每个 trkpt 必须有合法 WGS84 经纬度") from exc
        if not (-90 <= lat <= 90 and -180 <= lon <= 180):
            raise ValueError("GPX 含越界的 WGS84 坐标")
        raw_time = next((child.text for child in item
                         if child.tag.rsplit("}", 1)[-1] == "time"), None)
        if not raw_time:
            raise ValueError("GPX 每个 trkpt 必须带 time 以对齐视频时间")
        try:
            timestamp = dt.datetime.fromisoformat(raw_time.replace("Z", "+00:00"))
        except ValueError as exc:
            raise ValueError("GPX time 必须为 ISO-8601 UTC 时间") from exc
        if timestamp.tzinfo is None:
            timestamp = timestamp.replace(tzinfo=dt.timezone.utc)
        points.append((timestamp.astimezone(dt.timezone.utc), lon, lat))
    if len(points) < 2:
        raise ValueError("GPX 至少需要两个带时标的 trkpt")
    return points


def _extract_gpx_times(gpx_points) -> list[dt.datetime]:
    times: list[dt.datetime] = []
    for item in gpx_points:
        stamp = item[0] if isinstance(item, tuple) else item
        if not isinstance(stamp, dt.datetime):
            raise ValueError("GPX 时间点必须是 datetime")
        if stamp.tzinfo is None:
            stamp = stamp.replace(tzinfo=dt.timezone.utc)
        times.append(stamp.astimezone(dt.timezone.utc))
    return times


def _evaluate_gpx_candidate(video_start: dt.datetime, duration_sec: float,
                            times: list[dt.datetime], mode: str,
                            tz_shift_hours: int) -> dict:
    gpx_start, gpx_end = times[0], times[-1]
    video_end = video_start + dt.timedelta(seconds=duration_sec)
    ov_start = max(video_start, gpx_start)
    ov_end = min(video_end, gpx_end)
    overlap_sec = max(0.0, (ov_end - ov_start).total_seconds())
    gpx_span = max(0.0, (gpx_end - gpx_start).total_seconds())
    denom = min(duration_sec, gpx_span) if gpx_span > 0 else duration_sec
    overlap_ratio = overlap_sec / max(denom, 1e-6)
    valid_points = sum(
        1 for stamp in times
        if -5.0 <= (stamp - video_start).total_seconds() <= duration_sec + 5.0
    )
    boundary_error_sec = (
        abs((video_start - gpx_start).total_seconds())
        + abs((video_end - gpx_end).total_seconds())
    )
    return {
        "video_start": video_start,
        "offset_sec": (gpx_start - video_start).total_seconds(),
        "alignment_mode": mode,
        "tz_shift_hours": tz_shift_hours,
        "overlap_sec": overlap_sec,
        "overlap_ratio": overlap_ratio,
        "boundary_error_sec": boundary_error_sec,
        "valid_points": valid_points,
    }


def _infer_gpx_time_offset(creation_dt: dt.datetime, duration_sec: float,
                           gpx_points) -> dict:
    """结合开拍/录完时间与常见整小时时区错标，择优推断视频起点对应 UTC 时间。"""
    if not math.isfinite(duration_sec) or duration_sec <= 0:
        raise ValueError("duration_sec 必须为正数")
    if creation_dt.tzinfo is None:
        creation_dt = creation_dt.replace(tzinfo=dt.timezone.utc)
    else:
        creation_dt = creation_dt.astimezone(dt.timezone.utc)
    times = _extract_gpx_times(gpx_points)
    if not times:
        raise ValueError("GPX 时间序列不能为空")

    dur_delta = dt.timedelta(seconds=duration_sec)
    candidates = [
        _evaluate_gpx_candidate(creation_dt, duration_sec, times, "start", 0),
        _evaluate_gpx_candidate(
            creation_dt - dur_delta, duration_sec, times, "end_minus_duration", 0),
    ]
    best_zero_overlap = max(c["overlap_ratio"] for c in candidates)
    if best_zero_overlap < 0.5:
        for tz_shift in range(-12, 13):
            if tz_shift == 0:
                continue
            shifted = creation_dt + dt.timedelta(hours=tz_shift)
            candidates.append(_evaluate_gpx_candidate(
                shifted, duration_sec, times, "tz_shifted_start", tz_shift))
            candidates.append(_evaluate_gpx_candidate(
                shifted - dur_delta, duration_sec, times,
                "tz_shifted_end", tz_shift))

    valid_candidates = [c for c in candidates if c["valid_points"] >= 2]
    if not valid_candidates:
        fallback = dict(candidates[0])
        fallback["ambiguous"] = False
        return fallback

    def _rank(item: dict):
        is_start = item["alignment_mode"] in ("start", "tz_shifted_start")
        return (
            round(item["overlap_ratio"], 4),
            round(item["overlap_sec"], 3),
            1 if item["tz_shift_hours"] == 0 else 0,
            -abs(item["tz_shift_hours"]),
            -round(item["boundary_error_sec"], 3),
            1 if is_start else 0,
        )

    best = dict(max(valid_candidates, key=_rank))
    best_tz = best["tz_shift_hours"]
    start_mode = "start" if best_tz == 0 else "tz_shifted_start"
    end_mode = "end_minus_duration" if best_tz == 0 else "tz_shifted_end"
    start_cand = next(
        (c for c in valid_candidates
         if c["tz_shift_hours"] == best_tz and c["alignment_mode"] == start_mode),
        None,
    )
    end_cand = next(
        (c for c in valid_candidates
         if c["tz_shift_hours"] == best_tz and c["alignment_mode"] == end_mode),
        None,
    )
    ambiguous = False
    if start_cand is not None and end_cand is not None:
        overlap_start = float(start_cand["overlap_ratio"])
        overlap_end = float(end_cand["overlap_ratio"])
        if (overlap_start >= 0.99 and overlap_end >= 0.99
                and abs(overlap_start - overlap_end) < 1e-6):
            ambiguous = True

    best["ambiguous"] = ambiguous
    if ambiguous:
        best["ambiguous_candidates"] = ["start", "end_minus_duration"]
        best["duration_sec"] = round(float(duration_sec), 3)
        print(
            f"[警告] 检测到短视频完全落在长 GPX 内部，无法自动区分 creation_time "
            f"为开拍或录完时间（可能相差约 {duration_sec:.1f} 秒），"
            "建议人工核对后使用 --gpx-offset 显式指定。",
            file=sys.stderr,
        )
    return best


def _gpx_diagnostic_summary(candidate: dict) -> dict:
    summary = {
        "alignment_mode": candidate["alignment_mode"],
        "tz_shift_hours": int(candidate["tz_shift_hours"]),
        "offset_sec": round(float(candidate["offset_sec"]), 3),
        "overlap_sec": round(float(candidate["overlap_sec"]), 3),
        "overlap_ratio": round(float(candidate["overlap_ratio"]), 4),
        "boundary_error_sec": round(float(candidate["boundary_error_sec"]), 3),
        "valid_points": int(candidate["valid_points"]),
        "ambiguous": bool(candidate.get("ambiguous", False)),
    }
    if summary["ambiguous"]:
        summary["ambiguous_candidates"] = list(
            candidate.get("ambiguous_candidates")
            or ["start", "end_minus_duration"]
        )
        if "duration_sec" in candidate:
            summary["duration_sec"] = round(float(candidate["duration_sec"]), 3)
    return summary


def _align_gpx_points(times, info, stream, offset=None, *,
                      duration: float | None = None,
                      diagnostics: dict | None = None) -> list[float]:
    """显式传入 offset（非 None）时强制优先按 offset 对齐首点秒数，否则优先用 creation_time 智能对齐。"""
    if offset is not None:
        if not math.isfinite(offset):
            raise ValueError("--gpx-offset 必须是有限秒数")
        origin = times[0]
        aligned = [(stamp - origin).total_seconds() + offset for stamp in times]
        if diagnostics is not None:
            if duration is not None and math.isfinite(duration) and duration > 0:
                video_start = origin - dt.timedelta(seconds=offset)
                cand = _evaluate_gpx_candidate(
                    video_start, duration, times, "explicit_offset", 0)
                diagnostics.update(_gpx_diagnostic_summary(cand))
            else:
                diagnostics.update({
                    "alignment_mode": "explicit_offset",
                    "tz_shift_hours": 0,
                    "offset_sec": round(float(offset), 3),
                })
        return aligned
    creation = _creation_time(info, stream)
    if creation is None:
        origin = times[0]
        aligned = [(stamp - origin).total_seconds() for stamp in times]
        if diagnostics is not None:
            if duration is not None and math.isfinite(duration) and duration > 0:
                cand = _evaluate_gpx_candidate(
                    origin, duration, times, "gpx_origin", 0)
                diagnostics.update(_gpx_diagnostic_summary(cand))
            else:
                diagnostics.update({
                    "alignment_mode": "gpx_origin",
                    "tz_shift_hours": 0,
                    "offset_sec": 0.0,
                })
        return aligned
    if duration is not None and math.isfinite(duration) and duration > 0:
        inferred = _infer_gpx_time_offset(creation, duration, times)
        if diagnostics is not None:
            diagnostics.update(_gpx_diagnostic_summary(inferred))
        video_start = inferred["video_start"]
        return [(stamp - video_start).total_seconds() for stamp in times]
    if diagnostics is not None:
        diagnostics.update({
            "alignment_mode": "start",
            "tz_shift_hours": 0,
            "offset_sec": round((times[0] - creation).total_seconds(), 3),
        })
    return [(stamp - creation).total_seconds() for stamp in times]


def import_gpx_track(path, video_id, info, stream, duration, catalog, *,
                     offset=None, diagnostics: dict | None = None):
    """返回只含本机平面米制 xy 与秒数的简化轨迹。"""
    if offset is not None and not math.isfinite(offset):
        raise ValueError("--gpx-offset 必须是有限秒数")
    raw_points = _gpx_points(Path(path))
    times = [point[0] for point in raw_points]
    if any(b < a for a, b in zip(times, times[1:])):
        raise ValueError("GPX 时间戳必须单调递增")
    aligned = _align_gpx_points(
        times, info, stream, offset=offset,
        duration=duration, diagnostics=diagnostics)
    converted = [
        {"t_sec": round(seconds, 3),
         "xy": list(common.wgs84_to_campus_xy(lon, lat, catalog["meta"])),
         "locked": i in (0, len(raw_points) - 1)}
        for i, (seconds, (_, lon, lat)) in enumerate(zip(aligned, raw_points))
        if -5 <= seconds <= duration + 5
    ]
    if len(converted) < 2:
        raise ValueError("GPX 时间轴与视频无有效重合，请检查 creation_time 或 --gpx-offset")
    bbox = catalog["meta"]["bbox"]
    med_x = statistics.median(point["xy"][0] for point in converted)
    med_y = statistics.median(point["xy"][1] for point in converted)
    outside = math.hypot(max(bbox[0] - med_x, 0.0, med_x - bbox[2]),
                         max(bbox[1] - med_y, 0.0, med_y - bbox[3]))
    if not common.is_campus_xy([med_x, med_y], catalog["meta"], padding_m=800):
        raise ValueError("GPX 中位点超出校园包围盒 +800 m，请核对 WGS84 坐标与视频时间轴")
    sampled = converted[::max(1, len(converted) // 40)]
    lines = [road["xy"] for road in catalog["roads"]]
    lines.extend(road["xy"] for road in catalog["context_roads_nearby"])
    def nearest_distance(xy):
        return min((_perpendicular_distance(xy, a, b)
                    for line in lines for a, b in zip(line, line[1:])), default=math.inf)
    direct_dist = [nearest_distance(point["xy"]) for point in sampled]
    inverse_xy = [common.wgs84_to_campus_xy(*_gcj02_inverse(lon, lat), catalog["meta"])
                  for _, lon, lat in raw_points[::max(1, len(raw_points) // 40)]]
    inverse_dist = [nearest_distance(xy) for xy in inverse_xy]
    direct_med, inverse_med = statistics.median(direct_dist), statistics.median(inverse_dist)
    if ((250 <= outside <= 1500 and direct_med > 180)
            or (inverse_med <= 80 and direct_med >= 20
                and direct_med - inverse_med >= 15)):
        raise ValueError(
            "GPX 整体偏离校园道路 250–1500 m，疑似 GCJ-02 火星坐标。"
            "请改用 WGS84 原始坐标导出")
    for i in range(1, len(converted) - 1):
        a, p, b = converted[i - 1]["xy"], converted[i]["xy"], converted[i + 1]["xy"]
        u, v = (p[0] - a[0], p[1] - a[1]), (b[0] - p[0], b[1] - p[1])
        denom = math.hypot(*u) * math.hypot(*v)
        if denom and (u[0] * v[0] + u[1] * v[1]) / denom < math.cos(math.radians(35)):
            converted[i]["locked"] = True
    simplified = _douglas_peucker(converted)
    for point in simplified:
        point["t_sec"] = min(round(duration, 3), max(0.0, point["t_sec"]))
    return simplified


def _write_local_start(local_dir, video_id, gps, meta):
    if gps is None:
        return
    lat, lon = gps
    xy = common.wgs84_to_campus_xy(lon, lat, meta)
    path = local_dir / "source_map.local.json"
    data = common.load_json_strict(path) if path.is_file() else {"schema_version": 1}
    if not isinstance(data, dict):
        data = {"schema_version": 1}
    starts = data.setdefault("start_xy", {})
    if not isinstance(starts, dict):
        starts = data["start_xy"] = {}
    starts[video_id] = [round(x, 1) for x in xy]
    if not isinstance(data.get("mappings"), dict):
        data["mappings"] = {k: v for k, v in data.items()
                            if k not in {"schema_version", "start_xy"}}
    common.write_json_lf(path, data)


def parse_districts(text: str) -> list[str]:
    tokens = [token for token in re.split(r"[,，、/\s]+", text.strip()) if token]
    selected = []
    for token in tokens:
        district = token if token in common.VALID_DISTRICTS else common.DISTRICT_NAME_TO_ID.get(token)
        if not district:
            raise ValueError(f"未知片区 {token!r}")
        if district not in selected:
            selected.append(district)
    if not selected:
        raise ValueError("至少需要一个片区")
    return selected


def default_fps(explicit, duration: float, capture_mode: str = "walk") -> float:
    if explicit is not None:
        value = float(explicit)
        if not math.isfinite(value) or value <= 0:
            raise ValueError("--fps 必须为正数")
        return value
    if duration < 60 or capture_mode == "bike":
        return 0.5
    return 0.25


def parse_keyframe_secs(text: str | None, duration: float) -> list[float]:
    """解析逗号分隔的关键帧秒数列表（兼容 MM:SS），去重并保序。"""
    if not text:
        return []
    tokens = [token.strip() for token in re.split(r"[,，\s]+", str(text).strip()) if token.strip()]
    secs: list[float] = []
    seen: set[float] = set()
    for token in tokens:
        sec = common.parse_timestamp(token)
        if sec < 0 or sec > duration + 0.5:
            raise ValueError(f"--keyframe-sec 秒数 {token!r} 超出视频时长 {duration:.1f}s")
        clamped = min(sec, max(0.0, duration - 0.05)) if sec > duration else sec
        rounded = round(clamped, 3)
        if rounded not in seen:
            seen.add(rounded)
            secs.append(rounded)
    return secs


def _sec_tag(sec: float) -> str:
    if abs(sec - round(sec)) < 1e-6:
        return str(int(round(sec)))
    return f"{sec:.3f}".rstrip("0").rstrip(".")


def _ffmpeg_paths(ffmpeg, ffprobe):
    candidates = [
        "C:/ffmpeg/bin/ffmpeg.exe",
        "C:/Program Files/ffmpeg/bin/ffmpeg.exe",
        "C:/Program Files (x86)/ffmpeg/bin/ffmpeg.exe",
    ]
    probe_candidates = [
        "C:/ffmpeg/bin/ffprobe.exe",
        "C:/Program Files/ffmpeg/bin/ffprobe.exe",
        "C:/Program Files (x86)/ffmpeg/bin/ffprobe.exe",
    ]
    return (_find_tool("ffmpeg", ffmpeg, candidates),
            _find_tool("ffprobe", ffprobe, probe_candidates))


def _font_path():
    for candidate in (
        "C:/Windows/Fonts/arial.ttf",
        "C:/Windows/Fonts/consola.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/System/Library/Fonts/Supplemental/Arial.ttf",
    ):
        path = Path(candidate)
        if path.is_file():
            return path
    return None


def _font_file(path: Path) -> str:
    return str(path).replace("\\", "/").replace(":", "\\:")


def _exact_fps_filter(fps: float) -> str:
    """将输入 PTS 归零并用 round=up 使第 k 帧精确对齐 k / fps（实测 FFmpeg 9.1 误差 < 0.05s）。"""
    return f"setpts=PTS-STARTPTS,fps={_number_text(fps)}:start_time=0:round=up"


def _sheet_filter(fps: float, font) -> str:
    chain = f"{_exact_fps_filter(fps)},scale=640:-2"
    text = "text='%{pts\\:hms} (%{eif\\:t\\:d}s)'"
    style = (
        "fontcolor=black:fontsize=24:box=1:boxcolor=white@0.88"
        ":boxborderw=6:x=8:y=8"
    )
    if font is not None:
        return f"{chain},drawtext={text}:{style}:fontfile='{_font_file(font)}'"
    return f"{chain},drawtext={text}:{style}"


def _clean_sequence(directory: Path, prefix: str) -> None:
    for path in directory.glob(f"{prefix}*.jpg"):
        path.unlink()


def _normalize_sequence(directory: Path, prefix: str) -> list[Path]:
    files = sorted(directory.glob(f"{prefix}*.jpg"), key=lambda path: path.name)
    staged = []
    for index, path in enumerate(files):
        temporary = directory / f"{prefix}__stage_{index:04d}.jpg"
        path.rename(temporary)
        staged.append(temporary)
    final = []
    for index, temporary in enumerate(staged):
        target = directory / f"{prefix}{index:04d}.jpg"
        temporary.rename(target)
        final.append(target)
    return final


def _extract_thumbs(ffmpeg, input_path, thumbs_dir: Path, fps: float) -> list[Path]:
    thumbs_dir.mkdir(parents=True, exist_ok=True)
    _clean_sequence(thumbs_dir, "t_")
    result = _run([
        ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
        "-i", input_path,
        "-vf", f"{_exact_fps_filter(fps)},scale=400:-2",
        "-map_metadata", "-1",
        "-q:v", "2",
        str(thumbs_dir / "t_%04d.jpg"),
    ])
    if result.returncode != 0:
        raise RuntimeError(f"缩略图抽帧失败：{result.stderr.strip()}")
    frames = _normalize_sequence(thumbs_dir, "t_")
    if not frames:
        raise RuntimeError("缩略图抽帧未产生任何画面")
    return frames


def _extract_keyframes(ffmpeg, input_path, keyframes_dir: Path,
                       secs: list[float]) -> list[tuple[float, Path]]:
    """按需从原片精抽全分辨率高画质单帧至 <local-dir>/keyframes/<video_id>/t_<sec>.jpg。"""
    if not secs:
        return []
    keyframes_dir.mkdir(parents=True, exist_ok=True)
    extracted: list[tuple[float, Path]] = []
    for sec in secs:
        target = keyframes_dir / f"t_{_sec_tag(sec)}.jpg"
        if target.exists():
            target.unlink()
        sec_text = f"{sec:.3f}".rstrip("0").rstrip(".") or "0"
        result = _run([
            ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
            "-ss", sec_text,
            "-i", input_path,
            "-frames:v", "1",
            "-map_metadata", "-1",
            "-q:v", "1",
            str(target),
        ])
        if result.returncode != 0 or not target.is_file():
            # 回退到输出侧精定位，兼容片尾或关键帧稀疏片段
            result = _run([
                ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
                "-i", input_path,
                "-ss", sec_text,
                "-frames:v", "1",
                "-map_metadata", "-1",
                "-q:v", "1",
                str(target),
            ])
        if result.returncode != 0 or not target.is_file():
            raise RuntimeError(f"关键帧 {sec_text}s 精抽失败：{result.stderr.strip()}")
        extracted.append((sec, target))
    return extracted


def _extract_sheet_frames(ffmpeg, input_path, frames_dir: Path, fps: float) -> list[Path]:
    frames_dir.mkdir(parents=True, exist_ok=True)
    font = _font_path()
    variants = []
    if font is not None:
        variants.append(_sheet_filter(fps, font))
    variants.append(_sheet_filter(fps, None))
    variants.append(f"{_exact_fps_filter(fps)},scale=640:-2")
    last_error = ""
    for chain in variants:
        _clean_sequence(frames_dir, "t_")
        result = _run([
            ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
            "-i", input_path,
            "-vf", chain,
            "-map_metadata", "-1",
            "-q:v", "2",
            str(frames_dir / "t_%04d.jpg"),
        ])
        if result.returncode == 0:
            frames = _normalize_sequence(frames_dir, "t_")
            if frames:
                return frames
        last_error = result.stderr
    raise RuntimeError(f"九宫格取帧失败：{last_error.strip()}")


def _make_contact_sheets(ffmpeg, input_path, sheets_dir: Path, fps: float) -> list[Path]:
    sheets_dir.mkdir(parents=True, exist_ok=True)
    _clean_sequence(sheets_dir, "sheet_")
    with tempfile.TemporaryDirectory(prefix=".frames-", dir=str(sheets_dir)) as temp:
        temp_path = Path(temp)
        frames = _extract_sheet_frames(ffmpeg, input_path, temp_path / "frames", fps)
        stage = temp_path / "stage"
        stage.mkdir()
        padded = max(9, int(math.ceil(len(frames) / 9.0)) * 9)
        for index in range(padded):
            source = frames[min(index, len(frames) - 1)]
            shutil.copyfile(source, stage / f"t_{index:04d}.jpg")
        output = temp_path / "out"
        output.mkdir()
        result = _run([
            ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
            "-framerate", "1", "-i", str(stage / "t_%04d.jpg"),
            "-vf", "tile=3x3",
            "-q:v", "2",
            str(output / "sheet_%02d.jpg"),
        ])
        if result.returncode != 0:
            raise RuntimeError(f"九宫格拼接失败：{result.stderr.strip()}")
        sheets = sorted(output.glob("sheet_*.jpg"))
        if not sheets:
            raise RuntimeError("九宫格拼接未产生任何联系表")
        final = []
        for index, sheet in enumerate(sheets, 1):
            target = sheets_dir / f"sheet_{index:02d}.jpg"
            sheet.replace(target)
            final.append(target)
        return final


def _same_file(a: Path, b: Path) -> bool:
    """判断两个路径是否指向同一文件（兼容符号链接与 Windows 大小写不敏感路径）。"""
    try:
        if a.exists() and b.exists() and os.path.samefile(a, b):
            return True
    except OSError:
        pass
    try:
        return os.path.normcase(str(a.resolve())) == os.path.normcase(str(b.resolve()))
    except OSError:
        return False


def _parse_frame_rate(raw) -> float | None:
    if raw is None:
        return None
    if isinstance(raw, (int, float)):
        value = float(raw)
        return value if math.isfinite(value) and 0 < value <= 240 else None
    text = str(raw).strip()
    if not text or text == "0/0":
        return None
    if "/" in text:
        parts = text.split("/", 1)
        try:
            num, den = float(parts[0]), float(parts[1])
        except ValueError:
            return None
        if den <= 0 or num <= 0:
            return None
        value = num / den
    else:
        try:
            value = float(text)
        except ValueError:
            return None
    return value if math.isfinite(value) and 0 < value <= 240 else None


def _stream_fps(stream: dict) -> float | None:
    for key in ("avg_frame_rate", "r_frame_rate"):
        fps = _parse_frame_rate(stream.get(key))
        if fps is not None:
            return fps
    return None


def _preview_fps_and_gop(source_fps: float | None = None) -> tuple[int, int, float]:
    """选择恒定帧率与密集关键帧间隔，保证最大关键帧间隔 <= 0.55s。"""
    if source_fps is not None and math.isfinite(source_fps) and source_fps > 0:
        fps_out = max(15, min(30, int(round(source_fps))))
    else:
        fps_out = 30
    gop = max(8, int(math.floor(fps_out * 0.5 + 0.5)))
    while gop > 1 and (gop / fps_out) > 0.55:
        gop -= 1
    return fps_out, gop, gop / fps_out


def _make_preview(ffmpeg, input_path, output: Path, has_audio: bool,
                  source_fps: float | None = None) -> tuple[int, int, float]:
    if _same_file(Path(input_path), output):
        raise RuntimeError(f"禁止将预览片直接覆写到输入原片：{output}")
    output.parent.mkdir(parents=True, exist_ok=True)
    fps_out, gop, gop_sec = _preview_fps_and_gop(source_fps)
    command = [
        ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
        "-i", input_path, "-map", "0:v:0",
    ]
    if has_audio:
        command += ["-map", "0:a:0?"]
    command += [
        "-vf", "scale=-2:480",
        "-fps_mode", "cfr", "-r", str(fps_out),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "30",
        "-g", str(gop), "-keyint_min", str(gop), "-sc_threshold", "0",
        "-pix_fmt", "yuv420p",
    ]
    if has_audio:
        command += ["-c:a", "aac", "-b:a", "96k"]
    command += [
        "-map_metadata", "-1", "-map_chapters", "-1",
        "-movflags", "+faststart", output,
    ]
    result = _run(command)
    if result.returncode != 0:
        raise RuntimeError(f"本地预览片生成失败：{result.stderr.strip()}")
    return fps_out, gop, gop_sec


def _relative(path, root) -> str | None:
    try:
        return Path(path).resolve().relative_to(Path(root).resolve()).as_posix()
    except ValueError:
        return None


def _local_hint(local_dir: Path) -> str:
    try:
        return local_dir.resolve().relative_to(common.REPO_ROOT).as_posix()
    except ValueError:
        return local_dir.name


def _update_manifest(local_dir: Path, video_id: str, entry: dict) -> None:
    path = local_dir / "manifest.local.json"
    data = {}
    if path.exists():
        data = common.load_json_strict(path)
        if not isinstance(data, dict):
            raise RuntimeError("manifest.local.json 根必须是对象")
    data.setdefault("schema_version", 1)
    data.setdefault("local_root_hint", _local_hint(local_dir))
    videos = data.setdefault("videos", {})
    if not isinstance(videos, dict):
        raise RuntimeError("manifest.local.json 的 videos 必须是对象")
    videos[video_id] = entry
    common.write_json_lf(path, data)


def _write_candidates(local_dir: Path, video_id: str, selected, catalog: dict,
                      gps) -> dict:
    xy = None
    if gps is not None:
        lat, lon = gps
        xy = common.wgs84_to_campus_xy(lon, lat, catalog["meta"])
    candidates = common.find_nearby_candidates(
        catalog, xy=xy, radius_m=350.0, districts=selected,
        include_geometry=True)
    districts = sorted({
        item["district_id"] for item in candidates["roads"] + candidates["buildings"]
    })
    payload = {
        "schema_version": 2,
        "video_id": video_id,
        "districts": sorted(selected),
        "gps_hint_used": gps is not None,
        "search_radius_m": 350.0,
        "district_hints": districts,
        "roads": candidates["roads"],
        "context_roads": candidates["context_roads"],
        "buildings": candidates["buildings"],
        "intersections": candidates["intersections"],
        "note": (
            "候选清单仅供 L1 编录与路口打卡缩小范围，"
            "仅含校内平面米制参考坐标，绝不含原始经纬度。"
        ),
    }
    path = local_dir / "candidates" / f"{video_id}.candidates.json"
    common.write_json_lf(path, payload)
    return payload


def _write_draft(local_dir: Path, video_id: str, title: str, month: str,
                 duration: float, selected, capture_mode: str,
                 gpx_track: list[dict] | None = None) -> dict:
    rounded = max(0.1, round(duration, 1))
    if gpx_track:
        track = []
        prev_t = 0.0
        for point in gpx_track:
            t_sec = min(rounded, max(prev_t, round(float(point["t_sec"]), 3)))
            prev_t = t_sec
            item = {
                "t_sec": t_sec,
                "xy": [round(float(point["xy"][0]), 1), round(float(point["xy"][1]), 1)],
            }
            if "locked" in point:
                item["locked"] = bool(point["locked"])
            track.append(item)
        track_source = "gpx"
        gps_note = (
            "轨迹由本机 WGS84 GPX 脱敏换算为校内平面米制坐标，不含原始经纬度；"
            "语义分段与可见建筑须对照联系表核对。"
        )
    else:
        track = [{
            "t_sec": 0.0,
            "xy": [0.0, 0.0],
            "label": "待核：请对照联系表在校园底图选点或经 snap_route 连线生成",
            "certainty": "unreadable",
            "rating": "good",
            "scenery_note": "待补：该处路面、行道树或路侧设施等周边实景说明。",
        }]
        track_source = "ai_draft"
        gps_note = (
            "起点单点定位仅用于本机候选片区提示，不含原始经纬度；"
            "路线须按沿途地标、路口节点与时间锚点校准。"
        )
    draft = {
        "schema_version": 2,
        "edit_version": 1,
        "track_source": track_source,
        "video_id": video_id,
        "title": title,
        "captured_month": month,
        "duration_sec": rounded,
        "districts": sorted(selected),
        "capture_mode": capture_mode,
        "time_of_day": "day",
        "overall_quality": "day_clear",
        "review_status": "unverified",
        "gps_anchor_note": gps_note,
        "track": track,
        "segments": [{
            "seg_idx": 0,
            "t_start": 0.0,
            "t_end": rounded,
            "label": "待补：起止路口或地标段名",
            "time_of_day": "day",
            "quality": "day_clear",
            "rating": "good",
            "night_degraded": False,
            "visible_buildings": [],
            "permanent_summary": "待补：本段永久主构造（路面、坡度、立面轮廓、桥/阶梯等）。",
            "observations": [],
            "review_status": "unverified",
        }],
        "sources_and_license": {
            "road_basis": (
                "src/campus/terrain74/inputs/geo/base.json + "
                "docs/progress/districts/roads.csv"
            ),
            "license": "CC-BY-4.0",
        },
    }
    path = local_dir / "drafts" / f"{video_id}.draft.json"
    common.write_json_lf(path, draft)
    return draft


def _load_manifest_entry(local_dir: Path, video_id: str) -> dict | None:
    path = local_dir / "manifest.local.json"
    if not path.is_file():
        return None
    try:
        data = common.load_json_strict(path)
    except Exception:
        return None
    if not isinstance(data, dict):
        return None
    videos = data.get("videos")
    if not isinstance(videos, dict):
        return None
    entry = videos.get(video_id)
    return entry if isinstance(entry, dict) else None


def _resolve_source_video(local_dir: Path, video_id: str,
                          media_root: Path | None = None) -> Path | None:
    """从 <local-dir>/source_map.local.json 只读定位原片，避免预览片二次转码损画质。"""
    source_map_path = local_dir / "source_map.local.json"
    if not source_map_path.is_file():
        return None
    try:
        data = common.load_json_strict(source_map_path)
    except Exception:
        return None
    if not isinstance(data, dict):
        return None
    raw_map = data.get("mappings") if isinstance(data.get("mappings"), dict) else data
    raw_candidates: list[str] = []
    for key, value in raw_map.items():
        if key in {"schema_version", "start_xy", "mappings", "media_root"}:
            continue
        if isinstance(key, str) and isinstance(value, str):
            if value == video_id:
                raw_candidates.append(key)
            elif key == video_id:
                raw_candidates.append(value)

    roots: list[Path] = []
    if media_root is not None:
        roots.append(Path(media_root))
    configured_root = data.get("media_root")
    if isinstance(configured_root, str) and configured_root.strip():
        roots.append(Path(configured_root.strip()))
    roots.append(local_dir)

    for raw_text in raw_candidates:
        cleaned = raw_text.strip()
        if not cleaned:
            continue
        raw_path = Path(cleaned)
        candidates = [raw_path] if raw_path.is_absolute() else [root / cleaned for root in roots]
        for candidate in candidates:
            try:
                if (candidate.is_file() and os.access(candidate, os.R_OK)
                        and candidate.stat().st_size > 0):
                    return candidate.resolve()
            except OSError:
                continue
    return None


def _fix_legacy_thumb_entry(entry: dict) -> bool:
    """幂等修正旧缩略图半周期时间戳偏差（+interval/2 并钳制至 duration_sec）。"""
    if entry.get("thumb_timestamp_mode") in ("exact", "shifted_legacy_half_step"):
        return False
    interval = entry.get("thumb_interval_sec")
    thumb_files = entry.get("thumb_files")
    if (not isinstance(interval, (int, float))
            or not math.isfinite(interval) or interval <= 0):
        return False
    if not isinstance(thumb_files, list) or not thumb_files:
        return False
    duration = entry.get("duration_sec")
    dur_cap = (
        float(duration)
        if isinstance(duration, (int, float)) and math.isfinite(duration) and duration > 0
        else None
    )
    half_step = float(interval) * 0.5
    changed = False
    for item in thumb_files:
        if not isinstance(item, dict):
            continue
        raw_t = item.get("t_sec")
        if not isinstance(raw_t, (int, float)) or not math.isfinite(raw_t):
            continue
        shifted = float(raw_t) + half_step
        if dur_cap is not None:
            shifted = min(dur_cap, shifted)
        item["t_sec"] = round(shifted, 3)
        changed = True
    if changed:
        entry["thumb_timestamp_mode"] = "shifted_legacy_half_step"
    return changed


PREVIEW_MAX_GOP_SEC = 0.60


def _is_valid_preview_gop(value) -> bool:
    return (
        not isinstance(value, bool)
        and isinstance(value, (int, float))
        and math.isfinite(value)
        and 0.0 < float(value) <= PREVIEW_MAX_GOP_SEC
    )


def _entry_already_cfr(entry: dict, preview_path: Path) -> bool:
    if entry.get("preview_cfr") is not True:
        return False
    if not _is_valid_preview_gop(entry.get("preview_gop_sec")):
        return False
    try:
        return preview_path.is_file() and preview_path.stat().st_size > 0
    except OSError:
        return False


def _probe_preview_cfr_gop(ffprobe, video_path: Path,
                           info: dict | None = None,
                           stream: dict | None = None) -> tuple[bool, float | None]:
    """用 ffprobe 核验现有预览片是否已满足 CFR 且统计最大关键帧间隔（秒）。"""
    if info is None:
        info = _probe(ffprobe, video_path)
    if stream is None:
        stream = _video_stream(info)

    avg_fps = _parse_frame_rate(stream.get("avg_frame_rate"))
    r_fps = _parse_frame_rate(stream.get("r_frame_rate"))
    fps_consistent = True
    if avg_fps is not None and r_fps is not None:
        if abs(avg_fps - r_fps) / max(avg_fps, r_fps) > 0.05:
            fps_consistent = False

    result = _run([
        ffprobe, "-v", "error", "-select_streams", "v:0",
        "-show_entries", "packet=pts_time,dts_time,duration_time,flags",
        "-print_format", "json", video_path,
    ])
    if result.returncode != 0:
        return False, None
    try:
        payload = json.loads(result.stdout)
    except json.JSONDecodeError:
        return False, None
    packets = payload.get("packets")
    if not isinstance(packets, list) or not packets:
        return False, None

    pts_list: list[float] = []
    kf_times: list[float] = []
    max_pkt_end: float | None = None
    for pkt in packets:
        if not isinstance(pkt, dict):
            continue
        raw_t = pkt.get("pts_time")
        if raw_t is None or raw_t == "N/A":
            raw_t = pkt.get("dts_time")
        try:
            t_val = float(raw_t)
        except (TypeError, ValueError):
            continue
        if not math.isfinite(t_val):
            continue
        pts_list.append(t_val)
        if "K" in str(pkt.get("flags", "")):
            kf_times.append(t_val)
        pkt_end = t_val
        raw_dur = pkt.get("duration_time")
        try:
            dur_val = float(raw_dur)
            if math.isfinite(dur_val) and dur_val > 0:
                pkt_end = t_val + dur_val
        except (TypeError, ValueError):
            pass
        if max_pkt_end is None or pkt_end > max_pkt_end:
            max_pkt_end = pkt_end

    if not pts_list or not kf_times:
        return False, None
    pts_list.sort()
    kf_times.sort()

    deltas = [b - a for a, b in zip(pts_list, pts_list[1:]) if b > a]
    if len(deltas) >= 2:
        med_dt = statistics.median(deltas)
        if med_dt <= 0:
            is_cfr = False
        else:
            tol = max(0.005, med_dt * 0.25)
            steady = sum(1 for d in deltas if abs(d - med_dt) <= tol)
            is_cfr = (
                fps_consistent
                and (steady / len(deltas) >= 0.98)
                and (max(deltas) <= med_dt * 1.5 + 0.01)
            )
    else:
        is_cfr = fps_consistent and (avg_fps is not None or r_fps is not None)

    video_end = max_pkt_end if max_pkt_end is not None else pts_list[-1]
    if video_end <= pts_list[-1]:
        try:
            video_end = max(video_end, _duration(info, stream))
        except RuntimeError:
            pass
    gaps = [b - a for a, b in zip(kf_times, kf_times[1:])]
    gaps.append(max(0.0, kf_times[0] - pts_list[0]))
    gaps.append(max(0.0, video_end - kf_times[-1]))
    max_gop_sec = round(max(gaps), 3) if gaps else None
    return is_cfr, max_gop_sec


def _refresh_local_assets(args) -> int:
    """本机安全刷新模式：重编预览片为密集关键帧 CFR，及/或幂等修正旧缩略图时间。"""
    local_dir = Path(args.local_dir).resolve()
    manifest_path = local_dir / "manifest.local.json"
    if not manifest_path.is_file():
        raise FileNotFoundError(f"未找到本机清单：{manifest_path}")
    manifest = common.load_json_strict(manifest_path)
    if not isinstance(manifest, dict) or not isinstance(manifest.get("videos"), dict):
        raise RuntimeError("manifest.local.json 格式非法，缺少 videos 对象")
    videos = manifest["videos"]
    if args.video_id:
        if args.video_id not in videos:
            raise ValueError(f"manifest.local.json 中不存在 video_id：{args.video_id}")
        target_ids = [args.video_id]
    else:
        target_ids = sorted(videos.keys())

    force_refresh_previews = bool(getattr(args, "force_refresh_previews", False))
    do_previews = bool(args.refresh_previews) or force_refresh_previews
    do_thumbs = bool(args.fix_legacy_thumb_times)
    if not do_previews and not do_thumbs:
        do_previews = True
        do_thumbs = True

    ffmpeg = ffprobe = None
    media_root = Path(args.media_root).resolve() if args.media_root else None

    previews_refreshed = 0
    skipped_already_cfr = 0
    previews_skipped = 0
    previews_failed = 0
    failed_ids: list[str] = []
    thumbs_fixed = 0
    thumbs_skipped = 0

    for video_id in target_ids:
        entry = videos[video_id]
        if not isinstance(entry, dict):
            continue
        entry_dirty = False

        if do_thumbs:
            if _fix_legacy_thumb_entry(entry):
                thumbs_fixed += 1
                entry_dirty = True
            else:
                thumbs_skipped += 1

        if do_previews:
            default_preview = (local_dir / "videos" / f"{video_id}.mp4").resolve()
            target_preview = default_preview
            rel = entry.get("media_relpath")
            if isinstance(rel, str) and rel.strip():
                candidate = (local_dir / rel).resolve()
                if candidate.is_relative_to(local_dir):
                    target_preview = candidate

            if not force_refresh_previews and _entry_already_cfr(entry, target_preview):
                skipped_already_cfr += 1
                print(
                    f"跳过预览片：{video_id}（已满足 CFR 且 GOP={entry['preview_gop_sec']}s <= "
                    f"{PREVIEW_MAX_GOP_SEC:.2f}s，如需强制重编请加 --force-refresh-previews）"
                )
            else:
                source_video = _resolve_source_video(
                    local_dir, video_id, media_root=media_root)
                encode_input: Path | None = None
                source_kind = ""
                if source_video is not None and not _same_file(source_video, target_preview):
                    encode_input = source_video
                    source_kind = "只读原片"
                elif target_preview.is_file() and target_preview.stat().st_size > 0:
                    encode_input = target_preview
                    source_kind = "现有预览片回退"

                if encode_input is None:
                    previews_skipped += 1
                    print(f"跳过预览片：{video_id}（未找到可读原片或现有预览片）")
                else:
                    if ffmpeg is None or ffprobe is None:
                        ffmpeg, ffprobe = _ffmpeg_paths(args.ffmpeg, args.ffprobe)
                    info = _probe(ffprobe, encode_input)
                    stream = _video_stream(info)
                    skip_self_reencode = False
                    if source_kind == "现有预览片回退":
                        is_cfr, probed_gop_sec = _probe_preview_cfr_gop(
                            ffprobe, target_preview, info=info, stream=stream)
                        if (is_cfr and probed_gop_sec is not None
                                and _is_valid_preview_gop(probed_gop_sec)):
                            entry["media_relpath"] = _relative(target_preview, local_dir)
                            entry["preview_cfr"] = True
                            entry["preview_gop_sec"] = round(probed_gop_sec, 3)
                            if not isinstance(entry.get("duration_sec"), (int, float)):
                                entry["duration_sec"] = round(_duration(info, stream), 3)
                            skipped_already_cfr += 1
                            entry_dirty = True
                            skip_self_reencode = True
                            print(
                                f"跳过预览片：{video_id}（无只读原片，现有预览片经 ffprobe 核验已满足 "
                                f"CFR 且最大关键帧距 {probed_gop_sec:.3f}s <= {PREVIEW_MAX_GOP_SEC:.2f}s，"
                                "已补写元数据并避免自编码降画质）"
                            )

                    if not skip_self_reencode:
                        has_audio = any(
                            item.get("codec_type") == "audio"
                            for item in info.get("streams", [])
                        )
                        src_fps = _stream_fps(stream)
                        target_preview.parent.mkdir(parents=True, exist_ok=True)
                        fd, tmp_name = tempfile.mkstemp(
                            prefix=f".{video_id}.", suffix=".tmp.mp4",
                            dir=str(target_preview.parent),
                        )
                        os.close(fd)
                        tmp_path = Path(tmp_name)
                        replaced = False
                        try:
                            fps_out, gop, gop_sec = _make_preview(
                                ffmpeg, encode_input, tmp_path, has_audio,
                                source_fps=src_fps,
                            )
                            if not tmp_path.is_file() or tmp_path.stat().st_size <= 0:
                                raise RuntimeError(f"刷新后的临时预览片为空：{video_id}")
                            try:
                                os.replace(tmp_path, target_preview)
                                replaced = True
                            except OSError as exc:
                                previews_failed += 1
                                failed_ids.append(video_id)
                                hint = (
                                    "目标预览片可能正被浏览器或播放器占用，请关闭占用后重试"
                                    if isinstance(exc, PermissionError)
                                    else "替换目标预览片时发生系统 I/O 错误"
                                )
                                print(
                                    f"预览片刷新失败：{video_id}（{hint}：{exc}）",
                                    file=sys.stderr,
                                )
                        finally:
                            if tmp_path.exists():
                                try:
                                    tmp_path.unlink()
                                except OSError:
                                    pass
                        if replaced:
                            entry["media_relpath"] = _relative(target_preview, local_dir)
                            entry["preview_gop_sec"] = round(gop_sec, 3)
                            entry["preview_cfr"] = True
                            if not isinstance(entry.get("duration_sec"), (int, float)):
                                entry["duration_sec"] = round(_duration(info, stream), 3)
                            previews_refreshed += 1
                            entry_dirty = True
                            print(
                                f"已刷新预览片：{video_id}（来源={source_kind}，"
                                f"CFR {fps_out}fps，GOP={gop}帧/{gop_sec:.3f}s）"
                            )

        if entry_dirty:
            common.write_json_lf(manifest_path, manifest)

    print(
        f"本机刷新完成（共 {len(target_ids)} 条）："
        f"预览片刷新 {previews_refreshed} / 已达标跳过(skipped_already_cfr) {skipped_already_cfr} / "
        f"缺失跳过 {previews_skipped} / 失败 {previews_failed}；"
        f"旧缩略图修正 {thumbs_fixed} / 跳过 {thumbs_skipped}"
    )
    if previews_failed > 0:
        print(
            f"提示：共 {previews_failed} 条预览片刷新失败（{', '.join(failed_ids)}），"
            "请解除文件占用后重新执行。",
            file=sys.stderr,
        )
        return 1
    return 0


def _run_pipeline(args) -> int:
    video_id = args.video_id
    if not common.VIDEO_ID_RE.match(video_id):
        raise ValueError("--video-id 必须匹配 vid-YYMMDD-小写短横线标识")
    if not 4 <= len(args.title) <= 60:
        raise ValueError("--title 长度必须为 4–60 字")
    if args.capture_mode not in common.VALID_CAPTURE_MODES:
        raise ValueError("--capture-mode 必须为 walk/bike/fixed_pan/mixed")
    selected = parse_districts(args.districts)
    input_path = Path(args.input).resolve()
    if not input_path.is_file():
        raise FileNotFoundError(f"视频不存在：{args.input}")
    ffmpeg, ffprobe = _ffmpeg_paths(args.ffmpeg, args.ffprobe)
    local_dir = Path(args.local_dir)
    local_dir.mkdir(parents=True, exist_ok=True)
    previous_entry = _load_manifest_entry(local_dir, video_id)
    info = _probe(ffprobe, input_path)
    stream = _video_stream(info)
    duration = _duration(info, stream)
    width, height = int(stream.get("width") or 0), int(stream.get("height") or 0)
    if width <= 0 or height <= 0:
        raise RuntimeError("无法读取视频画面宽高")
    fps = default_fps(args.fps, duration, args.capture_mode)
    interval = 1.0 / fps
    keyframe_secs = parse_keyframe_secs(args.keyframe_sec, duration)
    month = _captured_month(info, stream, input_path)
    gps = _gps_from_probe(info, stream)
    source_fps = _stream_fps(stream)
    has_audio = any(
        item.get("codec_type") == "audio" for item in info.get("streams", []))
    preview = local_dir / "videos" / f"{video_id}.mp4"
    skipped_same_preview = False
    preview_meta: tuple[int, int, float] | None = None
    if args.preview_video:
        if _same_file(input_path, preview):
            skipped_same_preview = True
            media_relpath = _relative(input_path, local_dir) or _relative(preview, local_dir)
        else:
            preview_meta = _make_preview(
                ffmpeg, input_path, preview, has_audio, source_fps=source_fps)
            media_relpath = _relative(preview, local_dir)
    else:
        media_relpath = _relative(input_path, local_dir)
        if media_relpath is None and preview.is_file() and preview.stat().st_size > 0:
            media_relpath = _relative(preview, local_dir)
    thumbs_dir = local_dir / "thumbs" / video_id
    frames = _extract_thumbs(ffmpeg, input_path, thumbs_dir, fps)
    sheets_dir = local_dir / "contact_sheets" / video_id
    sheets = _make_contact_sheets(ffmpeg, input_path, sheets_dir, fps)
    keyframes_dir = local_dir / "keyframes" / video_id
    keyframes = _extract_keyframes(ffmpeg, input_path, keyframes_dir, keyframe_secs)
    catalog = common.load_campus_catalog()
    _write_candidates(local_dir, video_id, selected, catalog, gps)
    _write_local_start(local_dir, video_id, gps, catalog["meta"])
    gpx_path = Path(args.gpx).resolve() if args.gpx else input_path.with_suffix(".gpx")
    if args.gpx and not gpx_path.is_file():
        raise FileNotFoundError("显式指定的 GPX 文件不存在")
    gpx_track = None
    gpx_diag: dict = {}
    if gpx_path.is_file():
        gpx_track = import_gpx_track(
            gpx_path, video_id, info, stream, duration, catalog,
            offset=args.gpx_offset, diagnostics=gpx_diag)
        common.write_json_lf(local_dir / "gpx_tracks" / f"{video_id}.track.json", {
            "schema_version": 2, "video_id": video_id, "track_source": "gpx",
            "track": gpx_track, "review_status": "unverified", "edit_version": 1,
            "alignment_diagnostics": gpx_diag,
        })
    _write_draft(local_dir, video_id, args.title, month,
                 duration, selected, args.capture_mode, gpx_track=gpx_track)
    rounded_duration = round(duration, 3)
    thumb_files = []
    for index, frame in enumerate(frames):
        thumb_files.append({
            "t_sec": round(min(rounded_duration, index * interval), 3),
            "relpath": _relative(frame, local_dir),
        })
    entry = {
        "media_relpath": media_relpath,
        "thumbs_dir": _relative(thumbs_dir, local_dir),
        "thumb_interval_sec": round(interval, 3),
        "thumb_timestamp_mode": "exact",
        "thumb_files": thumb_files,
        "contact_sheets": [_relative(sheet, local_dir) for sheet in sheets],
        "duration_sec": rounded_duration,
    }
    if preview_meta is not None:
        _, _, gop_sec = preview_meta
        entry["preview_gop_sec"] = round(gop_sec, 3)
        entry["preview_cfr"] = True
    elif (previous_entry is not None
          and previous_entry.get("media_relpath") == media_relpath):
        if "preview_gop_sec" in previous_entry:
            entry["preview_gop_sec"] = previous_entry["preview_gop_sec"]
        if "preview_cfr" in previous_entry:
            entry["preview_cfr"] = previous_entry["preview_cfr"]
    if keyframes:
        entry["keyframes"] = [
            {"t_sec": sec, "relpath": _relative(path, local_dir)}
            for sec, path in keyframes
        ]
    _update_manifest(local_dir, video_id, entry)
    print(f"视频：{video_id}（{duration:.1f}s，{width}x{height}，fps={_number_text(fps)}）")
    kf_note = f"；关键帧：{len(keyframes)} 张" if keyframes else ""
    print(f"缩略图：{len(frames)} 张；联系表：{len(sheets)} 张{kf_note}")
    if gpx_diag:
        ambiguous_note = "（存在开拍/录完歧义，请核对 stderr 警告）" if gpx_diag.get("ambiguous") else ""
        print(
            f"GPX 对齐：mode={gpx_diag.get('alignment_mode')}，"
            f"tz_shift={int(gpx_diag.get('tz_shift_hours', 0)):+d}h，"
            f"重合={float(gpx_diag.get('overlap_ratio', 0.0)):.0%}{ambiguous_note}"
        )
    print(f"本机目录：{local_dir}")
    if skipped_same_preview:
        print(f"提示：输入视频与目标预览片指向同一文件（{media_relpath}），已跳过转码并保留原片。")
    if media_relpath is None and not args.preview_video:
        print("提示：原片不在本机目录内，manifest 未写本机绝对路径；"
              "如需浏览器播放请去掉 --no-preview-video。")
    return 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="五山实拍 L1 轻量预处理（Schema v2）")
    parser.add_argument("--input", default=None, help="原始视频路径")
    parser.add_argument("--video-id", default=None, help="匿名视频编号")
    parser.add_argument("--title", default=None, help="路线标题 4–60 字")
    parser.add_argument("--districts", default=None, help="逗号或空格分隔的片区")
    parser.add_argument("--local-dir", required=True, help="本机私密素材目录")
    parser.add_argument("--capture-mode", default="walk",
                        help="walk/bike/fixed_pan/mixed")
    parser.add_argument("--gpx", default=None,
                        help="WGS84 GPX 轨迹（默认探测与视频同名 .gpx）")
    parser.add_argument("--gpx-offset", type=float, default=None,
                        help="显式指定时强制将 GPX 首点对齐到视频第几秒（优先于 creation_time）")
    parser.add_argument("--fps", type=float, default=None,
                        help="默认 <60s 或 bike 用 0.5，其余用 0.25")
    parser.add_argument("--keyframe-sec", default=None,
                        help="逗号分隔秒数（如 12.5,48,132），精抽全分辨率转弯单帧")
    preview_group = parser.add_mutually_exclusive_group()
    preview_group.add_argument("--preview-video", dest="preview_video",
                               action="store_true", default=True,
                               help="生成 480p 本地预览片（默认开启）")
    preview_group.add_argument("--no-preview-video", dest="preview_video",
                               action="store_false",
                               help="跳过生成 480p 本地预览片")
    parser.add_argument("--refresh-local", action="store_true", default=False,
                        help="安全本机刷新模式：批量重编预览片为密集关键帧 CFR 或修正旧缩略图时间戳")
    parser.add_argument("--refresh-previews", action="store_true", default=False,
                        help="配合 --refresh-local 使用：重编预览片为密集关键帧 CFR（优先只读原片）")
    parser.add_argument("--force-refresh-previews", action="store_true", default=False,
                        help="配合 --refresh-local 使用：忽略已达标的 preview_cfr/preview_gop_sec，强制重编预览片")
    parser.add_argument("--fix-legacy-thumb-times", action="store_true", default=False,
                        help="配合 --refresh-local 使用：幂等修正旧缩略图半周期时间戳偏差")
    parser.add_argument("--media-root", default=None,
                        help="可选：配合 --refresh-local 与 source_map.local.json 定位本机原片目录")
    parser.add_argument("--ffmpeg", default=None, help="ffmpeg 可执行文件")
    parser.add_argument("--ffprobe", default=None, help="ffprobe 可执行文件")
    args = parser.parse_args(argv)
    try:
        if args.refresh_local:
            return _refresh_local_assets(args)
        missing = [
            flag for flag, val in (
                ("--input", args.input),
                ("--video-id", args.video_id),
                ("--title", args.title),
                ("--districts", args.districts),
            )
            if not val
        ]
        if missing:
            parser.error(f"常规预处理模式缺少必填参数：{', '.join(missing)}")
        return _run_pipeline(args)
    except Exception as exc:
        print(f"错误：{exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
