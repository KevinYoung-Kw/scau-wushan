# SPDX-License-Identifier: GPL-3.0-only
"""启林南 · 115 门岗装配与重新打开后的独立校验。"""
from __future__ import annotations

import argparse
import json
from itertools import combinations
import math
from pathlib import Path
import sys

import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
import numpy as np

if not __package__:
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    __package__ = Path(__file__).resolve().parent.name

from . import build as B, config as C, gate_platform

# 与 layout.r74_source 同一份只读底本。桥梁和涵洞的顶点数、包围盒已在清单中。
FACE_COUNTS = {"华南快速 · 7": 42096, "华南快速 · 9": 42232,
               "R74 · 箱涵洞口与内壁 109": 19680, "启林通道 · 隧道口与挡墙": 3740}
GROUND = {
    B.ROAD: (466056, 819989, [[-1630, -866, -16.67998505], [1630, 1170, 19.24272728]]),
    B.TERRAIN: (2948489, 5891140, [[-1779, -1009, -19.81992531], [1779, 1269, 24.47748566]]),
}


def _protected():
    anchors = C.load_layout()["r74_context_anchors"]
    expected = {name: (anchors[name]["vertex_count"], count, anchors[name]["bbox"])
                for name, count in FACE_COUNTS.items()}
    objects, changed = {}, []
    for name, (vertices, faces, bbox) in (expected | GROUND).items():
        obj = bpy.context.scene.objects.get(name)
        if obj is None or obj.type != "MESH":
            changed.append(name)
            continue
        points = [obj.matrix_world @ Vector(p) for p in obj.bound_box]
        bounds = [[fn(axis) for axis in zip(*points)] for fn in (min, max)]
        delta = max(abs(a-b) for actual, ref in zip(bounds, bbox) for a, b in zip(actual, ref))
        counts = (len(obj.data.vertices), len(obj.data.polygons))
        digest = B.mesh_sha256(obj)
        objects[name] = {"sha256": digest, "modifiers": len(obj.modifiers),
                         "visible": not (obj.hide_viewport or obj.hide_render or obj.hide_get()),
                         "vertices": counts[0], "faces": counts[1], "bbox": bounds,
                         "bbox_max_delta_m": round(delta, 7)}
        # 清单的米制坐标按小数点后八位保存。
        if (counts != (vertices, faces) or delta > 1e-8 or not objects[name]["visible"]
                or obj.modifiers or digest != C.load_layout()["r74_mesh_sha256"][name]):
            changed.append(name)
    return {"pass": not changed, "changed": changed, "objects": objects}


def require_r74():
    bpy.context.view_layer.update()
    check = _protected()
    if not check["pass"]:
        raise ValueError(f"底本保护对象指纹不符 {check['changed']}")


def _geometry(objects):
    meshes = {obj.data for obj in objects}
    donors = {o.data for o in objects if o.get("r74_donor")}
    nan_vertices = degenerate = 0
    examples = []
    for mesh in meshes:
        coords = np.empty(3*len(mesh.vertices), dtype=np.float32)
        mesh.vertices.foreach_get("co", coords)
        nan_vertices += int((~np.isfinite(coords.reshape(-1, 3)).all(axis=1)).sum())
        areas = np.empty(len(mesh.polygons), dtype=np.float32)
        mesh.polygons.foreach_get("area", areas)
        bad = np.flatnonzero((~np.isfinite(areas)) | (areas < 1e-8))
        degenerate += len(bad)
        examples.extend(f"{mesh.name}#{i}" for i in bad[:10-len(examples)])
    invalid = [o.name for o in objects if not o.data.polygons or
               not all(math.isfinite(v) for row in o.matrix_world for v in row)
               or abs(o.matrix_world.to_3x3().determinant()) < 1e-12]
    return {"pass": bool(meshes) and not (nan_vertices or degenerate or invalid),
            "mesh_objects": len(objects), "unique_meshes": len(meshes),
            "unique_vertices": sum(len(m.vertices) for m in meshes),
            "unique_faces": sum(len(m.polygons) for m in meshes),
            "donor_vertices": sum(len(m.vertices) for m in donors),
            "authored_vertices": sum(len(m.vertices) for m in meshes-donors),
            "donor_faces": sum(len(m.polygons) for m in donors),
            "authored_faces": sum(len(m.polygons) for m in meshes-donors),
            "nan_vertices": nan_vertices, "degenerate_faces": degenerate,
            "degenerate_samples": examples, "invalid_objects": invalid}


