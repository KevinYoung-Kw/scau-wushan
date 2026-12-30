# SPDX-License-Identifier: MIT
"""五山实拍 L1 路书的确定性 Schema、语义、夜景防致幻与隐私门禁。"""

from __future__ import annotations

import argparse
import math
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import common


ROOT_REQUIRED = {
    "schema_version", "video_id", "title", "captured_month", "duration_sec",
    "districts", "capture_mode", "overall_quality", "review_status",
    "segments", "sources_and_license",
}
ROOT_ALLOWED = ROOT_REQUIRED | {"gps_anchor_note", "time_of_day"}
ROOT_V2_REQUIRED = ROOT_REQUIRED | {"track"}
ROOT_V2_ALLOWED = ROOT_ALLOWED | {"track", "track_source", "edit_version"}
SEGMENT_REQUIRED = {
    "seg_idx", "t_start", "t_end", "road", "quality", "night_degraded",
    "visible_buildings", "permanent_summary", "observations", "anchors",
    "review_status",
}
SEGMENT_ALLOWED = SEGMENT_REQUIRED | {"time_of_day", "rating"}
SEGMENT_V2_REQUIRED = SEGMENT_REQUIRED - {"road", "anchors"}
SEGMENT_V2_ALLOWED = SEGMENT_ALLOWED | {"label"}
ROAD_REQUIRED = {"osm_id", "part", "segment_key", "road_name", "direction"}
ROAD_ALLOWED = set(ROAD_REQUIRED)
BUILDING_REQUIRED = {"building_id", "name", "side", "certainty"}
BUILDING_ALLOWED = set(BUILDING_REQUIRED)
OBSERVATION_REQUIRED = {"category", "detail", "certainty", "basis", "permanence"}
OBSERVATION_ALLOWED = OBSERVATION_REQUIRED | {"t_sec"}
ANCHOR_REQUIRED = {"t_sec", "xy", "label", "certainty"}
ANCHOR_ALLOWED = ANCHOR_REQUIRED | {"rating", "scenery_note"}
POINT_REQUIRED = {"t_sec", "xy"}
POINT_ALLOWED = ANCHOR_ALLOWED | {"locked", "break_before", "t_end_sec"}
VALID_TRACK_SOURCES = tuple(dict.fromkeys((*common.VALID_TRACK_SOURCES, "road_snapped")))
SPEED_LIMITS = {"walk": 4.5, "bike": 15.0, "mixed": 15.0, "fixed_pan": 6.0}
SPARSE_GAP_DIST_M = 80.0
SPARSE_GAP_DT_SEC = 30.0
SPARSE_GAP_MIN_DIST_M = 10.0
SOURCES_REQUIRED = {"road_basis", "license"}
SOURCES_ALLOWED = set(SOURCES_REQUIRED)

PATH_RULES = (
    (re.compile(r"(?<![A-Za-z])[A-Za-z]:[\\/]"), "本机盘符路径"),
    (re.compile(r"/(?:Users|home)/", re.IGNORECASE), "本机用户目录"),
    (re.compile(r"OneDrive", re.IGNORECASE), "OneDrive 本机路径"),
    (re.compile(r"review[/\\]fieldwork_local", re.IGNORECASE), "本机私密素材目录"),
    (re.compile(r"VID_[0-9]{8}_[0-9]{6}"), "原始视频文件名"),
    (re.compile(r"\.gpx", re.IGNORECASE), "原始 .gpx 文件名或路径"),
)
GPS_RULES = (
    (re.compile(r"(?<!\d)113\.\d{3,}"), "原始经度"),
    (re.compile(r"(?<!\d)23\.\d{3,}"), "原始纬度"),
    (re.compile(r"[+-]23\.\d+[+-]113\.\d+"), "ISO 6709 原始定位"),
)
DEVICE_RULES = (
    (re.compile(r"iPhone\s*\d", re.IGNORECASE), "手机设备指纹"),
    (re.compile(r"Xiaomi\s*\d", re.IGNORECASE), "手机设备指纹"),
    (re.compile(r"(?<![A-Za-z0-9])HUAWEI(?![A-Za-z0-9])", re.IGNORECASE), "手机设备指纹"),
    (re.compile(r"(?<![A-Za-z0-9])OPPO(?![A-Za-z0-9])", re.IGNORECASE), "手机设备指纹"),
    (re.compile(r"(?<![A-Za-z0-9])vivo(?![A-Za-z0-9])", re.IGNORECASE), "手机设备指纹"),
    (re.compile(r"com\.apple\.quicktime\.make", re.IGNORECASE), "QuickTime 设备标签"),
    (re.compile(r"(?<![A-Za-z0-9])IMEI(?![A-Za-z0-9])", re.IGNORECASE), "设备序列号"),
)
PLATE_RE = re.compile(
    r"[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼]"
    r"[A-Z][·•.\-\s]?[A-Z0-9]{5,6}",
    re.IGNORECASE,
)
PHONE_RE = re.compile(r"(?<!\d)1[3-9]\d{9}(?!\d)")
STUDENT_RE = re.compile(r"(?<!\d)20[12]\d{9}(?!\d)")
GPS_FIELD_NAMES = {"lat", "lon", "lng", "gps_raw"}
NIGHT_QUALITIES = {"night", "backlight_shaky"}
OPPOSITE_DIRECTIONS = {
    "n2s": "s2n",
    "s2n": "n2s",
    "e2w": "w2e",
    "w2e": "e2w",
    "cw": "ccw",
    "ccw": "cw",
    "in": "out",
    "out": "in",
}
PAIR_CANONICAL_DIRS = {
    "n2s": "ns",
    "s2n": "ns",
    "e2w": "ew",
    "w2e": "ew",
    "cw": "ring",
    "ccw": "ring",
    "in": "io",
    "out": "io",
}
PAIR_VIDEO_ID_RE = re.compile(
    r"^(?P<prefix>.+)-(?P<dir>n2s|s2n|e2w|w2e|cw|ccw|in|out)(?P<suffix>(?:-[a-z0-9]+)*)$"
)
RT_VIDEO_ID_RE = re.compile(r"-rt(?:-|$)")
PAIR_MIN_SEGMENT_JACCARD = 0.6
PAIR_MAX_UNIQUE_SEGMENTS_PER_SIDE = 2
PAIR_MAX_NULL_RATIO_DIFF = 0.25
PAIR_MIN_NULL_COUNT_DIFF = 2
PAIR_MIN_TRACK_LEN_RATIO = 0.6
PAIR_MIN_TRACK_LEN_DIFF_M = 100.0
PAIR_MAX_ENDPOINT_DIST_M = 200.0
RT_MIN_DIRECTION_JACCARD = 0.5
RT_LOOP_MIN_BOUND_PER_HALF = 2
RT_LOOP_MAX_ENDPOINT_DIST_M = 150.0
RT_MAX_ENDPOINT_LEN_RATIO = 0.5


