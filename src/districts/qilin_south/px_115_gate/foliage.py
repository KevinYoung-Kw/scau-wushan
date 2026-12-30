# SPDX-License-Identifier: GPL-3.0-only
"""按原型网格实例化 R74.4 乔木，或在空场景构建可复现的分枝和叶簇。"""
from __future__ import annotations

from math import cos, pi, sin, tau
from pathlib import Path
from random import Random

import bpy
from mathutils import Matrix, Vector

if __package__:
    from . import config as C
    from .gate_platform import Site, X, Y, Z, _ensure_subcollection, steps, surface
    from .corridor_props import bush, measured, paving, TERRAIN
else:
    import config as C
    from gate_platform import Site, X, Y, Z, _ensure_subcollection, steps, surface
    from corridor_props import bush, measured, paving, TERRAIN


def _walk_nodes(root):
    seen = set()
    stack = [root]
    while stack:
        tree = stack.pop()
        if tree is None or tree in seen:
            continue
        seen.add(tree)
        for node in tree.nodes:
            yield tree, node
            if node.type == "GROUP":
                stack.append(node.node_tree)


def _is_leaf(material):
    return any(k in material.name.lower() for k in ("leaf", "leave", "fern", "shrub", "叶", "常绿", "芭蕉"))


def _audit_and_sanitize_foliage_materials(meshes, new_materials):
    """仅允许修改本次新增叶材质的顶层节点。嵌套组和共享图像始终只读。"""
    materials = {m for mesh in meshes if mesh for m in mesh.materials if m}
    seen, missing, changed = set(), [], []
    for mat in sorted(materials, key=lambda item: item.name):
        editable = mat in new_materials and not mat.library and _is_leaf(mat)
        for tree, node in _walk_nodes(mat.node_tree):
            if node.type == "BSDF_PRINCIPLED" and editable and tree == mat.node_tree:
                sss = node.inputs.get("Subsurface Weight")
                if sss is not None and (sss.is_linked or sss.default_value > .0001):
                    for link in list(sss.links):
                        tree.links.remove(link)
                    sss.default_value = 0
                    changed.append(f"{mat.name}:{tree.name}")
            elif node.type == "TEX_IMAGE":
                img = node.image
                if img is None:
                    missing.append(f"{mat.name}:{node.name}")
                elif img not in seen:
                    seen.add(img)
                    path = bpy.path.abspath(img.filepath, library=img.library)
                    if not (img.packed_file or Path(path).is_file() or img.source == "GENERATED") or min(img.size) < 1:
                        missing.append(f"{mat.name}:{img.name}")
    return {"materials_checked": len(materials), "images_checked": len(seen),
            "missing_images": missing, "sss_adjusted": changed}


def _donors(layout, r74_blend):
    """只 append 将要使用且尚未驻留的网格。避免按名字误用其他版本的模型。"""
    groups = {"fig": [], "small": [], "island": []}
    for item in layout["r74_foliage_donors"]:
        name = item["mesh_name"]
        if "东岸榕荫" in name:
            groups["fig"].append(item)
        elif "tree_small" in name:
            groups["small"].append(item)
        elif "island_tree_02" in name:
            groups["island"].append(item)
    if any(not items for items in groups.values()):
        raise ValueError("植被原型清单不完整")
    data, pending = {}, []
    for group in groups.values():
        for item in group:
            name = item["mesh_name"]
            ref = bpy.data.objects.get(item["object_name"])
            mesh = ref.data if ref and ref.type == "MESH" and ref.data.name == name else bpy.data.meshes.get(name)
            if mesh and len(mesh.vertices) == item["vertex_count"] and len(mesh.polygons) == item["polygon_count"]:
                data[name] = mesh
            else:
                pending.append(name)
    if pending:
        source = C.find_r74_blend(r74_blend)
        if source is None:
            if r74_blend:
                raise FileNotFoundError("找不到指定的 R74.4 底本")
            return None
        with bpy.data.libraries.load(str(source), link=False) as (src, dst):
            absent = sorted(set(pending) - set(src.meshes))
            if absent:
                raise ValueError(f"底本缺少植被网格 {absent}")
            dst.meshes = list(pending)
        data.update(zip(pending, dst.meshes))

    prototypes = {}
    for key, specs in groups.items():
        meshes = [data[item["mesh_name"]] for item in specs]
        if any(not mesh or len(mesh.vertices) != item["vertex_count"]
               for mesh, item in zip(meshes, specs)):
            raise ValueError(f"植被网格与测绘记录不符 {key}")
        top = max(item["local_bbox"][1][2] for item in specs)
        width = max(max(item["local_bbox"][1][axis] for item in specs)
                    - min(item["local_bbox"][0][axis] for item in specs) for axis in (0, 1))
        root = Vector((0, 0, 0))
        if key == "fig":
            # 亭岸五个分件的局部原点一致，树干根部却不在原点。
            trunk = next(mesh for mesh in meshes if "分叉" in mesh.name)
            points = [v.co for v in trunk.vertices if v.co.z < .1]
            for axis in (0, 1):
                root[axis] = (min(q[axis] for q in points) + max(q[axis] for q in points)) / 2
        prototypes[key] = meshes, root, top, width
    return prototypes


