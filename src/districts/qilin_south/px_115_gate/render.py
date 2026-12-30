# SPDX-License-Identifier: GPL-3.0-only
"""启林南 · 115 门岗。Cycles 八机位实拍对照或 Video A 的 30 fps 序列，仅读取工程。"""
from __future__ import annotations

import argparse
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time

if not __package__:
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    __package__ = Path(__file__).resolve().parent.name

from . import config as C, textures as T
from .textures import _is_inside_package


def _configure_cycles_gpu(scene, size, samples):
    import bpy
    scene.render.engine = "CYCLES"
    cycles = scene.cycles
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for backend in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = backend
            prefs.get_devices()
        except (TypeError, RuntimeError):
            continue
        devices = [d.name for d in prefs.devices if d.type == backend]
        if devices:
            for device in prefs.devices:
                device.use = device.type == backend
            break
    else:
        raise RuntimeError("未发现可用的 OPTIX 或 CUDA 设备")
    cycles.device = "GPU"
    cycles.samples = samples
    cycles.use_adaptive_sampling = True
    cycles.adaptive_threshold = .02
    cycles.use_denoising = True
    cycles.denoiser = "OPENIMAGEDENOISE"
    cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    cycles.denoising_use_gpu = False
    cycles.max_bounces = 8
    cycles.diffuse_bounces = cycles.glossy_bounces = 4
    cycles.transmission_bounces = 8
    cycles.transparent_max_bounces = 24
    cycles.volume_bounces = 0
    cycles.sample_clamp_indirect = 10
    cycles.use_auto_tile = True
    cycles.tile_size = 1024
    render = scene.render
    render.use_persistent_data = True
    render.use_simplify = True
    cycles.texture_limit_render = "2048"
    render.use_compositing = render.use_sequencer = render.use_border = False
    render.film_transparent = False
    render.resolution_x, render.resolution_y = size
    render.resolution_percentage = 100
    render.pixel_aspect_x = render.pixel_aspect_y = 1
    render.image_settings.file_format = "PNG"
    render.image_settings.color_mode = "RGB"
    render.image_settings.color_depth = "8"
    info = {"backend": backend, "devices": devices, "denoiser": cycles.denoiser}
    print(f"[PX115] {info}", flush=True)
    return info


def _local_scene(root):
    """用临时场景隔离底本的相机切换标记。八机位和视频共用同一邻域。"""
    import bpy
    from mathutils import Vector
    center = C.sn_to_xy(18, 0)
    radius = 135
    local = set(root.all_objects)
    context = set()

    def collect(layer):
        if layer.exclude or layer.collection.hide_render:
            return
        context.update(layer.collection.objects)
        for child in layer.children:
            collect(child)

    collect(bpy.context.view_layer.layer_collection)
    print(f"[PX115] base camera markers: {sum(bool(m.camera) for m in bpy.context.scene.timeline_markers)}",
          flush=True)
    scene = bpy.data.scenes.new("PX115 · 对照")
    scene.collection.children.link(root)
    excluded = 0
    for obj in sorted(context-local, key=lambda o: o.name):
        if obj.hide_render or obj.type == "CAMERA" or obj.name == "天河 · 空气":
            continue
        if obj.type == "EMPTY" and not obj.instance_collection:
            continue
        if obj.type == "LIGHT" and obj.data.type == "SUN":
            continue
        # 用最近边界判断，完整保留横跨邻区的高架、道路和地形。
        world = obj.matrix_world
        axes = zip(*(world @ Vector(p) for p in obj.bound_box))
        if any(min(axis) > c+radius or max(axis) < c-radius for axis, c in zip(axes, center)):
            excluded += 1
            continue
        scene.collection.objects.link(obj)
    bpy.context.window.scene = scene
    bpy.context.view_layer.update()
    info = {"center_xy": center, "half_width_m": radius, "excluded": excluded,
            "objects": len(scene.objects)}
    print(f"[PX115] context {info}", flush=True)
    return scene, info


