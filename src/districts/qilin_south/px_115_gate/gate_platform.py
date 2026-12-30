# SPDX-License-Identifier: GPL-3.0-only
"""飘香路 01 段门岗和共用构件。近景构件使用各自桩位的刚性坐标系。

只有连续铺装、缘石、管线等沿里程重新取断面，牌面和设备保持真实比例。
入口只读取已生成的贴图缓存，不修改宿主的图像、材质或模型。
"""
from __future__ import annotations

from contextlib import contextmanager
from contextvars import ContextVar
import json
from math import atan2, ceil, cos, pi, sin, tau
from pathlib import Path

import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
import numpy as np

if __package__:
    from . import config as C
else:
    import config as C


X, Y, Z = (Vector(axis) for axis in ((1, 0, 0), (0, 1, 0), (0, 0, 1)))
UNIT_UV = ((0, 0), (1, 0), (1, 1), (0, 1))
GROUPS = dict(zip("ABCDEFG", (
    C.BRIDGE_COLLECTION_NAME, C.GATE_COLLECTION_NAME, C.RAIL_COLLECTION_NAME,
    C.GROUND_COLLECTION_NAME, C.STREET_COLLECTION_NAME, C.BUS_COLLECTION_NAME,
    C.FOLIAGE_COLLECTION_NAME,
)))


def _ensure_subcollection(parent, name):
    # 同名集合可能在别人的装配树里。数字后缀也不能作为归属依据。
    for child in parent.children:
        if (child.library is None and child.get("owner_tag") == C.OWNER_TAG
                and child.get("ng_child") and child.get("px115_group") == name):
            return child
    child = bpy.data.collections.new(name)
    child["owner_tag"] = C.OWNER_TAG
    child["ng_child"] = True
    child["px115_group"] = name
    parent.children.link(child)
    return child


WEST_EDGE = (-3.1, -3.07, -3.04, -3.0)
ROAD_LAYERS = ("校园车行道", "路缘石及慢行带", "路侧立缘")
NORTH_LAYERS = ("启林联系通道 · 下穿", "北环 · 南侧服务通道", "R74 · 箱涵洞口与内壁 109")
TERRAIN = "五山地貌 · DSM 滤波与场坪修正"


_active_layers = ContextVar("px115_layers", default=None)


@contextmanager
def terrain_layers():
    """一次装配或体检只检索一遍全校对象表，退出时释放引用。"""
    layers = {k: bpy.data.objects.get(k) for k in (*ROAD_LAYERS, *NORTH_LAYERS, TERRAIN)}
    token = _active_layers.set((layers, {}))
    try:
        yield
    finally:
        _active_layers.reset(token)


def _host(name):
    table = _active_layers.get()
    return table[0][name] if table is not None else bpy.data.objects.get(name)


def _local_triangles(obj):
    """保留覆盖试装区的所有原三角形，含三个角都在区外的跨界面。"""
    mesh = obj.data
    coords = np.empty((len(mesh.vertices), 3), dtype=np.float32)
    mesh.vertices.foreach_get("co", coords.ravel())
    matrix = np.asarray(obj.matrix_world, dtype=np.float32)
    coords = coords @ matrix[:3, :3].T + matrix[:3, 3]
    tris = np.empty((len(mesh.loop_triangles), 3), dtype=np.int32)
    mesh.loop_triangles.foreach_get("vertices", tris.ravel())
    for axis, lo, hi in ((0, 520, 620), (1, 190, 275)):
        values = coords[:, axis]
        tris = tris[(values >= lo)[tris].any(axis=1) & (values <= hi)[tris].any(axis=1)]
    indices, remap = np.unique(tris.ravel(), return_inverse=True)
    return BVHTree.FromPolygons(coords[indices].tolist(), remap.reshape(-1, 3).tolist(), all_triangles=True)


def host_hit(obj, x, y, top=10.):
    table = _active_layers.get()
    if table is not None and 520 < x < 620 and 190 < y < 275:
        cache = table[1]
        if obj not in cache:
            # 掩蔽后须用求值网格，逐点 obj.ray_cast 会重复触发整校依赖图更新。
            evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get()) if obj.modifiers else obj
            cache[obj] = _local_triangles(evaluated)
        point = cache[obj].ray_cast((x, y, top), (0, 0, -1), 30)[0]
        return point.z if point is not None else None
    inv = obj.matrix_world.inverted()
    hit, point, _, _ = obj.ray_cast(inv @ Vector((x, y, top)), inv.to_3x3() @ -Z, distance=30)
    return (obj.matrix_world @ point).z if hit else None


def measured(s, n, layers=ROAD_LAYERS, *, ceiling=None):
    """只读各宿主原面。栏杆与洞壁不作地面，低位走廊用路面上限筛选。"""
    x, y = C.sn_to_xy(s, n)
    hits = []
    for name in layers:
        obj = _host(name)
        if obj is None:
            continue
        z = host_hit(obj, x, y)
        if z is not None and (ceiling is None or z < ceiling):
            hits.append(z)
    return max(hits, default=None)


def low_ground(s, n):
    z = measured(s, n, (*ROAD_LAYERS, *NORTH_LAYERS, TERRAIN), ceiling=C.road_z(s)+.27)
    return z if z is not None else C.ground_z(s, n)


def platform_ground(s, n):
    if s <= .5 or s > 31:
        return low_ground(s, n)
    return C.ground_z(s, n)


def deck(s, n):
    """缓坡恢复路拱，西南倒角纳入旧缘石和道路边线的偏移。"""
    lift = C.deck_lift(s)
    z = platform_ground(s, n)
    if -2.51 <= s < 0 and n < -2 and _host(ROAD_LAYERS[0]):
        # 西坡起点原路南界 n=-3.03，随后斜向外扩。就近取路面包络。
        z = max(z, platform_ground(s, n+.058))
    return C.deck_z(s) + (1-lift/.55)*(z-C.road_z(s)+.005)


def steps(a, b, count):
    return [a + (b - a) * i / count for i in range(count + 1)]


def breaks(a, b, interval, controls=()):
    """插入断面断点，排除同一折点的毫米舍入副本。"""
    knots = [a]
    for p in sorted(controls):
        if knots[-1] + .001 < p < b - .001:
            knots.append(p)
    knots.append(b)
    return [a] + [x for lo, hi in zip(knots, knots[1:])
                  for x in steps(lo, hi, ceil((hi - lo) / interval))[1:]]


