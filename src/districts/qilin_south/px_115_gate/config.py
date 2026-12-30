# SPDX-License-Identifier: GPL-3.0-only
"""启林南 · 飘香路 01 段。横断面使用五山世界坐标，单位为米。"""
from __future__ import annotations

from bisect import bisect_right
from functools import cache
import json
from math import atan2, cos, sin
import os
from pathlib import Path
import tempfile

PACKAGE_DIR = Path(__file__).resolve().parent
LAYOUT_PATH = PACKAGE_DIR / "layout.json"
OWNER_TAG = "qilin_south.px_115_gate"
COLLECTION_NAME = "QLS_PX01 · 华快115涵洞东口门岗"
BRIDGE_COLLECTION_NAME = "PX01_A_Bridge"
GATE_COLLECTION_NAME = "PX01_B_Gate"
RAIL_COLLECTION_NAME = "PX01_C_Rails"
GROUND_COLLECTION_NAME = "PX01_D_Ground"
STREET_COLLECTION_NAME = "PX01_E_Street"
BUS_COLLECTION_NAME = "PX01_F_Bus"
FOLIAGE_COLLECTION_NAME = "PX01_G_Foliage"
CAMERA_COLLECTION_NAME = "PX01_Cameras"
LAMP_OBJ_NAME = "行道路灯"


def is_gate_root(col) -> bool:
    """子集合沿用北大门的 ng_child 标签，仅本地署名根集合可回收。"""
    return (col.library is None and col.get("owner_tag") == OWNER_TAG
            and not col.get("ng_child") and col.name != CAMERA_COLLECTION_NAME)


@cache
def load_layout() -> dict:
    """返回各模块共用的测绘与实拍清单，调用方只读。"""
    return json.loads(LAYOUT_PATH.read_text(encoding="utf-8"))


def find_r74_blend(explicit: str | Path | None = None) -> Path | None:
    bundled = PACKAGE_DIR.parents[3] / "Wushan-kit" / "Wushan" / "Wushan-R74.4.blend"
    for candidate in (explicit, os.getenv("WUSHAN_R74_BLEND"), bundled):
        if candidate:
            try:
                path = Path(candidate).expanduser()
                if path.is_file():
                    return path.resolve()
            except (OSError, RuntimeError, ValueError):
                continue
    return None


def default_texture_cache_dir(out_dir: str | Path | None = None) -> Path:
    base = Path(out_dir) if out_dir is not None else Path(tempfile.gettempdir()) / OWNER_TAG
    return base / "_textures_cache"


def load_texture(path: Path, colorspace: str):
    """按色彩空间复用。连无用户的底本图像也保留其原始设置。"""
    import bpy

    filename = str(path.resolve())
    images = bpy.data.images
    for image in images:
        if (image.source == "FILE" and image.colorspace_settings.name == colorspace
                and bpy.path.abspath(image.filepath, library=image.library) == filename):
            return image
    image = images.load(filename, check_existing=False)
    image.colorspace_settings.name = colorspace
    return image


_COORDS = load_layout()["coordinate_system"]
CORRIDOR_S_RANGE = tuple(_COORDS["profile_s_range_m"])
POLYLINE = tuple((p["s"], p["x"], p["y"]) for p in _COORDS["polyline"])
_LINE = (*POLYLINE, tuple(_COORDS["next_control"][k] for k in ("s", "x", "y")))
_S = tuple(p[0] for p in _LINE)
_BEARINGS = tuple(atan2(b[2] - a[2], b[1] - a[1]) for a, b in zip(_LINE, _LINE[1:]))


def _interval(keys, value):
    i = max(0, min(bisect_right(keys, value) - 1, len(keys) - 2))
    return i, (value - keys[i]) / (keys[i + 1] - keys[i])


def _lerp(a, b, t):
    return a + (b - a) * t