def _is_int(value) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _is_number(value) -> bool:
    return type(value) in (int, float) and abs(value) <= sys.float_info.max


def _is_text(value) -> bool:
    return isinstance(value, str) and bool(re.search(r"\S", value))


def _add(errors: list[str], path: str, message: str) -> None:
    errors.append(f"{path}: {message}" if path else message)


def _check_object(value, path: str, required, allowed, errors: list[str]) -> bool:
    if not isinstance(value, dict):
        _add(errors, path, "必须是对象")
        return False
    for key in value:
        if key not in allowed:
            _add(errors, f"{path}.{key}" if path else str(key), "不允许的字段")
    for key in required:
        if key not in value:
            _add(errors, f"{path}.{key}" if path else str(key), "缺少必填字段")
    return True


def _validate_month(value, path: str, errors: list[str]) -> None:
    if not isinstance(value, str) or not common.CAPTURED_MONTH_RE.match(value):
        _add(errors, path, "必须为 YYYY-MM 或 YYYY-MM-DD")


def _validate_road(road, path: str, catalog: dict, errors: list[str]) -> None:
    if not _check_object(road, path, ROAD_REQUIRED, ROAD_ALLOWED, errors):
        return
    osm_id = road.get("osm_id")
    part = road.get("part")
    segment_key = road.get("segment_key")
    direction = road.get("direction")
    if not _is_int(osm_id) or osm_id < 1:
        _add(errors, f"{path}.osm_id", "必须为不小于 1 的整数")
    if not _is_int(part) or part < 0:
        _add(errors, f"{path}.part", "必须为不小于 0 的整数")
    if (not isinstance(segment_key, str)
            or not re.fullmatch(r"(?:roads|context_roads):[1-9][0-9]*:(?:0|[1-9][0-9]*)",
                                segment_key)):
        _add(errors, f"{path}.segment_key", "格式必须为 layer:osm_id:part")
    if not _is_text(road.get("road_name")):
        _add(errors, f"{path}.road_name", "必须为非空文本")
    if direction not in ("forward", "reverse", "stationary"):
        _add(errors, f"{path}.direction", "必须为 forward/reverse/stationary")
    if _is_int(osm_id) and osm_id not in catalog["roads_by_id"]:
        _add(errors, f"{path}.osm_id", f"底图中不存在该主责道路 {osm_id}")
    if isinstance(segment_key, str):
        record = catalog["roads_by_key"].get(segment_key)
        if record is None:
            _add(errors, f"{path}.segment_key", f"底图中不存在折线段 {segment_key}")
        else:
            if _is_int(osm_id) and record["osm_id"] != osm_id:
                _add(errors, f"{path}.osm_id", "与 segment_key 中的 osm_id 不一致")
            if _is_int(part) and record["part"] != part:
                _add(errors, f"{path}.part", "与 segment_key 中的 part 不一致")


def _validate_visible_building(item, path: str, catalog: dict,
                               errors: list[str]) -> None:
    if not _check_object(item, path, BUILDING_REQUIRED, BUILDING_ALLOWED, errors):
        return
    building_id = item.get("building_id")
    if (not isinstance(building_id, str)
            or not re.fullmatch(r"[A-Z]{2}-[0-9]{3}", building_id)):
        _add(errors, f"{path}.building_id", "格式必须为 XX-000")
    elif building_id not in catalog["buildings_index"]:
        _add(errors, f"{path}.building_id", f"登记楼栋中不存在 {building_id}")
    if not _is_text(item.get("name")):
        _add(errors, f"{path}.name", "必须为非空文本")
    if item.get("side") not in tuple(common.VALID_SIDES):
        _add(errors, f"{path}.side", "必须为 left/right/front/back/inside")
    if item.get("certainty") not in tuple(common.VALID_CERTAINTIES):
        _add(errors, f"{path}.certainty", "必须为 observed/estimated/unreadable")


def _validate_observation(item, path: str, t_start, t_end,
                          errors: list[str], warnings: list[str]) -> None:
    if not _check_object(item, path, OBSERVATION_REQUIRED, OBSERVATION_ALLOWED, errors):
        return
    category = item.get("category")
    certainty = item.get("certainty")
    basis = item.get("basis")
    if category not in tuple(common.VALID_OBSERVATION_CATEGORIES):
        _add(errors, f"{path}.category", f"未知观察类别 {category!r}")
    if not _is_text(item.get("detail")):
        _add(errors, f"{path}.detail", "必须为非空文本")
    if certainty not in tuple(common.VALID_CERTAINTIES):
        _add(errors, f"{path}.certainty", "必须为 observed/estimated/unreadable")
    if basis not in tuple(common.VALID_BASES):
        _add(errors, f"{path}.basis", "必须为 video_frame/map/visual_estimate/occluded_or_dark")
    if item.get("permanence") not in tuple(common.VALID_PERMANENCES):
        _add(errors, f"{path}.permanence", "必须为 permanent/temp")
    t_sec = item.get("t_sec")
    if "t_sec" in item and (not _is_number(t_sec) or t_sec < 0):
        _add(errors, f"{path}.t_sec", "必须为非负有限数字")
    if certainty == "observed":
        if not _is_number(t_sec):
            _add(errors, f"{path}.t_sec", "observed 观察必须填写关键帧 t_sec")
        if basis != "video_frame":
            _add(errors, f"{path}.basis", "observed 观察的 basis 必须为 video_frame")
    if certainty == "estimated" and basis not in ("map", "visual_estimate"):
        _add(errors, f"{path}.basis", "estimated 观察的 basis 必须为 map/visual_estimate")
    if (_is_number(t_sec) and _is_number(t_start) and _is_number(t_end)
            and not (t_start <= t_sec <= t_end)):
        warnings.append(f"{path}.t_sec: 关键帧秒数不在本段 [{t_start}, {t_end}] 内")