def _rgba(rgb):
    def linear(x):
        return x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4
    return tuple(linear(v / 255) for v in bytes.fromhex(rgb)) + (1,)


# 非独立贴图的构件按基材覆漆。保留纹理明暗、粗糙度与微表面。
FINISH = {
    "white": ("galvanized_pipe", "ecebe3", .19),
    "red": ("galvanized_pipe", "cf3036", .14),
    "orange": ("galvanized_pipe", "e6613b", .12),
    "green": ("brushed_steel", "194b3e", .32),
    "blue": ("brushed_steel", "2984b6", .17),
    "black": ("dark_iron", "20242a", .28),
    "acrylic": ("brushed_steel", "19212b", .13),
    "glass": ("brushed_steel", "aec3c1", .03),
    "window": ("brushed_steel", "98a4a2", .0),
    "lime": ("pier_concrete", "96928a", .0),
    "apron": ("old_asphalt", "73716f", .0),
    "led": ("brushed_steel", "ebf6fa", .08),
    "blue_led": ("brushed_steel", "559dff", .08),
    "red_led": ("brushed_steel", "ff2c18", .08),
    "curtain": ("galvanized_pipe", "c9c7bb", .0),
    "wood": ("red_wood", "835039", .0),
    "paper": ("granite", "c6966c", .0),
    "washed": ("pier_concrete", "d7d7cf", .0),
    "chalk": ("deck_concrete", "e0dfd5", .0),
    "yellow": ("deck_concrete", "ab955e", .0),
    "stripe": ("galvanized_pipe", "f6ca4f", .05),
    "tunnel": ("old_asphalt", "393938", .0),
    "tar": ("old_asphalt", "4d4b49", .0),
    "rust": ("granite", "885441", .33),
    "liner": ("pier_concrete", "575653", .0),
    "mortar": ("pier_concrete", "716e64", .0),
    "soil": ("granite", "5f4935", .0),
    "bark": ("pier_concrete", "645343", .0),
    "twig": ("granite", "766450", .0),
    "leaf": ("grass_mesh", "48753f", .0),
    "leaf_sun": ("grass_mesh", "80a747", .0),
    "leaf_gold": ("grass_mesh", "cfb74d", .0),
    "leaf_dark": ("grass_mesh", "325938", .0),
    "bract": ("granite", "ce3477", .0),
}
GLOW = {"s15_window": .20, "liner": .031, "s31_led": 1.65, "s35_lightbox": .35, "s17_entry": .6, "s17_stop": .6,
        "s18_exit": .6, "s19_ring": .55, "blue_led": 1.7, "red_led": .45, "led": .5}


class Materials:
    def __init__(self, directory):
        self.directory = Path(directory)
        self.index = json.loads((self.directory / "texture_manifest.json").read_text("utf-8"))
        self.cache = {}
        self.used = set()
        self.images = {}

    def span(self, key):
        source = FINISH[key][0] if key in FINISH else key
        return self.index["tex_" + source].get("uv_span_m", (1., 1.))

    def get(self, key):
        if key not in self.cache:
            self.cache[key] = self._make(key)
        return self.cache[key]

    def _make(self, key):
        base, tint, metal = FINISH.get(key, (key, None, None))
        entry = self.index["tex_" + base]
        printed = entry["kind"] != "pbr"
        backing = "pier_concrete" if "p01_a" in key else "brushed_steel"
        if key.startswith("p01_d") or key == "s32_road":
            backing = "deck_concrete"
        substrate = self.index["tex_" + backing] if printed else entry
        mat = bpy.data.materials.new("PX01 · " + key)
        mat["owner_tag"] = C.OWNER_TAG
        mat["texture_key"] = "tex_" + base
        nt = mat.node_tree
        bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        link = nt.links.new

        def node(kind, x, y):
            item = nt.nodes.new("ShaderNode" + kind)
            item.location = (x, y)
            return item

        def texture(record, slot, y):
            name = Path(record[slot]).name
            space = "sRGB" if slot == "color" else "Non-Color"
            if (name, space) not in self.images:
                self.images[name, space] = C.load_texture(self.directory / name, space)
            tex = node("TexImage", -950, y)
            tex.image = self.images[name, space]
            if printed and slot == "color":
                tex.extension = "EXTEND"
            return tex

        self.used.add("tex_" + base)
        if printed:
            self.used.add("tex_" + backing)
        color = texture(entry, "color", 480)
        out = color.outputs["Color"]
        if tint:
            # 亮漆也保留基材颗粒，以原图亮度在两种漆色之间调制。
            shade = node("ValToRGB", -530, 500)
            rgba = _rgba(tint)
            mat.diffuse_color = rgba
            for stop, gain in zip(shade.color_ramp.elements, (.68, 1.37)):
                stop.color = tuple(c * gain for c in rgba[:3]) + (1,)
            link(out, shade.inputs["Fac"])
            out = shade.outputs["Color"]
        link(out, bsdf.inputs["Base Color"])
        bsdf.inputs["Metallic"].default_value = metal if tint else entry.get("metallic", .03)
        rough = texture(substrate, "roughness", 140).outputs["Color"]
        if key in {"glass", "acrylic"}:
            factor = node("Math", -510, 110)
            factor.operation = "MULTIPLY"
            factor.inputs[1].default_value = .38
            link(rough, factor.inputs[0])
            rough = factor.outputs[0]
            bsdf.inputs["Coat Weight"].default_value = .38
        link(rough, bsdf.inputs["Roughness"])
        bump = node("Bump", -490, -180)
        bump.inputs["Strength"].default_value = .37
        bump.inputs["Distance"].default_value = .0008 if printed or tint else .005
        link(texture(substrate, "bump", -210).outputs["Color"], bump.inputs["Height"])
        link(bump.outputs["Normal"], bsdf.inputs["Normal"])
        if entry["kind"] == "decal" or key in {"glass", "window"}:
            mat.surface_render_method = "DITHERED"
            if key == "window":
                bsdf.inputs["Alpha"].default_value = .074
                bsdf.inputs["Specular IOR Level"].default_value = .14
            elif key == "glass":
                bsdf.inputs["Alpha"].default_value = .17
                bsdf.inputs["Transmission Weight"].default_value = .34
            else:
                link(color.outputs["Alpha"], bsdf.inputs["Alpha"])
        if key == "yellow":
            # 以世界尺度细噪声打断油漆，沿曲线也保留同一颗粒尺度。
            noise = node("TexNoise", -905, -525)
            link(node("TexCoord", -1100, -525).outputs["Object"], noise.inputs["Vector"])
            noise.inputs["Scale"].default_value = 12
            noise.inputs["Detail"].default_value = 3
            wear = node("ValToRGB", -498, -520)
            wear.color_ramp.elements[0].position = .25
            wear.color_ramp.elements[0].color = (.44, .44, .44, 1)
            wear.color_ramp.elements[1].position = .66
            link(noise.outputs["Fac"], wear.inputs[0])
            link(wear.outputs[0], bsdf.inputs["Alpha"])
            mat.surface_render_method = "DITHERED"
        if key in GLOW:
            link(out, bsdf.inputs["Emission Color"])
            bsdf.inputs["Emission Strength"].default_value = GLOW[key]
        return mat


