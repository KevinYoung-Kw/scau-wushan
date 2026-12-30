# SPDX-License-Identifier: MIT
"""由 render_daemon 用 Blender -b -P 启动。所有场景改动仅在本进程内生效。"""

from __future__ import annotations

import gzip
import json
import math
import os
from pathlib import Path
import statistics
import sys
import tempfile
import time
import traceback

import bpy
from mathutils import Matrix, Vector

_HERE = str(Path(__file__).resolve().parent)
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)
import engine_overlay


DEVICES = ("OPTIX", "CUDA", "CPU")
OVERLAY_RADIUS_M = engine_overlay.DEFAULT_RADIUS_M
OVERLAY_UNLOAD_RADIUS_M = engine_overlay.DEFAULT_UNLOAD_RADIUS_M
GROUND = (
    "车行道", "人行道", "慢行带", "连通路径", "入口铺地", "铺面层", "铺装",
    "路面", "车道缘面", "桥面", "五山地貌", "地形网格", "踏步", "台阶", "坡道",
    "广场", "场地", "地面", "铺地",
    "terrain", "ground", "sidewalk", "pavement", "paving", "roadway", "road",
    "asphalt", "footpath", "walkway", "plaza", "apron", "curb", "step", "stair",
    "ramp", "porch", "terrace", "floor", "slab", "courtyard", "bridge", "span",
    "deck", "mineral", "stone", "concrete", "slope", "yard", "hsarch",
    "express_hall_matte", "express_tent_matte",
)
OBSTACLES = (
    "屋顶", "屋面", "天台", "雨棚", "雨篷", "顶棚", "篷布", "遮光网", "灯罩",
    "压边", "屏幕", "终端屏", "树", "冠层", "林下", "林缘", "草簇", "叶球",
    "路灯", "灯杆", "栏杆", "护栏", "围栏", "围墙", "栏脚", "箭头", "标牌",
    "门扇", "窗", "墙", "柱", "梁", "顶灯", "外机", "晾晒", "帘",
    "roof", "tree", "canopy", "leaf", "foliage", "trellis", "pergola",
    "lamp", "light", "rail", "guard", "fence", "wall", "pillar", "column",
    "beam", "arch_top", "sign", "board", "gate", "tent", "bench", "chair",
    "table", "window", "door", "facade", "enamel", "steel", "metal", "zinc",
    "diffuser", "display", "reflector", "gilding", "guide", "gantry", "brick",
    "rubble", "curtain", "ceiling", "parapet", "glass", "frame",
)


def parse_args(argv=None):
    raw = list(sys.argv if argv is None else argv)
    after = raw[raw.index("--") + 1:] if "--" in raw else []
    overlay_path = None
    idx = 0
    while idx < len(after):
        token = after[idx]
        if token == "--engine-overlay" and idx + 1 < len(after):
            overlay_path = after[idx + 1] or None
            idx += 2
            continue
        if token.startswith("--engine-overlay="):
            overlay_path = token.split("=", 1)[1] or None
        idx += 1
    return {"engine_overlay": overlay_path}


def emit(**message):
    # Blender 日志可能没有以换行结束。
    print("\nSVJSON:" + json.dumps(message, ensure_ascii=True), flush=True)


def select_device(scene, start=0):
    for backend in DEVICES[start:]:
        if backend == "CPU":
            scene.cycles.device = "CPU"
            scene.cycles.denoiser = "OPENIMAGEDENOISE"
            return backend
        try:
            prefs = bpy.context.preferences.addons["cycles"].preferences
            prefs.compute_device_type = backend
            prefs.refresh_devices()
            for device in prefs.devices:
                device.use = device.type == backend
            if any(device.use for device in prefs.devices):
                scene.cycles.device = "GPU"
                scene.cycles.denoiser = "OPTIX" if backend == "OPTIX" else "OPENIMAGEDENOISE"
                return backend
        except (KeyError, TypeError, ValueError, RuntimeError, AttributeError):
            traceback.print_exc()


def is_ground(obj):
    name = obj.name.lower()
    return (any(tag in name for tag in GROUND)
            and not any(tag in name for tag in OBSTACLES))