def _deduplicate_object_material_instancing(scene):
    """沿用泰山北门的显存优化。每种网格与有效材质组合只留一个 DATA 变体。"""
    import bpy
    variants = {}
    converted = created = 0
    for obj in scene.objects:
        if obj.hide_render or obj.type != "MESH" or not any(
                slot.link == "OBJECT" for slot in obj.material_slots):
            continue
        mesh = obj.data
        materials = tuple(slot.material for slot in obj.material_slots)
        key = mesh, materials
        if key not in variants:
            variant = mesh
            if tuple(mesh.materials) != materials:
                variant = mesh.copy()
                for i, material in enumerate(materials):
                    if i < len(variant.materials):
                        variant.materials[i] = material
                    else:
                        variant.materials.append(material)
                created += 1
            variants[key] = variant
        obj.data = variants[key]
        for slot in obj.material_slots:
            slot.link = "DATA"
        converted += 1
    bpy.context.view_layer.update()
    result = {"converted_objects": converted, "unique_combos": len(variants), "variants_created": created}
    print(f"[PX115] {result}", flush=True)
    return result


def _lighting(scene):
    import bpy
    from mathutils import Vector

    scene.world = bpy.data.worlds.new("PX115 · 广州日光")
    tree = scene.world.node_tree
    sky = tree.nodes.new("ShaderNodeTexSky")
    sky.sky_type = "MULTIPLE_SCATTERING"
    sky.sun_disc = False
    sky.sun_elevation = math.radians(61)
    sky.sun_rotation = math.radians(168)
    sky.altitude = 45
    sky.air_density = 1.26
    sky.aerosol_density = 3.1
    background = next(n for n in tree.nodes if n.type == "BACKGROUND")
    background.inputs["Strength"].default_value = .165
    tree.links.new(sky.outputs["Color"], background.inputs["Color"])

    def light(name, kind, watts, color):
        data = bpy.data.lights.new(name, kind)
        data.energy = watts
        data.color = color
        obj = bpy.data.objects.new(name, data)
        scene.collection.objects.link(obj)
        return obj

    # 单独设置直射太阳，世界天空只提供散射。两幅桥下的天光面在梁底以下。
    sun = light("PX115 · 南偏东日照", "SUN", 2.7, (1, .929, .826))
    sun.rotation_euler = Vector((-.101, .474, -.875)).to_track_quat("-Z", "Y").to_euler()
    sun.data.angle = math.radians(8.)
    for s in (7.15, 26.1):
        fill = light("PX115 · 桥下散射", "AREA", 190, (1, .964, .907))
        fill.data.shape = "RECTANGLE"
        fill.data.size, fill.data.size_y = 8, 9
        fill.data.spread = math.radians(83)
        fill.location = (*C.sn_to_xy(s, .25), -2.07)
        aim = Vector((*C.sn_to_xy(16.9, -.65), -6.42))
        fill.rotation_euler = (aim-fill.location).to_track_quat("-Z", "Y").to_euler()
        fill.data.specular_factor = .12
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Base Contrast"
    scene.view_settings.gamma = 1
    return {"sky": sky.sky_type, "elevation_deg": 61, "view_transform": "AgX", "fill_watts_each": 190}


def _video_camera(scene, root):
    import bpy
    from . import build as B
    spec = C.load_layout()["video_a_trajectory"]
    scene.render.fps = spec["fps"]
    scene.render.fps_base = 1
    scene.frame_start = 0
    scene.frame_end = spec["keyframes"][-1]["recommended_frame"]-1
    eye = B.make_camera(scene.collection, "PX115_VideoA", spec["focal_mm"])
    aim = bpy.data.objects.new("PX115_VideoA_Target", None)
    scene.collection.objects.link(aim)
    track = eye.constraints.new("TRACK_TO")
    track.target = aim
    track.track_axis = "TRACK_NEGATIVE_Z"
    track.up_axis = "UP_Y"
    for point in spec["keyframes"]:
        frame = point["recommended_frame"]
        if frame is None:
            continue
        for obj, key in ((eye, "location"), (aim, "look_at")):
            obj.location = point[key]
            obj.keyframe_insert("location", frame=frame)
    B.smooth_keyframes(eye)
    B.smooth_keyframes(aim)
    pivot, = [o for o in root.all_objects if o.get("px115_id") == "P01_B06" and o.type == "EMPTY"]
    # 工程已记录道闸关键帧，保留原动作。
    return eye, pivot


def _target(directory, name):
    path = directory / name
    if _is_inside_package(path) or path.is_symlink():
        raise ValueError(f"拒绝向源码或输出链接写文件 {path}")
    return path