def _coverage(objects):
    layout = C.load_layout()
    ids = {item["id"] for item in layout["objects_manifest"]}
    found = {obj.get("px115_id") for obj in objects if not obj.hide_render and obj.data.polygons}
    mats = {s.material for obj in objects for s in obj.material_slots
            if s.material and s.material.get("texture_key")}
    keys = {m["texture_key"] for m in mats}
    signs = {item["id"] for item in layout["signs_manifest"]}
    missing = sorted(s for s in signs if "tex_"+s.lower() not in keys)
    images = {node.image for m in mats for node in m.node_tree.nodes if node.type == "TEX_IMAGE"}
    unpacked = [img.name if img else "missing" for img in images
                if not img or not img.packed_file or min(img.size) < 1]
    return {"pass": len(ids & found) == len(ids) == 55 and len(signs) == 35
            and not missing and bool(images) and not unpacked,
            "objects_covered": len(ids & found), "missing_ids": sorted(ids-found),
            "signs_covered": len(signs)-len(missing), "missing_signs": missing,
            "images": len(images), "unpacked": unpacked}


def _foliage(root, objects):
    specs = {d["mesh_name"]: d for d in C.load_layout()["r74_foliage_donors"]}
    trees = [obj for obj in objects if obj.get("r74_donor")]
    used = {obj.data.name for obj in trees}
    mode = root.get("foliage_mode")
    bad = []
    for obj in trees:
        mesh = obj.data
        spec = specs.get(mesh.name)
        if (obj["r74_donor"] != mesh.name or not spec or len(mesh.vertices) != spec["vertex_count"]
                or len(mesh.polygons) != spec["polygon_count"]):
            bad.append(obj.name)
    if mode == "r74":
        count = len({tuple(o.location) for o in trees})
        if used != {name for name in specs if "island_tree_01" not in name and "jacaranda" not in name}:
            bad.append("donor_set")
        gold = {slot.material for o in trees for slot in o.material_slots if slot.link == "OBJECT"}
        if not gold or not all(any(n.type == "MIX" and n.data_type == "RGBA"
                                   and n.inputs[6].is_linked and n.outputs[2].is_linked
                                   for n in m.node_tree.nodes) for m in gold):
            bad.append("autumn_mix")
    else:
        count = sum(bool(o.get("tree_prototype")) for o in objects)
        if len({o.data for o in objects if o.get("tree_prototype")}) != 4:
            bad.append("prototype_count")
    return {"pass": mode in ("r74", "procedural") and not bad and count == root.get("tree_count") == 41,
            "mode": mode, "tree_count": count, "donor_meshes": sorted(used), "invalid": bad}