class Site:
    """单次构建的归属、分组和测量基准。"""

    def __init__(self, parent, tex_dir, layout):
        self.parent = parent
        self.layout = layout
        self.materials = Materials(tex_dir)
        self.places = {item["id"][4:]: item["placements"] for item in layout["objects_manifest"]}
        self.objects = []
        self.stations = [row["s"] for row in layout["profile_samples"]]
        self.offsets = layout["coordinate_system"]["offsets_m"]

    def place(self, code, index=0):
        p = self.places[code][index]
        return p["s"], p["n"]

    def link(self, code, name, mesh=None):
        obj = bpy.data.objects.new("P01_" + code + "_" + name, mesh)
        obj["owner_tag"] = C.OWNER_TAG
        obj["px115_id"] = "P01_" + code
        _ensure_subcollection(self.parent, GROUPS[code[0]]).objects.link(obj)
        self.objects.append(obj)
        return obj

    def part(self, code, name, s=None, n=None, z=None, *, bearing=0, parent=None):
        if s is None:
            s, n = self.place(code)
        if z is None:
            z = C.ground_z(s, n)
        return Part(self, code, name, s, n, z, bearing, parent)

    def stats(self):
        return {"objects": len(self.objects),
                "ids": sorted({o["px115_id"] for o in self.objects}),
                "texture_keys": sorted(self.materials.used),
                "triangles": sum(len(o.data.loops) - 2 * len(o.data.polygons)
                                 for o in self.objects if o.type == "MESH")}


class Part:
    """按部件批建网格。局部坐标以米计，UV 单独逐角保存，圆周缝不拆顶点。"""

    def __init__(self, site, code, name, s, n, z, bearing, parent):
        self.site, self.code, self.name = site, code, name
        self.parent = parent
        self.origin = Vector((*C.sn_to_xy(s, n), z))
        tx, ty = C.road_frame(s)[2:4]
        self.yaw = atan2(ty, tx) + bearing
        self.inverse = Matrix.Rotation(-self.yaw, 3, "Z")
        self.vertices, self.faces, self.uv, self.indices, self.smooth = [], [], [], [], []
        self.slots = {}

    def at(self, s, n, z):
        return self.inverse @ (Vector((*C.sn_to_xy(s, n), z)) - self.origin)

    def vert(self, point):
        self.vertices.append(tuple(point))
        return len(self.vertices) - 1

    def face(self, key, ids, uv=None, smooth=False):
        if uv is None:
            a, b, c = (Vector(self.vertices[i]) for i in ids[:3])
            normal = (b - a).cross(c - a)
            axis = max(range(3), key=lambda k: abs(normal[k]))
            u, v = ((1, 2), (0, 2), (0, 1))[axis]
            w, h = self.site.materials.span(key)
            uv = [(self.vertices[i][u] / w, self.vertices[i][v] / h) for i in ids]
        self.faces.append(ids)
        self.indices.append(self.slots.setdefault(key, len(self.slots)))
        self.uv.extend(coord for pair in uv for coord in pair)
        self.smooth.append(smooth)

    def quad(self, key, corners, uv=None):
        self.face(key, tuple(self.vert(p) for p in corners), uv)

    def loft(self, key, rows, *, smooth=False, cap=True, circumference=None):
        rings = [[self.vert(p) for p in row] for row in rows]
        count = len(rings[0])
        if cap:
            self.face(key, rings[0][::-1])
            self.face(key, rings[-1])
        w, h = self.site.materials.span(key)
        height = 0
        for lo, hi in zip(rings, rings[1:]):
            rise = (Vector(self.vertices[hi[0]]) - Vector(self.vertices[lo[0]])).length / h
            for i in range(count):
                j = (i + 1) % count
                uv = None
                if circumference:
                    left, right = (k * circumference / count / w for k in (i, i+1))
                    uv = ((left, height), (right, height), (right, height+rise), (left, height+rise))
                self.face(key, (lo[i], lo[j], hi[j], hi[i]), uv, smooth)
            height += rise

    def box(self, key, center, size, bevel=0, rot=None):
        x, y, z = (d / 2 for d in size)
        r = min(bevel, .8 * min(x, y, z))
        levels = [(-z, 0), (z, 0)]
        if r:
            levels = [(-z, .7*r), (-z+r, 0), (z-r, 0), (z, .7*r)]
        rows = []
        for h, inset in levels:
            a, b, cut = x-inset, y-inset, r-inset
            corners = [(-a, -b), (a, -b), (a, b), (-a, b)]
            if r:
                corners = [(-a+cut, -b), (a-cut, -b), (a, -b+cut), (a, b-cut),
                           (a-cut, b), (-a+cut, b), (-a, b-cut), (-a, -b+cut)]
            ring = [Vector((u, v, h)) for u, v in corners]
            rows.append([Vector(center) + (rot @ p if rot is not None else p) for p in ring])
        self.loft(key, rows)

    def beam(self, key, a, b, width, height=None):
        a, b = Vector(a), Vector(b)
        axis = (b-a).normalized()
        side = Z.cross(axis).normalized() if abs(axis.z) < .999 else Y.copy()
        up = axis.cross(side).normalized()
        self.box(key, (a+b)/2, ((b-a).length, width, height or width),
                 rot=Matrix((axis, up.cross(axis), up)).transposed())

    def tube(self, key, a, b, radius, end=None, sides=12):
        a, b = Vector(a), Vector(b)
        axis = (b - a).normalized()
        u = axis.cross(Y if abs(axis.z) > .95 else Z).normalized()
        v = axis.cross(u)
        unit = [u*cos(t) + v*sin(t) for t in steps(0, tau, sides)[:-1]]
        self.loft(key, [[p + r*d for d in unit] for p, r in ((a, radius), (b, end or radius))],
                  smooth=True, circumference=tau*radius)

    def post(self, key, x, y, lo, hi, radius, end=None, sides=16):
        self.tube(key, (x, y, lo), (x, y, hi), radius, end, sides)

    def pipe(self, key, points, radius, sides=10):
        """以相邻切线平分面连接弯管，避免弯头开缝。"""
        path = list(map(Vector, points))
        edges = [(b-a).normalized() for a, b in zip(path, path[1:])]
        axes = [edges[0]] + [(a+b).normalized() for a, b in zip(edges, edges[1:])] + [edges[-1]]
        ref = Y if abs(axes[0].z) > .95 else Z
        rows = []
        # 沿折线平行移动截面。U 形把手相邻平分面可正交，直接投影会压扁圆环。
        previous = axes[0]
        u = previous.cross(ref).normalized()
        for p, axis in zip(path, axes):
            u = previous.rotation_difference(axis) @ u
            v = axis.cross(u).normalized()
            rows.append([p + radius*(u*cos(t) + v*sin(t)) for t in steps(0, tau, sides)[:-1]])
            previous = axis
        self.loft(key, rows, smooth=True, circumference=tau*radius)

    def sign(self, key, center, normal, w, h, depth=0, *, up=Z, backing="galvanized_pipe"):
        """正面中心为锚点，右手向量 up × normal，背板沿负法向退入。"""
        c, front = Vector(center), Vector(normal).normalized()
        right = Vector(up).cross(front).normalized()
        vertical = front.cross(right)
        if depth:
            if key in {"s04", "s05", "s05_speed", "s34"}:
                self.tube(backing, c-front*depth, c-front*.002, w*.475, sides=48)
            else:
                self.box(backing, c-front*(depth/2+.002), (w, depth, h), .004,
                         Matrix((right, -front, vertical)).transposed())
        self.quad(key, [c + (u-.5)*w*right + (v-.5)*h*vertical for u, v in UNIT_UV], UNIT_UV)

    def finish(self):
        mesh = bpy.data.meshes.new("P01_" + self.code + "_" + self.name)
        mesh.from_pydata(self.vertices, [], self.faces)
        for key in self.slots:
            mesh.materials.append(self.site.materials.get(key))
        mesh.polygons.foreach_set("material_index", self.indices)
        mesh.polygons.foreach_set("use_smooth", self.smooth)
        mesh.uv_layers.new(name="UVMap").uv.foreach_set("vector", self.uv)
        mesh.update()
        obj = self.site.link(self.code, self.name, mesh)
        if self.parent is None:
            obj.location = self.origin
            obj.rotation_euler.z = self.yaw
        else:
            obj.parent = self.parent
        return obj


