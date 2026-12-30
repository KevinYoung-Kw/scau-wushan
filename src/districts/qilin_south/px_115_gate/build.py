# SPDX-License-Identifier: GPL-3.0-only
"""启林南 · 115 涵洞东口。只读打开 R74.4 或新建空场景，装配后另存。"""
from __future__ import annotations

import argparse
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys

import bpy
from mathutils import Vector

if not __package__:
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    __package__ = Path(__file__).resolve().parent.name

from . import config as C, corridor_props, foliage, gate_platform, textures
from .textures import _is_inside_package

__all__ = ["install_geometry", "apply_conflict_lamp_mask", "apply_legacy_channel_mask", "main"]
ROAD = "校园车行道"
TERRAIN = "五山地貌 · DSM 滤波与场坪修正"
LAMP_VG_NAME = "PX115_Hide_Conflict_Lamps"
LAMP_MASK_MOD_NAME = "PX115_Mask_Conflict_Lamps"


def output_path(path, suffix=None):
    path = Path(path).expanduser()
    if _is_inside_package(path) or path.is_symlink():
        raise ValueError(f"拒绝写入源码目录或输出链接 {path}")
    if suffix and path.suffix.lower() != suffix:
        raise ValueError(f"输出文件须以 {suffix} 结尾")
    return path.resolve()


def _remove_existing_owned_collections():
    """沿用泰山北门的归属约定，保留后来添加的对象、外部链接和层级。"""
    def retire(col):
        for child in list(col.children):
            if child.users > 1:
                col.children.unlink(child)
            elif child.library is None and child.get("owner_tag") == C.OWNER_TAG:
                retire(child)
        for obj in list(col.objects):
            if len(obj.users_collection) > 1 or (
                    obj.library is None and obj.get("owner_tag") == C.OWNER_TAG):
                col.objects.unlink(obj)
                if obj.users == 0:
                    bpy.data.objects.remove(obj, do_unlink=False)
        if not col.objects and not col.children:
            bpy.data.collections.remove(col)
        else:
            del col["owner_tag"]

    for root in [col for col in bpy.data.collections if C.is_gate_root(col)]:
        retire(root)


def _mark_members(root):
    for child in root.children_recursive:
        child["owner_tag"] = C.OWNER_TAG
        child["ng_child"] = True
    for obj in root.all_objects:
        obj["owner_tag"] = C.OWNER_TAG
    root["ng_members_tagged"] = True


def _sanitize_rgba_alpha_materials(new_materials):
    """只修正本次新增材质的错误连线，已有图像如需换色域先复制。"""
    fixed = []
    for mat in new_materials:
        if mat.library or not mat.node_tree:
            continue
        tree = mat.node_tree
        for shader in list(tree.nodes):
            if shader.type != "BSDF_PRINCIPLED":
                continue
            color = shader.inputs["Base Color"].links
            alpha = shader.inputs["Alpha"].links
            if not color or not alpha or alpha[0].from_socket.name != "Color":
                continue
            rgb, mask = color[0].from_node, alpha[0].from_node
            if rgb.type != "TEX_IMAGE" or mask.type != "TEX_IMAGE":
                continue
            a, b = rgb.image, mask.image
            if not a or not b or a.depth != 32:
                continue
            if a != b and (not a.filepath or
                           bpy.path.abspath(a.filepath, library=a.library) !=
                           bpy.path.abspath(b.filepath, library=b.library)):
                continue
            tree.links.new(rgb.outputs["Alpha"], shader.inputs["Alpha"])
            if a.colorspace_settings.name != "sRGB":
                rgb.image = a.copy()
                rgb.image.colorspace_settings.name = "sRGB"
            fixed.append(mat.name)
    return fixed


def _pack_external_images(new_materials, existing_images):
    """仅沿新材质顶层打包。未打包的同路径旧图也留给原材质。"""
    copies, packed = {}, set()
    for mat in new_materials:
        if mat.library or not mat.node_tree:
            continue
        for node in mat.node_tree.nodes:
            if node.type != "TEX_IMAGE" or not node.image:
                continue
            image = node.image
            if image.source != "FILE" or image.packed_file:
                continue
            if image in existing_images or image.library:
                if image not in copies:
                    copies[image] = image.copy()
                image = node.image = copies[image]
            if not image.packed_file:
                image.pack()
                if not image.packed_file:
                    raise RuntimeError(f"贴图打包失败 {image.name}")
                packed.add(image)
    return len(packed)