def _grounding(objects, context):
    """在实际网格上取台面/底裙双向首击。设备按基座中心量至最终支撑面。"""
    def group(code):
        return [o for o in objects if o.get("px115_id") == "P01_" + code]

    platform, = group("B01")
    asphalt, = [o for o in group("D03") if o.visible_shadow]
    records, issues = [], []

    def base_z(x, y):
        if not context:
            return gate_platform.platform_ground(*C.xy_to_sn(x, y))
        for name in (B.ROAD, B.TERRAIN):
            z = B.vertical_hit(bpy.data.objects[name], x, y)
            if z is not None:
                return z
        raise ValueError(f"未命中底本路面或地形 {(x, y)}")

    for code, expected, lo, hi in (("A01", 1, .35, .65), ("A02", 1, .35, .65),
                                   ("A03", 1, .35, .65), ("A04", 1, .35, .65),
                                   ("C02", 4, .010, .036), ("C03", 5, .010, .036),
                                   ("E01", 1, .025, .050)):
        parts = [o for o in group(code) if not code.startswith("A") or "桥墩" in o.name]
        if len(parts) != expected:
            issues.append(f"{code} 基座数量 {len(parts)}")
        for obj in parts:
            x, y, _ = obj.matrix_world.translation
            support = base_z(x, y)
            if code in ("C03", "E01"):
                for obj_surface in (platform, asphalt):
                    hit = B.vertical_hit(obj_surface, x, y)
                    if hit is not None:
                        support = max(hit, support)
            bottom = min((obj.matrix_world @ v.co).z for v in obj.data.vertices)
            depth = support-bottom
            records.append({"object": obj.name, "support_z": round(support, 5),
                            "bottom_z": round(bottom, 5), "buried_m": round(depth, 5)})
            if not lo <= depth <= hi:
                issues.append(obj.name)

    stations = (-2.498, 0, 3.5, 10, 17, 25.5, 28, 31, 32.998)
    depths, errors, seams = [], [], []
    for s in stations:
        for n in (-3.4, -3.1, -3., -2.5, -2, 0, 2, 3.1):
            x, y = C.sn_to_xy(s, n)
            top = B.vertical_hit(platform, x, y)
            bottom = B.vertical_hit(platform, x, y, bottom=True)
            if top is None or bottom is None:
                issues.append(f"B01 缺面 {s},{n}")
                continue
            support = base_z(x, y)
            if context:
                support = max(support, *(B.vertical_hit(bpy.data.objects[k], x, y) or -100
                                         for k in (*gate_platform.ROAD_LAYERS, *gate_platform.NORTH_LAYERS)))
            depths.append(support-bottom)
            errors.append(abs(top-gate_platform.deck(s, n)))
            if s in (stations[0], stations[-1]):
                seams.append(abs(top-support))
            if not (.46 <= depths[-1] <= .59 and errors[-1] < .004
                    and (s not in (stations[0], stations[-1]) or seams[-1] < .01)):
                issues.append(f"B01 {s},{n}")
    return {"pass": not issues, "issues": issues, "footings": records,
            "platform": {"samples": len(depths), "min_buried_m": min(depths, default=None),
                         "max_buried_m": max(depths, default=None),
                         "max_top_error_m": max(errors, default=None),
                         "max_seam_error_m": max(seams, default=None)}}


def _code(obj):
    return obj.get("px115_id", "")[4:]


def _world_points(obj):
    world = obj.matrix_world
    return [world @ v.co for v in obj.data.vertices]


def _bvh(obj):
    return BVHTree.FromPolygons(_world_points(obj), [tuple(f.vertices) for f in obj.data.polygons])