def _autumn(base, copies):
    if base not in copies:
        mat = base.copy()
        mat.name = "PX01 · 黄叶 " + base.name
        mat["owner_tag"] = C.OWNER_TAG
        tree = mat.node_tree
        output = next(n for n in tree.nodes if n.type == "OUTPUT_MATERIAL" and n.is_active_output)
        shader = output.inputs["Surface"].links[0].from_node
        socket = shader.inputs.get("Diffuse" if shader.type == "GROUP" else "Base Color")
        if socket is None or socket.type != "RGBA":
            raise ValueError(f"未识别的叶材质入口 {base.name}")
        mix = tree.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.location = shader.location-Vector((228, 0))
        mix.inputs[0].default_value = .47
        mix.inputs[7].default_value = (.65, .423, .029, 1)
        if socket.is_linked:
            tree.links.new(socket.links[0].from_socket, mix.inputs[6])
        else:
            mix.inputs[6].default_value = socket.default_value
        tree.links.new(mix.outputs[2], socket)
        copies[base] = mat
    return copies[base]


def _instance(site, prototype, code, index, s, n, z, height, width, gold, copies):
    meshes, root, top, source_width = prototype
    scale = Vector((width/source_width, width/source_width, height/top))
    yaw = index*2.39996
    rotation = Matrix.Rotation(yaw, 3, "Z")
    if code == "G01":
        # 向西侧开敞处斜出，树干底点不动。
        rotation = Matrix.Rotation(-.36, 3, "Y") @ rotation
        scale.z /= cos(.36)
    location = Vector((*C.sn_to_xy(s, n), z)) - rotation @ (root*scale)
    for j, mesh in enumerate(meshes):
        obj = site.link(code, f"原树{index:02}_{j}", mesh)
        obj.location = location
        obj.rotation_euler = rotation.to_euler()
        obj.scale = scale
        obj["r74_donor"] = mesh.name
        if gold:
            for slot in obj.material_slots:
                if slot.material and _is_leaf(slot.material):
                    source = slot.material
                    slot.link = "OBJECT"
                    slot.material = _autumn(source, copies)


def _cluster(p, rng, center, radius, gold):
    """短枝上分散布置折叠叶片，叶脊与叶尖分别控制俯仰和下垂。"""
    palette = ("leaf_sun", "leaf_gold", "leaf_gold") if gold else ("leaf", "leaf_dark", "leaf_sun")
    for i in range(8):
        a = rng.uniform(0, tau)
        tip = center + radius*Vector((cos(a), sin(a), rng.uniform(-.64, .91)))
        p.tube("twig", center, tip, .007, .002, 5)
        for j in range(9):
            t = a + j*2.4
            side = Vector((-sin(t), cos(t), rng.uniform(-.35, .35)))
            base = center.lerp(tip, .14+.105*j)
            end = base + radius*Vector((.7*cos(t), .7*sin(t), rng.uniform(-.42, .39)))
            mid = base.lerp(end, .54)+Z*(radius*.12)
            span = radius*side*rng.uniform(.19, .34)
            key = rng.choice(palette)
            p.quad(key, [base, mid-span, end, mid+span])