def surface(p, key, s_range, n_range, height, *, floor=None, uv=None, spacing=.45,
            wall=None, stations=(), offsets=()):
    """带共享边的断面网格。提供 floor 时封闭四面裙脚和底面。"""
    ss = breaks(*s_range, spacing, [*p.site.stations, *stations])
    nn = breaks(*n_range, spacing, [*p.site.offsets, *offsets])
    w, h = p.site.materials.span(key)
    if uv is None:
        def uv(s, n):
            return -n / w, s / h
    top = [[p.vert(p.at(s, n, height(s, n))) for n in nn] for s in ss]
    if floor:
        low = [[p.vert(p.at(s, n, floor(s, n))) for n in nn] for s in ss]
    for i in range(len(ss)-1):
        for j in range(len(nn)-1):
            ij = ((i, j), (i+1, j), (i+1, j+1), (i, j+1))
            p.face(key, [top[a][b] for a, b in ij], [uv(ss[a], nn[b]) for a, b in ij])
            if floor:
                p.face(wall or key, [low[a][b] for a, b in reversed(ij)])
    if floor:
        rim = ([(i, 0) for i in range(len(ss))] + [(-1, j) for j in range(1, len(nn))]
               + [(i, -1) for i in reversed(range(len(ss)-1))]
               + [(0, j) for j in reversed(range(1, len(nn)-1))])
        for (i, j), (a, b) in zip(rim, rim[1:] + rim[:1]):
            p.face(wall or key, [low[i][j], low[a][b], top[a][b], top[i][j]])


def paint_height(part):
    """先完成铺装，按 Blender 实际三角形投影漆面，避免跨横坡断点悬空。"""
    mesh = part.finish().data
    support = BVHTree.FromPolygons([v.co for v in mesh.vertices],
                                   [tuple(t.vertices) for t in mesh.loop_triangles], all_triangles=True)

    def height(s, n):
        origin = part.at(s, n, -4.)
        hit = support.ray_cast(origin, -Z, 8.)[0]
        if hit is None:
            raise ValueError(f"标线离开 {part.code} 铺装 {s} {n}")
        return part.origin.z + hit.z + .0065
    return height


def marking(p, key, s, n, length, width, height, direction):
    def uv(x, y):
        return .5 - direction*(y-n)/width, .5 + direction*(x-s)/length
    surface(p, key, (s-length/2, s+length/2), (n-width/2, n+width/2), height,
            uv=uv, spacing=.19)


def _platform(site):
    bounds = site.places["B01"][0]
    p = site.part("B01", "现浇平台与埋深裙脚", 15, 0)
    grooves = [25.75 + i*.155 for i in range(46)]
    cuts = [x+d for x in grooves for d in (-.013, -.006, .006, .013)]

    def face_z(s, n):
        offset = min(abs(s-x) for x in grooves)
        return deck(s, n) - .003*max(0, min(1, (.013-offset)/.007))

    surface(p, "deck_concrete", bounds["s"], bounds["n"], face_z, stations=cuts+[-2.44, -2.32, -2.2, -2.1, -1.9],
            floor=lambda s, n: platform_ground(s, n)-.51, wall="pier_concrete", offsets=WEST_EDGE)
    paint = paint_height(p)
    p = site.part("D01", "弯道分道线与坡面箭头", 15, 0)

    # 两条西弯线在平台边缘内收，接中央分隔及南车道外缘。
    for n in (-2.31, -.2):
        last = None
        for s in breaks(-2.42, 4, .07, (-2.32, -2.2, -2.1, -1.9)):
            y = n - 1.11*((4-s)/6.42)**2
            row = [p.vert(p.at(s, a, paint(s, a))) for a in (y-.067, y+.067)]
            if last:
                p.face("yellow", [last[0], row[0], row[1], last[1]])
            last = row
    for n in (-2.31, -.2, 1.68):
        for start, end in ((4, 15.6), (18.35, 25.4)):
            surface(p, "yellow", (start, end), (n-.064, n+.064), paint)
    marking(p, "p01_d01_bend", 1.4, -.99, 1.68, .67, paint, 1)
    marking(p, "p01_d01_chalk", 12.8, -1.55, .36, .72, paint, 1)
    for n, direction in ((-1.47, 1), (1.06, -1)):
        marking(p, "p01_d01_straight", 28.85, n, 2.2, .65, paint, direction)
    p.finish().visible_shadow = False