def _validate_anchor(item, path: str, duration, duration_ok: bool,
                     errors: list[str], *, track_point=False) -> None:
    required = POINT_REQUIRED if track_point else ANCHOR_REQUIRED
    allowed = POINT_ALLOWED if track_point else ANCHOR_ALLOWED
    if not _check_object(item, path, required, allowed, errors):
        return
    t_sec = item.get("t_sec")
    if not _is_number(t_sec) or t_sec < 0:
        _add(errors, f"{path}.t_sec", "必须为非负有限数字")
    elif duration_ok and t_sec > duration + 1e-9:
        _add(errors, f"{path}.t_sec", f"超出视频时长 {duration}")
    xy = item.get("xy")
    if not isinstance(xy, list) or len(xy) != 2:
        _add(errors, f"{path}.xy", "必须为两个数字组成的数组")
    elif not all(_is_number(value) for value in xy):
        _add(errors, f"{path}.xy", "必须为两个有限数字")
    elif common.looks_like_gps(xy):
        _add(errors, f"{path}.xy", "必须为校园平面米制坐标，禁止原始经纬度")
    if "label" in item and not _is_text(item.get("label")):
        _add(errors, f"{path}.label", "必须为非空文本")
    if "certainty" in item and item.get("certainty") not in tuple(common.VALID_CERTAINTIES):
        _add(errors, f"{path}.certainty", "必须为 observed/estimated/unreadable")
    if "rating" in item and item.get("rating") not in tuple(common.VALID_RATINGS):
        _add(errors, f"{path}.rating", "必须为 excellent/good/fair/poor")
    if "scenery_note" in item:
        scenery_note = item.get("scenery_note")
        if not _is_text(scenery_note):
            _add(errors, f"{path}.scenery_note", "必须为非空文本")
        elif len(scenery_note) > 120:
            _add(errors, f"{path}.scenery_note", "不得超过 120 字")


def _validate_track(track, duration, duration_ok: bool, errors: list[str]) -> None:
    if not isinstance(track, list) or not track:
        _add(errors, "track", "必须为非空点列")
        return
    previous_end = 0
    for index, point in enumerate(track):
        path = f"track[{index}]"
        _validate_anchor(point, path, duration, duration_ok, errors, track_point=True)
        if not isinstance(point, dict):
            continue
        for key in ("locked", "break_before"):
            if key in point and not isinstance(point[key], bool):
                _add(errors, f"{path}.{key}", "必须为布尔值")
        start = point.get("t_sec")
        if not _is_number(start):
            continue
        if start < previous_end:
            _add(errors, f"{path}.t_sec", "不得小于上一点的离开时间")
        end = point.get("t_end_sec", start)
        if not _is_number(end) or end < start or (duration_ok and end > duration):
            _add(errors, f"{path}.t_end_sec", "必须为不早于 t_sec 且不超出视频时长的有限数")
        else:
            previous_end = end


def _validate_segment(segment, path: str, duration, duration_ok: bool,
                      catalog: dict, errors: list[str], warnings: list[str], *, v2=False) -> None:
    required = SEGMENT_V2_REQUIRED if v2 else SEGMENT_REQUIRED
    allowed = SEGMENT_V2_ALLOWED if v2 else SEGMENT_ALLOWED
    if not _check_object(segment, path, required, allowed, errors):
        return
    if "label" in segment and not _is_text(segment["label"]):
        _add(errors, f"{path}.label", "必须为非空文本")
    seg_idx = segment.get("seg_idx")
    t_start = segment.get("t_start")
    t_end = segment.get("t_end")
    if not _is_int(seg_idx) or seg_idx < 0:
        _add(errors, f"{path}.seg_idx", "必须为不小于 0 的整数")
    if not _is_number(t_start) or t_start < 0:
        _add(errors, f"{path}.t_start", "必须为非负有限数字")
    if not _is_number(t_end) or t_end <= 0:
        _add(errors, f"{path}.t_end", "必须为正数")
    if _is_number(t_start) and _is_number(t_end):
        if not t_start < t_end:
            _add(errors, f"{path}.t_start", "必须小于 t_end")
        if duration_ok and t_end > duration + 1e-9:
            _add(errors, f"{path}.t_end", f"超出视频时长 {duration}")
    road = segment.get("road")
    if road is not None:
        _validate_road(road, f"{path}.road", catalog, errors)
    quality = segment.get("quality")
    if quality not in tuple(common.VALID_SEGMENT_QUALITIES):
        _add(errors, f"{path}.quality", "必须为 day_clear/backlight_shaky/night")
        quality = None
    if "time_of_day" in segment:
        seg_tod = segment.get("time_of_day")
        if seg_tod not in tuple(common.VALID_TIMES_OF_DAY):
            _add(errors, f"{path}.time_of_day", "必须为 day/night")
        elif quality in tuple(common.VALID_SEGMENT_QUALITIES):
            expected_tod = "night" if quality == "night" else "day"
            if seg_tod != expected_tod:
                _add(
                    errors, f"{path}.time_of_day",
                    f"与 quality={quality} 不一致，应为 {expected_tod}",
                )
    if "rating" in segment:
        seg_rating = segment.get("rating")
        if seg_rating not in tuple(common.VALID_RATINGS):
            _add(errors, f"{path}.rating", "必须为 excellent/good/fair/poor")
        elif seg_rating == "excellent" and (
            quality == "night" or segment.get("time_of_day") == "night"
        ):
            warnings.append(
                f"{path}.rating: 夜景段评为 excellent，"
                "请确认夜景暗部与周边细节是否确实近距离照明清晰"
            )
    night_degraded = segment.get("night_degraded")
    if not isinstance(night_degraded, bool):
        _add(errors, f"{path}.night_degraded", "必须为布尔值")
    elif quality in NIGHT_QUALITIES and night_degraded is not True:
        _add(errors, f"{path}.night_degraded", f"quality={quality} 时必须为 true")
    if not isinstance(segment.get("permanent_summary"), str):
        _add(errors, f"{path}.permanent_summary", "必须为字符串")
    elif len(segment["permanent_summary"]) > 200:
        _add(errors, f"{path}.permanent_summary", "不得超过 200 字")
    if segment.get("review_status") not in tuple(common.VALID_REVIEW_STATUSES):
        _add(errors, f"{path}.review_status", "必须为 unverified/human_verified")
    buildings = segment.get("visible_buildings")
    if not isinstance(buildings, list):
        _add(errors, f"{path}.visible_buildings", "必须为数组")
    else:
        for index, item in enumerate(buildings):
            _validate_visible_building(
                item, f"{path}.visible_buildings[{index}]", catalog, errors)
    observations = segment.get("observations")
    if not isinstance(observations, list):
        _add(errors, f"{path}.observations", "必须为数组")
        observations = []
    else:
        for index, item in enumerate(observations):
            _validate_observation(
                item, f"{path}.observations[{index}]", t_start, t_end, errors, warnings)
    anchors = segment.get("anchors", [])
    if not isinstance(anchors, list) or (not anchors and not v2):
        _add(errors, f"{path}.anchors", "必须为非空数组")
    else:
        previous_t = None
        for index, item in enumerate(anchors):
            _validate_anchor(
                item, f"{path}.anchors[{index}]", duration, duration_ok, errors)
            if not isinstance(item, dict):
                continue
            anchor_t = item.get("t_sec")
            if not _is_number(anchor_t):
                continue
            if (_is_number(t_start) and _is_number(t_end)
                    and not (t_start <= anchor_t <= t_end)):
                _add(
                    errors, f"{path}.anchors[{index}].t_sec",
                    f"必须落在本段 [{t_start}, {t_end}] 内")
            if previous_t is not None and anchor_t < previous_t:
                _add(errors, f"{path}.anchors[{index}].t_sec", "不得小于上一锚点")
            previous_t = anchor_t
    if quality in NIGHT_QUALITIES:
        for index, item in enumerate(observations):
            if not isinstance(item, dict):
                continue
            restricted = item.get("category") in tuple(common.NIGHT_RESTRICTED_CATEGORIES)
            certainty = item.get("certainty")
            if restricted and certainty != "unreadable":
                _add(
                    errors, f"{path}.observations[{index}].certainty",
                    f"{quality} 段禁止 {certainty} 细部；受限细部须标 unreadable")


