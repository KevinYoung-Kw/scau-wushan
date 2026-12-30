# SPDX-License-Identifier: MIT
"""五山老视频全自动视觉变速曲线与弯道对位引擎（三阶段物理受限时间同步）。

三阶段流水线：
1. 阶段 1（历史抽帧半格系统抢跑回拨）：修复旧版 ffmpeg `fps=...:round=near` 联系表
   系统偏早 `+interval / 2` 的问题，配合 `<local-dir>/sync_timing_state.json` 本机账本
   实现幂等防重复，并确保首尾点与物理速度严格合规。
2. 阶段 2（低分辨率视频视觉运动特征提取）：通过 `ffmpeg` 管道流式读取 160x90@4fps
   灰度帧（无临时文件），基于正则化 2D 相位相关提取水平偏航角速度代理 `omega_vis(t)`
   与去旋转对称外向扩张前进速率代理 `v_vis(t)`，叠加自适应底噪停顿检测与信心度保险丝。
3. 阶段 3（物理受限弯道对位 + 变速积分重分配 + 分段观察同步）：在 `±3.5s` 保守窗口内
   将明显弯道（`30° <= |Δyaw| <= 155°`）与 `omega_vis(t)` 符号一致峰值对位；随后按
   `v_eff(t)` 累计积分反解锚点间各中间点时刻，经精确箱式差分投影强制满足单调性与
   `validate.py` 全项物理速度/稀疏度门禁，并同步映射 `segments[]` 与 `observations[]`。

说明：模块顶层仅导入 Python 标准库及同目录 `common` / `validate`，支持在 `python3 -I`
隔离环境下导入与执行纯逻辑测试；`numpy` / `scipy` 仅在阶段 2 视觉提取函数内延迟导入。
"""

from __future__ import annotations

import argparse
import copy
import datetime as dt
import hashlib
import json
import math
import os
from pathlib import Path
import shutil
import statistics
import subprocess
import sys
import time
from typing import Callable

sys.path.insert(0, str(Path(__file__).resolve().parent))

import common
import validate


# ------------------------- 常量与物理契约 -------------------------

DEFAULT_VISION_FPS = 4.0
DEFAULT_VISION_WIDTH = 160
DEFAULT_VISION_HEIGHT = 90

STATE_FILENAME = "sync_timing_state.json"
MANIFEST_FILENAME = "manifest.local.json"

TURN_MIN_ANGLE_DEG = 30.0
TURN_MAX_ANGLE_DEG = 155.0  # 避开 ~180° 折返调头的左右手性数值奇异
TURN_MIN_CHORD_BIKE_M = 9.0
TURN_MIN_CHORD_WALK_M = 5.0
TURN_SEARCH_WINDOW_SEC = 3.5
TURN_MIN_WINDOW_SEC = 0.5
TURN_SNR_RATIO = 2.5
TURN_MIN_OMEGA_PX_S = 14.0
TURN_MIN_YAW_CONF = 0.25
TURN_OPP_DOMINANCE = 1.4
TURN_MIN_SHIFT_SEC = 0.2
TURN_SPEED_SAFETY_FACTOR = 0.80

REDIST_SPEED_SAFETY_FACTOR = 0.88  # 预留 0.1s 量化裕度，确保四舍五入后 <= 0.90 * limit
ESTIMATED_MAX_SHIFT_SEC = 3.5

PAUSE_MIN_DURATION_SEC = 2.0
PAUSE_MAX_OMEGA_PX_S = 12.0
PAUSE_MIN_FRAME_CONF = 0.40
PAUSE_FLOOR_FACTOR = 0.05

QUALITY_CONF_FACTOR = {
    "day_clear": 1.0,
    "backlight_shaky": 0.65,
    "night": 0.45,
}


# ------------------------- 通用纯标准库辅助 -------------------------

def _is_number(value) -> bool:
    return type(value) in (int, float) and math.isfinite(value)


def _round_t(value: float) -> float:
    return round(float(value), 1)


def _to_tick(value: float) -> int:
    return int(round(float(value) * 10.0))


def _from_tick(tick: int) -> float:
    return round(tick / 10.0, 1)


def _clamp(value: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, value))


def _clean_text(value) -> str:
    return value.strip() if isinstance(value, str) else ""


def _speed_limits_for_mode(capture_mode: str) -> tuple[float, float]:
    """返回 (常规超速上限, 跳变上限)，与 validate.py 保持完全一致。"""
    limit = float(validate.SPEED_LIMITS.get(capture_mode, 15.0))
    jump_limit = 8.0 if capture_mode == "walk" else 18.0
    return limit, jump_limit


def _turn_min_chord_for_mode(capture_mode: str) -> float:
    """按拍摄模式返回几何弯道候选点计算的最小弦长阈值（米）。"""
    if capture_mode in ("bike", "mixed"):
        return TURN_MIN_CHORD_BIKE_M
    return TURN_MIN_CHORD_WALK_M


def find_ffmpeg(explicit: str | Path | None = None) -> Path:
    """查找本机 ffmpeg 可执行文件（优先复用 common.find_ffmpeg，其次显式路径与 PATH）。"""
    common_finder = getattr(common, "find_ffmpeg", None)
    if callable(common_finder) and explicit is None:
        try:
            found_common = common_finder()
            if found_common:
                return Path(found_common)
        except Exception:
            pass
    if explicit:
        path = Path(explicit)
        if not path.is_file():
            raise FileNotFoundError(f"指定的 ffmpeg 不存在：{path}")
        return path
    found = shutil.which("ffmpeg")
    if found:
        return Path(found)
    for candidate in (
        "C:/ffmpeg/bin/ffmpeg.exe",
        "C:/Program Files/ffmpeg/bin/ffmpeg.exe",
        "C:/Program Files (x86)/ffmpeg/bin/ffmpeg.exe",
    ):
        path = Path(candidate)
        if path.is_file():
            return path
    raise FileNotFoundError("未找到 ffmpeg，请安装 ffmpeg 或使用 --ffmpeg 指定可执行文件")


def compute_track_hash(route: dict) -> str:
    """计算路书时长与轨迹点列的确定性 SHA-256 指纹（用于本机幂等账本）。"""
    payload = {
        "video_id": route.get("video_id"),
        "duration_sec": route.get("duration_sec"),
        "track": common.extract_route_track(route),
    }
    raw = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return "sha256:" + hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _atomic_write_json_lf(path: Path, data: dict) -> None:
    """以 UTF-8 + LF 行尾原子写回 JSON 文件。"""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(data, ensure_ascii=False, allow_nan=False, indent=2) + "\n"
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    tmp_path = path.with_name(f".{path.name}.tmp.{os.getpid()}")
    try:
        tmp_path.write_text(text, encoding="utf-8", newline="\n")
        os.replace(tmp_path, path)
    except Exception:
        if tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass
        raise


def load_manifest(local_dir: Path | None) -> dict:
    """加载本机 manifest.local.json（纯本机读取，绝不写入公开路书）。"""
    if local_dir is None:
        return {}
    path = Path(local_dir) / MANIFEST_FILENAME
    if not path.is_file():
        return {}
    data = common.load_json_strict(path)
    if not isinstance(data, dict) or not isinstance(data.get("videos"), dict):
        return {}
    return data


def resolve_video_path(
    local_dir: Path | None,
    video_id: str,
    manifest: dict,
    override: str | Path | None = None,
) -> Path | None:
    """解析本机预览片或指定视频路径（禁止路径越出本机素材目录）。"""
    if override:
        path = Path(override).resolve()
        if not path.is_file():
            raise FileNotFoundError(f"指定的视频文件不存在：{override}")
        return path
    if local_dir is None:
        return None
    entry = (manifest.get("videos") or {}).get(video_id)
    if isinstance(entry, dict) and entry.get("media_relpath"):
        relpath = str(entry["media_relpath"])
        candidate = (Path(local_dir) / relpath).resolve()
        try:
            candidate.relative_to(Path(local_dir).resolve())
        except ValueError as exc:
            raise ValueError("manifest 的 media_relpath 必须位于本机素材目录内") from exc
        if candidate.is_file():
            return candidate
    fallback = Path(local_dir) / "videos" / f"{video_id}.mp4"
    return fallback.resolve() if fallback.is_file() else None


def load_sync_state(local_dir: Path | None) -> dict:
    """加载本机幂等同步状态账本 `<local-dir>/sync_timing_state.json`。"""
    if local_dir is None:
        return {"schema_version": 1, "routes": {}}
    path = Path(local_dir) / STATE_FILENAME
    if not path.is_file():
        return {"schema_version": 1, "routes": {}}
    data = common.load_json_strict(path)
    if not isinstance(data, dict):
        return {"schema_version": 1, "routes": {}}
    routes = data.get("routes")
    if not isinstance(routes, dict):
        routes = {}
    return {"schema_version": 1, "routes": dict(routes)}


def save_sync_state(local_dir: Path, state: dict) -> Path:
    """原子保存本机幂等同步状态账本（仅在 --apply 模式调用）。"""
    path = Path(local_dir) / STATE_FILENAME
    payload = {
        "schema_version": 1,
        "routes": dict(sorted((state.get("routes") or {}).items())),
    }
    _atomic_write_json_lf(path, payload)
    return path


def _segment_quality_spans(route: dict) -> list[tuple[float, float, str]]:
    spans: list[tuple[float, float, str]] = []
    for seg in route.get("segments") or []:
        if not isinstance(seg, dict):
            continue
        t0, t1 = seg.get("t_start"), seg.get("t_end")
        qual = seg.get("quality") or route.get("overall_quality") or "day_clear"
        if _is_number(t0) and _is_number(t1) and t1 > t0:
            if qual not in QUALITY_CONF_FACTOR:
                qual = "night" if seg.get("time_of_day") == "night" else "day_clear"
            spans.append((float(t0), float(t1), qual))
    return spans


# ------------------------- 物理合规约束与箱式差分投影 -------------------------

def _edge_dt_bounds_ticks(
    prev_pt: dict,
    curr_pt: dict,
    orig_prev_pt: dict,
    orig_curr_pt: dict,
    *,
    capture_mode: str,
    speed_factor: float = REDIST_SPEED_SAFETY_FACTOR,
) -> tuple[int, int]:
    """计算边 (prev -> curr) 在 0.1s 整数刻度下的物理安全时距上下界 [dt_min, dt_max]。"""
    orig_t0 = float(orig_prev_pt.get("t_end_sec", orig_prev_pt["t_sec"]))
    orig_t1 = float(orig_curr_pt["t_sec"])
    orig_dt = max(0.0, orig_t1 - orig_t0)
    orig_dt_tick = _to_tick(orig_dt)
    dist = math.dist(prev_pt["xy"], curr_pt["xy"])

    if curr_pt.get("break_before") is True:
        min_tick = 1 if orig_dt_tick > 0 else 0
        return min_tick, 10**9

    # 仅原轨迹同秒且位移 <= 3m 时才允许 dt=0，否则强制严格单调递增（>= 0.1s）
    if orig_dt_tick == 0 and dist <= 3.0:
        min_sec = 0.0
    else:
        min_sec = 0.1

    speed_limit, jump_limit = _speed_limits_for_mode(capture_mode)
    safe_speed = speed_limit * speed_factor
    safe_jump = jump_limit * speed_factor

    if dist > 15.0 and safe_speed > 0:
        min_sec = max(min_sec, dist / safe_speed)
    if dist > 45.0 and safe_jump > 0:
        min_sec = max(min_sec, dist / safe_jump)

    min_tick = int(math.ceil(min_sec * 10.0 - 1e-9)) if min_sec > 0 else 0
    # 若原路书该边本身已比安全下限更紧，绝不人为制造不可行约束，退守原时距下限
    if orig_dt_tick < min_tick:
        min_tick = orig_dt_tick

    # 防止在非 fixed_pan 模式下因变速拉伸把正常边拉出新的 SPARSE_GAP (>30s 且 dist>10m)
    max_tick = 10**9
    if (capture_mode != "fixed_pan"
            and dist > validate.SPARSE_GAP_MIN_DIST_M
            and orig_dt <= validate.SPARSE_GAP_DT_SEC + 1e-9):
        max_tick = max(min_tick, _to_tick(validate.SPARSE_GAP_DT_SEC) - 1)

    return min_tick, max_tick