def chair(p, x, y, height, key, folding=False, foot=None):
    for i in (-1, 1):
        u = x + i*.18
        for j in (-1, 1):
            bottom = foot(u, y+j*.2) if foot else height-.009
            p.beam(key, (u, y+j*.2, bottom), (u, y+j*(-.16 if folding else .16), height+.42), .029)
        p.beam(key, (u, y+.17, height+.41), (u, y+.23, height+.87), .032)
        p.beam(key, (u, y-.19, height+.38), (u, y+.19, height+.38), .028)
    p.box(key, (x, y, height+.425), (.435, .421, .045), .01)
    p.box(key, (x, y+.226, height+.82), (.432, .039, .105), .009)
    if not folding:
        for u in steps(x-.14, x+.14, 5):
            p.beam(key, (u, y+.174, height+.45), (u, y+.223, height+.8), .019, .038)


def _booth(site):
    s, n = site.place("B02")
    p = site.part("B02", "银亭弧窗与百叶空调", s, n, C.deck_z(s))
    steel = "brushed_steel"
    # 北人行闸机伸入估算的平面包络。柜台线退入屋檐，南侧留净至 n=3.12。
    cy, radius, cx = .31, .49, .81
    angles = steps(-pi/2, pi/2, 36)
    outline = [(-1.3, cy-radius)] + [(cx+radius*cos(a), cy+radius*sin(a))
                                      for a in angles] + [(-1.3, cy+radius)]
    for key, lo, hi in (("pier_concrete", -1, -.008), ("black", -.008, .055),
                        (steel, .055, .92), ("dark_iron", .92, .965),
                        (steel, 2.04, 2.34), ("dark_iron", 2.34, 2.38)):
        p.loft(key, [[(x, y, z) for x, y in outline] for z in (lo, hi)])
    for j, (a, b) in enumerate(zip(angles, angles[1:])):
        def arc(t, h, r=radius):
            return cx+r*cos(t), cy+r*sin(t), h
        p.quad("glass", [arc(a, .96), arc(b, .96), arc(b, 2.05), arc(a, 2.05)])
        if j % 9 == 0:
            p.tube(steel, arc(a, .94), arc(a, 2.07), .024)
        # 折褶布帘退入玻璃，错落下垂。
        ra, rb = (.396, .446) if j % 2 else (.446, .396)
        p.quad("curtain", [arc(a, 1.03+.026*sin(j), ra), arc(b, 1.03+.026*sin(j+1), rb),
                           arc(b, 2.05, rb), arc(a, 2.05, ra)])
    for side in (-1, 1):
        y = cy+radius*side
        p.box("glass", (-.245, y, 1.5), (2.10, .014, 1.1))
        for x in (-1.27, -.57, .12, .81):
            p.box(steel, (x, y, 1.5), (.043, .052, 1.12), .006)
        for z in (.98, 2.025):
            p.box(steel, (-.25, y, z), (2.17, .07, .037))
    p.box(steel, (-1.305, cy, .52), (.043, .92, .95), .01)
    p.box("glass", (-1.31, cy, 1.50), (.02, .94, 1.06))
    for y in (cy-.46, cy+.04, cy+.46):
        p.box(steel, (-1.333, y, 1.04), (.048, .034, 2.04))
    for z in (.135, .92, 1.97):
        p.box(steel, (-1.335, cy, z), (.042, .93, .038))
    p.box(steel, (-1.44, cy+.24, .98), (.29, .44, .035), .007)
    p.tube("dark_iron", (-1.36, cy-.08, .96), (-1.36, cy-.08, 1.2), .017)
    p.sign("s23", (.42, -.232, 1.55), -Y, .55, .75, .035)
    p.box(steel, (0, 0, 2.4), (2.73, 1.6, .064), .015)
    p.box(steel, (-.29, .21, 2.543), (1.48, .94, .237), .018)
    for d in (-1, 1):
        p.box("black", (-.29, .21+d*.473, 2.55), (1.12, .018, .191))
        for h in steps(2.468, 2.63, 5):
            p.box(steel, (-.29, .21+d*.5, h), (1.13, .06, .019), rot=Matrix.Rotation(.43*d, 3, "X"))
    p.box("galvanized_pipe", (0, .04, 2.677), (2.81, 1.75, .038))
    for x in steps(-1.38, 1.38, 30):
        p.beam("galvanized_pipe", (x, -.835, 2.699), (x, .915, 2.699), .032, .025)
    # 亭东圆弧外侧与柜前共用平台支座。
    p.box("pier_concrete", (1.62, .21, -.46), (1.15, 1.17, .91))
    chair(p, 1.73, .065, 0, "wood")
    p.finish()