def _contacts(objects, context):
    """按实体底缘而非包围盒投影取点。分开检查地脚、贴花、悬挂件和梁座。"""
    items = [o for o in objects if _code(o) and not (o.get("r74_donor") or o.get("tree_prototype"))]
    pads = [o for o in items if o.visible_shadow and _code(o) in {"B01", "D03", "D05", "D06", "D07", "A09"}
            or "洞口接坡" in o.name]
    layers = [bpy.data.objects[k] for k in (*gate_platform.ROAD_LAYERS, *gate_platform.NORTH_LAYERS,
                                             B.TERRAIN)] if context else []
    failures, records = [], {}
    fence = _bvh(next(o for o in items if _code(o) == "E02"))
    for obj in items:
        code = _code(obj)
        points = _world_points(obj)
        low = min(v.z for v in points)
        corners = [v for v in points if v.z <= low+.002]
        limit = .01
        mode = "footing"
        if obj.parent:
            mode = "pivot"
            # 杆臂与轴承之间留转动游隙，牌面另贴在杆臂上。
            mate = "轴承" if "BoomArm" in obj.name else "BoomArm"
            other, = [o for o in items if _code(o) == code and mate in o.name]
            support = _bvh(other)
            gaps = [min(support.find_nearest(v)[3] for v in points)]
            limit = .025
        elif "盖梁" in obj.name:
            mode = "pier"
            columns = [o for o in items if "桥墩" in o.name and _code(o) == code]
            gaps = [low-max(v.z for v in _world_points(o)) for o in columns]
        elif "桌上围挡牌" in obj.name:
            mode, limit = "wall", .053
            gaps = [fence.find_nearest(v)[3] for v in corners]
        else:
            if _is_paint(obj):
                mode, limit, corners = "paint", .008, points
                if obj.visible_shadow:
                    failures.append(obj.name+" 未关闭标线投影")
            # 独立支腿处在不同标高，检查每一根杆件底环，含倾斜管脚。
            if code in ("E06", "F01", "F02", "F03", "A11") or "机动车预约入口" in obj.name or code == "E05" and obj.name.endswith(("s26", "s28")):
                import bmesh
                bm = bmesh.new()
                bm.from_mesh(obj.data)
                seen = set()
                for first in bm.verts:
                    if first.index in seen:
                        continue
                    stack, island = [first], []
                    while stack:
                        v = stack.pop()
                        if v.index in seen:
                            continue
                        seen.add(v.index)
                        island.append(points[v.index])
                        stack.extend(e.other_vert(v) for e in v.link_edges)
                    floor = min(v.z for v in island)
                    # 伸至地面的长腿或接地脚垫。横撑、椅背和上部构件单独架空。
                    height = max(v.z for v in island)-floor
                    long_leg = (code in {"E05", "E07"} and height > 1 and len(island) == 8 or code == "E06" and height > .35
                                or code.startswith("F") and (height > .32 or len(island) == 32))
                    rail_foot = code == "A11" and "铁马" in obj.name and .055 < height < .075 and len(island) == 24
                    if floor < low+.39 and (long_leg or rail_foot):
                        corners.extend(v for v in island if v.z <= floor+.003)
                bm.free()
            if code == "B11" and "监控" in obj.name:
                corners.extend(v for v in points if abs(v.z-obj.matrix_world.translation.z) < .001)
            supports = [o for o in pads if o != obj and obj not in pads]
            gaps = []
            for v in corners:
                hits = [gate_platform.host_hit(o, v.x, v.y, -5.) for o in layers]
                hits.extend(B.vertical_hit(o, v.x, v.y) for o in supports)
                if not context:
                    hits.append(gate_platform.platform_ground(*C.xy_to_sn(v.x, v.y)))
                height = max((z for z in hits if z is not None), default=-100)
                gaps.append(v.z-height)
        worst = max(gaps, default=100.)
        records[obj.name] = dict(mode=mode, samples=len(gaps), max_gap_m=round(worst, 5))
        if worst > limit:
            failures.append(obj.name)
    return {"pass": not failures and bool(items), "objects": len(items), "issues": failures,
            "samples": sum(q["samples"] for q in records.values()), "details": records}