def ground_at(scene, x, y):
    """沿射线穿过屋顶和树冠。R74 有负高程的下穿路，优先相信具名地表。"""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    down = Vector((0.0, 0.0, -1.0))

    def sample(px, py):
        origin = Vector((px, py, 200.0))
        fallback = None
        for _ in range(48):
            hit, point, normal, _, obj, _ = scene.ray_cast(depsgraph, origin, down)
            if not hit or point.z < -30:
                break
            origin.z = point.z - 0.02
            if obj.hide_render or normal.z < 0.55 or point.z > 60:
                continue
            if is_ground(obj):
                return point.z, obj.name
            if (-5 <= point.z <= 60
                    and not any(tag in obj.name.lower() for tag in OBSTACLES)):
                fallback = point.z, obj.name
        return fallback

    hit = sample(x, y)
    if hit:
        return hit
    for radius in (1, 3):
        heights = []
        for i in range(8):
            angle = i * math.pi / 4
            nearby = sample(x + radius * math.cos(angle), y + radius * math.sin(angle))
            if nearby:
                heights.append(nearby[0])
        if heights:
            return statistics.median(heights), f"周边 {radius} m"
    return 0.0, None


def clip_modifier(obj):
    """在大网格和散布点的上游按距离裁切。原始顶点、属性与实例保持不变。"""
    group = bpy.data.node_groups.new("街景范围", "GeometryNodeTree")
    for direction in ("INPUT", "OUTPUT"):
        group.interface.new_socket(name="Geometry", in_out=direction, socket_type="NodeSocketGeometry")
    source = group.nodes.new("NodeGroupInput")
    target = group.nodes.new("NodeGroupOutput")
    position = group.nodes.new("GeometryNodeInputPosition")
    distance = group.nodes.new("ShaderNodeVectorMath")
    distance.operation = "DISTANCE"
    outside = group.nodes.new("ShaderNodeMath")
    outside.operation = "GREATER_THAN"
    outside.inputs[1].default_value = 550 / min(abs(v) for v in obj.matrix_world.to_scale())
    delete = group.nodes.new("GeometryNodeDeleteGeometry")
    delete.domain = "POINT"
    group.links.new(position.outputs[0], distance.inputs[0])
    group.links.new(distance.outputs["Value"], outside.inputs[0])
    group.links.new(outside.outputs[0], delete.inputs["Selection"])
    group.links.new(source.outputs[0], delete.inputs["Geometry"])
    group.links.new(delete.outputs["Geometry"], target.inputs[0])
    modifier = obj.modifiers.new("街景范围", "NODES")
    modifier.node_group = group
    obj.modifiers.move(len(obj.modifiers) - 1, 0)
    return distance.inputs[1], obj.matrix_world.inverted_safe()