def _station(site):
    s, n = site.place("B03")
    p = site.part("B03", "工会爱心驿站", s, n, C.deck_z(s))
    # 原南墩北界 Y=235.26。保留北墙与立面尺寸，收回不可见后墙和后檐。
    back = 235.405+.041*2.7-p.origin.y
    ridge = (back+1.3)/2
    p.box("pier_concrete", (-.04, ridge, -.47), (5.26, 1.3-back, .94), .027)
    p.box("red_wood", (0, back+.05, 1.21), (5.2, .10, 2.42))
    p.box("red_wood", (-2.55, ridge, 1.21), (.10, 1.14-back, 2.42))
    for edge, side in ((back+.1, -1), (1.2, 1)):
        jamb = ridge+side*.46
        p.box("red_wood", (2.55, (jamb+edge)/2, 1.21), (.10, abs(edge-jamb), 2.42))
        p.box("dark_iron", (2.54, jamb, 1.06), (.145, .05, 2.12))
    p.box("red_wood", (2.55, ridge, 2.26), (.1, .92, .32))
    p.box("black", (2.25, ridge, 1.05), (.04, 1.19, 2.10))
    p.box("tar", (0, ridge, .01), (5.17, 1.14-back, .02))
    for x, w, z, h in ((0, 5.2, .45, .9), (0, 5.2, 2.19, .46),
                        (-2.415, .37, 1.43, 1.06), (1.11, 2.98, 1.43, 1.06)):
        p.box("red_wood", (x, 1.25, z), (w, .1, h))
    for z in steps(.16, 2.35, 13):
        for a, b in ([(-2.6, -2.23), (-.38, 2.6)] if .9 < z < 1.96 else [(-2.6, 2.6)]):
            p.beam("wood", (a, 1.302, z), (b, 1.302, z), .009, .011)
    for j in range(2):
        x = -1.7675+.925*j
        p.box("window" if j else "glass", (x, 1.26+.012*j, 1.43), (.925, .015, 1.02))
        p.box("curtain", (x, 1.12, 1.43), (.925, .025, 1.07))
    for x in steps(-2.23, -.38, 2):
        p.box("dark_iron", (x, 1.29, 1.43), (.038, .09, 1.1))
    for h in (.90, 1.96):
        p.box("galvanized_pipe", (-1.305, 1.30, h), (1.94, .15, .046), .007)
    p.sign("s15_window", (-.844, 1.26, 1.43), Y, .655, .93)
    p.sign("s15", (.98, 1.355, 1.47), Y, 2.3, .95, .044)
    for edge in (back-.045, 1.47):
        a, b = Vector((-.126, ridge, 2.85)), Vector((-.126, edge, 2.39))
        p.beam("white", a, b, 5.33, .062)
        for x in steps(-2.62, 2.62, 45):
            p.beam("galvanized_pipe", a+x*X+Z*.035, b+x*X+Z*.035, .035, .028)
        p.beam("white", (-2.81, edge, 2.39), (2.53, edge, 2.39), .07, .11)
    p.loft("red_wood", [[(x, back, 2.4), (x, 1.3, 2.4), (x, ridge, 2.83)] for x in (-2.6, 2.6)])
    p.loft("red_wood", [[(-.68, y, 2.4), (0, y, 2.79), (.68, y, 2.4)] for y in (.49, 1.48)])
    for x in (-.72, .72):
        p.beam("white", (x, 1.5, 2.39), (0, 1.5, 2.81), .105, .075)
    p.pipe("white", [(-2.67, 1.34, .31), (-2.67, 1.34, .15), (-2.61, 1.34, .09),
                     (2.41, 1.34, .09), (2.46, 1.28, .09), (2.46, .73, .09)], .023)
    p.finish()


def _turnstiles(site, code):
    inbound = code == "B04"
    pair = site.places[code]
    span = abs(pair[0]["n"] - pair[1]["n"])
    for i in range(2):
        s, n = site.place(code, i)
        inner = 1 if pair[1-i]["n"] > n else -1
        p = site.part(code, f"人行闸机{i+1}", s, n, C.deck_z(s))
        steel = "brushed_steel"
        p.box("black", (0, 0, .015), (1.33, .27, .032))
        p.box(steel, (0, 0, .163), (1.35, .28, .27), .012)
        p.box(steel, (0, 0, .923), (1.35, .28, .083), .012)
        p.box("acrylic", (0, 0, .978), (1.36, .284, .041), .009)
        p.box(steel, (0, -inner*.13, .59), (1.14, .017, .59))
        for d in (-1, 1):
            if not inbound and i == 1 and d > 0:
                p.box("black", (.514, 0, .63), (.09, .181, .28))
                for side in (-1, 1):
                    p.box(steel, (.572, side*.115, .63), (.206, .05, .28), .004)
                for z, h in ((.388, .204), (.83, .12)):
                    p.box(steel, (.572, 0, z), (.206, .28, h), .006)
            else:
                p.box(steel, (d*.572, 0, .588), (.206, .28, .604), .013)
            p.box("blue_led" if inbound == (d > 0) else "red_led",
                  (d*.682, 0, .976), (.003, .164, .014))
            if d < 0 or inbound:
                key = ("s17_east" if d > 0 else "s17") if inbound else "s18"
                p.sign(key, (d*.679, 0, .621), X*d, .15, .55)
        for x in (-.49, .49):
            p.tube("dark_iron", (x, inner*.138, .215), (x, inner*.145, .215), .013)
        # 两片玻璃相向闭合，指示灯紧贴各自通行方向。
        width = (span - .31)/2
        yc = inner*(.14+width/2)
        p.post(steel, 0, inner*.136, .275, .906, .032)
        p.box("glass", (0, yc, .585), (.022, width, .574), .008)
        for h in (.37, .80):
            p.box(steel, (0, inner*.177, h), (.038, .092, .054), .007)
        p.sign("s17_stop" if inbound else "s18_exit", (-.014, yc, .653), -X, .135, .135)
        if inbound:
            p.sign("s17_entry", (.014, yc, .653), X, .135, .135)
        if inbound and i == 0:
            p.box("black", (-.22, -.143, .65), (.428, .024, .35))
            for x in (-.43, -.01):
                p.box(steel, (x, -.225, .65), (.019, .194, .361))
            for h in (.474, .825):
                p.box(steel, (-.22, -.225, h), (.436, .194, .017))
            for j, key in enumerate(("black", "white", "red", "blue", "white")):
                x = -.38+j*.065
                p.pipe(key, [(x, -.168, .81), (x+.036, -.23, .7), (x, -.28, .57),
                             (x+.05, -.23, .51)], .006)
            p.pipe("white", [(-.18, -.264, .48), (-.15, -.27, .17), (-.08, -.24, .06),
                             (.06, -.17, .05)], .014)
        p.finish()