def _scan_text(text: str, path: str, errors: list[str]) -> None:
    for pattern, label in PATH_RULES:
        if pattern.search(text):
            _add(errors, path, f"隐私门禁命中{label}")
    for pattern, label in GPS_RULES:
        if pattern.search(text):
            _add(errors, path, f"隐私门禁命中{label}")
    for pattern, label in DEVICE_RULES:
        if pattern.search(text):
            _add(errors, path, f"隐私门禁命中{label}")
    if PLATE_RE.search(text):
        _add(errors, path, "隐私门禁命中中国车牌")
    if PHONE_RE.search(text):
        _add(errors, path, "隐私门禁命中手机号")
    if STUDENT_RE.search(text):
        _add(errors, path, "隐私门禁命中 12 位学号")


def _scan_privacy(value, path: str, errors: list[str]) -> None:
    if isinstance(value, dict):
        for key, item in value.items():
            child = f"{path}.{key}" if path else str(key)
            if str(key).lower() in GPS_FIELD_NAMES:
                _add(errors, child, "隐私门禁命中原始 GPS 字段名")
            _scan_text(str(key), child, errors)
            _scan_privacy(item, child, errors)
    elif isinstance(value, list):
        for index, item in enumerate(value):
            _scan_privacy(item, f"{path}[{index}]", errors)
    elif isinstance(value, str):
        _scan_text(value, path, errors)


def analyze_track_physics(route: dict) -> list[dict]:
    """index 指向异常边的终点（从 0 开始）。停留时间不计入移动时间。"""
    track = common.extract_route_track(route)
    mode = route.get("capture_mode", "mixed")
    limit = SPEED_LIMITS.get(mode, 15.0)
    jump_limit = 8.0 if mode == "walk" else 18.0
    anomalies = []
    for index, point in enumerate(track):
        prev = track[index - 1] if index else point
        t0 = prev.get("t_end_sec", prev["t_sec"]) if index else point["t_sec"]
        t1 = point["t_sec"]
        xy0, xy1 = prev["xy"], point["xy"]
        dist, dt = math.dist(xy0, xy1), t1 - t0
        speed = dist / dt if dt > 0 else None
        info = {
            "index": index, "t0": t0, "t1": t1, "xy0": xy0, "xy1": xy1,
            "dist_m": round(dist, 3) if math.isfinite(dist) else None, "dt_sec": dt,
            "speed_mps": round(speed, 3) if speed is not None and math.isfinite(speed) else None,
        }
        if not common.is_campus_xy(xy1):
            anomalies.append({
                **info, "kind": "OUT_OF_BOUNDS", "severity": "hard_break",
                "message": "超出校园外扩 800 m 范围",
            })
        if point.get("break_before") is True:
            if index > 0 and dt > 0:
                anomalies.append({
                    **info, "kind": "EXPLICIT_BREAK", "severity": "hard_break",
                    "message": "显式断轨，禁止插值",
                })
            else:
                reason = "首点禁止标记" if index == 0 else f"同秒/零时距（dt={dt:.1f}s）滥用"
                anomalies.append({
                    **info, "kind": "FALSE_EXPLICIT_BREAK", "severity": "soft_warn",
                    "message": f"假断轨标记（{reason}），连拍路口禁止打 break_before",
                })
        elif index > 0:
            if dt == 0 and dist > 3.0:
                anomalies.append({
                    **info, "kind": "SAME_TIME_JUMP", "severity": "soft_warn",
                    "message": f"同秒异位 {dist:.1f} m",
                })
            elif dt > 0 and dist > 45.0 and speed > jump_limit:
                anomalies.append({
                    **info, "kind": "TELEPORT_JUMP", "severity": "soft_warn",
                    "message": f"跳变 {dist:.1f} m，速度 {speed:.1f} m/s",
                })
            elif dt > 0 and dist > 15.0 and speed > limit:
                anomalies.append({
                    **info, "kind": "OVERSPEED", "severity": "soft_warn",
                    "message": f"速度 {speed:.1f} m/s 超过 {mode} 上限 {limit} m/s",
                })
            elif mode != "fixed_pan" and dt > 0 and (
                dist > SPARSE_GAP_DIST_M
                or (dt > SPARSE_GAP_DT_SEC and dist > SPARSE_GAP_MIN_DIST_M)
            ):
                anomalies.append({
                    **info, "kind": "SPARSE_GAP", "severity": "soft_warn",
                    "message": f"点距 {dist:.1f} m / 时距 {dt:.1f} s 过稀，易切弯漏匹配",
                })
    return anomalies