def _project_monotonic_box_ticks(
    target_ticks: list[int],
    start_tick: int,
    end_tick: int,
    min_dts: list[int],
    max_dts: list[int],
) -> list[int]:
    """在固定起止刻度下，将中间点目标刻度投影至满足 min_dts[k] <= tau[k]-tau[k-1] <= max_dts[k]。

    `target_ticks` 长度 m = 段内中间点数；`min_dts` / `max_dts` 长度 m + 1（段内全部边）。
    返回长度 m 的合法整数刻度列表。
    """
    m = len(target_ticks)
    if m == 0:
        return []
    edges = m + 1
    total = end_tick - start_tick
    if total < 0:
        return [start_tick] * m

    eff_min = list(min_dts)
    eff_max = list(max_dts)
    sum_min = sum(eff_min)
    if sum_min > total:
        # 极端紧密跨段：按比例收缩 min_dt，仍尽量保持每边 >= 1 tick（若有槽位）
        if total >= edges:
            eff_min = [1] * edges
            rem = total - edges
            extra = [max(0, x - 1) for x in min_dts]
            sum_extra = sum(extra)
            if sum_extra > 0 and rem > 0:
                for k in range(edges):
                    eff_min[k] += int(rem * extra[k] / sum_extra)
        else:
            eff_min = [0] * edges
            for k in range(total):
                eff_min[k] = 1
        sum_min = sum(eff_min)

    for k in range(edges):
        if eff_max[k] < eff_min[k]:
            eff_max[k] = eff_min[k]

    if sum(eff_max) < total:
        # 无法满足稀疏上界时放开 max_dt（保留原段几何，优先保证单调与不超速）
        eff_max = [10**9] * edges

    # 预计算每个节点的全局可行区间 [lo[k], hi[k]]（k = 0..edges）
    pref_min = [0] * (edges + 1)
    pref_max = [0] * (edges + 1)
    for k in range(edges):
        pref_min[k + 1] = pref_min[k] + eff_min[k]
        pref_max[k + 1] = min(10**9, pref_max[k] + eff_max[k])

    suff_min = [0] * (edges + 1)
    suff_max = [0] * (edges + 1)
    for k in range(edges - 1, -1, -1):
        suff_min[k] = suff_min[k + 1] + eff_min[k]
        suff_max[k] = min(10**9, suff_max[k + 1] + eff_max[k])

    lo = [
        max(start_tick + pref_min[k], end_tick - suff_max[k])
        for k in range(edges + 1)
    ]
    hi = [
        min(end_tick - suff_min[k], start_tick + pref_max[k])
        for k in range(edges + 1)
    ]

    # 双向投影并取中值后再做一次精确前向可行化，消除单向偏置
    fwd = [start_tick] + [0] * m + [end_tick]
    for k in range(1, edges):
        low_k = max(lo[k], fwd[k - 1] + eff_min[k - 1])
        high_k = min(hi[k], fwd[k - 1] + eff_max[k - 1])
        fwd[k] = max(low_k, min(high_k, target_ticks[k - 1]))

    bwd = [start_tick] + [0] * m + [end_tick]
    for k in range(edges - 1, 0, -1):
        low_k = max(lo[k], bwd[k + 1] - eff_max[k])
        high_k = min(hi[k], bwd[k + 1] - eff_min[k])
        bwd[k] = max(low_k, min(high_k, target_ticks[k - 1]))

    blended = [int(round(0.5 * (fwd[k] + bwd[k]))) for k in range(1, edges)]
    final = [start_tick] + [0] * m + [end_tick]
    for k in range(1, edges):
        low_k = max(lo[k], final[k - 1] + eff_min[k - 1])
        high_k = min(hi[k], final[k - 1] + eff_max[k - 1])
        final[k] = max(low_k, min(high_k, blended[k - 1]))
    return final[1:-1]


def enforce_track_physics(
    track: list[dict],
    orig_track: list[dict],
    *,
    capture_mode: str,
    duration_sec: float,
    speed_factor: float = REDIST_SPEED_SAFETY_FACTOR,
) -> tuple[list[dict], int]:
    """对整条轨迹做硬单调性与物理上限后处理，返回 (合规轨迹, 调整点数)。"""
    n = len(track)
    if n == 0:
        return [], 0
    dur_tick = _to_tick(duration_sec)
    result = copy.deepcopy(track)

    # 先转为整数 0.1s 刻度数组
    starts = [_to_tick(pt["t_sec"]) for pt in result]
    has_dwell = ["t_end_sec" in pt and _is_number(pt["t_end_sec"]) for pt in result]
    ends = [
        _to_tick(pt["t_end_sec"]) if has_dwell[i] else starts[i]
        for i, pt in enumerate(result)
    ]
    orig_starts = list(starts)
    orig_ends = list(ends)

    # 计算每条边的最小合法刻度
    min_dts = [0]
    for i in range(1, n):
        min_dt, _ = _edge_dt_bounds_ticks(
            result[i - 1], result[i], orig_track[i - 1], orig_track[i],
            capture_mode=capture_mode, speed_factor=speed_factor,
        )
        min_dts.append(min_dt)

    # 基本范围钳制 [0, dur_tick]
    for i in range(n):
        starts[i] = max(0, min(dur_tick, starts[i]))
        ends[i] = max(starts[i], min(dur_tick, ends[i]))

    # 反向传播：解决尾部压扁导致的超速/非单调，优先保留驻留时长，空间不足时平滑收缩
    for i in range(n - 2, -1, -1):
        max_allowed_end = starts[i + 1] - min_dts[i + 1]
        if ends[i] > max_allowed_end:
            deficit = ends[i] - max_allowed_end
            ends[i] = max(0, max_allowed_end)
            if starts[i] > ends[i]:
                starts[i] = ends[i]
            elif has_dwell[i]:
                # 同步把起点尽量前移以保留驻留，但不得越界
                starts[i] = max(0, starts[i] - deficit)
                if starts[i] > ends[i]:
                    starts[i] = ends[i]

    # 正向传播：确保每条边严格满足 starts[i] >= ends[i-1] + min_dts[i]
    for i in range(1, n):
        min_allowed_start = ends[i - 1] + min_dts[i]
        if starts[i] < min_allowed_start:
            shift = min_allowed_start - starts[i]
            starts[i] = min(dur_tick, min_allowed_start)
            if has_dwell[i]:
                ends[i] = min(dur_tick, max(starts[i], ends[i] + shift))
            else:
                ends[i] = starts[i]

    # 若正向推挤顶到 duration_sec，再做一次温和反向回拉（可压缩驻留）
    if ends[-1] > dur_tick:
        ends[-1] = dur_tick
    if starts[-1] > ends[-1]:
        starts[-1] = ends[-1]
    for i in range(n - 2, -1, -1):
        max_end = starts[i + 1] - min_dts[i + 1]
        if ends[i] > max_end:
            ends[i] = max(0, max_end)
            if starts[i] > ends[i]:
                starts[i] = ends[i]

    # 若原首点为 0.0，确保首点保持 0.0
    if _to_tick(orig_track[0]["t_sec"]) == 0:
        starts[0] = 0
        if ends[0] < 0:
            ends[0] = 0

    adjusted = 0
    for i, pt in enumerate(result):
        if starts[i] != orig_starts[i] or ends[i] != orig_ends[i]:
            adjusted += 1
        pt["t_sec"] = _from_tick(starts[i])
        if has_dwell[i]:
            if ends[i] > starts[i]:
                pt["t_end_sec"] = _from_tick(ends[i])
            else:
                pt.pop("t_end_sec", None)
        else:
            pt.pop("t_end_sec", None)

    return result, adjusted


# ------------------------- 阶段 1：半格系统抢跑回拨 -------------------------

def determine_half_step(
    route: dict,
    manifest_entry: dict | None = None,
    *,
    force: bool = False,
) -> tuple[float, str]:
    """确定旧版 round=near 联系表的半格偏早回拨秒数与依据来源。

    当 `manifest_entry.thumb_timestamp_mode == "exact"` 且未强制 (`force=False`) 时，
    表明联系表已按新流程精确对齐，返回 `(0.0, "manifest_exact")` 以跳过半格回拨。
    """
    if isinstance(manifest_entry, dict):
        ts_mode = _clean_text(manifest_entry.get("thumb_timestamp_mode"))
        if ts_mode == "exact" and not force:
            return 0.0, "manifest_exact"
        interval = manifest_entry.get("thumb_interval_sec")
        if _is_number(interval) and float(interval) > 0:
            return _round_t(float(interval) / 2.0), f"manifest(interval={interval}s)"
    mode = route.get("capture_mode", "walk")
    duration = float(route.get("duration_sec", 0.0))
    if mode == "bike" or (duration > 0 and duration < 60.0):
        return 1.0, f"fallback(mode={mode})"
    return 2.0, f"fallback(mode={mode})"


def decide_half_step(
    route: dict,
    *,
    manifest_entry: dict | None = None,
    ledger_entry: dict | None = None,
    skip_half_step: bool = False,
    force_half_step: bool = False,
) -> tuple[bool, float, str]:
    """综合三道防重复硬锁判定是否执行阶段 1 半格回拨，返回 (apply_hs, half_step_sec, reason)。"""
    if skip_half_step:
        return False, 0.0, "显式 --skip-half-step"

    if force_half_step:
        hs_sec, hs_source = determine_half_step(route, manifest_entry, force=True)
        return hs_sec > 0, hs_sec, f"显式 --force-half-step ({hs_source})"

    hs_sec, hs_source = determine_half_step(route, manifest_entry, force=False)
    if hs_source == "manifest_exact" or hs_sec <= 0:
        return False, 0.0, "manifest_exact"

    if isinstance(ledger_entry, dict):
        current_hash = compute_track_hash(route)
        recorded_post_hash = ledger_entry.get("post_hash") or ledger_entry.get("post_sync_track_hash")
        hash_matched = bool(recorded_post_hash and current_hash == recorded_post_hash)
        applied_flag = ledger_entry.get("half_step_applied") is True
        if hash_matched and applied_flag:
            return False, 0.0, "本机账本已记录 half_step_applied 且当前路书哈希与 post_hash 一致，自动跳过"
        if hash_matched:
            return False, 0.0, "当前路书哈希与本机账本 post_hash 一致，自动跳过重复半格回拨"
        if applied_flag:
            return False, 0.0, "本机账本已记录半格回拨（half_step_applied=true），自动跳过"

    return True, hs_sec, hs_source


def apply_half_step_to_track(
    track: list[dict],
    *,
    half_step_sec: float,
    capture_mode: str,
    duration_sec: float,
) -> tuple[list[dict], dict]:
    """对轨迹执行阶段 1 半格抢跑回拨（纯函数，不修改输入）。

    边界规则：
    - 若首点 `t_sec == 0.0`：保持首点 `t_sec = 0.0` 覆盖片头；若首点带 `t_end_sec`，
      离开时刻回拨 `+half_step_sec`（因为离开时刻同样在旧联系表上打卡）。
    - 其余后续点整体 `+half_step_sec`。
    - 若原末点已落在片尾 `duration_sec`（无 `t_end_sec`），将其平滑钳制在 `duration_sec`；
      若末点带 `t_end_sec == duration_sec`，仅 `t_sec` 回拨、`t_end_sec` 保持 `duration_sec`。
    - 末尾经 `enforce_track_physics` 反向平滑回拉，杜绝尾部挤压造成的假超速或同秒跳变。
    """
    if not track or half_step_sec <= 0:
        return copy.deepcopy(track), {"applied": False, "half_step_sec": 0.0, "clamped_tail": 0}

    orig_track = copy.deepcopy(track)
    shifted = copy.deepcopy(track)
    dur_tick = _to_tick(duration_sec)
    hs_tick = _to_tick(half_step_sec)
    clamped_tail = 0

    for i, pt in enumerate(shifted):
        t_tick = _to_tick(pt["t_sec"])
        orig_end_tick = _to_tick(pt["t_end_sec"]) if _is_number(pt.get("t_end_sec")) else None

        if i == 0 and t_tick == 0:
            new_t = 0
        else:
            new_t = t_tick + hs_tick
            if new_t > dur_tick:
                new_t = dur_tick
                clamped_tail += 1

        pt["t_sec"] = _from_tick(new_t)
        if orig_end_tick is not None:
            if i == len(shifted) - 1 and orig_end_tick >= dur_tick:
                new_end = dur_tick
            else:
                new_end = orig_end_tick + hs_tick
                if new_end > dur_tick:
                    new_end = dur_tick
                    clamped_tail += 1
            if new_end > new_t:
                pt["t_end_sec"] = _from_tick(new_end)
            else:
                pt.pop("t_end_sec", None)

    safe_track, physics_adjusted = enforce_track_physics(
        shifted,
        orig_track,
        capture_mode=capture_mode,
        duration_sec=duration_sec,
        speed_factor=REDIST_SPEED_SAFETY_FACTOR,
    )
    return safe_track, {
        "applied": True,
        "half_step_sec": _round_t(half_step_sec),
        "clamped_tail": clamped_tail,
        "physics_adjusted": physics_adjusted,
    }


# ------------------------- 阶段 2：视觉光流/运动特征提取 -------------------------

def _import_vision_deps():
    """延迟导入 numpy 与 scipy，确保 python3 -I 下纯逻辑测试与导入零报错。"""
    try:
        import numpy as np
        from scipy import ndimage
    except ImportError as exc:
        raise RuntimeError(
            "阶段 2 视觉运动特征提取需要 numpy 和 scipy；"
            "请使用已安装第三方包的 Python 解释器（避免带 -I 隔离用户包），"
            "或安装 numpy/scipy 后重试。"
        ) from exc
    return np, ndimage


def _read_exact(stream, size: int) -> bytes:
    chunks: list[bytes] = []
    remaining = size
    while remaining > 0:
        data = stream.read(remaining)
        if not data:
            break
        chunks.append(data)
        remaining -= len(data)
    return b"".join(chunks)