def _plan_frame(s):
    """中线按原折线精确分段。宽断面在弯道连续转向，消除内弯交叠。

    33.625 m 急弯和 01/02 接缝正取进出方向角平分线。各在前后 8 m
    内插断面朝向，最大角速率 < 0.039 rad/m，使南侧 24 m 仍可逆。
    仅横断面旋转，中心点和桩号始终保留原折线，不对 XY 做样条拟合。
    """
    i, t = _interval(_S, s)
    _, x, y = _LINE[i]
    _, ex, ey = _LINE[i + 1]
    a, b, c, d, e = _BEARINGS
    k, seam = _S[2], _S[4]
    # 西侧 29.289 m 微折与急弯共用转向区，东侧两折间保留共用方位。
    angles = (a, (b + c) / 2, (c + d) / 2, (c + d) / 2, (d + e) / 2, e)
    j, u = _interval((k - 8, k, k + 8, seam - 8, seam, seam + 8), s)
    angle = _lerp(angles[j], angles[j + 1], max(0.0, min(1.0, u)))
    tx, ty = cos(angle), sin(angle)
    return _lerp(x, ex, t), _lerp(y, ey, t), tx, ty, -ty, tx


def sn_to_xy(s: float, n: float) -> tuple[float, float]:
    x, y, _, _, nx, ny = _plan_frame(s)
    return x + n * nx, y + n * ny


def xy_to_sn(x: float, y: float) -> tuple[float, float]:
    """解过目标点的断面，适用于实测范围；端点以外沿末段继续求解。"""
    lo, hi = CORRIDOR_S_RANGE
    lo -= 100
    hi += 100
    for _ in range(50):
        mid = (lo + hi) / 2
        cx, cy, tx, ty, nx, ny = _plan_frame(mid)
        if (x - cx) * tx + (y - cy) * ty > 0:
            lo = mid
        else:
            hi = mid
    return mid, (x - cx) * nx + (y - cy) * ny


_PROFILE = load_layout()["profile_samples"]
_STATIONS = tuple(row["s"] for row in _PROFILE)
_OFFSETS = tuple(_COORDS["offsets_m"])
_HEIGHTS = tuple(tuple(row["lateral"][str(n)]["z"] for n in _OFFSETS) for row in _PROFILE)
_RAMP = _COORDS["deck_lift_m"]
_RAMP_S = tuple(p[0] for p in _RAMP)


def ground_z(s: float, n: float) -> float:
    """车道优先、缺口取 DSM，沿相邻实测断面和横向偏距双线性内插。范围外取边值。"""
    i, a = _interval(_STATIONS, min(max(s, _STATIONS[0]), _STATIONS[-1]))
    j, b = _interval(_OFFSETS, min(max(n, _OFFSETS[0]), _OFFSETS[-1]))
    left, right = _HEIGHTS[i], _HEIGHTS[i + 1]
    return _lerp(_lerp(left[j], left[j + 1], b), _lerp(right[j], right[j + 1], b), a)


def road_z(s: float) -> float:
    """原始中线高程，未叠加门岗平台。"""
    return ground_z(s, 0)


def road_frame(s: float) -> tuple[float, ...]:
    """中线 x、y，断面局部正交基 tx、ty、nx、ny 和中线路面 z。"""
    return (*_plan_frame(s), road_z(s))


def deck_lift(s: float) -> float:
    """西坡 -2.5..3.5，平段 3.5..25.5 抬升 0.55 m，东坡 25.5..33。"""
    if not _RAMP_S[0] < s < _RAMP_S[-1]:
        return 0.0
    i, t = _interval(_RAMP_S, s)
    return _lerp(_RAMP[i][1], _RAMP[i + 1][1], t)


def deck_z(s: float) -> float:
    return road_z(s) + deck_lift(s)


CAMERAS = {cam["id"]: (tuple(cam["location"]), tuple(cam["look_at"]), cam["focal_mm"])
           for cam in load_layout()["cameras_8"]}