def _check_local_start(data, local_dir, warnings):
    path = Path(local_dir) / "source_map.local.json"
    if not path.is_file():
        return
    try:
        local = common.load_json_strict(path)
        xy = local.get("start_xy", {}).get(data["video_id"])
        if xy is None:
            return
        if not isinstance(xy, list) or len(xy) != 2 or not all(map(_is_number, xy)):
            raise ValueError
        if math.dist(xy, common.extract_route_track(data)[0]["xy"]) > 350:
            warnings.append("本机提示：首点距视频粗定位超过 350 m，请人工核对")
    except (OSError, ValueError, AttributeError):
        warnings.append("本机提示：无法读取起点粗定位")


def validate_route(data, catalog=None, *, strict_physics=False, local_dir=None) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []
    if catalog is None:
        catalog = common.load_campus_catalog()
    if not isinstance(data, dict):
        return ["根: 必须是对象"], warnings
    schema_version = data.get("schema_version")
    v2 = schema_version == 2
    _check_object(data, "", ROOT_V2_REQUIRED if v2 else ROOT_REQUIRED,
                  ROOT_V2_ALLOWED if v2 else ROOT_ALLOWED, errors)
    if not _is_int(schema_version) or schema_version not in (1, 2):
        _add(errors, "schema_version", "必须为整数 1 或 2")
    if v2:
        version = data.get("edit_version", 1)
        if not _is_int(version) or version < 1:
            _add(errors, "edit_version", "必须为正整数")
        if "track_source" in data and data["track_source"] not in VALID_TRACK_SOURCES:
            _add(errors, "track_source", f"必须为 {'/'.join(VALID_TRACK_SOURCES)}")
    video_id = data.get("video_id")
    if not isinstance(video_id, str) or not common.VIDEO_ID_RE.fullmatch(video_id):
        _add(errors, "video_id", "必须匹配 vid-YYMMDD-小写短横线标识")
    title = data.get("title")
    if not isinstance(title, str):
        _add(errors, "title", "必须为字符串")
    elif not 4 <= len(title) <= 60:
        _add(errors, "title", "长度必须为 4–60 字")
    _validate_month(data.get("captured_month"), "captured_month", errors)
    duration = data.get("duration_sec")
    duration_ok = False
    if not _is_number(duration):
        _add(errors, "duration_sec", "必须为有限数字")
    elif duration <= 0:
        _add(errors, "duration_sec", "必须大于 0")
    else:
        duration_ok = True
        if abs(duration - round(duration, 1)) > 1e-7:
            _add(errors, "duration_sec", "必须为 0.1 的倍数")
    if v2:
        _validate_track(data.get("track"), duration, duration_ok, errors)
    districts = data.get("districts")
    if not isinstance(districts, list):
        _add(errors, "districts", "必须为数组")
    elif not districts:
        _add(errors, "districts", "不得为空")
    else:
        seen = set()
        for index, district in enumerate(districts):
            path = f"districts[{index}]"
            if not isinstance(district, str) or district not in tuple(common.VALID_DISTRICTS):
                _add(errors, path, f"未知片区 {district!r}")
            elif district in seen:
                _add(errors, path, "片区重复")
            else:
                seen.add(district)
    if data.get("capture_mode") not in tuple(common.VALID_CAPTURE_MODES):
        _add(errors, "capture_mode", "必须为 walk/bike/fixed_pan/mixed")
    if "time_of_day" in data and data.get("time_of_day") not in tuple(common.VALID_ROUTE_TIMES_OF_DAY):
        _add(errors, "time_of_day", "必须为 day/night/mixed")
    if data.get("overall_quality") not in tuple(common.VALID_OVERALL_QUALITIES):
        _add(errors, "overall_quality", "必须为 day_clear/backlight_shaky/night/mixed")
    if data.get("review_status") not in tuple(common.VALID_REVIEW_STATUSES):
        _add(errors, "review_status", "必须为 unverified/human_verified")
    if "gps_anchor_note" in data:
        note = data["gps_anchor_note"]
        if not isinstance(note, str):
            _add(errors, "gps_anchor_note", "必须为字符串")
        elif re.search(r"(?<!\d)(?:113|23)\.[0-9]{3,}", note):
            _add(errors, "gps_anchor_note", "不得包含原始经纬度")
    segments = data.get("segments")
    if not isinstance(segments, list) or not segments:
        _add(errors, "segments", "必须为非空数组")
    else:
        previous_start = None
        for index, segment in enumerate(segments):
            path = f"segments[{index}]"
            _validate_segment(
                segment, path, duration, duration_ok, catalog, errors, warnings, v2=v2)
            if not isinstance(segment, dict):
                continue
            seg_idx = segment.get("seg_idx")
            if _is_int(seg_idx) and seg_idx != index:
                _add(errors, f"{path}.seg_idx", f"必须连续递增，应为 {index}")
            t_start = segment.get("t_start")
            if _is_number(t_start):
                if previous_start is not None and t_start < previous_start - 1e-9:
                    _add(errors, f"{path}.t_start", "不得小于上一段的 t_start")
                previous_start = t_start
        if ("time_of_day" in data
                and data.get("time_of_day") in tuple(common.VALID_ROUTE_TIMES_OF_DAY)):
            actual_tods = {
                common.infer_segment_time_of_day(seg)
                for seg in segments
                if isinstance(seg, dict) and (
                    seg.get("time_of_day") in tuple(common.VALID_TIMES_OF_DAY)
                    or seg.get("quality") in tuple(common.VALID_SEGMENT_QUALITIES)
                )
            }
            if actual_tods:
                expected_route_tod = (
                    "mixed" if len(actual_tods) > 1 else next(iter(actual_tods))
                )
                if data["time_of_day"] != expected_route_tod:
                    _add(
                        errors, "time_of_day",
                        f"与各段实际时段集合不一致，应为 {expected_route_tod}",
                    )
    sources = data.get("sources_and_license")
    if _check_object(sources, "sources_and_license", SOURCES_REQUIRED,
                     SOURCES_ALLOWED, errors):
        if not _is_text(sources.get("road_basis")):
            _add(errors, "sources_and_license.road_basis", "必须为非空文本")
        if sources.get("license") != "CC-BY-4.0":
            _add(errors, "sources_and_license.license", "必须为 CC-BY-4.0")
    if data.get("review_status") == "human_verified" and isinstance(segments, list):
        for index, segment in enumerate(segments):
            if isinstance(segment, dict) and segment.get("review_status") == "unverified":
                warnings.append(
                    f"segments[{index}].review_status: 路线已人工复核但片段仍未复核")
    _scan_privacy(data, "", errors)
    if not errors:
        strict_report = (
            errors if strict_physics or data["review_status"] == "human_verified"
            else warnings
        )
        for issue in analyze_track_physics(data):
            kind = issue["kind"]
            if kind == "FALSE_EXPLICIT_BREAK":
                report = errors
            elif kind == "SPARSE_GAP":
                report = warnings
            else:
                report = strict_report
            _add(report, f"track[{issue['index']}]",
                 f"{kind} ({issue['t0']}–{issue['t1']}s) {issue['message']}")
        if local_dir:
            _check_local_start(data, local_dir, warnings)
    return errors, warnings