def _crossings(objects, context):
    """对非铺装件逐对比对，并独立量测原桥梁、通道和基脚交界。"""
    groups, cache = {}, {}
    for obj in objects:
        groups.setdefault(_code(obj), []).append(obj)

    def tree(o):
        if o not in cache:
            cache[o] = _bvh(o)
        return cache[o]

    def overlaps(left, right):
        return sum(len(tree(a).overlap(tree(b))) for a in left for b in right)

    pairs = ("B05:E02", "B03:E02", "B11:A02", "B10:A03", "B02:B04",
             "A07:A08", "C04:E04", "C02:C04", "B05:B08", "B05:B06", "B10:B02")
    counts = {}
    for pair in pairs:
        a,b = pair.split(":")
        counts[pair] = overlaps(groups[a], groups[b])
    for code in ("B06", "B07"):
        counts[code+":clamp"] = overlaps([o for o in groups[code] if "BoomArm" in o.name],
                                         [o for o in groups[code] if "轴承" in o.name])
    back = min(v.y for o in groups["B03"] for v in _world_points(o))
    authored = [o for o in objects if _code(o) and not (o.get("r74_donor") or o.get("tree_prototype"))]
    solids = [o for o in authored if _code(o) not in {"B01", "D01", "D02", "D03", "D05", "D06", "D07"}
              and "洞口接坡" not in o.name]
    # A09 含墙，不能把整件按铺地跳过。只有步道本身容许北墩与灯杆锚固。
    structural = {}
    for pier in range(1, 5):
        cap = "A01" if pier <= 2 else "A03"
        for code in (f"A0{pier}", "A05"):
            column = f"P01_{code}_桥墩{pier}及管线"
            structural[frozenset((column, f"P01_{cap}_倒角盖梁与纵向T肋"))] = "墩梁连接"
        structural[frozenset((f"P01_A05_桥墩{pier}及管线", "P01_A09_北人行道与灰墙"))] = "步道基脚"
    for label in ("校园弯臂灯", "北人行道监控柱"):
        structural[frozenset(("P01_E09_"+label, "P01_A09_北人行道与灰墙"))] = "步道基脚"
    for i in range(1, 6):
        structural[frozenset(f"P01_A11_移动铁马{j}" for j in (i, i+1))] = "铁马串联"
    for i, rail in ((1, 4), (4, 5)):
        structural[frozenset((f"P01_A0{i}_桥墩{i}及管线", f"P01_C0{rail}_随坡挡墙与双横杆"))] = "坡脚"
    structural[frozenset(("P01_A06_双孔东口与防撞墙", "P01_G04_锥坡外草坪"))] = "草坡接石坡"
    unexpected, accepted, bridge, bearings = {}, {}, {}, {}
    for left, right in combinations(solids, 2):
        hits = tree(left).overlap(tree(right))
        if not hits:
            continue
        key = " × ".join(sorted((left.name, right.name)))
        reason = structural.get(frozenset((left.name, right.name)))
        if reason == "步道基脚":
            pavement = left if _code(left) == "A09" else right
            index = int(pavement == right)
            wall = {slot for slot, mat in enumerate(pavement.data.materials)
                    if mat.name.split(".")[0] in {"PX01 · orange", "PX01 · washed"}}
            if any(pavement.data.polygons[hit[index]].material_index in wall for hit in hits):
                reason = None
        if reason:
            accepted[key] = {"reason": reason, "pairs": len(hits)}
        else:
            unexpected[key] = len(hits)

    def contact_counts(ref):
        upper_faces = set()
        for face in ref.data.polygons:
            point = ref.matrix_world @ face.center
            if 526 < point.x < 616 and 215 < point.y < 266:
                s, _ = C.xy_to_sn(point.x, point.y)
                if point.z > C.road_z(s)+.3:
                    upper_faces.add(face.index)
        total, high = {}, {}
        for obj in authored:
            key = _code(obj)
            hits = tree(obj).overlap(tree(ref))
            total[key] = total.get(key, 0) + len(hits)
            high[key] = high.get(key, 0) + sum(j in upper_faces for _, j in hits)
        return total, high

    legacy, upper, raw_channel = {}, {}, {}
    channel_ok = True
    if context:
        counts["B03:华南快速 · 7"] = overlaps(groups["B03"], [bpy.data.objects["华南快速 · 7"]])
        for name, code in (("华南快速 · 7", "A01"), ("华南快速 · 9", "A03")):
            ref = bpy.data.objects[name]
            for obj in authored:
                n = len(tree(obj).overlap(tree(ref)))
                if n:
                    target = bearings if obj.name == f"P01_{code}_倒角盖梁与纵向T肋" else bridge
                    target[obj.name+" × "+name] = n
        depsgraph = bpy.context.evaluated_depsgraph_get()
        for name in (*gate_platform.NORTH_LAYERS, "启林通道 · 隧道口与挡墙"):
            ref = bpy.data.objects[name]
            legacy[name], upper[name] = contact_counts(ref.evaluated_get(depsgraph))
            if name == B.CHANNEL:
                _, raw_channel = contact_counts(ref)
                if ref.modifiers.get(B.CHANNEL_MASK_MOD_NAME):
                    channel_ok = not any(upper[name].values())
    return {"pass": not (any(counts.values()) or unexpected or bridge) and channel_ok and back >= 235.3,
            "pairs": counts, "solid_count": len(solids), "solid_pairs": math.comb(len(solids), 2),
            "unexpected": unexpected, "structural_contacts": accepted,
            "bridge_pairs": len(authored)*2 if context else 0, "bridge_conflicts": bridge,
            "bridge_bearings": bearings, "legacy_channel_raw_upper": raw_channel,
            "station_y_min": round(back, 5), "legacy_contacts_including_foundations": legacy,
            "legacy_upper_contacts": upper}