def _compose(out, real_dir, item):
    """等尺寸、无裁切叠图。标签仅置于并排图新增的顶栏。"""
    T._ensure_imaging()
    key, frame = item["id"], item["reference_frame"]
    with T.Image.open(out / f"{key}_render.png") as image:
        render = image.convert("RGB")
    with T.Image.open(real_dir / f"{frame}.png") as image:
        real = image.convert("RGB").resize(render.size, T.Image.Resampling.LANCZOS)
    width, height = render.size
    bar = max(36, round(width*.043))
    size = round(bar*.46)
    left, right = f"Reference   /   {frame}", f"Cycles   /   {key}   /   {item['focal_mm']} mm"
    try:
        fonts = T.resolve_fonts(cache_dir=out)
        font = T.ImageFont.truetype(fonts["cjk_regular"], size, index=fonts["cjk_index"])
        left, right = "实拍   " + left, "渲染   " + right
    except (OSError, RuntimeError):
        font = T.ImageFont.load_default(size=size)
    canvas = T.Image.new("RGB", (2*width, height+bar), "#172532")
    canvas.paste(real, (0, bar))
    canvas.paste(render, (width, bar))
    draw = T.ImageDraw.Draw(canvas)
    for x, label, color in ((0, left, "#70d8c4"), (width, right, "#ffc678")):
        draw.rectangle((x, bar-3, x+width-1, bar-1), fill=color)
        draw.text((x+bar*.42, bar*.45), label, fill="#f7fafc", font=font, anchor="lm")
    canvas.save(_target(out, f"{key}_side_by_side.png"))
    T.Image.blend(real, render, .5).save(_target(out, f"{key}_overlay50.png"))