def _route_files(routes_path) -> list[Path]:
    path = Path(routes_path)
    if path.is_file():
        return [path]
    if path.is_dir():
        return sorted(path.glob("*.json"))
    return []


def _route_road_stats(data: dict) -> dict:
    raw_segments = data.get("segments")
    segments = [s for s in raw_segments if isinstance(s, dict)] if isinstance(raw_segments, list) else []
    raw_districts = data.get("districts")
    districts = {d for d in raw_districts if isinstance(d, str)} if isinstance(raw_districts, list) else set()
    null_count = 0
    bound_keys: set[str] = set()
    forward_keys: set[str] = set()
    reverse_keys: set[str] = set()
    for seg in segments:
        road = seg.get("road")
        if road is None:
            null_count += 1
            continue
        if not isinstance(road, dict):
            continue
        seg_key = road.get("segment_key")
        if not isinstance(seg_key, str):
            continue
        bound_keys.add(seg_key)
        direction = road.get("direction")
        if direction == "forward":
            forward_keys.add(seg_key)
        elif direction == "reverse":
            reverse_keys.add(seg_key)
    return {
        "segments": segments,
        "districts": districts,
        "total_segs": len(segments),
        "null_count": null_count,
        "bound_keys": bound_keys,
        "forward_keys": forward_keys,
        "reverse_keys": reverse_keys,
    }


def _route_track_stats(data: dict) -> dict:
    track = common.extract_route_track(data)
    valid_points: list[tuple[dict, tuple[float, float]]] = []
    for pt in track:
        if not isinstance(pt, dict):
            continue
        xy = pt.get("xy")
        if (isinstance(xy, list) and len(xy) == 2
                and _is_number(xy[0]) and _is_number(xy[1])
                and common.is_campus_xy(xy)):
            valid_points.append((pt, (float(xy[0]), float(xy[1]))))
    length_m = 0.0
    for (pt_a, xy_a), (pt_b, xy_b) in zip(valid_points, valid_points[1:]):
        t0 = pt_a.get("t_end_sec", pt_a.get("t_sec"))
        t1 = pt_b.get("t_sec")
        dt = (t1 - t0) if (_is_number(t0) and _is_number(t1)) else 0.0
        if pt_b.get("break_before") is True and dt > 0:
            continue
        length_m += math.dist(xy_a, xy_b)
    return {
        "point_count": len(valid_points),
        "start_xy": valid_points[0][1] if valid_points else None,
        "end_xy": valid_points[-1][1] if valid_points else None,
        "length_m": length_m,
    }


def _named_roads(segments: list[dict]) -> set[str]:
    names: set[str] = set()
    for seg in segments:
        road = seg.get("road")
        if not isinstance(road, dict):
            continue
        name = road.get("road_name")
        if isinstance(name, str):
            stripped = name.strip()
            if stripped and stripped != "未命名":
                names.add(stripped)
    return names


def _road_key_at(segment: dict) -> str | None:
    road = segment.get("road")
    if isinstance(road, dict) and isinstance(road.get("segment_key"), str):
        return road["segment_key"]
    return None


def _anchor_xy(segment: dict, index: int) -> tuple[float, float] | None:
    anchors = segment.get("anchors")
    if not isinstance(anchors, list) or not anchors:
        return None
    anchor = anchors[index]
    if not isinstance(anchor, dict):
        return None
    xy = anchor.get("xy")
    if (isinstance(xy, list) and len(xy) == 2
            and _is_number(xy[0]) and _is_number(xy[1])
            and common.is_campus_xy(xy)):
        return (float(xy[0]), float(xy[1]))
    return None


def _directed_bound_keys(segments: list[dict]) -> set[str]:
    keys: set[str] = set()
    for seg in segments:
        road = seg.get("road")
        if not isinstance(road, dict):
            continue
        seg_key = road.get("segment_key")
        if (isinstance(seg_key, str)
                and road.get("direction") in {"forward", "reverse"}):
            keys.add(seg_key)
    return keys


def _is_closed_loop_rt(segments: list[dict]) -> bool:
    if len(segments) < RT_LOOP_MIN_BOUND_PER_HALF * 2:
        return False
    mid = len(segments) // 2
    first_half = segments[:mid]
    second_half = segments[mid:]
    if (len(_directed_bound_keys(first_half)) < RT_LOOP_MIN_BOUND_PER_HALF
            or len(_directed_bound_keys(second_half)) < RT_LOOP_MIN_BOUND_PER_HALF):
        return False
    shared_names = _named_roads(first_half) & _named_roads(second_half)
    if not shared_names:
        return False
    first_key = _road_key_at(segments[0])
    last_key = _road_key_at(segments[-1])
    if first_key is not None and first_key == last_key:
        return True
    p_start = _anchor_xy(segments[0], 0)
    p_end = _anchor_xy(segments[-1], -1)
    if p_start is not None and p_end is not None:
        dist = math.hypot(p_end[0] - p_start[0], p_end[1] - p_start[1])
        return dist <= RT_LOOP_MAX_ENDPOINT_DIST_M
    return False