class OverlayManager:
    """按 350 m 加载 / 500 m 滞回卸载 engine 静态 GLB，引用计数管理旧壳显隐。"""

    def __init__(self, scene, manifest_path):
        self.scene = scene
        self.entries = []
        self.engine_dir = None
        self.loaded = {}
        self.hide_tracker = engine_overlay.HideRefTracker()
        self._orig_state = {}
        self.overlay_objs = set()
        self._coll_map = {}
        if not manifest_path:
            return
        path = Path(manifest_path)
        if not path.is_file():
            return
        data = json.loads(path.read_text(encoding="utf-8"))
        self.engine_dir = Path(data["engine_dir"])
        self.entries = list(data.get("entries") or [])
        # O(N) 预构建对象所属集合表，避免在数万对象上逐个调用 obj.users_collection。
        coll_map = {}
        for coll in bpy.data.collections:
            cname = coll.name
            for obj in coll.objects:
                coll_map.setdefault(obj.name, []).append(cname)
        self._coll_map = {k: tuple(v) for k, v in coll_map.items()}

    def is_hidden(self, obj_name):
        return self.hide_tracker.is_hidden(obj_name)

    def _apply_hide_batch(self, entries):
        """合并同批新热装条目的旧壳匹配规则，全场景仅扫描 1 次。"""
        specs = []
        union_exact = set()
        union_prefixes = []
        union_colls = []
        union_parcels = set()
        for entry in entries:
            exact = set(entry.get("hide_exact") or ()) | set(entry.get("allow_large_names") or ())
            prefixes = tuple(entry.get("hide_prefixes") or ())
            coll_toks = tuple(entry.get("hide_collections") or ())
            parcels = () if entry.get("skip_parcel_hide") else tuple(entry.get("parcels") or ())
            if not (exact or prefixes or coll_toks or parcels):
                continue
            specs.append((entry, exact, prefixes, coll_toks, parcels))
            union_exact.update(exact)
            union_prefixes.extend(prefixes)
            union_colls.extend(coll_toks)
            union_parcels.update(parcels)
        if not specs:
            return
        prefix_tuple = tuple(dict.fromkeys(union_prefixes))
        coll_tuple = tuple(dict.fromkeys(union_colls))
        parcel_tuple = tuple(union_parcels)
        for obj in list(self.scene.objects):
            if obj in self.overlay_objs:
                continue
            name = obj.name
            colls = self._coll_map.get(name, ())
            hit = (
                name in union_exact
                or (prefix_tuple and name.startswith(prefix_tuple))
                or (coll_tuple and any(c == t or c.startswith(t) for c in colls for t in coll_tuple))
                or (parcel_tuple and any(engine_overlay.matches_parcel(name, p) for p in parcel_tuple))
            )
            if not hit:
                continue
            span = obj.dimensions.length if obj.type in ("MESH", "FONT", "CURVE", "CURVES") else 0.0
            for entry, exact, prefixes, coll_toks, parcels in specs:
                if not (
                    name in exact
                    or (prefixes and name.startswith(prefixes))
                    or (coll_toks and any(c == t or c.startswith(t) for c in colls for t in coll_toks))
                    or (parcels and any(engine_overlay.matches_parcel(name, p) for p in parcels))
                ):
                    continue
                if engine_overlay.should_hide_object(name, colls, span, entry):
                    if self.hide_tracker.hide(entry["id"], name):
                        self._orig_state[name] = (obj.hide_render, obj.hide_viewport)
                        obj.hide_render = True
                        obj.hide_viewport = True

    def _import_entry(self, entry):
        rel = entry["glb_relpath"]
        glb_gz = self.engine_dir / rel
        if not glb_gz.is_file():
            return None
        before = set(bpy.data.objects)
        with tempfile.TemporaryDirectory() as tmp:
            tmp_glb = Path(tmp) / "overlay.glb"
            with gzip.open(glb_gz, "rb") as src, tmp_glb.open("wb") as dst:
                for chunk in iter(lambda: src.read(1 << 20), b""):
                    dst.write(chunk)
            bpy.ops.import_scene.gltf(filepath=str(tmp_glb))
        new_objs = [o for o in bpy.data.objects if o not in before]
        coll_name = f"EngineOverlay · {entry['id']}"
        coll = bpy.data.collections.new(coll_name)
        self.scene.collection.children.link(coll)
        root = bpy.data.objects.new(f"EngineOverlayRoot · {entry['id']}", None)
        root.location = tuple(entry["translation_bl"])
        root.rotation_euler = (0.0, 0.0, float(entry.get("yaw_rad", 0.0)))
        coll.objects.link(root)
        all_objs = [root, *new_objs]
        self.overlay_objs.update(all_objs)
        for obj in new_objs:
            for existing in list(obj.users_collection):
                existing.objects.unlink(obj)
            coll.objects.link(obj)
            if obj.parent is None and obj is not root:
                obj.parent = root
                obj.matrix_parent_inverse = Matrix.Identity(4)
        self.loaded[entry["id"]] = {
            "bounds_xy": entry["bounds_xy"],
            "collection_name": coll_name,
            "objs": all_objs,
        }
        return new_objs

    def _unload_entry(self, entry_id, bounds_list):
        info = self.loaded.pop(entry_id, None)
        if info is None:
            return
        removed_objs = set(info["objs"])
        self.overlay_objs.difference_update(removed_objs)
        bounds_list[:] = [item for item in bounds_list if item[0] not in removed_objs]
        for obj_name in self.hide_tracker.release(entry_id):
            orig = self._orig_state.pop(obj_name, (False, True))
            obj = bpy.data.objects.get(obj_name)
            if obj is not None:
                obj.hide_render, obj.hide_viewport = orig
        coll = bpy.data.collections.get(info["collection_name"])
        if coll is not None:
            try:
                self.scene.collection.children.unlink(coll)
            except RuntimeError:
                pass
            bpy.data.collections.remove(coll)
        valid_names = {o.name for o in bpy.data.objects}
        valid_objs = [o for o in info["objs"] if o.name in valid_names]
        if valid_objs:
            bpy.data.batch_remove(ids=valid_objs)

    def sync_near(self, x, y, bounds_list):
        if not self.entries:
            return [], []
        loaded_bounds = {eid: info["bounds_xy"] for eid, info in self.loaded.items()}
        to_load, to_unload = engine_overlay.plan_overlay_changes(
            self.entries, loaded_bounds, x, y,
            load_radius_m=OVERLAY_RADIUS_M,
            unload_radius_m=OVERLAY_UNLOAD_RADIUS_M,
        )
        unloaded_ids = []
        for eid in to_unload:
            self._unload_entry(eid, bounds_list)
            unloaded_ids.append(eid)
        if unloaded_ids:
            bpy.data.orphans_purge(do_recursive=True)
        loaded_batch = []
        for entry in to_load:
            new_objs = self._import_entry(entry)
            if new_objs is not None:
                loaded_batch.append((entry, new_objs))
        if loaded_batch:
            self._apply_hide_batch([entry for entry, _ in loaded_batch])
            bpy.context.view_layer.update()
            for _, new_objs in loaded_batch:
                for obj in new_objs:
                    if obj.type in ("MESH", "FONT", "CURVE", "CURVES"):
                        a, b = Vector(obj.bound_box[0]), Vector(obj.bound_box[6])
                        center = obj.matrix_world @ ((a + b) * 0.5)
                        radius = obj.dimensions.length * 0.5
                        bounds_list.append((obj, center.x, center.y, radius + (500 if radius > 5 else 250)))
                        # 桥面与铺装保持视口可见，确保 scene.ray_cast 落在新表面上。
                        obj.hide_viewport = not is_ground(obj)
                    else:
                        center = obj.matrix_world.translation
                        bounds_list.append((obj, center.x, center.y, 250))
        return sorted(entry["id"] for entry, _ in loaded_batch), unloaded_ids

    def active_ids(self):
        return sorted(self.loaded)