def _compare(out, real_dir, item):
    import bpy
    try:
        T._ensure_imaging()
    except ModuleNotFoundError:
        python = shutil.which("python") or shutil.which("python3")
        if not python:
            raise RuntimeError("对照图需要安装了 Pillow 和 NumPy 的 Python")
        subprocess.run([python, "-I", "-B", str(Path(__file__).resolve()), "--compose-only",
                        "--views", item["id"], "--out", str(out), "--real-dir", str(real_dir)],
                       env=dict(os.environ, WUSHAN_BLENDER=bpy.app.binary_path), check=True)
    else:
        _compose(out, real_dir, item)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", choices=("daylight", "compare-video"), default="daylight")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--real-dir", type=Path)
    parser.add_argument("--views", default="all")
    parser.add_argument("--res", default="1280x720")
    parser.add_argument("--samples", type=int, default=64)
    parser.add_argument("--start-frame", type=int, default=0)
    parser.add_argument("--end-frame", type=int, default=599)
    parser.add_argument("--step", type=int, default=1)
    parser.add_argument("--skip-existing", action="store_true")
    parser.add_argument("--compose-only", action="store_true", help=argparse.SUPPRESS)
    if argv is None:
        argv = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else sys.argv[1:]
    args = parser.parse_args(argv)
    if args.out.expanduser().is_symlink():
        parser.error("拒绝输出目录链接")
    out = args.out.expanduser().resolve()
    if _is_inside_package(out):
        parser.error("输出目录不能位于源码包内")
    size = tuple(map(int, args.res.lower().split("x")))
    if len(size) != 2 or min(size) < 4 or args.samples < 1:
        parser.error("分辨率须为 WxH，采样数必须为正")
    if not 0 <= args.start_frame <= args.end_frame <= 599 or args.step < 1:
        parser.error("帧号范围为 0..599，步长必须为正")
    specs = {item["id"]: item for item in C.load_layout()["cameras_8"]}
    views = list(specs) if args.views.lower() == "all" else [v.strip().upper() for v in args.views.split(",")]
    if set(views)-specs.keys():
        parser.error("未知机位，使用 all 或 CAM01,CAM02 等")
    if args.real_dir:
        if args.mode != "daylight":
            parser.error("--real-dir 只用于静态对照")
        for key in views:
            path = args.real_dir / (specs[key]["reference_frame"]+".png")
            if not path.is_file():
                raise FileNotFoundError(path)
    out.mkdir(parents=True, exist_ok=True)
    if args.compose_only:
        for key in views:
            _compose(out, args.real_dir, specs[key])
        return

    import bpy
    start = time.monotonic()
    root, = [c for c in bpy.data.collections if C.is_gate_root(c)]
    scene, context = _local_scene(root)
    report = {"blender": bpy.app.version_string, "mode": args.mode, "resolution": size, "context": context,
              "samples": args.samples, "gpu": _configure_cycles_gpu(scene, size, args.samples),
              "instancing_dedup": _deduplicate_object_material_instancing(scene),
              "world": _lighting(scene), "renders": {}}

    report["persistent_data"] = scene.render.use_persistent_data
    history = _target(out, "render_report.json")
    if args.skip_existing and args.mode == "compare-video" and history.is_file():
        previous = json.loads(history.read_text(encoding="utf-8"))
        if (previous["mode"] != args.mode or tuple(previous["resolution"]) != size
                or previous["samples"] != args.samples):
            raise ValueError("续渲参数与旧报告不一致，请改用新目录")
        report["renders"].update(previous["renders"])

    def checkpoint():
        report["total_seconds"] = round(time.monotonic()-start, 2)
        tmp = _target(out, "render_report.json.tmp")
        tmp.write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n", encoding="utf-8", newline="\n")
        tmp.replace(_target(out, "render_report.json"))

    def render(camera, key, exposure):
        scene.camera = camera
        scene.view_settings.exposure = exposure
        path = _target(out, key+".png")
        if args.mode == "compare-video" and args.skip_existing and path.is_file():
            # 跳过前验证尺寸与 PNG 结束块，不把中途写入的帧当作完成。
            with path.open("rb") as stream:
                header = stream.read(24)
                if len(header) == 24:
                    stream.seek(-12, 2)
                    if (header.startswith(b"\x89PNG\r\n\x1a\n") and
                            tuple(int.from_bytes(header[i:i+4], "big") for i in (16,20)) == size
                            and stream.read() == b"\x00\x00\x00\x00IEND\xaeB\x60\x82"):
                        report["renders"].setdefault(key, {"seconds": None})["skipped"] = True
                        return
        scene.render.filepath = str(path)
        stamp = time.monotonic()
        print(f"[PX115] {key} {size} {args.samples} spp EV {exposure:+.2f}", flush=True)
        if "FINISHED" not in bpy.ops.render.render(write_still=True, scene=scene.name) or not path.is_file():
            raise RuntimeError(f"渲染失败 {path}")
        if scene.camera != camera:
            raise RuntimeError(f"活动相机与指定机位不一致 {key}")
        report["renders"][key] = {"seconds": round(time.monotonic()-stamp, 2), "exposure": exposure,
                                  "camera": camera.name, "location": list(camera.matrix_world.translation)}

    if args.mode == "daylight":
        from mathutils import Vector
        cameras = {o["px115_view"]: o for o in root.all_objects if "px115_view" in o}
        scene.frame_set(0)
        for key in views:
            eye, target, lens = C.CAMERAS[key]
            camera = cameras[key]
            direction = camera.matrix_world.to_3x3() @ Vector((0, 0, -1))
            if (math.dist(eye, camera.matrix_world.translation) > .0001 or camera.data.lens != lens
                    or direction.dot((Vector(target)-Vector(eye)).normalized()) < .99999):
                raise ValueError(f"相机位姿不符 {key}")
            exposure = {"CAM05": .20, "CAM06": .20, "CAM08": .26, "CAM04": .38}.get(key, .47)
            render(camera, key+"_render", exposure)
            if args.real_dir:
                _compare(out, args.real_dir, specs[key])
    else:
        camera, pivot = _video_camera(scene, root)
        report["fps"] = scene.render.fps
        for frame in range(args.start_frame, args.end_frame+1, args.step):
            scene.frame_set(frame)
            u = min(1., max(0., (frame-360)/120))
            key = f"video_a_{frame:04d}"
            render(camera, key, .47 - .27*u*u*(3-2*u))
            report["renders"][key].setdefault("angle_deg", round(math.degrees(pivot.rotation_euler.x), 3))
            checkpoint()
    checkpoint()
    print(f"[PX115] {len(report['renders'])} renders, {report['total_seconds']} s", flush=True)


if __name__ == "__main__":
    main()