def _build_pair_candidates(
    pair_groups: dict[tuple[str, str], dict[str, list[tuple[Path, str, dict, str]]]]
) -> list[tuple[tuple[Path, str, dict, str], tuple[Path, str, dict, str]]]:
    pairs: list[tuple[tuple[Path, str, dict, str], tuple[Path, str, dict, str]]] = []
    seen_pairs: set[tuple[str, str, str, str]] = set()

    def add_pair(
        item_a: tuple[Path, str, dict, str],
        item_b: tuple[Path, str, dict, str],
    ) -> None:
        key = (str(item_a[0]), item_a[1], str(item_b[0]), item_b[1])
        if key in seen_pairs:
            return
        seen_pairs.add(key)
        pairs.append((item_a, item_b))

    for group_key in sorted(pair_groups):
        members = pair_groups[group_key]
        dirs = sorted(members)
        if len(dirs) != 2 or OPPOSITE_DIRECTIONS[dirs[0]] != dirs[1]:
            continue
        list_a = sorted(
            members[dirs[0]], key=lambda item: (item[3], item[1], str(item[0]))
        )
        list_b = sorted(
            members[dirs[1]], key=lambda item: (item[3], item[1], str(item[0]))
        )
        if not list_a or not list_b:
            continue
        matched_a: set[int] = set()
        matched_b: set[int] = set()
        # 优先按相同 suffix 一一配对
        for i, item_a in enumerate(list_a):
            for j, item_b in enumerate(list_b):
                if j in matched_b:
                    continue
                if item_a[3] == item_b[3]:
                    add_pair(item_a, item_b)
                    matched_a.add(i)
                    matched_b.add(j)
                    break
        # 剩余未匹配的跨版本对向文件逐对校验
        rem_a = [item for i, item in enumerate(list_a) if i not in matched_a]
        rem_b = [item for j, item in enumerate(list_b) if j not in matched_b]
        shared = min(len(rem_a), len(rem_b))
        for k in range(shared):
            add_pair(rem_a[k], rem_b[k])
        # 单边多出同向文件时与对端最新同组文件配对校验，不静默丢弃
        for item_a in rem_a[shared:]:
            add_pair(item_a, list_b[-1])
        for item_b in rem_b[shared:]:
            add_pair(list_a[-1], item_b)
    return pairs


def check_route_symmetry(entries: list[tuple[Path, dict]]) -> list[str]:
    """检查跨文件对向路线配对与单文件往返(-rt-)路线的绑路对称性。"""
    warnings: list[str] = []
    pair_groups: dict[
        tuple[str, str], dict[str, list[tuple[Path, str, dict, str]]]
    ] = {}
    for file_path, data in entries:
        video_id = data.get("video_id")
        if not isinstance(video_id, str):
            continue
        match = PAIR_VIDEO_ID_RE.match(video_id)
        if not match:
            continue
        direction = match.group("dir")
        group_key = (
            match.group("prefix"),
            PAIR_CANONICAL_DIRS[direction],
        )
        pair_groups.setdefault(group_key, {}).setdefault(direction, []).append(
            (file_path, video_id, data, match.group("suffix"))
        )

    paired_video_ids: set[str] = set()
    for item_a, item_b in _build_pair_candidates(pair_groups):
        file_a, vid_a, data_a, _ = item_a
        file_b, vid_b, data_b, _ = item_b
        paired_video_ids.add(vid_a)
        paired_video_ids.add(vid_b)

        stats_a = _route_road_stats(data_a)
        stats_b = _route_road_stats(data_b)

        only_da = sorted(stats_a["districts"] - stats_b["districts"])
        only_db = sorted(stats_b["districts"] - stats_a["districts"])
        if only_da or only_db:
            warnings.append(
                f"{file_a}: 双向对向配对({vid_a} ↔ {vid_b}) 片区不一致；"
                f"仅 {vid_a} 含 {only_da}，仅 {vid_b} 含 {only_db}"
            )

        both_v1 = (
            data_a.get("schema_version") == 1
            and data_b.get("schema_version") == 1
        )
        if both_v1:
            keys_a = stats_a["bound_keys"]
            keys_b = stats_b["bound_keys"]
            union = keys_a | keys_b
            if union:
                inter = keys_a & keys_b
                only_a = sorted(keys_a - keys_b)
                only_b = sorted(keys_b - keys_a)
                jaccard = len(inter) / len(union)
                if (jaccard < PAIR_MIN_SEGMENT_JACCARD
                        or len(only_a) > PAIR_MAX_UNIQUE_SEGMENTS_PER_SIDE
                        or len(only_b) > PAIR_MAX_UNIQUE_SEGMENTS_PER_SIDE):
                    warnings.append(
                        f"{file_a}: 双向对向配对({vid_a} ↔ {vid_b}) 绑路集合不对称"
                        f"（重合度 {len(inter)}/{len(union)}={jaccard:.2f}）；"
                        f"仅 {vid_a} 独有 {only_a}，仅 {vid_b} 独有 {only_b}"
                    )

            if stats_a["total_segs"] > 0 and stats_b["total_segs"] > 0:
                ratio_a = stats_a["null_count"] / stats_a["total_segs"]
                ratio_b = stats_b["null_count"] / stats_b["total_segs"]
                if (abs(ratio_a - ratio_b) >= PAIR_MAX_NULL_RATIO_DIFF
                        and abs(stats_a["null_count"] - stats_b["null_count"]) >= PAIR_MIN_NULL_COUNT_DIFF):
                    warnings.append(
                        f"{file_a}: 双向对向配对({vid_a} ↔ {vid_b}) 未绑路(road: null)比例失衡"
                        f"（{vid_a}: {stats_a['null_count']}/{stats_a['total_segs']}={ratio_a:.2f}，"
                        f"{vid_b}: {stats_b['null_count']}/{stats_b['total_segs']}={ratio_b:.2f}）"
                    )
        else:
            track_a = _route_track_stats(data_a)
            track_b = _route_track_stats(data_b)
            len_a, len_b = track_a["length_m"], track_b["length_m"]
            max_len = max(len_a, len_b)
            if (max_len > PAIR_MIN_TRACK_LEN_DIFF_M
                    and min(len_a, len_b) / max_len < PAIR_MIN_TRACK_LEN_RATIO
                    and abs(len_a - len_b) > PAIR_MIN_TRACK_LEN_DIFF_M):
                warnings.append(
                    f"{file_a}: 双向对向配对({vid_a} ↔ {vid_b}) 轨迹长度失衡"
                    f"（{vid_a}: {len_a:.1f} m，{vid_b}: {len_b:.1f} m）"
                )
            dir_match = PAIR_VIDEO_ID_RE.match(vid_a)
            is_ring = bool(
                dir_match and PAIR_CANONICAL_DIRS[dir_match.group("dir")] == "ring"
            )
            if (not is_ring
                    and track_a["start_xy"] and track_a["end_xy"]
                    and track_b["start_xy"] and track_b["end_xy"]):
                d_opp_1 = math.dist(track_a["start_xy"], track_b["end_xy"])
                d_opp_2 = math.dist(track_a["end_xy"], track_b["start_xy"])
                d_same_1 = math.dist(track_a["start_xy"], track_b["start_xy"])
                d_same_2 = math.dist(track_a["end_xy"], track_b["end_xy"])
                if d_opp_1 + d_opp_2 > d_same_1 + d_same_2 + 100.0:
                    warnings.append(
                        f"{file_a}: 双向对向配对({vid_a} ↔ {vid_b}) 轨迹疑似同向而非对向"
                        f"（起点↔对端终点 {d_opp_1:.1f} m，终点↔对端起点 {d_opp_2:.1f} m）"
                    )
                elif max(d_opp_1, d_opp_2) > PAIR_MAX_ENDPOINT_DIST_M:
                    warnings.append(
                        f"{file_a}: 双向对向配对({vid_a} ↔ {vid_b}) 起终点未对向衔接"
                        f"（起点↔对端终点 {d_opp_1:.1f} m，终点↔对端起点 {d_opp_2:.1f} m）"
                    )

    for file_path, data in entries:
        video_id = data.get("video_id")
        if (not isinstance(video_id, str)
                or video_id in paired_video_ids
                or not RT_VIDEO_ID_RE.search(video_id)):
            continue
        if data.get("schema_version") == 1:
            stats = _route_road_stats(data)
            forward_keys = stats["forward_keys"]
            reverse_keys = stats["reverse_keys"]
            if not forward_keys and not reverse_keys:
                continue
            if not forward_keys or not reverse_keys:
                present = "forward" if forward_keys else "reverse"
                missing = "reverse" if forward_keys else "forward"
                warnings.append(
                    f"{file_path}: 单文件往返({video_id}) 缺少折返方向"
                    f"（仅见 {present}，缺少 {missing}）"
                )
                continue
            inter = forward_keys & reverse_keys
            union = forward_keys | reverse_keys
            jaccard = len(inter) / len(union)
            if jaccard < RT_MIN_DIRECTION_JACCARD and not _is_closed_loop_rt(stats["segments"]):
                only_fwd = sorted(forward_keys - reverse_keys)
                only_rev = sorted(reverse_keys - forward_keys)
                warnings.append(
                    f"{file_path}: 单文件往返({video_id}) 去回程绑路覆盖脱节"
                    f"（重合度 {len(inter)}/{len(union)}={jaccard:.2f}）；"
                    f"仅 forward 独有 {only_fwd}，仅 reverse 独有 {only_rev}"
                )
            continue
        if data.get("capture_mode") == "fixed_pan":
            continue
        tstats = _route_track_stats(data)
        if (tstats["point_count"] >= 2 and tstats["length_m"] > 20.0
                and tstats["start_xy"] and tstats["end_xy"]):
            end_dist = math.dist(tstats["start_xy"], tstats["end_xy"])
            if (end_dist > RT_LOOP_MAX_ENDPOINT_DIST_M
                    or end_dist > tstats["length_m"] * RT_MAX_ENDPOINT_LEN_RATIO):
                warnings.append(
                    f"{file_path}: 单文件往返({video_id}) 轨迹起终点未闭合"
                    f"（起终点间距 {end_dist:.1f} m，轨迹总长 {tstats['length_m']:.1f} m，疑似缺少折返）"
                )
    return warnings