class CampusRegion:
    """R74 以整校网格保存道路、地貌及植被。相邻机位共用同一片 Cycles 数据。"""

    def __init__(self, scene, overlay_manifest=None):
        self.bounds, self.centers = [], []
        self.cell = None
        self.overlay = OverlayManager(scene, overlay_manifest)
        self.is_full_campus = "校园车行道" in scene.objects and len(scene.objects) >= 10000
        if not self.is_full_campus:
            return
        # 释放其余季节和巡看工程独有的资源。只操作后台副本，不保存文件。
        bpy.data.batch_remove(ids=[s for s in bpy.data.scenes if s != scene])
        bpy.data.orphans_purge(do_recursive=True)
        bpy.context.view_layer.update()
        for obj in scene.objects:
            if obj.hide_render or obj.type == "CAMERA" or obj.name.startswith("母株"):
                continue
            if obj.type == "LIGHT" and obj.data.type == "SUN":
                continue
            if obj.type in ("MESH", "FONT", "CURVE", "CURVES"):
                a, b = Vector(obj.bound_box[0]), Vector(obj.bound_box[6])
                center = obj.matrix_world @ ((a + b) * 0.5)
                radius = obj.dimensions.length * 0.5
                if radius > 220 and obj.type == "MESH" and len(obj.data.vertices) > 100:
                    self.centers.append(clip_modifier(obj))
            else:
                center, radius = obj.matrix_world.translation, 25
            if radius < 450:
                self.bounds.append((obj, center.x, center.y, radius + (500 if radius > 5 else 250)))
            # 仅用原始铺装、道路与地貌构建视口射线索引，避免为每棵树建立 BVH。
            if not is_ground(obj):
                obj.hide_viewport = True

    def update(self, x, y):
        loaded_ids, unloaded_ids = self.overlay.sync_near(x, y, self.bounds)
        overlay_changed = bool(loaded_ids or unloaded_ids)
        cell = (round(x / 100) * 100, round(y / 100) * 100)
        if cell == self.cell and not overlay_changed:
            return unloaded_ids
        cx, cy = cell
        if self.is_full_campus or self.bounds:
            for obj, ox, oy, limit in self.bounds:
                if self.overlay.is_hidden(obj.name):
                    if not obj.hide_render:
                        obj.hide_render = True
                    continue
                hidden = math.hypot(ox - cx, oy - cy) > limit
                if obj.hide_render != hidden:
                    obj.hide_render = hidden
        for socket, inverse in self.centers:
            socket.default_value = inverse @ Vector((cx, cy, 0))
        bpy.context.view_layer.update()
        self.cell = cell
        return unloaded_ids