def _phase_corr_batch(np, a, b, win, max_dx: int, max_dy: int):
    """批量正则化 2D 频域相位相关（soft-PHAT），返回 (dx, dy, quality)。

    物理方向约定（关键）：
    - 输入 a = I_k，b = I_{k+1}，形状均为 (N, H, W)。
    - 定义 dx 为同一景物特征从 I_k 到 I_{k+1} 的图像水平像素位移：I_{k+1}(x + dx) ≈ I_k(x)。
      * 镜头向右转（顺时针偏航） -> 景物向左移 -> dx < 0
      * 镜头向左转（逆时针偏航） -> 景物向右移 -> dx > 0
    - 互功率谱采用 cross = FFT(b) * conj(FFT(a))，其逆变换在 +dx 处取得峰值。
    - 软正则化项 reg = 0.20 * mean(|cross|) + 1e-4 可抑制夜景暗部纯噪声谱放大。
    """
    n_batch, hb, wb = a.shape
    a_mean = a.mean(axis=(-2, -1), keepdims=True)
    b_mean = b.mean(axis=(-2, -1), keepdims=True)
    a0 = a - a_mean
    b0 = b - b_mean
    std_a = np.sqrt(np.mean(a0 * a0, axis=(-2, -1)))
    std_b = np.sqrt(np.mean(b0 * b0, axis=(-2, -1)))

    fa = np.fft.rfft2(a0 * win, axes=(-2, -1))
    fb = np.fft.rfft2(b0 * win, axes=(-2, -1))
    cross = fb * np.conj(fa)
    mag = np.abs(cross)
    reg = 0.20 * np.mean(mag, axis=(-2, -1), keepdims=True) + 1e-4
    r_spec = cross / (mag + reg)
    corr = np.fft.irfft2(r_spec, s=(hb, wb), axes=(-2, -1))

    eff_dy = min(max_dy, (hb - 1) // 2)
    eff_dx = min(max_dx, (wb - 1) // 2)
    y_idx = np.arange(-eff_dy, eff_dy + 1) % hb
    x_idx = np.arange(-eff_dx, eff_dx + 1) % wb
    win_corr = corr[:, y_idx[:, None], x_idx[None, :]]  # (N, 2*eff_dy+1, 2*eff_dx+1)

    width_w = 2 * eff_dx + 1
    height_w = 2 * eff_dy + 1
    flat = win_corr.reshape(n_batch, -1)
    best_flat = np.argmax(flat, axis=1)
    py = best_flat // width_w
    px = best_flat % width_w
    idx_n = np.arange(n_batch)
    c0 = win_corr[idx_n, py, px]

    # 亚像素抛物线拟合（X 轴）
    px_m = np.clip(px - 1, 0, width_w - 1)
    px_p = np.clip(px + 1, 0, width_w - 1)
    cx_m = win_corr[idx_n, py, px_m]
    cx_p = win_corr[idx_n, py, px_p]
    denom_x = cx_m - 2.0 * c0 + cx_p
    valid_x = (px > 0) & (px < width_w - 1) & (denom_x < -1e-9)
    sub_x = np.where(
        valid_x,
        np.clip(0.5 * (cx_m - cx_p) / np.where(valid_x, denom_x, -1.0), -0.5, 0.5),
        0.0,
    )

    # 亚像素抛物线拟合（Y 轴）
    py_m = np.clip(py - 1, 0, height_w - 1)
    py_p = np.clip(py + 1, 0, height_w - 1)
    cy_m = win_corr[idx_n, py_m, px]
    cy_p = win_corr[idx_n, py_p, px]
    denom_y = cy_m - 2.0 * c0 + cy_p
    valid_y = (py > 0) & (py < height_w - 1) & (denom_y < -1e-9)
    sub_y = np.where(
        valid_y,
        np.clip(0.5 * (cy_m - cy_p) / np.where(valid_y, denom_y, -1.0), -0.5, 0.5),
        0.0,
    )

    dx = (px - eff_dx).astype(np.float32) + sub_x.astype(np.float32)
    dy = (py - eff_dy).astype(np.float32) + sub_y.astype(np.float32)

    # 峰旁瓣比 (PSR) + 空间纹理有效性 -> 质量得分 [0, 1]
    mean_c = np.mean(flat, axis=1)
    std_c = np.std(flat, axis=1) + 1e-6
    psr = (c0 - mean_c) / std_c
    tex_ok = (std_a >= 3.0) & (std_b >= 3.0)
    quality = np.where(tex_ok, np.clip((psr - 2.5) / 8.0, 0.0, 1.0), 0.0).astype(np.float32)
    dx = np.where(tex_ok, dx, 0.0)
    dy = np.where(tex_ok, dy, 0.0)
    return dx, dy, quality


def _shift_frames_x(np, frames, dx_px):
    """对 frames (M, H, W) 沿水平方向按 +dx_px 采样（即消除全局水平位移 dx_px）。

    验证：若景物从 I_k 到 I_{k+1} 右移了 +dx，则 I_{k+1}(x + dx) ≈ I_k(x)，
    故采样 x_sample = x + dx_px 即可把 I_{k+1} 对齐回 I_k，剔除纯转向甩镜头。
    """
    m, h, w = frames.shape
    base_x = np.arange(w, dtype=np.float32)[None, :]
    sample_x = np.clip(base_x + dx_px[:, None], 0.0, float(w - 1) - 1e-4)
    x0 = np.floor(sample_x).astype(np.int32)
    x1 = np.minimum(x0 + 1, w - 1)
    frac = (sample_x - x0)[:, None, :]
    batch_idx = np.arange(m)[:, None, None]
    y_idx = np.arange(h)[None, :, None]
    return (1.0 - frac) * frames[batch_idx, y_idx, x0[:, None, :]] + frac * frames[batch_idx, y_idx, x1[:, None, :]]


def _make_hann2d(np, h: int, w: int):
    wy = np.hanning(h).astype(np.float32) if h > 2 else np.ones(h, dtype=np.float32)
    wx = np.hanning(w).astype(np.float32) if w > 2 else np.ones(w, dtype=np.float32)
    return (wy[:, None] * wx[None, :])[None, :, :]


def _vision_vf_filter(fps: float, width: int, height: int) -> str:
    """构造与 extract_l1.py 完全同口径的精确抽帧 + 缩放滤镜（第 k 帧精确对齐 k / fps）。"""
    fps_str = f"{fps:.6g}"
    return f"setpts=PTS-STARTPTS,fps={fps_str}:start_time=0:round=up,scale={width}:{height}:flags=area"


def extract_visual_motion(
    video_path: Path,
    *,
    fps: float = DEFAULT_VISION_FPS,
    width: int = DEFAULT_VISION_WIDTH,
    height: int = DEFAULT_VISION_HEIGHT,
    ffmpeg_path: Path | None = None,
    capture_mode: str = "bike",
    segment_qualities: list[tuple[float, float, str]] | None = None,
) -> dict:
    """从本地视频通过 ffmpeg 管道提取低分辨率偏航角速度与前景变速曲线（无临时文件）。

    返回纯 Python 数值字典，供阶段 3 纯逻辑模块消费：
    - `fps`, `frame_count`, `t_sec` (每帧对中心时刻 `(k + 0.5) / fps`，第 `k` 帧精确对齐 `k / fps`)
    - `omega_vis` (px/s，`+` 左转 / `-` 右转，与校园 ENU 坐标 `Δyaw` 符号一致)
    - `v_raw`, `v_norm`, `v_eff` (有效相对速率曲线，已含停顿抑制与信心度混合)
    - `conf` (逐样本信心度 `∈ [0, 1]`)
    - `mean_conf`, `mean_luma`, `pause_windows`, `elapsed_sec`
    """
    np, ndimage = _import_vision_deps()
    ffmpeg_bin = find_ffmpeg(ffmpeg_path)
    video_path = Path(video_path)
    if not video_path.is_file():
        raise FileNotFoundError(f"视频文件不存在：{video_path}")

    t_wall_start = time.perf_counter()
    cmd = [
        str(ffmpeg_bin),
        "-hide_banner",
        "-loglevel", "error",
        "-i", str(video_path),
        "-an", "-sn", "-dn",
        "-vf", _vision_vf_filter(fps, width, height),
        "-pix_fmt", "gray",
        "-f", "rawvideo",
        "pipe:1",
    ]

    # 空间 ROI 规划（严格按画面比例自适应，默认 160x90）
    yaw_y0 = int(round(height * 0.15))
    yaw_y1 = int(round(height * 0.65))
    n_yaw_bands = 5
    yaw_band_h = max(6, (yaw_y1 - yaw_y0) // n_yaw_bands)
    yaw_y_end = yaw_y0 + yaw_band_h * n_yaw_bands
    yaw_x0 = int(round(width * 0.05))
    yaw_x1 = int(round(width * 0.95))
    yaw_w = yaw_x1 - yaw_x0
    yaw_max_dx = max(8, int(round(width * 0.25)))  # ~40px @ 160w
    yaw_max_dy = min(3, max(1, yaw_band_h // 3))

    # 两侧扩张光流带：左 5%..35%、右 65%..95%，垂直 25%..85% 切 3 块
    side_y0 = int(round(height * 0.25))
    side_y1 = int(round(height * 0.85))
    n_side_bands = 3
    side_band_h = max(8, (side_y1 - side_y0) // n_side_bands)
    side_y_end = side_y0 + side_band_h * n_side_bands
    left_x0, left_x1 = int(round(width * 0.05)), int(round(width * 0.35))
    right_x0, right_x1 = int(round(width * 0.65)), int(round(width * 0.95))
    side_w = min(left_x1 - left_x0, right_x1 - right_x0)
    left_x1 = left_x0 + side_w
    right_x0 = right_x1 - side_w
    side_max_dx = max(6, min(20, side_w // 2 - 2))
    side_max_dy = max(3, min(6, side_band_h // 3))

    # 底部路面/地面条带：垂直 68%..94%、水平 20%..80%（辅助步行/室内前进感知）
    floor_y0, floor_y1 = int(round(height * 0.68)), int(round(height * 0.94))
    floor_x0, floor_x1 = int(round(width * 0.20)), int(round(width * 0.80))
    floor_h = max(8, floor_y1 - floor_y0)
    floor_y1 = min(height, floor_y0 + floor_h)
    floor_h = floor_y1 - floor_y0
    floor_w = floor_x1 - floor_x0
    floor_max_dx = max(6, min(14, floor_w // 4))
    floor_max_dy = max(4, min(8, floor_h // 3))

    # 预计算 2D Hann 窗
    win_yaw = _make_hann2d(np, yaw_band_h, yaw_w)
    win_side = _make_hann2d(np, side_band_h, side_w)
    win_floor = _make_hann2d(np, floor_h, floor_w)

    # 补偿帧只需覆盖 min(side_y0, floor_y0) .. max(side_y_end, floor_y1)
    comp_y0 = min(side_y0, floor_y0)
    comp_y1 = max(side_y_end, floor_y1)

    frame_bytes = width * height
    chunk_frames = 256
    chunk_bytes = chunk_frames * frame_bytes

    dx_list: list = []
    yaw_q_list: list = []
    expand_list: list = []
    block_disp_list: list = []
    floor_dy_list: list = []
    grad_flow_list: list = []
    side_q_list: list = []
    luma_mean_list: list = []
    luma_std_list: list = []
    total_frames = 0

    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    assert proc.stdout is not None and proc.stderr is not None
    prev_tail = None
    try:
        while True:
            raw = _read_exact(proc.stdout, chunk_bytes)
            if not raw:
                break
            usable = (len(raw) // frame_bytes) * frame_bytes
            if usable == 0:
                break
            arr = np.frombuffer(raw[:usable], dtype=np.uint8).reshape(-1, height, width).astype(np.float32)
            total_frames += int(arr.shape[0])
            if prev_tail is not None:
                batch = np.concatenate([prev_tail, arr], axis=0)
            else:
                batch = arr
            prev_tail = arr[-1:].copy()
            if batch.shape[0] < 2:
                continue

            f0 = batch[:-1]
            f1 = batch[1:]
            m = int(f0.shape[0])

            # 亮度与对比度统计（画面中段 15%..85%）
            scene_band = f0[:, yaw_y0:side_y_end, :]
            luma_m = np.mean(scene_band, axis=(1, 2))
            luma_s = np.std(scene_band, axis=(1, 2))
            luma_mean_list.append(luma_m)
            luma_std_list.append(luma_s)

            # 1) 偏航角速度代理：5 条水平景物带 2D 相位相关 -> 取多条带中位数过滤穿镜物体
            a_yaw = f0[:, yaw_y0:yaw_y_end, yaw_x0:yaw_x1].reshape(m, n_yaw_bands, yaw_band_h, yaw_w)
            b_yaw = f1[:, yaw_y0:yaw_y_end, yaw_x0:yaw_x1].reshape(m, n_yaw_bands, yaw_band_h, yaw_w)
            dx_bands, _, q_bands = _phase_corr_batch(
                np,
                a_yaw.reshape(m * n_yaw_bands, yaw_band_h, yaw_w),
                b_yaw.reshape(m * n_yaw_bands, yaw_band_h, yaw_w),
                win_yaw,
                yaw_max_dx,
                yaw_max_dy,
            )
            dx_bands = dx_bands.reshape(m, n_yaw_bands)
            q_bands = q_bands.reshape(m, n_yaw_bands)
            dx_med = np.median(dx_bands, axis=1).astype(np.float32)
            yaw_q = np.median(q_bands, axis=1).astype(np.float32)
            dx_list.append(dx_med)
            yaw_q_list.append(yaw_q)

            # 2) 全局水平偏航平移补偿：剔除单纯拐弯/转头带来的假前进速度
            f1_comp_slice = _shift_frames_x(np, f1[:, comp_y0:comp_y1, :], dx_med)

            # 3) 两侧景物带对称外向扩张光流 + 局部块位移幅值
            sy0_rel = side_y0 - comp_y0
            sy1_rel = side_y_end - comp_y0
            a_left = f0[:, side_y0:side_y_end, left_x0:left_x1].reshape(m, n_side_bands, side_band_h, side_w)
            b_left = f1_comp_slice[:, sy0_rel:sy1_rel, left_x0:left_x1].reshape(m, n_side_bands, side_band_h, side_w)
            a_right = f0[:, side_y0:side_y_end, right_x0:right_x1].reshape(m, n_side_bands, side_band_h, side_w)
            b_right = f1_comp_slice[:, sy0_rel:sy1_rel, right_x0:right_x1].reshape(m, n_side_bands, side_band_h, side_w)

            dx_l, dy_l, q_l = _phase_corr_batch(
                np,
                a_left.reshape(m * n_side_bands, side_band_h, side_w),
                b_left.reshape(m * n_side_bands, side_band_h, side_w),
                win_side,
                side_max_dx,
                side_max_dy,
            )
            dx_r, dy_r, q_r = _phase_corr_batch(
                np,
                a_right.reshape(m * n_side_bands, side_band_h, side_w),
                b_right.reshape(m * n_side_bands, side_band_h, side_w),
                win_side,
                side_max_dx,
                side_max_dy,
            )
            dx_l = dx_l.reshape(m, n_side_bands)
            dy_l = dy_l.reshape(m, n_side_bands)
            q_l = q_l.reshape(m, n_side_bands)
            dx_r = dx_r.reshape(m, n_side_bands)
            dy_r = dy_r.reshape(m, n_side_bands)
            q_r = q_r.reshape(m, n_side_bands)

            med_dx_l = np.median(dx_l, axis=1)
            med_dx_r = np.median(dx_r, axis=1)
            # 急转弯单侧边缘截断保护：优先取未被平移裁切的一侧扩张量
            sym_expand = 0.5 * (med_dx_r - med_dx_l)
            expand_px = np.where(
                dx_med > 10.0,
                -med_dx_l,
                np.where(dx_med < -10.0, med_dx_r, sym_expand),
            )
            expand_px = np.maximum(0.0, expand_px).astype(np.float32)

            disp_all = np.concatenate([np.hypot(dx_l, dy_l), np.hypot(dx_r, dy_r)], axis=1)
            block_disp = np.median(disp_all, axis=1).astype(np.float32)
            # 大角度甩头时视角透视畸变略放大局部位移，做温和保底折扣
            yaw_atten = 1.0 / (1.0 + np.maximum(0.0, np.abs(dx_med) - 8.0) / 14.0)
            block_disp = (block_disp * yaw_atten).astype(np.float32)

            side_q = np.median(np.concatenate([q_l, q_r], axis=1), axis=1).astype(np.float32)
            expand_list.append(expand_px)
            block_disp_list.append(block_disp)
            side_q_list.append(side_q)

            # 4) 底部路面/地面条带向下扩张（增强室内/步行无明显两侧近景时的前进信号）
            fy0_rel = floor_y0 - comp_y0
            fy1_rel = floor_y1 - comp_y0
            _, dy_floor, q_floor = _phase_corr_batch(
                np,
                f0[:, floor_y0:floor_y1, floor_x0:floor_x1],
                f1_comp_slice[:, fy0_rel:fy1_rel, floor_x0:floor_x1],
                win_floor,
                floor_max_dx,
                floor_max_dy,
            )
            floor_dy = np.where(q_floor >= 0.15, np.maximum(0.0, dy_floor), 0.0).astype(np.float32)
            floor_dy_list.append(floor_dy)

            # 5) 去噪梯度-帧差速度代理（Lucas-Kanade 一阶幅值，抑制暗部散粒噪声）
            noise_est = np.where(luma_m < 45.0, 4.0, 1.8)[:, None, None]
            diff_l = np.maximum(0.0, np.abs(b_left.reshape(m, -1, side_w) - a_left.reshape(m, -1, side_w)) - noise_est)
            diff_r = np.maximum(0.0, np.abs(b_right.reshape(m, -1, side_w) - a_right.reshape(m, -1, side_w)) - noise_est)
            al_2d = f0[:, side_y0:side_y_end, left_x0:left_x1]
            ar_2d = f0[:, side_y0:side_y_end, right_x0:right_x1]
            gx_l = np.mean(np.abs(np.diff(al_2d, axis=2)), axis=(1, 2))
            gy_l = np.mean(np.abs(np.diff(al_2d, axis=1)), axis=(1, 2))
            gx_r = np.mean(np.abs(np.diff(ar_2d, axis=2)), axis=(1, 2))
            gy_r = np.mean(np.abs(np.diff(ar_2d, axis=1)), axis=(1, 2))
            mean_diff = 0.5 * (np.mean(diff_l, axis=(1, 2)) + np.mean(diff_r, axis=(1, 2)))
            mean_grad = 0.25 * (gx_l + gy_l + gx_r + gy_r) + 6.0
            grad_px = np.clip(mean_diff / mean_grad, 0.0, 12.0) * yaw_atten
            grad_flow_list.append(grad_px.astype(np.float32))
    finally:
        proc.stdout.close()
        stderr_text = proc.stderr.read().decode("utf-8", errors="replace")
        proc.stderr.close()
        ret = proc.wait()

    if ret != 0:
        raise RuntimeError(f"ffmpeg 读取视频灰度帧流失败（退出码 {ret}）：{stderr_text.strip()}")
    if not dx_list:
        raise RuntimeError(f"视频帧数不足（共 {total_frames} 帧），无法提取运动特征")

    dx_arr = np.concatenate(dx_list)
    yaw_q_arr = np.concatenate(yaw_q_list)
    expand_arr = np.concatenate(expand_list)
    block_arr = np.concatenate(block_disp_list)
    floor_arr = np.concatenate(floor_dy_list)
    grad_arr = np.concatenate(grad_flow_list)
    side_q_arr = np.concatenate(side_q_list)
    luma_m_arr = np.concatenate(luma_mean_list)
    luma_s_arr = np.concatenate(luma_std_list)

    n_pairs = int(dx_arr.shape[0])
    # setpts=PTS-STARTPTS,fps=...:start_time=0:round=up 下第 k 帧精确对齐 k / fps，
    # 帧对 (k, k+1) 的中点时刻为 (k + 0.5) / fps
    t_arr = (np.arange(n_pairs, dtype=np.float64) + 0.5) / float(fps)

    # 速度与角速度换算至 px/s
    omega_raw = dx_arr * float(fps)
    expand_rate = expand_arr * float(fps)
    block_rate = block_arr * float(fps)
    floor_rate = floor_arr * float(fps)
    grad_rate = grad_arr * float(fps)

    # 综合相对前进速率代理（外向扩张占主导，兼顾侧景块位移、地面扩张与去噪梯度）
    v_raw = 0.50 * expand_rate + 0.20 * block_rate + 0.15 * floor_rate + 0.15 * grad_rate

    # 中值 + 高斯平滑（约 1.25s–1.5s 有效窗，滤除车把震动与单帧干扰）
    med_k = max(3, int(round(1.25 * fps)) | 1)
    sigma_v = max(1.0, 0.50 * fps)
    v_smooth = ndimage.gaussian_filter1d(ndimage.median_filter(v_raw, size=med_k), sigma=sigma_v)
    expand_smooth = ndimage.gaussian_filter1d(ndimage.median_filter(expand_rate, size=med_k), sigma=sigma_v)
    omega_smooth = ndimage.gaussian_filter1d(ndimage.median_filter(omega_raw, size=3), sigma=max(0.8, 0.30 * fps))

    # 逐帧视觉信心度计算（亮度 + 纹理对比度 + 相位相关清晰度 + 分段画质/夜景降权）
    c_luma = np.clip((luma_m_arr - 15.0) / 45.0, 0.15, 1.0) * np.clip((252.0 - luma_m_arr) / 25.0, 0.30, 1.0)
    c_tex = np.clip((luma_s_arr - 8.0) / 22.0, 0.15, 1.0)
    yaw_q_smooth = ndimage.gaussian_filter1d(yaw_q_arr, sigma=max(1.0, 0.5 * fps))
    corr_q = ndimage.gaussian_filter1d(0.5 * (yaw_q_arr + side_q_arr), sigma=max(1.0, 0.5 * fps))
    c_corr = np.clip(0.35 + 0.65 * corr_q, 0.15, 1.0)
    # 偏航专用原始信心度（不叠加夜景速度保守降权，仅反映转弯相位相关清晰度）
    yaw_conf_arr = np.clip(c_luma * c_tex * np.clip(0.35 + 0.65 * yaw_q_smooth, 0.15, 1.0), 0.0, 1.0)
    yaw_conf_smooth = ndimage.gaussian_filter1d(yaw_conf_arr, sigma=max(0.8, 0.35 * fps))

    q_factor = np.ones(n_pairs, dtype=np.float32)
    cap_arr = np.full(n_pairs, 0.92, dtype=np.float32)
    if segment_qualities:
        for t0, t1, qual in segment_qualities:
            mask = (t_arr >= t0) & (t_arr <= t1)
            qf = float(QUALITY_CONF_FACTOR.get(qual, 1.0))
            q_factor[mask] = qf
            if qual == "night":
                cap_arr[mask] = 0.50
            elif qual == "backlight_shaky":
                cap_arr[mask] = 0.70

    conf_arr = np.clip(c_luma * c_tex * c_corr * q_factor, 0.0, cap_arr)
    conf_smooth = ndimage.gaussian_filter1d(conf_arr, sigma=max(1.0, 0.5 * fps))

    # 自适应底噪与停顿窗检测（需足够视觉信心度，避免暗夜低纹理被误判为停顿）
    valid_v = v_smooth[conf_smooth >= 0.30]
    ref_pool = valid_v if valid_v.size >= max(8, n_pairs // 10) else v_smooth
    v_cruise = float(np.percentile(ref_pool, 65)) if ref_pool.size else 1.0
    v_cruise = max(v_cruise, 1.0)

    pause_rel = 0.32 if capture_mode == "walk" else 0.28
    pause_expand_max = 0.9 if capture_mode == "walk" else 1.2
    is_pause = (
        (conf_smooth >= PAUSE_MIN_FRAME_CONF)
        & (v_smooth < pause_rel * v_cruise)
        & (expand_smooth < pause_expand_max)
        & (np.abs(omega_smooth) < PAUSE_MAX_OMEGA_PX_S)
    )

    # 桥接 <= 0.5s 的瞬时单帧抖动，再筛选连续 >= 2.0s 的真实停顿窗
    bridge_gap = max(1, int(round(0.5 * fps)))
    is_pause_clean = is_pause.copy()
    i = 0
    while i < n_pairs:
        if not is_pause_clean[i]:
            j = i
            while j < n_pairs and not is_pause_clean[j]:
                j += 1
            if i > 0 and j < n_pairs and (j - i) <= bridge_gap:
                is_pause_clean[i:j] = True
            i = j
        else:
            i += 1

    min_pause_samples = max(2, int(round(PAUSE_MIN_DURATION_SEC * fps)))
    pause_mask = np.zeros(n_pairs, dtype=bool)
    pause_windows: list[dict] = []
    i = 0
    while i < n_pairs:
        if is_pause_clean[i]:
            j = i
            while j < n_pairs and is_pause_clean[j]:
                j += 1
            if (j - i) >= min_pause_samples:
                pause_mask[i:j] = True
                t_ps = round(float(t_arr[i] - 0.5 / fps), 1)
                t_pe = round(float(t_arr[j - 1] + 0.5 / fps), 1)
                pause_windows.append({
                    "t_start": max(0.0, t_ps),
                    "t_end": t_pe,
                    "duration_sec": round(max(0.0, t_pe - max(0.0, t_ps)), 1),
                })
            i = j
        else:
            i += 1

    # 归一化速率曲线 + 停顿窗平滑压低至 0.05 * v_med
    moving_pool = v_smooth[(~pause_mask) & (conf_smooth >= 0.30)]
    if moving_pool.size < 4:
        moving_pool = v_smooth[~pause_mask]
    v_med = float(np.median(moving_pool)) if moving_pool.size else v_cruise
    v_med = max(v_med, 0.5)

    v_norm = np.clip(v_smooth / v_med, 0.15, 2.5)
    # 对确认停顿窗施加带 0.5s 余弦边缘过渡的低速抑制
    ramp_n = max(1, int(round(0.5 * fps)))
    suppress = np.ones(n_pairs, dtype=np.float64)
    i = 0
    while i < n_pairs:
        if pause_mask[i]:
            j = i
            while j < n_pairs and pause_mask[j]:
                j += 1
            span_len = j - i
            r = min(ramp_n, span_len // 3)
            suppress[i:j] = PAUSE_FLOOR_FACTOR
            if r > 0:
                ramp_down = PAUSE_FLOOR_FACTOR + (1.0 - PAUSE_FLOOR_FACTOR) * 0.5 * (
                    1.0 + np.cos(np.linspace(0.0, math.pi, r, endpoint=False))
                )
                ramp_up = PAUSE_FLOOR_FACTOR + (1.0 - PAUSE_FLOOR_FACTOR) * 0.5 * (
                    1.0 - np.cos(np.linspace(0.0, math.pi, r, endpoint=False))
                )
                suppress[i:i + r] = ramp_down
                suppress[j - r:j] = ramp_up
            i = j
        else:
            i += 1
    v_norm = np.where(pause_mask, np.minimum(v_norm, suppress), v_norm)

    # 信心度自适应混合（安全保险丝）：v_eff = conf * v_norm + (1 - conf) * 1.0
    # 清晰白天确认停顿窗内略抬高混合权重，使停顿减速效果真实可感
    eff_conf = np.where(
        pause_mask & (conf_smooth >= 0.65),
        np.minimum(0.95, conf_smooth / 0.85),
        conf_smooth,
    )
    v_eff = eff_conf * v_norm + (1.0 - eff_conf) * 1.0
    v_eff = ndimage.gaussian_filter1d(v_eff, sigma=max(0.5, 0.25 * fps))
    v_eff = np.maximum(v_eff, PAUSE_FLOOR_FACTOR)

    elapsed = round(time.perf_counter() - t_wall_start, 2)
    return {
        "fps": float(fps),
        "frame_count": total_frames,
        "pair_count": n_pairs,
        "t_sec": [round(float(x), 3) for x in t_arr],
        "omega_vis": [round(float(x), 3) for x in omega_smooth],
        "v_raw": [round(float(x), 3) for x in v_smooth],
        "v_norm": [round(float(x), 4) for x in v_norm],
        "v_eff": [round(float(x), 4) for x in v_eff],
        "conf": [round(float(x), 4) for x in conf_smooth],
        "yaw_conf": [round(float(x), 4) for x in yaw_conf_smooth],
        "mean_conf": round(float(np.mean(conf_smooth)), 3),
        "mean_luma": round(float(np.mean(luma_m_arr)), 1),
        "v_med": round(v_med, 3),
        "pause_windows": pause_windows,
        "total_pause_sec": round(sum(w["duration_sec"] for w in pause_windows), 1),
        "elapsed_sec": elapsed,
    }


# ------------------------- 阶段 3A：弯道转角自动对位 -------------------------

def _compute_polyline_turn_angles(
    track: list[dict],
    min_chord_m: float = TURN_MIN_CHORD_WALK_M,
) -> list[float]:
    """计算校园 ENU (East=+X, North=+Y) 坐标系下每个轨迹点的有符号转角（度）。

    方向约定（与阶段 2 `omega_vis` 完全一致）：
    - `cross = u_x * v_y - u_y * v_x`
    - 道路左转（逆时针 CCW）：`Δyaw > 0`  <--->  画面景物右移 `omega_vis > 0`
    - 道路右转（顺时针 CW）：`Δyaw < 0`  <--->  画面景物左移 `omega_vis < 0`
    """
    n = len(track)
    angles = [0.0] * n
    for i in range(1, n - 1):
        if track[i].get("break_before") is True or track[i + 1].get("break_before") is True:
            continue
        p = track[i]["xy"]
        j = i - 1
        while j > 0 and track[j + 1].get("break_before") is not True and math.dist(track[j]["xy"], p) < min_chord_m:
            j -= 1
        k = i + 1
        while k < n - 1 and track[k].get("break_before") is not True and math.dist(track[k]["xy"], p) < min_chord_m:
            k += 1
        u = (p[0] - track[j]["xy"][0], p[1] - track[j]["xy"][1])
        v = (track[k]["xy"][0] - p[0], track[k]["xy"][1] - p[1])
        nu, nv = math.hypot(*u), math.hypot(*v)
        if nu < 2.0 or nv < 2.0:
            continue
        cross = u[0] * v[1] - u[1] * v[0]
        dot = u[0] * v[0] + u[1] * v[1]
        angles[i] = math.degrees(math.atan2(cross, dot))
    return angles


def _segment_boundary_times(segments: list[dict]) -> set[int]:
    ticks: set[int] = set()
    for seg in segments or []:
        if not isinstance(seg, dict):
            continue
        if _is_number(seg.get("t_start")):
            ticks.add(_to_tick(seg["t_start"]))
        if _is_number(seg.get("t_end")):
            ticks.add(_to_tick(seg["t_end"]))
    return ticks


def _segment_boundary_indices(track: list[dict], segments: list[dict]) -> set[int]:
    """在阶段 1 平移前，基于原始轨迹与原始分段确定所有分段边界点的轨迹点序号集合。"""
    seg_ticks = _segment_boundary_times(segments)
    if not seg_ticks or not track:
        return set()
    indices: set[int] = set()
    for i, pt in enumerate(track):
        if _to_tick(pt["t_sec"]) in seg_ticks:
            indices.add(i)
        elif _is_number(pt.get("t_end_sec")) and _to_tick(pt["t_end_sec"]) in seg_ticks:
            indices.add(i)
    return indices


def _chain_ranges(track: list[dict]) -> list[tuple[int, int]]:
    """按 `break_before` 把轨迹切分为若干连续子链 [start, end]（闭区间）。"""
    n = len(track)
    if n == 0:
        return []
    ranges: list[tuple[int, int]] = []
    start = 0
    for i in range(1, n):
        if track[i].get("break_before") is True:
            ranges.append((start, i - 1))
            start = i
    ranges.append((start, n - 1))
    return ranges


def _arc_length(track: list[dict], i0: int, i1: int) -> float:
    return sum(
        math.dist(track[k]["xy"], track[k + 1]["xy"])
        for k in range(i0, i1)
    )


def _sample_window_indices(times: list[float], t_lo: float, t_hi: float) -> list[int]:
    # times 单调递增，用二分查找快速切片
    lo, hi = 0, len(times)
    while lo < hi:
        mid = (lo + hi) // 2
        if times[mid] < t_lo:
            lo = mid + 1
        else:
            hi = mid
    start = lo
    lo, hi = start, len(times)
    while lo < hi:
        mid = (lo + hi) // 2
        if times[mid] <= t_hi:
            lo = mid + 1
        else:
            hi = mid
    return list(range(start, lo))


def _local_mad(values: list[float], floor: float = 4.0) -> float:
    if not values:
        return floor
    med = statistics.median(values)
    abs_dev = [abs(v - med) for v in values]
    mad = 1.4826 * statistics.median(abs_dev)
    return max(floor, mad)


def align_turns(
    track: list[dict],
    motion: dict | None,
    *,
    capture_mode: str,
    duration_sec: float,
    segments: list[dict],
    segment_boundary_indices: set[int] | None = None,
) -> tuple[list[dict], set[int], dict]:
    """阶段 3A：对非 locked、非首尾且 `30° <= |Δyaw| <= 155°` 的明显弯道执行视觉峰值对位。"""
    n = len(track)
    updated = copy.deepcopy(track)
    if n < 3 or not motion or not motion.get("t_sec"):
        return updated, set(), {"candidates": 0, "matched": 0, "mean_abs_shift_sec": 0.0, "max_abs_shift_sec": 0.0, "details": []}

    angles = _compute_polyline_turn_angles(
        updated, min_chord_m=_turn_min_chord_for_mode(capture_mode)
    )
    times = motion["t_sec"]
    omegas = motion["omega_vis"]
    confs = motion["conf"]
    yaw_confs = motion.get("yaw_conf") or confs
    speed_limit, jump_limit = _speed_limits_for_mode(capture_mode)
    safe_speed = speed_limit * TURN_SPEED_SAFETY_FACTOR
    safe_jump = jump_limit * TURN_SPEED_SAFETY_FACTOR

    # 识别语义锚点集合，用于限定相邻锚点安全窗口（优先沿用阶段 1 前固定的分段边界序号）
    seg_indices = (
        set(segment_boundary_indices)
        if segment_boundary_indices is not None
        else _segment_boundary_indices(updated, segments)
    )
    chain_ends: set[int] = set()
    for cs, ce in _chain_ranges(updated):
        chain_ends.add(cs)
        chain_ends.add(ce)

    base_anchors: list[int] = []
    for i, pt in enumerate(updated):
        is_anchor = (
            i in chain_ends
            or i in seg_indices
            or pt.get("locked") is True
            or "t_end_sec" in pt
            or bool(_clean_text(pt.get("label")))
        )
        if is_anchor:
            base_anchors.append(i)

    # 挑选明显弯道候选并做局部同号非极大值抑制（避免环岛连续小折点互相串位）
    raw_cands: list[int] = []
    for i in range(1, n - 1):
        pt = updated[i]
        if i in chain_ends or pt.get("locked") is True or "t_end_sec" in pt:
            continue
        ang = angles[i]
        if TURN_MIN_ANGLE_DEG <= abs(ang) <= TURN_MAX_ANGLE_DEG:
            raw_cands.append(i)

    candidates: list[int] = []
    for idx in raw_cands:
        if candidates:
            prev_idx = candidates[-1]
            same_sign = (angles[idx] > 0) == (angles[prev_idx] > 0)
            close_time = abs(updated[idx]["t_sec"] - updated[prev_idx]["t_sec"]) < 2.5
            if same_sign and close_time:
                # 同向紧密簇保留更优代表：有标签优先，其次转角更大
                prev_score = (1 if _clean_text(updated[prev_idx].get("label")) else 0, abs(angles[prev_idx]))
                curr_score = (1 if _clean_text(updated[idx].get("label")) else 0, abs(angles[idx]))
                if curr_score > prev_score:
                    candidates[-1] = idx
                continue
        candidates.append(idx)

    aligned_indices: set[int] = set()
    details: list[dict] = []
    anchor_set = set(base_anchors)

    for idx in candidates:
        ang = angles[idx]
        sign = 1.0 if ang > 0 else -1.0
        t_cur = float(updated[idx]["t_sec"])

        # 找到左右最近锚点（若本身是锚点，取前后相邻锚点）
        prev_a = max((a for a in base_anchors if a < idx), default=0)
        next_a = min((a for a in base_anchors if a > idx), default=n - 1)
        # 确保不跨越 break_before
        if any(updated[k].get("break_before") is True for k in range(prev_a + 1, next_a + 1)):
            continue

        t_prev_end = float(updated[prev_a].get("t_end_sec", updated[prev_a]["t_sec"]))
        t_next_start = float(updated[next_a]["t_sec"])

        # 非对称保守窗口：各侧 <= ±3.5s 且不挤占相邻锚点跨度 > 60%，确保不串位
        left_win = min(TURN_SEARCH_WINDOW_SEC, 0.60 * max(0.0, t_cur - t_prev_end))
        right_win = min(TURN_SEARCH_WINDOW_SEC, 0.60 * max(0.0, t_next_start - t_cur))
        if left_win + right_win < 2.0 * TURN_MIN_WINDOW_SEC:
            continue

        win_lo = max(0.0, t_cur - left_win)
        win_hi = min(duration_sec, t_cur + right_win)
        win_idxs = _sample_window_indices(times, win_lo, win_hi)
        if len(win_idxs) < 3:
            continue

        # 局部背景噪声 MAD（±25s 宽窗）
        bg_idxs = _sample_window_indices(times, max(0.0, t_cur - 25.0), min(duration_sec, t_cur + 25.0))
        bg_vals = [abs(omegas[k]) for k in bg_idxs]
        local_mad = _local_mad(bg_vals, floor=4.0)

        # 在窗口内寻找与道路转向符号一致的显著峰值
        best_k = max(win_idxs, key=lambda k: sign * omegas[k])
        peak_val = sign * omegas[best_k]
        opp_peak_val = max((-sign * omegas[k]) for k in win_idxs)
        peak_yaw_conf = yaw_confs[best_k]
        thresh = max(TURN_SNR_RATIO * local_mad, TURN_MIN_OMEGA_PX_S)
        if peak_val < thresh or peak_yaw_conf < TURN_MIN_YAW_CONF:
            continue
        # 同向显著占优检查，避免单纯左右张望摇头触发误吸附
        if opp_peak_val > 0 and peak_val < TURN_OPP_DOMINANCE * opp_peak_val and peak_val < 3.5 * local_mad:
            continue

        # 若最值死贴窗边且非局部极大，说明真实弯峰可能在窗外，拒绝贸然吸附到窗边
        if best_k == win_idxs[0] and best_k > 0 and sign * omegas[best_k - 1] > peak_val:
            continue
        if best_k == win_idxs[-1] and best_k + 1 < len(omegas) and sign * omegas[best_k + 1] > peak_val:
            continue

        # 用转弯脉冲核心（>= 0.6 * peak_val 的连续样本）的加权质心定位弯心时刻
        pulse_thresh = 0.60 * peak_val
        p_lo = best_k
        while p_lo > win_idxs[0] and sign * omegas[p_lo - 1] >= pulse_thresh:
            p_lo -= 1
        p_hi = best_k
        while p_hi < win_idxs[-1] and sign * omegas[p_hi + 1] >= pulse_thresh:
            p_hi += 1
        w_sum = sum(sign * omegas[k] for k in range(p_lo, p_hi + 1))
        t_centroid = sum(times[k] * (sign * omegas[k]) for k in range(p_lo, p_hi + 1)) / w_sum
        t_cand = _round_t(_clamp(t_centroid, win_lo, win_hi))
        shift = _round_t(t_cand - t_cur)
        if abs(shift) < TURN_MIN_SHIFT_SEC or abs(shift) > TURN_SEARCH_WINDOW_SEC + 1e-9:
            continue

        # 物理合规预检：验证移动后两侧跨段平均速度及单边槽位均合规
        dt_left = t_cand - t_prev_end
        dt_right = t_next_start - t_cand
        min_slots_left = 0.1 * (idx - prev_a)
        min_slots_right = 0.1 * (next_a - idx)
        if dt_left < max(0.3, min_slots_left) or dt_right < max(0.3, min_slots_right):
            continue

        s_left = _arc_length(updated, prev_a, idx)
        s_right = _arc_length(updated, idx, next_a)
        v_left = s_left / dt_left
        v_right = s_right / dt_right
        if (s_left > 15.0 and v_left > safe_speed) or (s_right > 15.0 and v_right > safe_speed):
            continue
        if (s_left > 45.0 and v_left > safe_jump) or (s_right > 45.0 and v_right > safe_jump):
            continue

        # 若无中间点，防止把正常单边拉伸成 SPARSE_GAP
        if capture_mode != "fixed_pan":
            if (idx - prev_a == 1 and s_left > validate.SPARSE_GAP_MIN_DIST_M
                    and (t_cur - t_prev_end) <= validate.SPARSE_GAP_DT_SEC
                    and dt_left > validate.SPARSE_GAP_DT_SEC):
                continue
            if (next_a - idx == 1 and s_right > validate.SPARSE_GAP_MIN_DIST_M
                    and (t_next_start - t_cur) <= validate.SPARSE_GAP_DT_SEC
                    and dt_right > validate.SPARSE_GAP_DT_SEC):
                continue

        updated[idx]["t_sec"] = t_cand
        aligned_indices.add(idx)
        if idx not in anchor_set:
            anchor_set.add(idx)
            base_anchors = sorted(anchor_set)
        details.append({
            "index": idx,
            "label": _clean_text(updated[idx].get("label")) or f"折线弯点#{idx}",
            "angle_deg": round(ang, 1),
            "t_before": _round_t(t_cur),
            "t_after": t_cand,
            "delta_sec": shift,
            "snr": round(peak_val / local_mad, 2),
            "conf": round(peak_yaw_conf, 2),
        })

    abs_shifts = [abs(d["delta_sec"]) for d in details]
    stats = {
        "candidates": len(candidates),
        "matched": len(details),
        "mean_abs_shift_sec": round(sum(abs_shifts) / len(abs_shifts), 2) if abs_shifts else 0.0,
        "max_abs_shift_sec": round(max(abs_shifts), 2) if abs_shifts else 0.0,
        "details": details,
    }
    return updated, aligned_indices, stats


# ------------------------- 阶段 3B：变速曲线积分重分配 -------------------------

def _interp_curve(xs: list[float], ys: list[float], x: float) -> float:
    if not xs:
        return 1.0
    if x <= xs[0]:
        return ys[0]
    if x >= xs[-1]:
        return ys[-1]
    lo, hi = 0, len(xs) - 1
    while lo + 1 < hi:
        mid = (lo + hi) // 2
        if xs[mid] <= x:
            lo = mid
        else:
            hi = mid
    dx = xs[hi] - xs[lo]
    if dx <= 1e-12:
        return ys[lo]
    u = (x - xs[lo]) / dx
    return ys[lo] + u * (ys[hi] - ys[lo])


def _invert_velocity_integral(
    t_a: float,
    t_b: float,
    fractions: list[float],
    motion: dict,
) -> list[float]:
    """在 [t_a, t_b] 上按 v_eff(t) 累计梯形积分 F(t) 反解弧长比例 fractions 对应的真实时刻。"""
    if not fractions:
        return []
    if t_b <= t_a + 1e-6 or not motion or not motion.get("t_sec"):
        return [t_a + u * (t_b - t_a) for u in fractions]

    m_times = motion["t_sec"]
    m_veff = motion["v_eff"]
    # 在 [t_a, t_b] 上构建含起止端点的采样节点
    inner_idxs = _sample_window_indices(m_times, t_a + 1e-6, t_b - 1e-6)
    grid_t = [t_a] + [m_times[k] for k in inner_idxs] + [t_b]
    grid_v = (
        [max(PAUSE_FLOOR_FACTOR, _interp_curve(m_times, m_veff, t_a))]
        + [max(PAUSE_FLOOR_FACTOR, m_veff[k]) for k in inner_idxs]
        + [max(PAUSE_FLOOR_FACTOR, _interp_curve(m_times, m_veff, t_b))]
    )

    cum = [0.0]
    for k in range(1, len(grid_t)):
        dt_k = grid_t[k] - grid_t[k - 1]
        area = 0.5 * (grid_v[k - 1] + grid_v[k]) * max(0.0, dt_k)
        cum.append(cum[-1] + area)

    total_area = cum[-1]
    if total_area <= 1e-9:
        return [t_a + u * (t_b - t_a) for u in fractions]

    norm_f = [c / total_area for c in cum]
    solved: list[float] = []
    for u in fractions:
        target = _clamp(u, 0.0, 1.0)
        lo, hi = 0, len(norm_f) - 1
        while lo + 1 < hi:
            mid = (lo + hi) // 2
            if norm_f[mid] <= target:
                lo = mid
            else:
                hi = mid
        df = norm_f[hi] - norm_f[lo]
        if df <= 1e-12:
            solved.append(grid_t[lo])
        else:
            alpha = (target - norm_f[lo]) / df
            solved.append(grid_t[lo] + alpha * (grid_t[hi] - grid_t[lo]))
    return solved


def redistribute_track_timing(
    track: list[dict],
    motion: dict | None,
    *,
    capture_mode: str,
    duration_sec: float,
    segments: list[dict],
    orig_track: list[dict],
    aligned_indices: set[int],
    segment_boundary_indices: set[int] | None = None,
) -> tuple[list[dict], dict]:
    """阶段 3B：在相邻固定/校准锚点间按 `v_eff(t)` 积分重分配中间点时刻，并强制物理合规。

    锚点策略（兼容路网加密路线与全点打卡步行路线）：
    - 始终固定：链首尾、`locked: true`、含 `t_end_sec` 驻留点、分段边界点、阶段 3A 已对位弯道。
    - 有无标签中间点的路线（如 `snap_route.py` 加密骑行路线）：所有带 `label` 的语义锚点固定，
      所有无 `label` 中间点在跨段内按 `v_eff(t)` 积分自由重分配。
    - 全点均带 `label` 的步行路线（如 `qln-heyuan-01`）：保留 `observed` 锚点固定，
      仅对夹在锚点间的 `certainty == "estimated"` 推估点执行受限（±3.5s）变速积分精修。
    """
    n = len(track)
    updated = copy.deepcopy(track)
    if n < 3 or not motion or not motion.get("t_sec"):
        safe, clamped = enforce_track_physics(
            updated, orig_track, capture_mode=capture_mode, duration_sec=duration_sec
        )
        return safe, {
            "spans_total": 0,
            "spans_redistributed": 0,
            "points_redistributed": 0,
            "intra_median_delta_sec": 0.0,
            "intra_max_delta_sec": 0.0,
            "physics_clamped": clamped,
        }

    if segment_boundary_indices is not None:
        seg_indices = set(segment_boundary_indices)
    else:
        ref_track = orig_track if len(orig_track) == len(updated) else updated
        seg_indices = _segment_boundary_indices(ref_track, segments)
    has_unlabeled = any(not _clean_text(pt.get("label")) for pt in updated)
    spans_total = 0
    spans_redistributed = 0
    points_redistributed = 0
    intra_deltas: list[float] = []

    for chain_start, chain_end in _chain_ranges(updated):
        if chain_end - chain_start < 2:
            continue
        anchors: list[int] = []
        for i in range(chain_start, chain_end + 1):
            pt = updated[i]
            has_lbl = bool(_clean_text(pt.get("label")))
            is_hard_anchor = (
                i in (chain_start, chain_end)
                or i in aligned_indices
                or i in seg_indices
                or pt.get("locked") is True
                or "t_end_sec" in pt
            )
            if has_unlabeled:
                is_anchor = is_hard_anchor or has_lbl
            else:
                # 全点打卡路线：observed 点视为固定锚点，仅 estimated 内点可参与变速微调
                is_anchor = is_hard_anchor or (pt.get("certainty") != "estimated")
            if is_anchor:
                anchors.append(i)

        for a_idx, b_idx in zip(anchors, anchors[1:]):
            spans_total += 1
            m = b_idx - a_idx - 1
            if m <= 0:
                continue
            t_a = float(updated[a_idx].get("t_end_sec", updated[a_idx]["t_sec"]))
            t_b = float(updated[b_idx]["t_sec"])
            t_a_tick = _to_tick(t_a)
            t_b_tick = _to_tick(t_b)
            if t_b_tick <= t_a_tick + 1:
                continue

            cum_s = [0.0]
            for k in range(a_idx, b_idx):
                cum_s.append(cum_s[-1] + math.dist(updated[k]["xy"], updated[k + 1]["xy"]))
            total_s = cum_s[-1]
            if total_s <= 1e-6:
                continue

            fractions = [cum_s[k] / total_s for k in range(1, m + 1)]
            solved_times = _invert_velocity_integral(t_a, t_b, fractions, motion)

            target_ticks: list[int] = []
            for k, t_sol in enumerate(solved_times, start=1):
                pt_idx = a_idx + k
                t_before = float(updated[pt_idx]["t_sec"])
                if _clean_text(updated[pt_idx].get("label")):
                    # 有标签推估点额外施加温和偏移限幅，防止标签漂离对应场景
                    t_sol = _clamp(t_sol, t_before - ESTIMATED_MAX_SHIFT_SEC, t_before + ESTIMATED_MAX_SHIFT_SEC)
                target_ticks.append(_to_tick(t_sol))

            min_dts: list[int] = []
            max_dts: list[int] = []
            for k in range(a_idx + 1, b_idx + 1):
                dt_lo, dt_hi = _edge_dt_bounds_ticks(
                    updated[k - 1], updated[k], orig_track[k - 1], orig_track[k],
                    capture_mode=capture_mode, speed_factor=REDIST_SPEED_SAFETY_FACTOR,
                )
                min_dts.append(dt_lo)
                max_dts.append(dt_hi)

            proj_ticks = _project_monotonic_box_ticks(
                target_ticks, t_a_tick, t_b_tick, min_dts, max_dts
            )

            span_changed = False
            for k, tick in enumerate(proj_ticks, start=1):
                pt_idx = a_idx + k
                t_old = float(updated[pt_idx]["t_sec"])
                t_new = _from_tick(tick)
                delta = abs(t_new - t_old)
                intra_deltas.append(delta)
                if delta >= 0.05:
                    span_changed = True
                    points_redistributed += 1
                updated[pt_idx]["t_sec"] = t_new
            if span_changed:
                spans_redistributed += 1

    safe_track, physics_clamped = enforce_track_physics(
        updated, orig_track, capture_mode=capture_mode, duration_sec=duration_sec
    )
    return safe_track, {
        "spans_total": spans_total,
        "spans_redistributed": spans_redistributed,
        "points_redistributed": points_redistributed,
        "intra_median_delta_sec": round(statistics.median(intra_deltas), 2) if intra_deltas else 0.0,
        "intra_max_delta_sec": round(max(intra_deltas), 2) if intra_deltas else 0.0,
        "physics_clamped": physics_clamped,
    }


# ------------------------- 阶段 3C：分段与观察时间同步 -------------------------

def build_time_mapper(
    orig_track: list[dict],
    new_track: list[dict],
    duration_sec: float,
) -> Callable[[float], float]:
    """根据新旧轨迹构建严格单调非递减的分段线性时间映射函数 T_new = map_time(T_old)。"""
    raw_pairs: list[tuple[float, float]] = [(0.0, 0.0)]
    for old_pt, new_pt in zip(orig_track, new_track):
        t_o = float(old_pt["t_sec"])
        t_n = float(new_pt["t_sec"])
        raw_pairs.append((t_o, t_n))
        if _is_number(old_pt.get("t_end_sec")):
            end_o = float(old_pt["t_end_sec"])
            end_n = float(new_pt.get("t_end_sec", new_pt["t_sec"]))
            raw_pairs.append((end_o, end_n))
    raw_pairs.append((float(duration_sec), float(duration_sec)))
    raw_pairs.sort(key=lambda pair: (pair[0], pair[1]))

    # 合并重复 t_old 并强制 t_new 单调不减
    knots_o: list[float] = []
    knots_n: list[float] = []
    for t_o, t_n in raw_pairs:
        t_n_clamped = _clamp(t_n, 0.0, float(duration_sec))
        if knots_n:
            t_n_clamped = max(knots_n[-1], t_n_clamped)
        if knots_o and abs(t_o - knots_o[-1]) <= 1e-6:
            knots_n[-1] = t_n_clamped
        else:
            knots_o.append(t_o)
            knots_n.append(t_n_clamped)

    def map_time(t_old: float) -> float:
        val = _interp_curve(knots_o, knots_n, float(t_old))
        return _round_t(_clamp(val, 0.0, float(duration_sec)))

    return map_time


def sync_segments_and_observations(
    route: dict,
    orig_track: list[dict],
    new_track: list[dict],
) -> tuple[list[dict], int]:
    """按新旧时间映射同步更新 segments[]、observations[] 与（若有）anchors[]，确保首尾严格连续。"""
    duration = float(route["duration_sec"])
    dur_tick = _to_tick(duration)
    map_time = build_time_mapper(orig_track, new_track, duration)
    segments = copy.deepcopy(route.get("segments") or [])
    if not segments:
        return segments, 0

    k_segs = len(segments)
    # 映射各段边界：首段起点锁 0.0，末段终点锁 duration_sec，内部边界严格单调递增
    boundaries = [0]
    for idx in range(1, k_segs):
        raw_b = float(segments[idx]["t_start"])
        boundaries.append(_to_tick(map_time(raw_b)))
    boundaries.append(dur_tick)

    # 强制每段宽度 >= 0.1s（严格 t_start < t_end）
    for idx in range(1, k_segs):
        min_b = boundaries[idx - 1] + 1
        max_b = dur_tick - (k_segs - idx)
        boundaries[idx] = max(min_b, min(max_b, boundaries[idx]))
    for idx in range(k_segs - 1, 0, -1):
        max_b = boundaries[idx + 1] - 1
        if boundaries[idx] > max_b:
            boundaries[idx] = max(idx, max_b)

    obs_updated = 0
    for idx, seg in enumerate(segments):
        t_s = _from_tick(boundaries[idx])
        t_e = _from_tick(boundaries[idx + 1])
        seg["t_start"] = t_s
        seg["t_end"] = t_e

        for obs in seg.get("observations") or []:
            if isinstance(obs, dict) and _is_number(obs.get("t_sec")):
                t_mapped = map_time(float(obs["t_sec"]))
                t_clamped = _round_t(_clamp(t_mapped, t_s, t_e))
                if abs(t_clamped - float(obs["t_sec"])) >= 0.05:
                    obs_updated += 1
                obs["t_sec"] = t_clamped

        # 若片段仍带有 anchors[]（如 v1 或兼容数据），一并同步并保序
        anchors = seg.get("anchors")
        if isinstance(anchors, list) and anchors:
            prev_t = t_s
            for anc in anchors:
                if isinstance(anc, dict) and _is_number(anc.get("t_sec")):
                    t_mapped = map_time(float(anc["t_sec"]))
                    t_clamped = _round_t(_clamp(t_mapped, prev_t, t_e))
                    anc["t_sec"] = t_clamped
                    prev_t = t_clamped

    return segments, obs_updated


# ------------------------- 端到端单路线编排 -------------------------

def sync_route_timing(
    route: dict,
    *,
    motion: dict | None,
    half_step_sec: float,
    apply_half_step_flag: bool,
    half_step_reason: str = "",
    catalog: dict | None = None,
) -> tuple[dict, dict]:
    """对内存中的单条路书执行完整三阶段时间同步，并用 validate.py 做前后量化对比。"""
    if route.get("schema_version") != 2 or not isinstance(route.get("track"), list):
        raise ValueError(f"路书 {route.get('video_id')} 不是合法的 Schema v2 轨迹路书")

    orig_route = copy.deepcopy(route)
    orig_track = copy.deepcopy(route["track"])
    duration = float(route["duration_sec"])
    capture_mode = str(route.get("capture_mode", "walk"))

    pre_errors, pre_warnings = validate.validate_route(orig_route, catalog)
    pre_anomalies = validate.analyze_track_physics(orig_route)

    # 在阶段 1 平移前，基于原始 track 与原始 segments 锁定所有分段边界点的轨迹点序号
    orig_segments = orig_route.get("segments") or []
    seg_boundary_indices = _segment_boundary_indices(orig_track, orig_segments)

    # 阶段 1：半格系统抢跑回拨
    if apply_half_step_flag and half_step_sec > 0:
        track_s1, s1_stats = apply_half_step_to_track(
            orig_track,
            half_step_sec=half_step_sec,
            capture_mode=capture_mode,
            duration_sec=duration,
        )
    else:
        track_s1 = copy.deepcopy(orig_track)
        s1_stats = {"applied": False, "half_step_sec": 0.0, "clamped_tail": 0, "physics_adjusted": 0}
    s1_stats["reason"] = half_step_reason

    # 阶段 3A：弯道转角自动对位
    track_s3a, aligned_indices, s3a_stats = align_turns(
        track_s1,
        motion,
        capture_mode=capture_mode,
        duration_sec=duration,
        segments=orig_segments,
        segment_boundary_indices=seg_boundary_indices,
    )

    # 阶段 3B：变速曲线积分重分配 + 硬物理钳制
    track_s3b, s3b_stats = redistribute_track_timing(
        track_s3a,
        motion,
        capture_mode=capture_mode,
        duration_sec=duration,
        segments=orig_segments,
        orig_track=orig_track,
        aligned_indices=aligned_indices,
        segment_boundary_indices=seg_boundary_indices,
    )

    # 阶段 3C：同步 segments[] 与 observations[]
    new_segments, obs_updated = sync_segments_and_observations(
        orig_route, orig_track, track_s3b
    )

    updated_route = copy.deepcopy(orig_route)
    updated_route["track"] = track_s3b
    updated_route["segments"] = new_segments

    # 判断是否有实质改动；有改动时递增 edit_version，保留 review_status 不变
    changed = (
        json.dumps(orig_route["track"], sort_keys=True) != json.dumps(updated_route["track"], sort_keys=True)
        or json.dumps(orig_route["segments"], sort_keys=True) != json.dumps(updated_route["segments"], sort_keys=True)
    )
    if changed:
        updated_route["edit_version"] = int(orig_route.get("edit_version", 1)) + 1

    post_errors, post_warnings = validate.validate_route(updated_route, catalog)
    post_anomalies = validate.analyze_track_physics(updated_route)

    # 若出现任何新增校验报错、警告或物理异常，执行安全回退（仅保留阶段 1 或原轨迹）
    fallback_triggered = False
    if (
        len(post_errors) > len(pre_errors)
        or len(post_warnings) > len(pre_warnings)
        or len(post_anomalies) > len(pre_anomalies)
    ):
        fallback_triggered = True
        fb_segments, obs_updated = sync_segments_and_observations(orig_route, orig_track, track_s1)
        fb_route = copy.deepcopy(orig_route)
        fb_route["track"] = track_s1
        fb_route["segments"] = fb_segments
        fb_changed = (
            json.dumps(orig_route["track"], sort_keys=True) != json.dumps(fb_route["track"], sort_keys=True)
            or json.dumps(orig_route["segments"], sort_keys=True) != json.dumps(fb_route["segments"], sort_keys=True)
        )
        if fb_changed:
            fb_route["edit_version"] = int(orig_route.get("edit_version", 1)) + 1
        fb_errors, fb_warnings = validate.validate_route(fb_route, catalog)
        fb_anomalies = validate.analyze_track_physics(fb_route)
        if (
            len(fb_errors) <= len(pre_errors)
            and len(fb_warnings) <= len(pre_warnings)
            and len(fb_anomalies) <= len(pre_anomalies)
        ):
            updated_route = fb_route
            changed = fb_changed
            post_errors, post_warnings, post_anomalies = fb_errors, fb_warnings, fb_anomalies
        else:
            updated_route = copy.deepcopy(orig_route)
            changed = False
            obs_updated = 0
            post_errors, post_warnings, post_anomalies = pre_errors, pre_warnings, pre_anomalies

    # 全轨迹总修正量统计
    all_deltas = [
        round(abs(float(new_pt["t_sec"]) - float(old_pt["t_sec"])), 2)
        for old_pt, new_pt in zip(orig_track, updated_route["track"])
    ]
    report_entry = {
        "video_id": orig_route["video_id"],
        "title": orig_route.get("title", ""),
        "capture_mode": capture_mode,
        "time_of_day": orig_route.get("time_of_day", common.infer_route_time_of_day(orig_route)),
        "overall_quality": orig_route.get("overall_quality", "day_clear"),
        "duration_sec": duration,
        "point_count": len(orig_track),
        "segment_count": len(orig_route.get("segments") or []),
        "changed": changed,
        "fallback_triggered": fallback_triggered,
        "edit_version_before": int(orig_route.get("edit_version", 1)),
        "edit_version_after": int(updated_route.get("edit_version", 1)),
        "pre_hash": compute_track_hash(orig_route),
        "post_hash": compute_track_hash(updated_route),
        "stage1": s1_stats,
        "stage2": {
            "enabled": motion is not None,
            "frame_count": motion.get("frame_count", 0) if motion else 0,
            "mean_conf": motion.get("mean_conf", 0.0) if motion else 0.0,
            "mean_luma": motion.get("mean_luma", 0.0) if motion else 0.0,
            "pause_windows": motion.get("pause_windows", []) if motion else [],
            "pause_count": len(motion.get("pause_windows", [])) if motion else 0,
            "total_pause_sec": motion.get("total_pause_sec", 0.0) if motion else 0.0,
            "elapsed_sec": motion.get("elapsed_sec", 0.0) if motion else 0.0,
        },
        "stage3a": s3a_stats,
        "stage3b": s3b_stats,
        "stage3c": {"obs_updated": obs_updated},
        "track_median_delta_sec": round(statistics.median(all_deltas), 2) if all_deltas else 0.0,
        "track_max_delta_sec": round(max(all_deltas), 2) if all_deltas else 0.0,
        "validation": {
            "pre_errors": len(pre_errors),
            "post_errors": len(post_errors),
            "pre_warnings": len(pre_warnings),
            "post_warnings": len(post_warnings),
            "pre_anomalies": len(pre_anomalies),
            "post_anomalies": len(post_anomalies),
            "post_error_messages": post_errors,
            "post_warning_messages": post_warnings,
        },
    }
    return updated_route, report_entry


# ------------------------- 报告生成（中文大白话量化对比） -------------------------

def render_markdown_report(results: list[dict], *, dry_run: bool, total_elapsed_sec: float) -> str:
    """生成中文大白话可读的纠偏前后量化对比 Markdown 报告。"""
    mode_label = "仅模拟核验（--dry-run，未改动任何路书与账本）" if dry_run else "已写回路书并更新本机状态账本（--apply）"
    total_routes = len(results)
    changed_count = sum(1 for r in results if r["changed"])
    total_turns_matched = sum(r["stage3a"]["matched"] for r in results)
    total_turns_cands = sum(r["stage3a"]["candidates"] for r in results)
    total_pauses = sum(r["stage2"]["pause_count"] for r in results)
    total_pause_sec = round(sum(r["stage2"]["total_pause_sec"] for r in results), 1)
    new_errors = sum(max(0, r["validation"]["post_errors"] - r["validation"]["pre_errors"]) for r in results)
    new_warnings = sum(max(0, r["validation"]["post_warnings"] - r["validation"]["pre_warnings"]) for r in results)
    new_anomalies = sum(max(0, r["validation"]["post_anomalies"] - r["validation"]["pre_anomalies"]) for r in results)

    lines: list[str] = [
        "# 五山实拍路书视觉变速与弯道对位量化对比报告",
        "",
        f"- **运行模式**：{mode_label}",
        f"- **处理路线数**：{total_routes} 条（有实质时间修正 {changed_count} 条，总耗时 {total_elapsed_sec:.1f}s）",
        f"- **弯道自动对位**：共命中 {total_turns_matched} / {total_turns_cands} 个明显弯道",
        f"- **停顿/等灯识别**：共检出 {total_pauses} 段停顿窗，累计 {total_pause_sec:.1f}s",
        f"- **物理与 Schema 门禁**：新增报错 **{new_errors}** 条，新增警告 **{new_warnings}** 条，新增物理异常 **{new_anomalies}** 条",
        "",
        "## 一、全量总览表",
        "",
        "| 路线 ID | 模式 | 时长(s) | 半格回拨 | 弯道对位(命中/候选, 均/最大) | 停顿窗(段/总秒) | 段内修正(中位/最大) | 视觉信心度 | 校验前→后(错/警/异) |",
        "| --- | --- | ---: | ---: | --- | --- | --- | ---: | --- |",
    ]

    for r in results:
        s1 = r["stage1"]
        s2 = r["stage2"]
        s3a = r["stage3a"]
        s3b = r["stage3b"]
        v = r["validation"]
        hs_text = f"+{s1['half_step_sec']:.1f}s" if s1["applied"] else "跳过"
        turn_text = (
            f"{s3a['matched']}/{s3a['candidates']} "
            f"({s3a['mean_abs_shift_sec']:.1f}/{s3a['max_abs_shift_sec']:.1f}s)"
        )
        pause_text = f"{s2['pause_count']} 段 / {s2['total_pause_sec']:.1f}s"
        intra_text = f"{s3b['intra_median_delta_sec']:.2f} / {s3b['intra_max_delta_sec']:.2f}s"
        conf_text = f"{s2['mean_conf']:.2f}" if s2["enabled"] else "—"
        val_text = (
            f"{v['pre_errors']}/{v['pre_warnings']}/{v['pre_anomalies']} → "
            f"{v['post_errors']}/{v['post_warnings']}/{v['post_anomalies']}"
        )
        lines.append(
            f"| `{r['video_id']}` | {r['capture_mode']} | {r['duration_sec']:.1f} | "
            f"{hs_text} | {turn_text} | {pause_text} | {intra_text} | {conf_text} | {val_text} |"
        )

    lines.extend(["", "## 二、逐条明细", ""])
    for r in results:
        s1 = r["stage1"]
        s2 = r["stage2"]
        s3a = r["stage3a"]
        s3b = r["stage3b"]
        s3c = r["stage3c"]
        v = r["validation"]
        lines.append(f"### `{r['video_id']}` · {r['title']}")
        lines.append("")
        lines.append(
            f"- **基础信息**：模式 `{r['capture_mode']}`，时段 `{r['time_of_day']}` / 画质 `{r['overall_quality']}`，"
            f"时长 `{r['duration_sec']:.1f}s`，轨迹 `{r['point_count']}` 点 / `{r['segment_count']}` 段，"
            f"版本 `v{r['edit_version_before']} → v{r['edit_version_after']}`"
        )
        hs_status = f"回拨 `+{s1['half_step_sec']:.1f}s`（来源：{s1['reason']}，尾部钳制 {s1['clamped_tail']} 处）" if s1["applied"] else f"跳过（{s1['reason']}）"
        lines.append(f"- **阶段 1 半格回拨**：{hs_status}")
        if s2["enabled"]:
            lines.append(
                f"- **阶段 2 视觉特征**：抽帧 `{s2['frame_count']}` 帧（耗时 `{s2['elapsed_sec']:.2f}s`），"
                f"平均亮度 `{s2['mean_luma']:.1f}`，综合视觉信心度 `{s2['mean_conf']:.2f}`，"
                f"检出停顿窗 `{s2['pause_count']}` 段（累计 `{s2['total_pause_sec']:.1f}s`）"
            )
            if s2["pause_windows"]:
                win_desc = "、".join(
                    f"`{w['t_start']:.1f}–{w['t_end']:.1f}s`({w['duration_sec']:.1f}s)"
                    for w in s2["pause_windows"][:10]
                )
                if len(s2["pause_windows"]) > 10:
                    win_desc += f" 等共 {len(s2['pause_windows'])} 段"
                lines.append(f"  - 停顿窗区间：{win_desc}")
        else:
            lines.append("- **阶段 2 视觉特征**：未启用或未找到本机视频，跳过视觉分析")
        lines.append(
            f"- **阶段 3A 弯道对位**：候选 `{s3a['candidates']}` 处，命中 `{s3a['matched']}` 处，"
            f"平均调秒 `{s3a['mean_abs_shift_sec']:.2f}s` / 最大调秒 `{s3a['max_abs_shift_sec']:.2f}s`"
        )
        for item in s3a["details"][:8]:
            lines.append(
                f"  - 弯点 `#{item['index']}`（{item['label']}，几何转角 `{item['angle_deg']:+.1f}°`）："
                f"`{item['t_before']:.1f}s → {item['t_after']:.1f}s`（`{item['delta_sec']:+.1f}s`，SNR `{item['snr']:.1f}`，信心 `{item['conf']:.2f}`）"
            )
        if len(s3a["details"]) > 8:
            lines.append(f"  - 其余 {len(s3a['details']) - 8} 处已略")
        lines.append(
            f"- **阶段 3B 变速积分重分配**：重分配 `{s3b['spans_redistributed']}/{s3b['spans_total']}` 跨段共 `{s3b['points_redistributed']}` 点，"
            f"段内修正中位数 `{s3b['intra_median_delta_sec']:.2f}s` / 最大 `{s3b['intra_max_delta_sec']:.2f}s`；"
            f"全轨总修正中位数 `{r['track_median_delta_sec']:.2f}s` / 最大 `{r['track_max_delta_sec']:.2f}s`；"
            f"观察时间戳同步 `{s3c['obs_updated']}` 条"
        )
        fb_note = "（已触发物理安全回退）" if r["fallback_triggered"] else ""
        lines.append(
            f"- **校验与物理对比**：报错 `{v['pre_errors']} → {v['post_errors']}`，"
            f"警告 `{v['pre_warnings']} → {v['post_warnings']}`，"
            f"物理异常 `{v['pre_anomalies']} → {v['post_anomalies']}`{fb_note}"
        )
        lines.append("")

    return "\n".join(lines).rstrip() + "\n"


# ------------------------- CLI 入口 -------------------------

def _collect_route_files(route_arg: str | None, routes_dir_arg: str | None) -> list[Path]:
    if route_arg:
        path = Path(route_arg)
        if not path.is_file():
            raise FileNotFoundError(f"路书文件不存在：{path}")
        return [path]
    target_dir = Path(routes_dir_arg or (common.REPO_ROOT / "docs/progress/fieldwork/routes"))
    if not target_dir.is_dir():
        raise FileNotFoundError(f"路书目录不存在：{target_dir}")
    files = sorted(target_dir.glob("*.json"))
    if not files:
        raise FileNotFoundError(f"目录中未找到任何路书 JSON：{target_dir}")
    return files


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="五山实拍老视频全自动视觉变速曲线与弯道对位引擎（三阶段时间同步）"
    )
    src = parser.add_mutually_exclusive_group()
    src.add_argument("--route", help="单条路书 JSON 文件路径")
    src.add_argument(
        "--routes-dir",
        help="批量路书 JSON 目录（默认 docs/progress/fieldwork/routes）",
    )
    parser.add_argument(
        "--local-dir",
        default=None,
        help="本机素材与状态账本目录（读取 manifest.local.json / 预览片 / sync_timing_state.json；使用 --apply 且未指定 --skip-half-step 时必填）",
    )
    parser.add_argument("--video", help="单条模式下显式覆盖视频文件路径")

    mode_group = parser.add_mutually_exclusive_group()
    mode_group.add_argument(
        "--dry-run",
        action="store_true",
        help="仅内存模拟计算与校验并输出报告，绝不修改任何路书或账本（默认）",
    )
    mode_group.add_argument(
        "--apply",
        action="store_true",
        help="原子写回纠偏后的路书并更新 <local-dir>/sync_timing_state.json",
    )

    hs_group = parser.add_mutually_exclusive_group()
    hs_group.add_argument(
        "--force-half-step",
        action="store_true",
        help="强制执行阶段 1 半格抢跑回拨（忽略本机账本已记录状态）",
    )
    hs_group.add_argument(
        "--skip-half-step",
        action="store_true",
        help="跳过阶段 1 半格抢跑回拨，仅运行视觉弯道对位与变速重分配",
    )

    parser.add_argument("--no-visual", action="store_true", help="跳过阶段 2 视觉提取（仅执行阶段 1）")
    parser.add_argument("--fps", type=float, default=DEFAULT_VISION_FPS, help=f"视觉抽帧帧率（默认 {DEFAULT_VISION_FPS}）")
    parser.add_argument("--ffmpeg", help="显式指定 ffmpeg 可执行文件路径")
    parser.add_argument("--report", help="将中文量化对比报告写入指定 Markdown 文件")
    return parser


def main(argv=None) -> int:
    parser = _build_parser()
    args = parser.parse_args(argv)
    dry_run = not args.apply

    if args.video and not args.route:
        parser.error("--video 仅能与 --route 单条模式一起使用")
    if not math.isfinite(args.fps) or args.fps <= 0:
        parser.error("--fps 必须为正数")

    raw_local_dir = (args.local_dir or "").strip()
    if args.apply and not raw_local_dir and not args.skip_half_step:
        parser.error(
            "使用 --apply 且未传 --skip-half-step 时必须显式提供 --local-dir 以维护幂等账本 "
            f"({STATE_FILENAME})，防止无账本重复执行半格回拨"
        )
    local_dir = Path(raw_local_dir) if raw_local_dir else None
    if local_dir is not None and local_dir.exists() and not local_dir.is_dir():
        parser.error(f"--local-dir 必须是目录路径：{local_dir}")

    route_files = _collect_route_files(args.route, args.routes_dir)
    manifest = load_manifest(local_dir)
    state = load_sync_state(local_dir)
    state_routes = state["routes"]
    catalog = common.load_campus_catalog()

    ffmpeg_bin = None
    if not args.no_visual:
        ffmpeg_bin = find_ffmpeg(args.ffmpeg)

    t_total_start = time.perf_counter()
    results: list[dict] = []
    state_dirty = False
    had_fatal = False

    for file_path in route_files:
        route = common.load_json_strict(file_path)
        video_id = route.get("video_id", file_path.stem)
        manifest_entry = (manifest.get("videos") or {}).get(video_id)
        ledger_entry = state_routes.get(video_id) if isinstance(state_routes.get(video_id), dict) else None

        # 阶段 1 三道硬锁幂等判定（manifest exact + post_hash 校验 + half_step_applied）
        apply_hs, half_step_sec, hs_reason = decide_half_step(
            route,
            manifest_entry=manifest_entry,
            ledger_entry=ledger_entry,
            skip_half_step=args.skip_half_step,
            force_half_step=args.force_half_step,
        )
        if not apply_hs and not args.skip_half_step:
            print(f"[{video_id}] 阶段 1 幂等保护：跳过半格回拨（原因：{hs_reason}）")

        # 阶段 2 视觉运动特征提取
        motion = None
        if not args.no_visual:
            video_path = resolve_video_path(local_dir, video_id, manifest, override=args.video)
            if video_path is None:
                print(f"WARNING {video_id}: 未找到本机视频，跳过阶段 2 视觉分析", file=sys.stderr)
            else:
                motion = extract_visual_motion(
                    video_path,
                    fps=args.fps,
                    width=DEFAULT_VISION_WIDTH,
                    height=DEFAULT_VISION_HEIGHT,
                    ffmpeg_path=ffmpeg_bin,
                    capture_mode=str(route.get("capture_mode", "walk")),
                    segment_qualities=_segment_quality_spans(route),
                )

        # 阶段 1 + 3 执行与校验
        updated_route, report_entry = sync_route_timing(
            route,
            motion=motion,
            half_step_sec=half_step_sec,
            apply_half_step_flag=apply_hs,
            half_step_reason=hs_reason,
            catalog=catalog,
        )
        results.append(report_entry)

        v = report_entry["validation"]
        if (
            v["post_errors"] > v["pre_errors"]
            or v["post_warnings"] > v["pre_warnings"]
            or v["post_anomalies"] > v["pre_anomalies"]
        ):
            had_fatal = True

        s1 = report_entry["stage1"]
        s2 = report_entry["stage2"]
        s3a = report_entry["stage3a"]
        s3b = report_entry["stage3b"]
        hs_tag = f"+{s1['half_step_sec']}s" if s1["applied"] else f"skip({s1['reason']})"
        print(
            f"[{video_id}] mode={report_entry['capture_mode']} dur={report_entry['duration_sec']:.1f}s "
            f"half_step={hs_tag} "
            f"turns={s3a['matched']}/{s3a['candidates']}(max={s3a['max_abs_shift_sec']:.1f}s) "
            f"pauses={s2['pause_count']}({s2['total_pause_sec']:.1f}s) "
            f"intra_dt(med/max)={s3b['intra_median_delta_sec']:.2f}/{s3b['intra_max_delta_sec']:.2f}s "
            f"conf={s2['mean_conf']:.2f} "
            f"val={v['pre_errors']}/{v['pre_warnings']}/{v['pre_anomalies']}->"
            f"{v['post_errors']}/{v['post_warnings']}/{v['post_anomalies']} "
            f"({s2['elapsed_sec']:.2f}s)"
        )

        if not dry_run:
            if report_entry["changed"]:
                _atomic_write_json_lf(file_path, updated_route)
            prev_hs_applied = bool(ledger_entry and ledger_entry.get("half_step_applied"))
            prev_hs_sec = float(ledger_entry.get("half_step_sec", 0.0)) if ledger_entry else 0.0
            state_routes[video_id] = {
                "half_step_applied": prev_hs_applied or bool(s1["applied"]),
                "half_step_sec": s1["half_step_sec"] if s1["applied"] else prev_hs_sec,
                "visual_sync_applied": bool(s2["enabled"]),
                "pre_sync_track_hash": (
                    ledger_entry.get("pre_sync_track_hash", report_entry["pre_hash"])
                    if ledger_entry else report_entry["pre_hash"]
                ),
                "post_hash": report_entry["post_hash"],
                "post_sync_track_hash": report_entry["post_hash"],
                "edit_version": report_entry["edit_version_after"],
                "updated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            }
            state_dirty = True

    if not dry_run and state_dirty and local_dir is not None:
        save_sync_state(local_dir, state)

    total_elapsed = round(time.perf_counter() - t_total_start, 2)
    if args.report:
        report_md = render_markdown_report(results, dry_run=dry_run, total_elapsed_sec=total_elapsed)
        common.write_text_lf(Path(args.report), report_md)
        print(f"已写入对比报告：{args.report}")

    tag = "DRY-RUN" if dry_run else "APPLY"
    print(f"完成（{tag}）：共处理 {len(results)} 条路书，总耗时 {total_elapsed:.2f}s")
    return 1 if had_fatal else 0


if __name__ == "__main__":
    raise SystemExit(main())