def _procedural(site, code, index, s, n, z, height, width, gold):
    p = site.part(code, f"枝干与叶簇{index:02}", s, n, z)
    rng = Random(11500+index)
    radius = .24 if code == "G01" else height*(.031 if code == "G03" else .021)
    lean = -X*2.72 if code == "G01" else Vector((rng.uniform(-.7, .7), rng.uniform(-.5, .5), 0))
    fork = Z*height*.317 + lean*.13
    p.tube("bark", (0, 0, -.24), (0, 0, .48), radius*1.56, radius*1.05, 18)
    p.tube("bark", (0, 0, .42), fork, radius*1.06, radius*.79, 18)
    for j in range(8):
        angle = j*2.4+rng.uniform(-.15, .15)
        d = X*cos(angle)+Y*sin(angle)
        p.tube("bark", Z*.835, d*radius*3.6-Z*.092, radius*.58, radius*.146, 9)
        # 各主枝从树冠下层向中央树梢收拢。
        h = .585+.048*j
        shoulder = fork + d*width*rng.uniform(.07, .16) + Z*height*.143 + lean*.32
        end = d*width*(.37-.031*j) + Z*height*h + lean
        p.tube("bark", fork-Z*.068, shoulder, radius*.559, radius*.341, 11)
        p.tube("bark", shoulder, end, radius*.356, radius*.142, 9)
        for k in range(4):
            a = angle + k*2.4
            base = shoulder.lerp(end, .32+k*.208)
            tip = base + Vector((cos(a)*width*.114, sin(a)*width*.114, height*.061))
            p.tube("twig", base, tip, radius*.161, .014, 8)
            for offset in (-1.2, .41, 1.92):
                q = tip + width*.068*Vector((cos(a+offset), sin(a+offset), rng.uniform(-.5, .9)))
                p.tube("twig", tip, q, .018, .007, 6)
                _cluster(p, rng, q, width*.071, gold)
            if code == "G03" and j % 2 == 0:
                for dx in (0, .067, .1):
                    root = base+X*dx
                    p.pipe("bark", [root, root-Z*1.39+Y*.048,
                                    root-Z*rng.uniform(1.71, 3.2)], .008, 6)
    return p.finish()


def _tree_pits(site):
    for j in range(3):
        s, n = site.place("G03", j)
        p = site.part("G03", f"路缘树池{j+1}", s, n, paving(s, n))
        p.post("soil", 0, 0, -.287, .027, .558, sides=32)
        for a in steps(0, tau, 24)[:-1]:
            c = Vector((cos(a), sin(a), 0))*.599
            p.box("granite", c-Z*.043, (.10, .152, .208), .009, Matrix.Rotation(a, 3, "Z"))
        p.finish()


def _turf(s, n):
    return (measured(s, n, (TERRAIN,)) or C.ground_z(s, n))+.013


def _ground_cover(site):
    p = site.part("G04", "锥坡外草坪", -11, 18)
    surface(p, "grass_mesh", (-14, -4), (17.97, 21.8), _turf, spacing=.32,
            floor=lambda s, n: _turf(s, n)-.25, wall="soil")
    rng = Random(115)
    for i in range(1720):
        s, n = rng.uniform(-14, -4), rng.uniform(18, 21.8)
        a = p.at(s, n, _turf(s, n)-.008)
        d = Vector((cos(i), sin(i), 0))
        tip = a + Z*rng.uniform(.095, .274)+d*.042
        side = d.cross(Z)*.026
        p.quad("leaf_sun" if i % 7 == 0 else "leaf", [a-side, a+side, tip+.16*side, tip-.16*side])
    p.finish()
    p = site.part("G01", "架空线与树根护台", *site.place("G01"))
    p.post("pier_concrete", 0, 0, -.27, .071, .599, sides=24)
    for j in range(3):
        p.pipe("black", [p.at(4.2+7.6*t, -4.3+7.5*t,
                              p.origin.z+4.08+.037*j+.38*t-.71*sin(pi*t)) for t in steps(0, 1, 28)],
               .009, 6)
    p.finish()