def _lamp_islands(mesh):
    """按实测约定以连通分量最大顶点索引为岛号。"""
    parent = list(range(len(mesh.vertices)))

    def find(i):
        while i != parent[i]:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for edge in mesh.edges:
        i, j = map(find, edge.vertices)
        parent[min(i, j)] = max(i, j)
    islands = {}
    for i in range(len(parent)):
        islands.setdefault(find(i), []).append(i)
    return islands


def _lamp_vertices(obj):
    layout = C.load_layout()
    survey = layout["lamp_mesh"]
    mesh = obj.data
    islands = _lamp_islands(mesh)
    # 完整校园版必须同时核对原网格、编号、连通性和位置。独立抽件允许重新编号。
    full = ROAD in bpy.data.objects or TERRAIN in bpy.data.objects or len(mesh.vertices) >= survey["vertices"]
    if full and (len(mesh.vertices), len(mesh.polygons), len(islands), mesh.name) != (
            survey["vertices"], survey["faces"], survey["island_count"], survey["mesh_name"]):
        raise ValueError("行道路灯底本指纹不符，停止掩蔽")
    mw = obj.matrix_world

    def matches(indices, part):
        if len(indices) != part["vertex_count"]:
            return False
        axes = list(zip(*(mw @ mesh.vertices[i].co for i in indices)))
        return all(abs(fn(axis) - value) <= survey["bbox_tolerance_m"]
                   for fn, bound in zip((min, max), part["bbox"])
                   for axis, value in zip(axes, bound))

    result = set()
    for lamp in layout["conflict_lamps"]:
        for part in lamp["components"].values():
            candidates = [islands.get(part["island_id"], [])] if full else islands.values()
            hits = [indices for indices in candidates if matches(indices, part)]
            if len(hits) != 1:
                raise ValueError(f"旧灯岛 {part['island_id']} 缺失、偏移或重复")
            result.update(hits[0])
    if full:
        expected = {v for lamp in layout["conflict_lamps"] for v in lamp["group_vertices"]}
        keep = {v for lamp in layout["protected_lamps"] for v in lamp["group_vertices"]}
        if result != expected or result & keep:
            raise ValueError("旧灯索引与保护范围冲突")
    if len(result) != 48:
        raise ValueError("冲突旧灯应为 6 个独立连通岛，共 48 个顶点")
    return sorted(result)


CHANNEL = "启林联系通道 · 下穿"
CHANNEL_VG_NAME = "PX115_Hide_Legacy_Channel"
CHANNEL_MASK_MOD_NAME = "PX115_Mask_Legacy_Channel"


def mesh_sha256(obj):
    """原始顶点坐标按原顺序，后接世界矩阵行序，均为小端 float32。"""
    import hashlib
    import numpy as np
    coords = np.empty(3*len(obj.data.vertices), dtype="<f4")
    obj.data.vertices.foreach_get("co", coords)
    digest = hashlib.sha256(coords)
    digest.update(np.asarray(obj.matrix_world, dtype="<f4").tobytes())
    return digest.hexdigest()


def _channel_vertices(obj):
    """仅选三段栏座、上下横杆与立柱。断面号取自同版原网格，右端不含。"""
    layout = C.load_layout()
    spec = layout["legacy_channel_rails"]
    mesh = obj.data
    if ((len(mesh.vertices), len(mesh.polygons), mesh.name) !=
            (spec["vertices"], spec["faces"], spec["mesh_name"])
            or mesh_sha256(obj) != layout["r74_mesh_sha256"][CHANNEL]):
        raise ValueError("下穿原网格或世界矩阵指纹不符")
    expected = {}
    for span in spec["spans"]:
        start, end = span["base"]
        expected.update(dict.fromkeys(range(start, end), 1))
        for offset in spec["beam_offsets"]:
            expected.update(dict.fromkeys(range(start+offset, end+offset), 2))
        expected.update(dict.fromkeys(range(*span["posts"]), 2))
    # 栏座为混凝土、横杆与立柱为金属。沥青、标线、路基均不得共享被选顶点。
    used = set()
    for face in mesh.polygons:
        for i in face.vertices:
            if i in expected:
                if face.material_index != expected[i]:
                    raise ValueError(f"下穿顶点 {i} 与确认的护栏面不符")
                used.add(i)
    if used != expected.keys() or not used:
        raise ValueError("下穿护栏断面缺失")
    return sorted(used)