def _is_paint(obj):
    return _code(obj) in {"D01", "D02"} or "路面漆" in obj.name


def _pavement(objects):
    """顶面逐角、面心复核旧层净高，裙墙与底面不算通行面。"""
    layers = [bpy.data.objects[k] for k in (*gate_platform.ROAD_LAYERS, *gate_platform.NORTH_LAYERS)]
    details = {}
    for obj in objects:
        code = _code(obj)
        if code not in {"B01", "D01", "D02", "D03", "D05", "D06", "D07"}:
            continue
        coords = _world_points(obj)
        samples = set()
        for f in obj.data.polygons:
            if f.normal.z > .7:
                samples.update(tuple(coords[i]) for i in f.vertices)
                samples.add(tuple(obj.matrix_world @ f.center))
        worst, bad, place, hits = 100., 0, None, 0
        for x,y,z in samples:
            for layer in layers:
                h = gate_platform.host_hit(layer, x, y, -5.)
                if h is None:
                    continue
                hits += 1
                if z-h < worst:
                    worst, place = z-h, [layer.name, x, y, z]
                if h-z > .0005:
                    bad += 1
        if _is_paint(obj) and code in {"D03", "D05"}:
            code += "_paint"
        details[code] = dict(samples=len(samples), hits=hits, penetrations=bad,
                             min_clearance_m=round(worst, 6) if hits else None, closest=place)
    return {"pass": len(details) == 9 and all(d["samples"] and not d["penetrations"] for d in details.values()),
            "surfaces": details}


def _trajectory(root, objects):
    """按渲染器同一组 Bézier 曲线逐帧量最近实体表面和灯杆轴距。"""
    from . import render
    scene = bpy.data.scenes.new("PX115 trajectory test")
    camera, pivot = render._video_camera(scene, root)
    curves = camera.animation_data.action.layers[0].strips[0].channelbags[0].fcurves
    curves = sorted(curves, key=lambda c: c.array_index)
    obstacles = [o for o in objects if _code(o) and not o.parent
                 and not (o.get("r74_donor") or o.get("tree_prototype"))]
    meshes = {o:_bvh(o) for o in obstacles}
    lamp, = [o for o in obstacles if _code(o) == "E01"]
    moving = [(o, BVHTree.FromPolygons([v.co for v in o.data.vertices],
                                       [tuple(f.vertices) for f in o.data.polygons]))
              for o in objects if o.parent and _code(o) in {"B06", "B07"}]
    tilt = next(c for c in pivot.animation_data.action.layers[0].strips[0].channelbags[0].fcurves
                if c.data_path == "rotation_euler" and c.array_index == 0)
    nearest = (1e4, None, None)
    axis = (1e4, None)
    try:
        for frame in range(600):
            eye = Vector(tuple(c.evaluate(frame) for c in curves))
            axis = min(axis, ((eye-lamp.matrix_world.translation).xy.length, frame))
            for obj, mesh in moving:
                parent = obj.parent
                transform = (Matrix.Translation(parent.location) @ Matrix.Rotation(parent.rotation_euler.z, 4, "Z")
                             @ Matrix.Rotation(tilt.evaluate(frame) if parent == pivot else 0., 4, "X"))
                dist = mesh.find_nearest(transform.inverted() @ eye)[3]
                if dist < nearest[0]:
                    nearest = dist, frame, obj.name
            for obj, mesh in meshes.items():
                dist = mesh.find_nearest(eye)[3]
                if dist < nearest[0]:
                    nearest = dist, frame, obj.name
    finally:
        data = camera.data
        for obj in list(scene.objects):
            action = obj.animation_data.action
            bpy.data.objects.remove(obj, do_unlink=True)
            bpy.data.actions.remove(action)
        bpy.data.cameras.remove(data)
        bpy.data.scenes.remove(scene)
    return {"pass": nearest[0] >= .45 and axis[0] >= .48, "frames": 600,
            "obstacles": len(meshes)+len(moving), "closest_m": round(nearest[0], 5), "frame": nearest[1],
            "object": nearest[2], "lamp_axis_m": round(axis[0], 5), "lamp_frame": axis[1]}