def _boom(site, code):
    outbound = code == "B06"
    s, n = site.place(code)
    d = 1 if outbound else -1
    p = site.part(code, "烤漆机箱与轴承", s, n, C.deck_z(s))
    p.box("black", (0, 0, .02), (.354, .298, .04), .009)
    p.box("yellow_enamel", (0, 0, .53), (.36, .30, .99), .012)
    p.box("dark_iron", (0, 0, 1.017), (.36, .3, .009))
    p.box("yellow_enamel", (0, 0, 1.038), (.37, .31, .035), .008)
    for h in (.11, .91):
        for y in (-.121, .121):
            p.tube("brushed_steel", (-d*.179, y, h), (-d*.185, y, h), .009)
    if outbound:
        p.box("blue", (.046, .161, .589), (.113, .029, .162), .012)
        p.box("acrylic", (.046, .179, .597), (.091, .011, .121), .005)
    if outbound:
        p.sign("s20", (-.184, 0, .54), -X, .26, .72)
    else:
        p.box("red_led", (.18, 0, .99), (.012, .19, .027), .005)
        for j in range(8):
            p.box("galvanized_pipe", (.181, .072*sin(j*7), .27+.072*j),
                  (.003, .016+.014*(j%3), .024), rot=Matrix.Rotation(.4*j, 3, "X"))
    p.tube("black", (.158*d, .12*d, .82), (.216*d, .12*d, .82), .075, sides=24)
    p.finish()

    # 旋转轴穿过轴承。叶片位于机箱外侧，收杆时也留有横向间隙。
    pivot = site.link(code, "BoomPivot")
    pivot.location = (*C.sn_to_xy(s, n+.12*d), C.deck_z(s)+.82)
    pivot.rotation_mode = "XYZ"
    pivot.rotation_euler.z = p.yaw
    pivot.empty_display_type = "ARROWS"
    pivot.empty_display_size = .22
    pivot["boom_euler_axis"], pivot["boom_lift_sign"] = "X", float(d)
    length = 2.15 if outbound else 2.05
    x = .256*d
    p = site.part(code, "BoomArm", s, n, parent=pivot)
    p.box("white", (x, d*length/2, 0), (.052, length, .085), .007)
    for y in steps(.287, length-.113, 5):
        for side in (-1, 1):
            p.box("red", (x+side*.0266, d*y, 0), (.0011, .17, .056))
    p.box("brushed_steel", (x, d*.046, 0), (.071, .21, .113), .012)
    p.tube("dark_iron", (x, 0, 0), (x+d*.048, 0, 0), .029, sides=20)
    for y in (-.026, .116):
        for z in (-.036, .036):
            p.tube("galvanized_pipe", (x, d*y, z), (x+d*.044, d*y, z), .009, sides=6)
    p.finish()
    p = site.part(code, "BoomSign", s, n, parent=pivot)
    p.sign("s21" if outbound else "s22", (x-.035*d, d*length*.52, 0),
           -d*X, .78 if outbound else 1.05, .08, .005)
    p.finish()
    return pivot.name