def _apply_mask(name, group_name, modifier_name, selector, enable):
    obj = bpy.data.objects.get(name)
    if obj is None:
        return {"present": False, "enabled": False}
    if obj.type != "MESH" or obj.library or obj.data.library or obj.data.users != 1:
        raise ValueError(f"{name} 须为本地单用户网格")
    group = obj.vertex_groups.get(group_name)
    mod = obj.modifiers.get(modifier_name)
    if (group is None) != (mod is None) or (mod and (
            mod.type != "MASK" or mod.vertex_group != group_name or not mod.invert_vertex_group)):
        raise ValueError("已有同名修改器或顶点组，拒绝覆盖")
    indices = selector(obj) if enable else []
    if mod:
        obj.modifiers.remove(mod)
        obj.vertex_groups.remove(group)
    if enable:
        group = obj.vertex_groups.new(name=group_name)
        group.add(indices, 1., "REPLACE")
        mod = obj.modifiers.new(modifier_name, "MASK")
        mod.mode = "VERTEX_GROUP"
        mod.vertex_group = group.name
        mod.invert_vertex_group = True
        mod.show_viewport = mod.show_render = True
    bpy.context.view_layer.update()
    return {"present": True, "enabled": enable, "hidden_vertex_count": len(indices)}


def apply_conflict_lamp_mask(enable=True):
    """始终在原网格上检查，不读取已经被 MASK 裁除的求值结果。"""
    result = _apply_mask(C.LAMP_OBJ_NAME, LAMP_VG_NAME, LAMP_MASK_MOD_NAME, _lamp_vertices, enable)
    count = result.get("hidden_vertex_count", 0)
    return dict(result, hidden_pole_count=count//24, hidden_component_count=count//8)


def apply_legacy_channel_mask(enable=True):
    return _apply_mask(CHANNEL, CHANNEL_VG_NAME, CHANNEL_MASK_MOD_NAME, _channel_vertices, enable)


def _ensure_textures(directory):
    """允许复用外部只读缓存。缺缓存时才生成；Blender 无 Pillow 时使用系统 Python。"""
    directory = output_path(directory)
    index = directory / "texture_manifest.json"
    if not index.is_file():
        try:
            textures._ensure_imaging()
        except ModuleNotFoundError:
            python = shutil.which("python") or shutil.which("python3")
            if not python:
                raise RuntimeError("请用带 Pillow 和 NumPy 的 Python 预生成贴图缓存")
            env = dict(os.environ, WUSHAN_BLENDER=bpy.app.binary_path)
            subprocess.run([python, "-I", "-B", str(C.PACKAGE_DIR / "textures.py"),
                            "--out", str(directory)], check=True, env=env)
        else:
            textures.ensure_textures(directory)
    data = json.loads(index.read_text(encoding="utf-8"))
    if len(data) != data["tex_s01"]["entries"]:
        raise ValueError("贴图缓存不完整")
    for item in data.values():
        for key in (("color", "roughness", "bump") if item["kind"] == "pbr" else ("color",)):
            path = directory / Path(item[key]).name
            if not path.is_file():
                raise FileNotFoundError(path)
    return directory


def _reference_ground(root):
    """独立预览地面取相同采样断面，略低于标线和铺装。"""
    layout = C.load_layout()
    points, faces = [], []
    offsets = sorted([*layout["coordinate_system"]["offsets_m"], *gate_platform.WEST_EDGE])
    for s in sorted({row["s"] for row in layout["profile_samples"]} | {-2.5, -2.25}):
        for n in offsets:
            points.append((*C.sn_to_xy(s, n), gate_platform.platform_ground(s, n)-.003))
    width = len(offsets)
    for i in range(len(points)-width):
        if (i+1) % width:
            faces.append((i, i+width, i+width+1, i+1))
    mesh = bpy.data.meshes.new("PX115_RefGround")
    mesh.from_pydata(points, [], faces)
    mat = bpy.data.materials.new(mesh.name)
    shader = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    shader.inputs["Base Color"].default_value = (.18, .17, .15, 1)
    mesh.materials.append(mat)
    root.objects.link(bpy.data.objects.new(mesh.name, mesh))


def vertical_hit(obj, x, y, *, bottom=False):
    """桥下局部竖向射线，不让高架或其他场景对象挡住测量。"""
    inv = obj.matrix_world.inverted()
    origin = inv @ Vector((x, y, -12 if bottom else -5))
    direction = inv.to_3x3() @ Vector((0, 0, 1 if bottom else -1))
    hit, point, _, _ = obj.ray_cast(origin, direction, distance=8)
    return (obj.matrix_world @ point).z if hit else None


def smooth_keyframes(obj):
    action = obj.animation_data.action
    for curve in action.layers[0].strips[0].channelbags[0].fcurves:
        for key in curve.keyframe_points:
            key.interpolation = "BEZIER"
            key.handle_left_type = key.handle_right_type = "AUTO_CLAMPED"
        curve.update()


def animate_boom(pivot):
    for key in C.load_layout()["video_a_trajectory"]["P01_B06"]["keyframes"]:
        pivot.rotation_euler.x = math.radians(key["angle_deg"])
        pivot.keyframe_insert("rotation_euler", index=0, frame=key["recommended_frame"])
    smooth_keyframes(pivot)


def make_camera(parent, name, lens):
    data = bpy.data.cameras.new(name)
    data.lens = lens
    data.sensor_fit = "HORIZONTAL"
    data.sensor_width = 36
    data.clip_start, data.clip_end = .04, 2500
    camera = bpy.data.objects.new(name, data)
    parent.objects.link(camera)
    return camera


@gate_platform.terrain_layers()
def install_geometry(parent=None, *, tex_dir=None, r74_blend=None, procedural_foliage=False,
                     mask_old_lamps=True, mask_legacy_channel=True):
    """安装并返回署名根集合。不改动底本的活动相机、时间窗和视图设置。"""
    layout = C.load_layout()
    cache = _ensure_textures(tex_dir or C.default_texture_cache_dir())
    context = ROAD in bpy.data.objects or TERRAIN in bpy.data.objects
    _remove_existing_owned_collections()
    before = set(bpy.data.materials)
    images = set(bpy.data.images)
    root = bpy.data.collections.new(C.COLLECTION_NAME)
    root["owner_tag"] = C.OWNER_TAG
    (parent or bpy.context.scene.collection).children.link(root)
    if not context:
        _reference_ground(root)
    root["mask_legacy_channel"] = context and mask_legacy_channel
    if context and not apply_legacy_channel_mask(mask_legacy_channel)["present"]:
        raise ValueError("底本缺少启林联系通道")
    print("[PX115] platform", flush=True)
    gate = gate_platform.build_gate_platform(root, cache, layout)
    print("[PX115] corridor", flush=True)
    corridor_props.build_corridor_props(root, cache, layout)
    print("[PX115] foliage", flush=True)
    trees = foliage.build_foliage(root, cache, layout, r74_blend=r74_blend, procedural=procedural_foliage)
    root["foliage_mode"] = trees["mode"]
    root["tree_count"] = trees["tree_count"]
    root["mask_old_lamps"] = context and mask_old_lamps
    # 西坡脚跨过插值网格的道路/DSM 分界，按四个石球各自中心复测。
    for obj in root.all_objects:
        if obj.get("px115_id") == "P01_C02":
            x, y = obj.location.xy
            height = (vertical_hit(bpy.data.objects[ROAD], x, y) if context else
                      gate_platform.platform_ground(*C.xy_to_sn(x, y)))
            if height is None:
                raise ValueError(f"西坡石球未命中原路 {obj.name}")
            obj.location.z = height
    if context:
        if not apply_conflict_lamp_mask(mask_old_lamps)["present"]:
            raise ValueError("底本缺少行道路灯")
    animate_boom(bpy.data.objects[gate["boom_pivot"]])
    cameras = gate_platform._ensure_subcollection(root, C.CAMERA_COLLECTION_NAME)
    for key, (eye, target, lens) in C.CAMERAS.items():
        camera = make_camera(cameras, "PX115_" + key, lens)
        camera["px115_view"] = key
        camera.location = eye
        camera.rotation_euler = (Vector(target)-Vector(eye)).to_track_quat("-Z", "Y").to_euler()
        if not context and key == "CAM01":
            bpy.context.scene.camera = camera
    _mark_members(root)
    new = set(bpy.data.materials) - before
    _sanitize_rgba_alpha_materials(new)
    root["packed_images"] = _pack_external_images(new, images)
    bpy.context.scene.frame_set(bpy.context.scene.frame_current, subframe=bpy.context.scene.frame_subframe)
    print(f"[PX115] {len(root.all_objects)} objects, {trees['mode']} trees={trees['tree_count']}, "
          f"packed={root['packed_images']}", flush=True)
    return root


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out_dir", nargs="?", type=Path)
    parser.add_argument("--context", type=Path)
    parser.add_argument("--r74-blend", type=Path, help="独立模式导入树木原型的只读工程")
    parser.add_argument("--out", type=Path)
    parser.add_argument("--overwrite", action="store_true")
    parser.add_argument("--procedural-foliage", action="store_true")
    parser.add_argument("--no-mask-old-lamps", action="store_true")
    parser.add_argument("--no-mask-legacy-channel", action="store_true")
    parser.add_argument("--tex-cache", type=Path)
    parser.add_argument("--verify-out", type=Path)
    if argv is None:
        argv = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else []
    args = parser.parse_args(argv)
    if bool(args.out_dir) == bool(args.out) or (args.context and not args.out):
        parser.error("独立模式指定输出目录或 --out，底本模式须同时指定 --context 和 --out")
    out = output_path(args.out or args.out_dir / "px_115_gate.blend", ".blend")
    report_path = output_path(args.verify_out, ".json") if args.verify_out else None
    base = args.context.expanduser().resolve(strict=True) if args.context else None
    donor = args.r74_blend.expanduser().resolve(strict=True) if args.r74_blend else base
    if donor and (out == donor or (out.exists() and out.samefile(donor))):
        raise ValueError("拒绝覆盖植被底本")
    if base and (out == base or (out.exists() and out.samefile(base))):
        raise ValueError("拒绝覆盖只读底本")
    if out.exists() and not args.overwrite:
        raise FileExistsError(f"输出已存在，显式加 --overwrite 才可覆盖 {out}")
    cache = output_path(args.tex_cache or C.default_texture_cache_dir(out.parent))
    out.parent.mkdir(parents=True, exist_ok=True)
    if base:
        bpy.ops.wm.open_mainfile(filepath=str(base), load_ui=False, use_scripts=False)
    else:
        bpy.ops.wm.read_factory_settings(use_empty=True)
    from . import verify
    if base:
        verify.require_r74()
    root = install_geometry(tex_dir=cache, r74_blend=donor, procedural_foliage=args.procedural_foliage,
                            mask_old_lamps=not args.no_mask_old_lamps,
                            mask_legacy_channel=not args.no_mask_legacy_channel)
    if report_path:
        report = verify.run_checks(root, context_mode=bool(base),
                                   expect_lamps_masked=bool(base and not args.no_mask_old_lamps))
        verify.write_report(report, report_path)
        if not report["ok"]:
            raise RuntimeError(f"校验失败 {report['failures']}")
    if "FINISHED" not in bpy.ops.wm.save_as_mainfile(filepath=str(out), compress=True, copy=True):
        raise RuntimeError(f"另存失败 {out}")


if __name__ == "__main__":
    main()