def _boom(root):
    scene = bpy.context.scene
    pivot, = [o for o in root.all_objects if o.get("px115_id") == "P01_B06" and o.type == "EMPTY"]
    arm, = [o for o in pivot.children if "BoomArm" in o.name]
    # 用横杆实体最长边两端中心验证真实仰角，包含父子变换。
    verts = [v.co for v in arm.data.vertices]
    tip = max(v.y for v in verts)
    end = [v for v in verts if abs(v.y-tip) < 1e-5]
    point = sum(end, Vector())/len(end)
    origin = Vector((point.x, 0, 0))
    saved = scene.frame_current, scene.frame_subframe
    readings, errors = [], []
    try:
        for key in C.load_layout()["video_a_trajectory"]["P01_B06"]["keyframes"]:
            frame = key["recommended_frame"]
            scene.frame_set(frame)
            delta = arm.matrix_world @ point - arm.matrix_world @ origin
            actual = math.degrees(math.atan2(delta.z, delta.xy.length))
            errors.append(abs(actual-key["angle_deg"]))
            readings.append([frame, round(actual, 3)])
    finally:
        scene.frame_set(saved[0], subframe=saved[1])
    return {"pass": max(errors) < .01 and len(pivot.children) == 2 and tip > 2,
            "pivot": pivot.name, "frame_angle_deg": readings, "length_m": round(tip, 4)}


def _lamps(expect_masked):
    layout = C.load_layout()
    expected = {i for lamp in layout["conflict_lamps"] for i in lamp["group_vertices"]}
    protected = {i for lamp in layout["protected_lamps"] for i in lamp["group_vertices"]}
    result = _roundtrip(C.LAMP_OBJ_NAME, B.LAMP_MASK_MOD_NAME, B.LAMP_VG_NAME,
                        B.apply_conflict_lamp_mask, expect_masked, expected, protected)
    result["hidden_pole_count"] = result["initial"]["hidden_vertices"]//24
    result["protected_islands"] = [lamp["island_id"] for lamp in layout["protected_lamps"]]
    return result


def _channel(expect_masked):
    obj = bpy.data.objects[B.CHANNEL]
    expected = set(B._channel_vertices(obj))
    protected = {i for f in obj.data.polygons if f.material_index in (0, 3, 4) for i in f.vertices}
    return _roundtrip(B.CHANNEL, B.CHANNEL_MASK_MOD_NAME, B.CHANNEL_VG_NAME,
                      B.apply_legacy_channel_mask, expect_masked, expected, protected)


