# SPDX-License-Identifier: MIT
"""把 engine/ 最新静态校园模型清单解析为 Blender 街景热装 manifest。"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import math
from pathlib import Path
import re
import struct
import sys
from typing import Any

DATUM_Z = 6.13
SCHEMA_VERSION = 1
HARD_PROTECT_SPAN_M = 180.0
DEFAULT_RADIUS_M = 350.0
DEFAULT_UNLOAD_RADIUS_M = 500.0

HARD_PROTECT_NAME_TOKENS = (
    "校园车行道",
    "五山地貌",
    "地形网格",
    "林带",
    "全域 ·",
    "人行道",
    "慢行带",
    "R74 ·",
    "华南快速",
    "路缘石",
    "车道缘面",
    "路侧立缘",
    "行道路灯",
    "五山草地",
    "外围地貌",
    "林缘 ·",
    "外缘 ·",
    "林间更新",
    "日常停放",
)

PROTECTED_COLLECTION_PREFIXES = ("EngineOverlay ·",)

EXCLUDED_ASSET_NAMES = frozenset({
    "workshop",
    "hn001",
    "bird",
    "cove",
    "blue",
    "yellow",
    "cycle",
    "moped",
    "coach",
    "wagon",
    "fastback",
    "hatch",
    "sedan",
    "so7",
    "hsCanopyTrike",
    "hsCanopyTrikeNear",
    "huizeDetail",
    "s76zijing",
    "s76zijing-near",
    "hsparcel42",
})

EXCLUDED_ASSET_PREFIXES = ("wear-", "f76")

# 即使底本来源标签看似较早，也必须强制热装的资源。
FORCE_INCLUDE_ASSETS = frozenset({
    "zijingspan",
    "eastapproach",
    "tsexpress",
    "zhuyuan",
    "hs17",
    "jsrf",
})

# 与父建筑共用 OSM 轮廓号、严禁按 pad 判重跳过的局部嵌件。
NEVER_SKIP_BY_PAD_ASSETS = frozenset({
    "sichuang36",
    "sichuangfood",
})

# 在特定底本中已经存在、且无独立 R79/R78 site ID 对应的静态资源。
BASE_CONTAINS_ASSETS_R78 = frozenset({
    "arena",
    "ts13",
    "ts13sign",
    "dorm9",
    "huize",
    "gardenland",
})

# 精确旧壳隐藏规则（基于 R79 底本对象实探结果）。
EXPLICIT_HIDE_RULES: dict[str, dict[str, Any]] = {
    "zijingspan": {
        "hide_exact": ("紫荆桥 · 188244779", "紫荆桥 · 853584765"),
        "allow_large_names": ("紫荆桥 · 188244779", "紫荆桥 · 853584765"),
    },
    "hsarch": {
        "hide_exact": ("滨水步桥 613986242",),
    },
    "zhuyuan": {
        "hide_prefixes": ("center-zhuyuan ",),
        "hide_collections": ("R78 / 竹园宾馆 · 接待厅和南排客房",),
    },
    "sichuang36": {
        "skip_parcel_hide": True,
        "skip_collections": ("现场 / 启林南 36", "启林南 36 /", "R79 · 启林南"),
    },
    "sichuangfood": {
        "skip_parcel_hide": True,
        "skip_collections": ("现场 / 启林南 36", "启林南 36 /", "R79 · 启林南"),
    },
    # 无对应独立旧壳或邻近受保护对象：禁止盲目按位置/编号隐藏。
    "eastapproach": {"skip_parcel_hide": True},
    "tsexpress": {"skip_parcel_hide": True},
    "westgate": {"skip_parcel_hide": True},
    "eastwall": {"skip_parcel_hide": True},
    "huijinggate": {"skip_parcel_hide": True},
    "tsnorth": {"skip_parcel_hide": True},
    "poyang": {"skip_parcel_hide": True},
    "ruyuan": {"skip_parcel_hide": True},
    "arbgate": {"skip_parcel_hide": True},
}

_REV_RE = re.compile(r"(?<![A-Za-z0-9])R(\d{2,3})(?![0-9])")
_FILENAME_REV_RE = re.compile(r"(?<![A-Za-z0-9])[Rr](\d{2,3})(?![0-9])")
_DIR_REV_RE = re.compile(r"^r(\d{2,3})$", re.IGNORECASE)

_NORM_DIVISORS = {
    5120: 127.0,
    5121: 255.0,
    5122: 32767.0,
    5123: 65535.0,
    5125: 4294967295.0,
}

_PARCEL_PREFIXES = (
    "屋面25 ｜",
    "检修层 ｜",
    "窗内24 /",
    "接管26 ｜",
    "帘后25",
)


def _read_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def _file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def is_excluded_asset(asset: str) -> bool:
    if not asset:
        return True
    if asset in EXCLUDED_ASSET_NAMES:
        return True
    if asset.endswith("Near") or asset.endswith("Detail"):
        return True
    return any(asset.startswith(prefix) for prefix in EXCLUDED_ASSET_PREFIXES)


def engine_to_blender_pos(
    pos: list[float] | tuple[float, float, float],
    datum_z: float = DATUM_Z,
) -> list[float]:
    """Three.js/Engine (ex, ey, ez) -> Blender (bx, by, bz) = (ex, -ez, ey + datum_z)."""
    ex, ey, ez = float(pos[0]), float(pos[1]), float(pos[2])
    return [round(ex, 6), round(-ez, 6), round(ey + datum_z, 6)]


def engine_bounds_to_blender_xy(
    bounds: list[Any],
) -> list[float] | None:
    """将引擎世界坐标 bounds（3D [[min],[max]] 或 2D [minX,minZ,maxX,maxZ]）转为 Blender XY。"""
    if not isinstance(bounds, (list, tuple)) or not bounds:
        return None
    if len(bounds) == 2 and all(isinstance(v, (list, tuple)) and len(v) >= 3 for v in bounds):
        ex0, _, ez0 = float(bounds[0][0]), float(bounds[0][1]), float(bounds[0][2])
        ex1, _, ez1 = float(bounds[1][0]), float(bounds[1][1]), float(bounds[1][2])
    elif len(bounds) == 4 and all(type(v) in (int, float) for v in bounds):
        ex0, ez0, ex1, ez1 = float(bounds[0]), float(bounds[1]), float(bounds[2]), float(bounds[3])
    else:
        return None
    min_x, max_x = (ex0, ex1) if ex0 <= ex1 else (ex1, ex0)
    min_z, max_z = (ez0, ez1) if ez0 <= ez1 else (ez1, ez0)
    # by = -ez，因此 Z 的最大值对应 Y 的最小值。
    return [round(min_x, 4), round(-max_z, 4), round(max_x, 4), round(-min_z, 4)]


def _mat4_identity() -> list[float]:
    return [
        1.0, 0.0, 0.0, 0.0,
        0.0, 1.0, 0.0, 0.0,
        0.0, 0.0, 1.0, 0.0,
        0.0, 0.0, 0.0, 1.0,
    ]


def _mat4_mul(a: list[float], b: list[float]) -> list[float]:
    # 行主序 4x4 矩阵乘法。
    out = [0.0] * 16
    for r in range(4):
        ra = r * 4
        for c in range(4):
            out[ra + c] = (
                a[ra] * b[c]
                + a[ra + 1] * b[4 + c]
                + a[ra + 2] * b[8 + c]
                + a[ra + 3] * b[12 + c]
            )
    return out


def _mat4_from_col_major(vals: list[float]) -> list[float]:
    return [float(vals[c * 4 + r]) for r in range(4) for c in range(4)]


def _mat4_from_trs(
    translation: list[float] | None,
    rotation: list[float] | None,
    scale: list[float] | None,
) -> list[float]:
    tx, ty, tz = (float(v) for v in translation) if translation else (0.0, 0.0, 0.0)
    sx, sy, sz = (float(v) for v in scale) if scale else (1.0, 1.0, 1.0)
    qx, qy, qz, qw = (float(v) for v in rotation) if rotation else (0.0, 0.0, 0.0, 1.0)
    xx, yy, zz = qx * qx, qy * qy, qz * qz
    xy, xz, yz = qx * qy, qx * qz, qy * qz
    wx, wy, wz = qw * qx, qw * qy, qw * qz
    return [
        (1.0 - 2.0 * (yy + zz)) * sx, (2.0 * (xy - wz)) * sy, (2.0 * (xz + wy)) * sz, tx,
        (2.0 * (xy + wz)) * sx, (1.0 - 2.0 * (xx + zz)) * sy, (2.0 * (yz - wx)) * sz, ty,
        (2.0 * (xz - wy)) * sx, (2.0 * (yz + wx)) * sy, (1.0 - 2.0 * (xx + yy)) * sz, tz,
        0.0, 0.0, 0.0, 1.0,
    ]


def _mat4_apply(mat: list[float], x: float, y: float, z: float) -> tuple[float, float, float]:
    return (
        mat[0] * x + mat[1] * y + mat[2] * z + mat[3],
        mat[4] * x + mat[5] * y + mat[6] * z + mat[7],
        mat[8] * x + mat[9] * y + mat[10] * z + mat[11],
    )


def _accessor_minmax(accessor: dict[str, Any]) -> tuple[list[float], list[float]] | None:
    lo = accessor.get("min")
    hi = accessor.get("max")
    if not (isinstance(lo, list) and isinstance(hi, list) and len(lo) >= 3 and len(hi) >= 3):
        return None
    out_lo = [float(lo[0]), float(lo[1]), float(lo[2])]
    out_hi = [float(hi[0]), float(hi[1]), float(hi[2])]
    if accessor.get("normalized"):
        div = _NORM_DIVISORS.get(accessor.get("componentType"))
        if div:
            if accessor.get("componentType") in (5120, 5122):
                out_lo = [max(-1.0, v / div) for v in out_lo]
                out_hi = [max(-1.0, v / div) for v in out_hi]
            else:
                out_lo = [v / div for v in out_lo]
                out_hi = [v / div for v in out_hi]
    return out_lo, out_hi


def compute_glb_local_bounds(glb_path: Path) -> tuple[list[float], list[float]] | None:
    """读取 .glb / .glb.gz 的 POSITION accessor 局部包围盒（含量化归一化）。"""
    try:
        raw = glb_path.read_bytes()
        if glb_path.suffix == ".gz":
            raw = gzip.decompress(raw)
        if len(raw) < 20 or raw[:4] != b"glTF":
            return None
        chunk_len, chunk_type = struct.unpack_from("<II", raw, 12)
        if chunk_type != 0x4E4F534A or 20 + chunk_len > len(raw):
            return None
        gltf = json.loads(raw[20:20 + chunk_len].decode("utf-8"))
    except (OSError, ValueError, struct.error, UnicodeError):
        return None

    accessors = gltf.get("accessors") or []
    meshes = gltf.get("meshes") or []
    nodes = gltf.get("nodes") or []
    scenes = gltf.get("scenes") or []
    if not accessors or not meshes:
        return None

    gmin = [math.inf, math.inf, math.inf]
    gmax = [-math.inf, -math.inf, -math.inf]

    def expand_box(lo: list[float], hi: list[float], mat: list[float]) -> None:
        for cx in (lo[0], hi[0]):
            for cy in (lo[1], hi[1]):
                for cz in (lo[2], hi[2]):
                    wx, wy, wz = _mat4_apply(mat, cx, cy, cz)
                    if wx < gmin[0]:
                        gmin[0] = wx
                    if wy < gmin[1]:
                        gmin[1] = wy
                    if wz < gmin[2]:
                        gmin[2] = wz
                    if wx > gmax[0]:
                        gmax[0] = wx
                    if wy > gmax[1]:
                        gmax[1] = wy
                    if wz > gmax[2]:
                        gmax[2] = wz

    def visit(node_idx: int, parent_mat: list[float]) -> None:
        if not 0 <= node_idx < len(nodes):
            return
        node = nodes[node_idx]
        if "matrix" in node and isinstance(node["matrix"], list) and len(node["matrix"]) == 16:
            local = _mat4_from_col_major(node["matrix"])
        else:
            local = _mat4_from_trs(node.get("translation"), node.get("rotation"), node.get("scale"))
        world = _mat4_mul(parent_mat, local)
        mesh_idx = node.get("mesh")
        if type(mesh_idx) is int and 0 <= mesh_idx < len(meshes):
            for prim in meshes[mesh_idx].get("primitives") or []:
                pos_idx = (prim.get("attributes") or {}).get("POSITION")
                if type(pos_idx) is int and 0 <= pos_idx < len(accessors):
                    mm = _accessor_minmax(accessors[pos_idx])
                    if mm is not None:
                        expand_box(mm[0], mm[1], world)
        for child_idx in node.get("children") or []:
            visit(child_idx, world)

    if scenes:
        scene_idx = gltf.get("scene", 0)
        roots = scenes[scene_idx].get("nodes") or [] if 0 <= scene_idx < len(scenes) else []
        for idx in roots:
            visit(idx, _mat4_identity())
    elif nodes:
        child_set = {c for n in nodes for c in (n.get("children") or [])}
        for idx in range(len(nodes)):
            if idx not in child_set:
                visit(idx, _mat4_identity())
    else:
        for mesh in meshes:
            for prim in mesh.get("primitives") or []:
                pos_idx = (prim.get("attributes") or {}).get("POSITION")
                if type(pos_idx) is int and 0 <= pos_idx < len(accessors):
                    mm = _accessor_minmax(accessors[pos_idx])
                    if mm is not None:
                        expand_box(mm[0], mm[1], _mat4_identity())

    if not all(math.isfinite(v) for v in (*gmin, *gmax)):
        return None
    return gmin, gmax


def local_glb_bounds_to_blender_xy(
    local_bounds: tuple[list[float], list[float]],
    pos: list[float] | tuple[float, float, float],
    yaw_rad: float = 0.0,
) -> list[float]:
    """将 glTF 局部 Y-up 包围盒经导入旋转、+yaw Z 旋及平移后投影至 Blender XY。"""
    lo, hi = local_bounds
    tx, ty, _ = engine_to_blender_pos(pos)
    c, s = math.cos(yaw_rad), math.sin(yaw_rad)
    min_x = min_y = math.inf
    max_x = max_y = -math.inf
    for gx in (lo[0], hi[0]):
        for gy in (lo[1], hi[1]):
            for gz in (lo[2], hi[2]):
                # Blender import_scene.gltf: (gx, gy, gz) -> (gx, -gz, gy)
                lx, ly = gx, -gz
                wx = lx * c - ly * s + tx
                wy = lx * s + ly * c + ty
                if wx < min_x:
                    min_x = wx
                if wy < min_y:
                    min_y = wy
                if wx > max_x:
                    max_x = wx
                if wy > max_y:
                    max_y = wy
    return [round(min_x, 4), round(min_y, 4), round(max_x, 4), round(max_y, 4)]


def parse_revision_from_text(text: str | None) -> int | None:
    if not text:
        return None
    nums = [int(m.group(1)) for m in _REV_RE.finditer(text)]
    return max(nums) if nums else None


def parse_revision_from_filename(name: str | None) -> int | None:
    if not name:
        return None
    nums = [int(m.group(1)) for m in _FILENAME_REV_RE.finditer(name)]
    return max(nums) if nums else None


def _collect_site_tokens_and_pads(data: dict[str, Any], key: str) -> tuple[set[str], set[str]]:
    tokens: set[str] = set()
    pads: set[str] = set()

    def add_pad(value: Any) -> None:
        if value is not None and str(value).strip():
            pads.add(str(value).strip())

    def collect_item_pads(item: dict[str, Any]) -> None:
        add_pad(item.get("pad"))
        add_pad(item.get("parcel"))
        for multi in item.get("parcels") or ():
            add_pad(multi)

    if key == "zones":
        for zone_val in (data.get("zones") or {}).values():
            if not isinstance(zone_val, dict):
                continue
            for item in zone_val.get("sites") or []:
                if isinstance(item, str) and item.strip():
                    tokens.add(item.strip())
                elif isinstance(item, dict):
                    if isinstance(item.get("id"), str) and item["id"].strip():
                        tokens.add(item["id"].strip())
                    collect_item_pads(item)
    elif key == "sites":
        sites = data.get("sites") or []
        if isinstance(sites, list):
            for item in sites:
                if isinstance(item, str) and item.strip():
                    tokens.add(item.strip())
                elif isinstance(item, dict):
                    if isinstance(item.get("id"), str) and item["id"].strip():
                        tokens.add(item["id"].strip())
                    collect_item_pads(item)
        elif isinstance(sites, dict):
            for k, val in sites.items():
                if isinstance(k, str) and k.strip():
                    tokens.add(k.strip())
                if isinstance(val, dict):
                    collect_item_pads(val)
    return tokens, pads


def load_base_info(blend_file: str | Path | None) -> dict[str, Any]:
    """读取底本同名 JSON 及上一版（如 r79 -> r78）Campus.json，含站点 ID 与 OSM pad。"""
    info: dict[str, Any] = {
        "base_name": None,
        "base_rev": None,
        "base_label": None,
        "originals": [],
        "current_sites": set(),
        "prev_sites": set(),
        "current_pads": set(),
        "prev_pads": set(),
    }
    if not blend_file:
        return info
    bp = Path(blend_file)
    info["base_name"] = bp.name
    dir_match = _DIR_REV_RE.fullmatch(bp.parent.name)
    if dir_match:
        info["base_rev"] = int(dir_match.group(1))

    meta_path = bp.with_suffix(".json")
    if meta_path.is_file():
        try:
            meta = _read_json(meta_path)
        except (OSError, ValueError):
            meta = {}
        if isinstance(meta, dict):
            info["base_label"] = meta.get("base")
            originals = meta.get("originals")
            if isinstance(originals, dict):
                info["originals"] = sorted(str(k) for k in originals)
            elif isinstance(originals, list):
                info["originals"] = sorted(str(k) for k in originals)
            for section in ("zones", "sites"):
                toks, pads = _collect_site_tokens_and_pads(meta, section)
                info["current_sites"].update(toks)
                info["current_pads"].update(pads)
            if info["base_rev"] is None:
                info["base_rev"] = parse_revision_from_text(str(meta.get("base") or ""))

    if info["base_rev"] is None:
        info["base_rev"] = parse_revision_from_filename(bp.stem)

    if info["base_rev"] is not None:
        prev_dir = bp.parent.parent / f"r{info['base_rev'] - 1}"
        prev_meta = prev_dir / meta_path.name
        if prev_meta.is_file():
            try:
                prev_data = _read_json(prev_meta)
            except (OSError, ValueError):
                prev_data = {}
            if isinstance(prev_data, dict):
                for section in ("zones", "sites"):
                    toks, pads = _collect_site_tokens_and_pads(prev_data, section)
                    info["prev_sites"].update(toks)
                    info["prev_pads"].update(pads)
    return info


def _load_authoring_index(engine_dir: Path) -> dict[str, dict[str, Any]]:
    """按 asset 名汇集 authoring/**/index.json 元数据。"""
    meta_by_asset: dict[str, dict[str, Any]] = {}
    authoring = engine_dir / "content" / "authoring"
    # districts / huashan 优先，其次 blender / dorm9 / shop / banner；忽略 roof 补建以免覆盖主体。
    rel_paths = (
        "districts/index.json",
        "huashan/index.json",
        "blender/index.json",
        "dorm9/index.json",
        "shop/index.json",
        "banner/index.json",
    )
    for rel in rel_paths:
        path = authoring / rel
        if not path.is_file():
            continue
        try:
            data = _read_json(path)
        except (OSError, ValueError):
            continue
        for site in data.get("sites") or []:
            if not isinstance(site, dict):
                continue
            asset = site.get("asset")
            if not asset and rel == "blender/index.json":
                # blender/index.json 里的 taishan-eastlab 未写 asset 字段，按 ID 归口。
                if site.get("id") == "taishan-eastlab":
                    asset = "eastlab"
            if not isinstance(asset, str) or not asset:
                continue
            if asset in meta_by_asset:
                # 保留已有主记录，仅补缺字段。
                cur = meta_by_asset[asset]
                for field in ("bounds", "parcel", "parcels", "codes", "source", "collection", "glbSHA256"):
                    if not cur.get(field) and site.get(field):
                        cur[field] = site[field]
                continue
            meta_by_asset[asset] = dict(site, _authoring_rel=rel)
    return meta_by_asset


def _collect_pack_static_models(engine_dir: Path) -> dict[str, dict[str, Any]]:
    """扫描 content/packs/*.json 与 src/adapters/campus.ts，提取静态校园模型。"""
    models_dir = engine_dir / "public" / "models"
    available_glbs = {
        p.name[:-7]: p for p in models_dir.glob("*.glb.gz") if p.is_file()
    }
    packs_dir = engine_dir / "content" / "packs"
    assets: dict[str, dict[str, Any]] = {}
    if packs_dir.is_dir():
        for pf in sorted(packs_dir.glob("*.json")):
            try:
                pack = _read_json(pf)
            except (OSError, ValueError):
                continue
            if not isinstance(pack, dict) or pack.get("id") == "workshop":
                continue
            pack_models = pack.get("models") or {}
            for entity in pack.get("entities") or []:
                if not isinstance(entity, dict):
                    continue
                if "ride" in entity:
                    continue
                tags = entity.get("tags") or []
                if isinstance(tags, list) and "sport.indoor" in tags:
                    continue
                view = entity.get("view") or {}
                if view.get("kind") != "model":
                    continue
                asset = view.get("asset")
                if not isinstance(asset, str) or is_excluded_asset(asset):
                    continue
                if asset not in available_glbs:
                    continue
                # 若 pack 指定了非标准路径，确保指向 models/<asset>.glb.gz。
                rel = pack_models.get(asset, f"models/{asset}.glb.gz")
                if not isinstance(rel, str) or not rel.endswith(".glb.gz"):
                    continue
                if asset in assets:
                    continue
                pos = entity.get("p") or [0.0, 0.0, 0.0]
                if not (isinstance(pos, list) and len(pos) >= 3):
                    continue
                yaw = float(entity.get("yaw") or 0.0)
                assets[asset] = {
                    "asset": asset,
                    "entity_id": str(entity.get("id") or asset),
                    "name": str(entity.get("name") or asset),
                    "pack": pf.name,
                    "glb_relpath": f"public/{rel}",
                    "p": [float(pos[0]), float(pos[1]), float(pos[2])],
                    "yaw": yaw,
                }

    # 额外核验 src/adapters/campus.ts 中的竞技馆壳体（仅在底本缺失时生效）。
    adapter = engine_dir / "src" / "adapters" / "campus.ts"
    arena_meta = engine_dir / "content" / "venues" / "arena.json"
    if (
        "arena" not in assets
        and "arena" in available_glbs
        and adapter.is_file()
        and "models/arena.glb.gz" in adapter.read_text(encoding="utf-8", errors="ignore")
    ):
        arena_name = "综合体育馆"
        arena_bounds = None
        if arena_meta.is_file():
            try:
                ad = _read_json(arena_meta)
                arena_name = str(ad.get("name") or arena_name)
                if isinstance(ad.get("bounds"), list):
                    arena_bounds = ad["bounds"]
            except (OSError, ValueError):
                pass
        assets["arena"] = {
            "asset": "arena",
            "entity_id": "arena.shell",
            "name": arena_name,
            "pack": "src/adapters/campus.ts",
            "glb_relpath": "public/models/arena.glb.gz",
            "p": [0.0, 0.0, 0.0],
            "yaw": 0.0,
            "extra_bounds": arena_bounds,
        }
    return assets


def _should_skip_for_base(
    asset: str,
    site_id: str,
    codes: list[str],
    parcels: list[str],
    source: str,
    collection: str,
    base_info: dict[str, Any],
) -> str | None:
    if asset in FORCE_INCLUDE_ASSETS:
        return None
    base_rev = base_info.get("base_rev")
    if base_rev is None:
        return None
    current_sites: set[str] = base_info.get("current_sites") or set()
    prev_sites: set[str] = base_info.get("prev_sites") or set()
    current_pads: set[str] = base_info.get("current_pads") or set()
    prev_pads: set[str] = base_info.get("prev_pads") or set()
    tokens = {site_id, *(codes or [])}
    parcel_set = set(parcels or ())
    src_rev = parse_revision_from_text(source)
    coll_rev = parse_revision_from_text(collection)

    # R60/R74/R78/R79 底本已含 184 材质高精度原生东实，禁止用简化版引擎 GLB 覆盖。
    if asset == "eastlab" and base_rev >= 60:
        return "base>=R60_contains:eastlab"

    if base_rev >= 78 and asset in BASE_CONTAINS_ASSETS_R78:
        return f"base>=R78_contains:{asset}"

    if asset == "gardenland" and base_rev >= 74:
        return "base>=R74_contains:gardenland"

    if tokens & current_sites:
        if src_rev is None or src_rev <= base_rev:
            return f"in_current_base:{sorted(tokens & current_sites)[0]}"

    if tokens & prev_sites:
        if (src_rev is None or src_rev <= base_rev) and (coll_rev is None or coll_rev <= base_rev):
            return f"in_prev_base:{sorted(tokens & prev_sites)[0]}"

    if asset not in NEVER_SKIP_BY_PAD_ASSETS and parcel_set:
        cur_pad_hit = parcel_set & current_pads
        if cur_pad_hit and (src_rev is None or src_rev <= base_rev):
            return f"in_current_base_pad:{sorted(cur_pad_hit)[0]}"
        prev_pad_hit = parcel_set & prev_pads
        if (
            prev_pad_hit
            and (src_rev is None or src_rev <= base_rev)
            and (coll_rev is None or coll_rev <= base_rev)
        ):
            return f"in_prev_base_pad:{sorted(prev_pad_hit)[0]}"
    return None


def _normalize_parcels(meta: dict[str, Any]) -> list[str]:
    parcels: list[str] = []
    single = meta.get("parcel")
    if single is not None and str(single).strip():
        parcels.append(str(single).strip())
    multi = meta.get("parcels")
    if isinstance(multi, list):
        for item in multi:
            if item is not None and str(item).strip():
                parcels.append(str(item).strip())
    # 保持稳定顺序去重。
    seen: set[str] = set()
    out: list[str] = []
    for p in parcels:
        if p not in seen:
            seen.add(p)
            out.append(p)
    return out


def bbox_distance_xy(bounds_xy: list[float] | tuple[float, float, float, float], x: float, y: float) -> float:
    min_x, min_y, max_x, max_y = bounds_xy
    dx = 0.0 if min_x <= x <= max_x else (min_x - x if x < min_x else x - max_x)
    dy = 0.0 if min_y <= y <= max_y else (min_y - y if y < min_y else y - max_y)
    return math.hypot(dx, dy)


def plan_overlay_changes(
    entries: list[dict[str, Any]],
    loaded_bounds: dict[str, list[float]],
    x: float,
    y: float,
    load_radius_m: float = DEFAULT_RADIUS_M,
    unload_radius_m: float = DEFAULT_UNLOAD_RADIUS_M,
) -> tuple[list[dict[str, Any]], list[str]]:
    """按加载/卸载双阈值滞回带返回 (待加载条目, 待卸载 ID)。"""
    to_load = [
        entry for entry in entries
        if entry["id"] not in loaded_bounds
        and bbox_distance_xy(entry["bounds_xy"], x, y) <= load_radius_m
    ]
    to_unload = sorted(
        eid for eid, bxy in loaded_bounds.items()
        if bbox_distance_xy(bxy, x, y) > unload_radius_m
    )
    return to_load, to_unload


class HideRefTracker:
    """记录底本旧壳被哪些活跃热装模块隐藏，引用归零后才恢复原状。"""

    def __init__(self) -> None:
        self._by_obj: dict[Any, set[str]] = {}
        self._by_entry: dict[str, set[Any]] = {}

    def hide(self, entry_id: str, obj_key: Any) -> bool:
        owners = self._by_obj.setdefault(obj_key, set())
        first_hide = not owners
        owners.add(entry_id)
        self._by_entry.setdefault(entry_id, set()).add(obj_key)
        return first_hide

    def release(self, entry_id: str) -> list[Any]:
        keys = self._by_entry.pop(entry_id, set())
        restored: list[Any] = []
        for obj_key in keys:
            owners = self._by_obj.get(obj_key)
            if owners is None:
                continue
            owners.discard(entry_id)
            if not owners:
                del self._by_obj[obj_key]
                restored.append(obj_key)
        return restored

    def is_hidden(self, obj_key: Any) -> bool:
        return bool(self._by_obj.get(obj_key))

    @property
    def hidden_count(self) -> int:
        return len(self._by_obj)


def matches_parcel(obj_name: str, parcel: str) -> bool:
    if f"｜ {parcel}" in obj_name or f"｜{parcel}" in obj_name:
        return True
    if obj_name.endswith(f" {parcel}") or obj_name == parcel:
        return True
    if f" / {parcel}" in obj_name:
        return True
    for prefix in _PARCEL_PREFIXES:
        if obj_name.startswith(prefix) and parcel in obj_name:
            return True
    return False


def should_hide_object(
    obj_name: str,
    obj_collections: list[str] | tuple[str, ...],
    obj_span_m: float,
    entry: dict[str, Any],
) -> bool:
    """判断单个底本对象是否应被指定热装条目隐藏（带全校大网与新集合硬保护）。"""
    for coll in obj_collections:
        if any(coll.startswith(p) for p in PROTECTED_COLLECTION_PREFIXES):
            return False
    skip_colls = entry.get("skip_collections") or ()
    for coll in obj_collections:
        if any(tok in coll for tok in skip_colls):
            return False

    allow_large = set(entry.get("allow_large_names") or ())
    if obj_name in allow_large:
        return True

    if any(tok in obj_name for tok in HARD_PROTECT_NAME_TOKENS):
        return False
    if obj_span_m > HARD_PROTECT_SPAN_M:
        return False

    if obj_name in (entry.get("hide_exact") or ()):
        return True
    for prefix in entry.get("hide_prefixes") or ():
        if obj_name.startswith(prefix):
            return True
    for coll_tok in entry.get("hide_collections") or ():
        if any(c == coll_tok or c.startswith(coll_tok) for c in obj_collections):
            return True
    if not entry.get("skip_parcel_hide"):
        for parcel in entry.get("parcels") or ():
            if matches_parcel(obj_name, parcel):
                return True
    return False


def _compute_manifest_fingerprint(
    base_name: str | None,
    base_rev: int | None,
    entries: list[dict[str, Any]],
) -> str:
    payload = {
        "schema_version": SCHEMA_VERSION,
        "datum_z": DATUM_Z,
        "base_name": base_name,
        "base_rev": base_rev,
        "entries": [
            {
                "id": e["id"],
                "asset": e["asset"],
                "glb_relpath": e["glb_relpath"],
                "glb_sha256": e["glb_sha256"],
                "translation_bl": e["translation_bl"],
                "yaw_rad": e["yaw_rad"],
                "bounds_xy": e["bounds_xy"],
                "parcels": e["parcels"],
                "hide_exact": e["hide_exact"],
                "hide_prefixes": e["hide_prefixes"],
                "hide_collections": e["hide_collections"],
                "skip_collections": e["skip_collections"],
                "skip_parcel_hide": e["skip_parcel_hide"],
                "allow_large_names": e["allow_large_names"],
            }
            for e in entries
        ],
    }
    raw = json.dumps(payload, sort_keys=True, ensure_ascii=True, separators=(",", ":"))
    return hashlib.sha256(raw.encode("ascii")).hexdigest()[:24]


def is_engine_overlay_dir_available(engine_dir: str | Path | None) -> bool:
    if not engine_dir:
        return False
    root = Path(engine_dir)
    return (
        (root / "public" / "models").is_dir()
        and (root / "content" / "authoring").is_dir()
    )


def build_overlay_manifest(
    engine_dir: str | Path,
    blend_file: str | Path | None = None,
    out_path: str | Path | None = None,
) -> dict[str, Any]:
    """生成确定性的增量热装清单；仅当 out_path 指定时才落盘。"""
    eng_root = Path(engine_dir).resolve()
    base_info = load_base_info(blend_file)
    authoring = _load_authoring_index(eng_root)
    static_models = _collect_pack_static_models(eng_root)

    entries: list[dict[str, Any]] = []
    skipped: list[dict[str, str]] = []

    for asset in sorted(static_models):
        rec = static_models[asset]
        meta = authoring.get(asset) or {}
        site_id = str(meta.get("id") or rec["entity_id"])
        codes = [str(c) for c in (meta.get("codes") or []) if isinstance(c, str)]
        parcels = _normalize_parcels(meta)
        source = str(meta.get("source") or "")
        collection = str(meta.get("collection") or "")
        skip_reason = _should_skip_for_base(asset, site_id, codes, parcels, source, collection, base_info)
        if skip_reason is not None:
            skipped.append({"id": site_id, "asset": asset, "reason": skip_reason})
            continue

        glb_abs = eng_root / rec["glb_relpath"]
        if not glb_abs.is_file():
            skipped.append({"id": site_id, "asset": asset, "reason": "missing_glb"})
            continue

        pos = rec["p"]
        yaw = float(rec["yaw"])
        bounds_xy = engine_bounds_to_blender_xy(meta.get("bounds") or rec.get("extra_bounds"))
        if bounds_xy is None:
            local_bounds = compute_glb_local_bounds(glb_abs)
            if local_bounds is not None:
                bounds_xy = local_glb_bounds_to_blender_xy(local_bounds, pos, yaw)
        if bounds_xy is None:
            bx, by, _ = engine_to_blender_pos(pos)
            bounds_xy = [round(bx - 10.0, 4), round(by - 10.0, 4), round(bx + 10.0, 4), round(by + 10.0, 4)]

        rule = EXPLICIT_HIDE_RULES.get(asset) or {}
        # 始终实算磁盘 GLB SHA-256，防止上游替换文件未更新索引导致缓存陈旧。
        glb_sha = _file_sha256(glb_abs)

        entries.append({
            "id": site_id,
            "asset": asset,
            "name": str(meta.get("name") or rec["name"]),
            "glb_relpath": rec["glb_relpath"],
            "glb_sha256": glb_sha,
            "translation_bl": engine_to_blender_pos(pos, DATUM_Z),
            "yaw_rad": round(yaw, 8),
            "bounds_xy": bounds_xy,
            "parcels": parcels,
            "hide_exact": sorted(set(rule.get("hide_exact") or ())),
            "hide_prefixes": sorted(set(rule.get("hide_prefixes") or ())),
            "hide_collections": sorted(set(rule.get("hide_collections") or ())),
            "skip_collections": sorted(set(rule.get("skip_collections") or ())),
            "skip_parcel_hide": bool(rule.get("skip_parcel_hide", False)),
            "allow_large_names": sorted(set(rule.get("allow_large_names") or ())),
            "source_note": source or rec["pack"],
        })

    entries.sort(key=lambda item: item["id"])
    skipped.sort(key=lambda item: (item["id"], item["asset"]))
    fingerprint = _compute_manifest_fingerprint(base_info["base_name"], base_info["base_rev"], entries)
    manifest: dict[str, Any] = {
        "schema_version": SCHEMA_VERSION,
        "datum_z": DATUM_Z,
        "base_name": base_info["base_name"],
        "base_rev": base_info["base_rev"],
        "engine_dir": str(eng_root),
        "fingerprint": fingerprint,
        "entry_count": len(entries),
        "entries": entries,
        "skipped": skipped,
    }
    if out_path is not None:
        dest = Path(out_path)
        dest.parent.mkdir(parents=True, exist_ok=True)
        text = json.dumps(manifest, ensure_ascii=False, indent=2) + "\n"
        dest.write_bytes(text.encode("utf-8"))
    return manifest


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="生成五山引擎增量模型热装 manifest")
    parser.add_argument("--engine-dir", required=True, help="engine 源码目录（含 public/models 与 content/authoring）")
    parser.add_argument("--blend-file", default=None, help="底本 .blend 路径（用于读取同名及上版 Campus.json）")
    parser.add_argument("--out", default=None, help="输出 manifest JSON 路径")
    args = parser.parse_args(argv)
    manifest = build_overlay_manifest(args.engine_dir, args.blend_file, args.out)
    print(json.dumps({
        "fingerprint": manifest["fingerprint"],
        "base_name": manifest["base_name"],
        "base_rev": manifest["base_rev"],
        "entry_count": manifest["entry_count"],
        "skipped_count": len(manifest["skipped"]),
        "assets": [e["asset"] for e in manifest["entries"]],
    }, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