def _planting(site):
    # 区间内的株间距和冠径均为实拍估算。桩位、两端折线与间距单位为米。
    yield "G01", *site.place("G01"), 10.8, 8.4, "island", False
    for i, (s, n, h) in enumerate(((20.2, -8.65, 10.), (24.8, -9.6, 11.7), (27.5, -6.68, 9.25),
                                  (31.5, -7.19, 10.6), (33.52, -10.6, 11.4), (35.3, -8.83, 9.7),
                                  (37.83, -10.7, 11.92), (40.12, -8.89, 9.6))):
        yield "G02", s, n, h, h*.91, "small" if i % 2 else "island", False
    for i, h in enumerate((10.74, 11.85, 9.83)):
        yield "G03", *site.place("G03", i), h, h*.948, "fig", False
    for i, (s,n) in enumerate(((-25., 7.), (-22., 11.), (-18., 13.), (-21., 16.),
                               (-16., 18.), (-12., 20.2), (-7., 19.6), (-4.2, 21.4))):
        yield "G04", s, n, 13.8+1.75*cos(i), 10.2, "island" if i%3 else "small", i in (1, 5)
    for i in range(10):
        # 亭后留出挑檐与树干间距，南支路延长段保留车道净空。
        s, n = C.xy_to_sn(588.75+2.82*i, 202.4+1.31*sin(i))
        yield "G05", s, n, 7.3+2.36*cos(i), 7.2, "small" if i%2 else "island", i==4
        if i % 2:
            yield "G05", s+1.3, n-.8, 4.25, 4.8, "island", False
    yield "G02", 32.7, -7.97, 11.37, 8.1, "island", True
    yield "G02", 36.1, -9.37, 12.4, 9.1, "island", True
    for i, n in enumerate((-12., -16.1, -20.5, -24.)):
        yield "G05", 40.35, n, 8.48+.57*cos(i), 5.52, "small", False


def build_foliage(parent, tex_dir, layout, *, r74_blend=None, procedural=False):
    site = Site(parent, tex_dir, layout)
    before = set(bpy.data.materials)
    prototypes = None if procedural or r74_blend is False else _donors(layout, r74_blend)
    _ensure_subcollection(parent, C.FOLIAGE_COLLECTION_NAME)
    _tree_pits(site)
    _ground_cover(site)
    copies = {}
    trees = list(_planting(site))
    generated = {}
    for index, (code, s, n, height, width, kind, gold) in enumerate(trees):
        z = paving(s, n)+.018 if code == "G03" else _turf(s, n)-.052
        if prototypes:
            _instance(site, prototypes[kind], code, index, s, n, z, height, width, gold, copies)
        else:
            variant = "lean" if code == "G01" else "fig" if kind == "fig" else "gold" if gold else "green"
            if variant not in generated:
                tree = _procedural(site, code, index, s, n, z, height, width, gold)
                generated[variant] = tree.data, height, width
            else:
                mesh, h, w = generated[variant]
                tree = site.link(code, f"枝干与叶簇{index:02}", mesh)
                tree.location = (*C.sn_to_xy(s, n), z)
                tree.scale = (width/w, width/w, height/h)
                tree.rotation_euler.z = index*2.39996
            tree["tree_prototype"] = variant
    meshes = {obj.data for obj in site.objects if obj.type == "MESH"}
    # 对象槽覆写不回填原网格。将覆写材质作为独立只读视图交审计。
    from types import SimpleNamespace
    audit = _audit_and_sanitize_foliage_materials(
        [*meshes, SimpleNamespace(materials=copies.values())], set(bpy.data.materials) - before)
    if audit["missing_images"]:
        raise ValueError(f"植被缺失图像 {audit['missing_images']}")
    return {**site.stats(), "mode": "r74" if prototypes else "procedural",
            "tree_count": len(trees), "material_audit": audit}