def _roundtrip(name, modifier, group_name, apply, expect_masked, expected, protected):
    obj = bpy.data.objects[name]
    reference = C.load_layout()["r74_mesh_sha256"][name]
    original_xyz = np.empty((len(obj.data.vertices), 3), dtype=np.float32)
    obj.data.vertices.foreach_get("co", original_xyz.ravel())
    kept = np.delete(original_xyz, sorted(expected), axis=0)

    def inspect(enabled):
        mod = obj.modifiers.get(modifier)
        group = obj.vertex_groups.get(group_name)
        indices = {v.index for v in obj.data.vertices for g in v.groups
                   if group and g.group == group.index and g.weight > .5}
        valid = (mod is None and group is None) if not enabled else bool(
            mod and group and mod.type == "MASK" and mod.vertex_group == group.name
            and mod.invert_vertex_group and mod.show_viewport and mod.show_render)
        evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
        hidden = len(obj.data.vertices)-len(evaluated.data.vertices)
        xyz = np.empty((len(evaluated.data.vertices), 3), dtype=np.float32)
        evaluated.data.vertices.foreach_get("co", xyz.ravel())
        digest = B.mesh_sha256(obj)
        same = np.array_equal(xyz, kept if enabled else original_xyz)
        return {"pass": digest == reference and same and valid and indices == (expected if enabled else set())
                and hidden == len(indices) and not indices & protected,
                "sha256": digest, "evaluated_matches": same,
                "enabled": enabled, "hidden_vertices": hidden, "protected_hits": len(indices & protected),
                "groups": int(group is not None), "modifiers": int(mod is not None)}

    original = inspect(expect_masked)
    if not original["pass"]:
        return {"pass": False, "initial": original}
    steps = []
    try:
        for enable in (True, False, True):
            apply(enable)
            steps.append(inspect(enable))
    finally:
        if not expect_masked:
            apply(False)
    return {"pass": all(step["pass"] for step in steps) and inspect(expect_masked) == original,
            "initial": original, "roundtrip": steps, "hidden_vertex_count": original["hidden_vertices"]}


@gate_platform.terrain_layers()
def run_checks(root=None, *, context_mode=None, expect_lamps_masked=None, expect_channel_masked=None):
    bpy.context.view_layer.update()
    if root is None:
        root, = [c for c in bpy.data.collections if C.is_gate_root(c)]
    if context_mode is None:
        context_mode = B.ROAD in bpy.data.objects
    if expect_lamps_masked is None:
        expect_lamps_masked = bool(root.get("mask_old_lamps"))
    if expect_channel_masked is None:
        expect_channel_masked = bool(root.get("mask_legacy_channel"))
    objects = [obj for obj in root.all_objects if obj.type == "MESH"]
    tests = {"coverage": lambda: _coverage(objects), "geometry_health": lambda: _geometry(objects),
             "foliage": lambda: _foliage(root, objects), "grounding": lambda: _grounding(objects, context_mode),
             "boom": lambda: _boom(root)}
    tests.update(bottom_corners=lambda: _contacts(objects, context_mode),
                 intersections=lambda: _crossings(objects, context_mode),
                 trajectory=lambda: _trajectory(root, objects))
    if context_mode != (B.ROAD in bpy.data.objects):
        tests["requested_mode"] = lambda: {"pass": False, "expected_context": context_mode}
    if context_mode:
        tests["legacy_channel_mask"] = lambda: _channel(expect_channel_masked)
        tests["pavement"] = lambda: _pavement(objects)
        tests.update(conflict_lamp_mask=lambda: _lamps(expect_lamps_masked), protected_objects=_protected)
    checks = {}
    for name, test in tests.items():
        try:
            checks[name] = test()
        except (ValueError, RuntimeError, KeyError, IndexError) as error:
            checks[name] = {"pass": False, "error": str(error)}
        print(f"[PX115] {name} {'PASS' if checks[name]['pass'] else 'FAIL'}", flush=True)
    failures = [name for name, check in checks.items() if not check["pass"]]
    return {"ok": not failures, "mode": "context" if context_mode else "standalone",
            "blender": bpy.app.version_string, "checks": checks, "failures": failures}


def write_report(report, out):
    path = B.output_path(out, ".json")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False)+"\n",
                    encoding="utf-8", newline="\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--context", action=argparse.BooleanOptionalAction, default=None)
    parser.add_argument("--standalone", dest="context", action="store_false", default=None)
    parser.add_argument("--expect-lamps-masked", action=argparse.BooleanOptionalAction, default=None)
    parser.add_argument("--expect-channel-masked", action=argparse.BooleanOptionalAction, default=None)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else [])
    report = run_checks(context_mode=args.context, expect_lamps_masked=args.expect_lamps_masked,
                        expect_channel_masked=args.expect_channel_masked)
    if args.out:
        write_report(report, args.out)
    if not report["ok"]:
        raise RuntimeError(f"校验失败 {report['failures']}")


if __name__ == "__main__":
    main()