def validate_routes_dir(routes_path, catalog=None, *, strict_physics=False,
                        local_dir=None) -> tuple[list[str], list[str]]:
    catalog = catalog or common.load_campus_catalog()
    path = Path(routes_path)
    errors: list[str] = []
    warnings: list[str] = []
    if not path.exists():
        warnings.append(f"{path}: 路书路径不存在，按空集合处理")
        return errors, warnings
    seen: dict[str, Path] = {}
    parsed_entries: list[tuple[Path, dict]] = []
    for file_path in _route_files(path):
        try:
            data = common.load_json_strict(file_path)
        except Exception as exc:
            errors.append(f"{file_path}: 无法解析 JSON：{exc}")
            continue
        if isinstance(data, dict):
            video_id = data.get("video_id")
            if isinstance(video_id, str):
                if file_path.stem != video_id:
                    errors.append(f"{file_path}: video_id 与文件名不一致 {video_id}")
                if video_id in seen:
                    errors.append(
                        f"{file_path}: video_id 重复，已出现在 {seen[video_id]}")
                else:
                    seen[video_id] = file_path
        route_errors, route_warnings = validate_route(
            data, catalog, strict_physics=strict_physics, local_dir=local_dir)
        if not route_errors and data.get("schema_version") in (1, 2):
            parsed_entries.append((file_path, data))
        errors.extend(f"{file_path}: {message}" for message in route_errors)
        warnings.extend(f"{file_path}: {message}" for message in route_warnings)
    warnings.extend(check_route_symmetry(parsed_entries))
    return errors, warnings


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="校验五山实拍 L1 公开路书")
    parser.add_argument(
        "--routes",
        default=str(common.REPO_ROOT / "docs/progress/fieldwork/routes"),
        help="路书 JSON 文件或目录",
    )
    parser.add_argument(
        "--strict-warnings", action="store_true", help="将警告升级为错误")
    parser.add_argument("--strict-physics", action="store_true", help="草稿也禁止物理异常")
    parser.add_argument("--local-dir", help="仅本机读取起点粗定位提示")
    args = parser.parse_args(argv)
    try:
        catalog = common.load_campus_catalog()
    except Exception as exc:
        print(f"ERROR 底图目录读取失败: {exc}", file=sys.stderr)
        return 1
    files = _route_files(args.routes)
    errors, warnings = validate_routes_dir(args.routes, catalog, strict_physics=args.strict_physics,
                                           local_dir=args.local_dir)
    if args.strict_warnings:
        errors = errors + [f"警告升级: {message}" for message in warnings]
    for message in errors:
        print(f"ERROR {message}")
    for message in warnings:
        print(f"WARNING {message}")
    print(f"校验完成：{len(files)} 个文件，{len(errors)} 错误，{len(warnings)} 警告")
    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