def _readers(site):
    s, n = site.place("B08")
    p = site.part("B08", "挥手感应柱", s, n, C.deck_z(s))
    p.post("pier_concrete", 0, 0, -.025, .136, .12, .094, 24)
    p.box("black", (0, 0, .632), (.12, .12, 1.04), .009)
    p.box("acrylic", (0, 0, 1.116), (.134, .134, .113), .009)
    for key, h, w, height, x in (("s19_ring", 1.102, .108, .135, -.069),
                                  ("s19_switch", .86, .10, .30, -.062),
                                  ("s19", .46, .11, .42, -.062)):
        p.sign(key, (x, 0, h), -X, w, height)
    p.finish()
    s, n = site.place("B09")
    p = site.part("B09", "斜面刷卡识别器", s, n, C.deck_z(s))
    p.box("dark_iron", (0, 0, .024), (.34, .292, .048), .01)
    p.box("black", (0, 0, .65), (.19, .167, 1.21), .016)
    p.loft("black", [[(x*w, y*b, h-x*tilt) for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
                     for w, b, h, tilt in ((.095, .085, 1.11, 0), (.143, .102, 1.405, .056))])
    p.box("acrylic", (0, 0, 1.413), (.31, .21, .023), .005, Matrix.Rotation(.373, 3, "Y"))
    p.box("acrylic", (.098, 0, .592), (.012, .109, .93), .004)
    for h in (.31, .55, .79):
        p.box("blue_led", (.106, 0, h), (.006, .02, .126), .002)
    p.tube("black", (.09, 0, .976), (.124, 0, .976), .035)
    p.finish()
    s, n = site.place("B09", 1)
    p = site.part("B09", "读卡天线与闪光灯", s, n, C.deck_z(s))
    p.post("galvanized_pipe", 0, 0, 0, 2.12, .034)
    p.post("dark_iron", 0, 0, 0, .055, .116)
    p.box("white", (.079, 0, 1.92), (.09, .335, .31), .021)
    p.box("curtain", (.127, 0, 1.92), (.009, .30, .275), .003)
    p.post("dark_iron", 0, 0, 2.096, 2.134, .049)
    p.post("red_led", 0, 0, 2.134, 2.199, .045, .035)
    p.finish()


def camera_arm(p, base, height, reach, *, dome=False):
    anchor = Vector(base) + Z*height
    end = anchor + Vector(reach)
    p.beam("white", anchor, end, .055)
    p.tube("white", anchor - .32*Z, anchor.lerp(end, .54), .018)
    p.tube("white", end, end-.126*Z, .026)
    if dome:
        p.tube("white", end-.08*Z, end-.19*Z, .109, .131, 20)
        p.tube("acrylic", end-.19*Z, end-.268*Z, .12, .088, 20)
        p.tube("black", end-.268*Z, end-.3*Z, .088, .037, 20)
    else:
        sight = Vector(reach).normalized() - .29*Z
        c = end - .154*Z
        p.beam("white", c-.16*sight, c+.185*sight, .12, .114)
        p.beam("white", c-.16*sight+.06*Z, c+.23*sight+.06*Z, .145, .018)
        p.tube("black", c+.17*sight, c+.197*sight, .046)
        p.tube("glass", c+.196*sight, c+.2*sight, .031)
        p.box("white", anchor.lerp(end, .72)+.08*Z, (.173, .12, .142), .018)
        p.box("led", anchor.lerp(end, .72)+.08*Z-Y*.062, (.148, .012, .11))


def _service(site):
    s, n = site.place("B10")
    p = site.part("B10", "双门防暴柜", s, n, C.deck_z(s))
    p.box("pier_concrete", (0, 0, -.421), (1.14, .49, .842))
    p.box("brushed_steel", (0, 0, .935), (1.10, .45, 1.83), .022)
    p.box("dark_iron", (0, 0, .061), (1.04, .435, .122))
    for d, key in ((-1, "s24"), (1, "s24_right")):
        p.box("galvanized_pipe", (.265*d, -.232, .95), (.517, .036, 1.68), .012)
        p.sign(key, (.265*d, -.253, .95), -Y, .475, 1.50)
        p.pipe("brushed_steel", [(.07*d, y, z) for y, z in
                                 ((-.25, .89), (-.3, .89), (-.3, 1.06), (-.25, 1.06))], .009)
    p.finish()
    s, n = site.place("B10", 1)
    p = site.part("B10", "矮柜与折椅", s, n, C.deck_z(s))
    p.box("brushed_steel", (.19, 0, .39), (.85, .55, .78), .019)
    p.box("brushed_steel", (.19, 0, .79), (.87, .57, .027), .009)
    p.box("dark_iron", (.19, -.28, .615), (.158, .024, .037), .008)
    chair(p, .914, -.01, 0, "black", True)
    p.finish()
    s, n = site.place("B11")
    p = site.part("B11", "双格消防箱", s, n, C.deck_z(s))
    p.box("red", (0, 0, .326), (.55, .35, .65), .016)
    for x in (-.13, .13):
        p.box("black", (x, -.178, .414), (.218, .011, .338))
        p.post("red", x, -.19, .251, .494, .083, .069)
        p.post("dark_iron", x, -.19, .494, .562, .025)
        p.box("black", (x+.02, -.19, .558), (.112, .034, .017))
        for i in range(6):
            p.box("dark_iron", (x-.075+.03*i, -.178, .11), (.012, .008, .085))
    p.finish()
    s, n = site.place("B11", 1)
    p = site.part("B11", "双臂监控架", s, n, C.deck_z(s))
    p.post("white", 0, 0, -.12, 3.8, .065, .041)
    p.post("galvanized_pipe", 0, 0, 0, .09, .15)
    p.box("white", (-.154, 0, 2.56), (.256, .352, .528), .017)
    p.box("curtain", (-.29, 0, 2.56), (.02, .284, .44), .006)
    camera_arm(p, (0, 0, 0), 3.64, (-1.1, -.21, 0))
    camera_arm(p, (0, 0, 0), 3.34, (.48, -.79, 0), dome=True)
    p.finish()


def _vehicle_gate(site):
    # 机动车道所有支座均用低位横断面，不采用非机动车平台的高程。
    s, n = site.place("B12", 1)
    p = site.part("B12", "东北门机动车岗亭", s, n, low_ground(s, n))
    steel = "brushed_steel"
    p.box("pier_concrete", (0, 0, -.08), (6.8, 1.58, .39), .062)
    for key, h, thick in ((steel, .56, .94), ("black", 1.04, .05),
                          (steel, 2.32, .17), ("green", 2.61, .412)):
        p.box(key, (0, 0, h), (2.8, 1.50, thick), .021)
    p.box("green", (0, 0, 2.807), (3.02, 1.71, .085), .015)
    for d in (-1, 1):
        p.box("glass", (0, .737*d, 1.65), (2.79, .022, 1.187))
        p.box("glass", (1.39*d, 0, 1.65), (.022, 1.47, 1.187))
        for x in steps(-1.376, 1.376, 4):
            p.box(steel, (x, .733*d, 1.65), (.048, .055, 1.197))
        p.box(steel, (1.39*d, 0, 1.65), (.047, .049, 1.197))
        p.box("black", (1.05*d, 0, 3.192), (.162, 1.31, .671), .019)
        p.sign("s31_led", (1.134*d, 0, 3.192), X*d, 1.20, .55)
    p.sign("s31", (-1.404, 0, 2.586), -X, 1.46, .315)
    p.sign("s31_south", (0, -.753, 2.586), -Y, 2.4, .35)
    for d, key in ((-1, "s31_parking"), (1, "s31_speed")):
        p.post(steel, d*2.93, 0, .101, 1.8, .039)
        p.sign(key, (d*3., 0, 1.56), X*d, .55, .85 if d > 0 else .715, .032)
        p.box("dark_iron", (d*2.44, d*.37, .707), (.242, .24, 1.21), .019)
        p.box("black", (d*2.44, d*.37, 1.31), (.37, .325, .29), .024)
        p.tube("acrylic", (d*2.62, d*.37, 1.31), (d*2.67, d*.37, 1.31), .081)
        p.box("yellow_enamel", (d*1.79, d*.57, .643), (.37, .31, 1.055), .014)
        tip = 1.585 if d > 0 else 1.828
        p.box("white", (d*2., d*(.591+tip)/2, 1.), (.065, tip-.591, .093), .009)
        for y in steps(.717, tip-.127, 2 if d > 0 else 3):
            p.box("red", (d*2., d*y, 1.), (.068, .159, .067))
    p.finish()

    p = site.part("B12", "菱形网与黄黑防撞短柱", 18, 8.2)
    for j, s in enumerate(steps(6, 30, 12)):
        base = p.at(s, 8.2, low_ground(s, 8.2))
        p.tube("black", base-.06*Z, base+2.2*Z, .032)
        foot = p.at(s, 7.98, low_ground(s, 7.98))
        p.tube("black", foot-.04*Z, foot+.68*Z, .079)
        for h in (.37, .55):
            p.tube("stripe", foot+h*Z, foot+(h+.091)*Z, .081)
        if j:
            for h in (.07, 2.16):
                p.tube("dark_iron", last+h*Z, base+h*Z, .023)
            for d in (-1, 1):
                for k in range(-15, 16):
                    # 逐跨裁剪斜丝，丝端只落在钢框四边。
                    lo, hi = max(0, -k), min(16, 16-k)
                    a, b = [last.lerp(base, (i+k)/16) + Z*(1.11+d*(i/16-.5)*2.08)
                            for i in (lo, hi)]
                    p.tube("black", a, b, .004, sides=5)
        last = base
    p.finish()


def build_gate_platform(parent, tex_dir, layout) -> dict:
    site = Site(parent, tex_dir, layout)
    _platform(site)
    _booth(site)
    _station(site)
    for code in ("B04", "B05"):
        _turnstiles(site, code)
    pivot = _boom(site, "B06")
    _boom(site, "B07")
    _readers(site)
    _service(site)
    _vehicle_gate(site)
    return {**site.stats(), "boom_pivot": pivot}