class Streetview:
    def __init__(self, overlay_manifest=None):
        scene = self.scene = bpy.context.scene
        render = scene.render
        render.engine = "CYCLES"
        render.use_persistent_data = True
        render.use_border = render.use_crop_to_border = render.use_motion_blur = False
        render.film_transparent = render.use_sequencer = render.use_compositing = False
        render.resolution_percentage = 100
        render.pixel_aspect_x = render.pixel_aspect_y = 1
        render.image_settings.file_format = "JPEG"
        render.image_settings.color_mode = "RGB"
        render.image_settings.quality = 92
        render.use_simplify = True
        cycles = scene.cycles
        cycles.texture_limit_render = "2048"
        cycles.use_denoising = True
        cycles.use_adaptive_sampling = True
        cycles.adaptive_threshold = 0.06
        cycles.max_bounces = 6
        cycles.diffuse_bounces = 2
        cycles.glossy_bounces = 2
        cycles.transmission_bounces = 4
        cycles.transparent_max_bounces = 12
        cycles.volume_bounces = 0
        cycles.sample_clamp_indirect = 6
        self.region = CampusRegion(scene, overlay_manifest=overlay_manifest)
        self.device = select_device(scene)
        self.daylight = scene.world or bpy.data.worlds.new("街景日光")
        if not scene.world:
            self.daylight.color = (0.6, 0.75, 1.0)
        self.night = bpy.data.worlds.new("街景夜空")
        self.night.color = (0.012, 0.024, 0.065)
        self.suns = [(o, o.data.energy) for o in scene.objects
                     if o.type == "LIGHT" and o.data.type == "SUN"]
        self.exposure = scene.view_settings.exposure
        self.lighting = None
        # 巡看文件的时间线标记绑定了原相机，不能让渲染重新切回巡看机位。
        for marker in scene.timeline_markers:
            marker.camera = None
        camera = bpy.data.cameras.new("街景相机")
        camera.type = "PERSP"
        camera.sensor_fit = "HORIZONTAL"
        camera.lens_unit = "FOV"
        camera.clip_start, camera.clip_end = 0.04, 450
        self.camera = bpy.data.objects.new("街景相机", camera)
        scene.collection.objects.link(self.camera)
        scene.camera = self.camera

    def render(self, request):
        scene = self.scene
        x, y = request["x"], request["y"]
        unloaded_ids = self.region.update(x, y)
        ground_z, surface = ground_at(scene, x, y)
        z = ground_z + request.get("eye_height", 1.6)
        yr = math.radians(request["yaw_deg"])
        pr = math.radians(request.get("pitch_deg", -4.0))
        look = Vector((math.cos(yr) * math.cos(pr), math.sin(yr) * math.cos(pr), math.sin(pr)))
        self.camera.location = (x, y, z)
        self.camera.rotation_euler = look.to_track_quat("-Z", "Y").to_euler()
        self.camera.data.angle = math.radians(request.get("fov_deg", 68.0))
        tod = request.get("time_of_day", "day")
        if self.lighting != tod:
            night = tod == "night"
            scene.world = self.night if night else self.daylight
            scene.view_settings.exposure = self.exposure - (0.7 if night else 0)
            for sun, energy in self.suns:
                sun.data.energy = energy * (0.01 if night else 1)
            self.lighting = tod
        scene.render.resolution_x = request.get("width", 960)
        scene.render.resolution_y = request.get("height", 540)
        scene.cycles.samples = request.get("samples", 24)
        path = Path(request["out_path"]).resolve()
        path.parent.mkdir(parents=True, exist_ok=True)
        temp = path.with_suffix(f".{os.getpid()}.tmp.jpg")
        scene.render.filepath = str(temp)
        # 发生离区卸载时该帧临时关闭 persistent data，迫使 Cycles 释放旧显存与纹理。
        reset_persistent = bool(unloaded_ids)
        if reset_persistent:
            scene.render.use_persistent_data = False
        try:
            while True:
                try:
                    if "FINISHED" not in bpy.ops.render.render(write_still=True):
                        raise RuntimeError("Cycles 渲染取消")
                    break
                except RuntimeError:
                    if self.device == "CPU":
                        raise
                    traceback.print_exc()
                    self.device = select_device(scene, DEVICES.index(self.device) + 1)
            os.replace(temp, path)
        finally:
            if reset_persistent:
                scene.render.use_persistent_data = True
            temp.unlink(missing_ok=True)
        return {
            "z": z,
            "ground_z": ground_z,
            "ground_object": surface,
            "overlay_loaded": self.region.overlay.active_ids(),
            "overlay_unloaded": unloaded_ids,
            "overlay_active_count": len(self.region.overlay.loaded),
            "overlay_hidden": self.region.overlay.hide_tracker.hidden_count,
        }


def main():
    args = parse_args()
    worker = Streetview(overlay_manifest=args["engine_overlay"])
    emit(event="ready", device=worker.device)
    for line in sys.stdin:
        started = time.monotonic()
        request_id = None
        try:
            request = json.loads(line)
            if request.get("cmd") == "quit":
                break
            request_id = request["id"]
            result = dict(ok=True, **worker.render(request))
        except Exception:
            traceback.print_exc()
            result = {"ok": False, "error": "街景渲染失败，请核对机位及缓存目录"}
        emit(event="done", id=request_id, device=worker.device,
             elapsed_ms=round((time.monotonic() - started) * 1000), **result)


if __name__ == "__main__":
    main()
