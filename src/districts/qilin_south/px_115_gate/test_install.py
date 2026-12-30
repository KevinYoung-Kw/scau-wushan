# SPDX-License-Identifier: GPL-3.0-only
"""blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P test_install.py"""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import bpy

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from px_115_gate import build as gate, config as C, foliage


def collection(name, parent):
    col = bpy.data.collections.new(name)
    parent.children.link(col)
    return col


def part(name, parent):
    obj = bpy.data.objects.new(name, None)
    parent.objects.link(obj)
    return obj


def cutout(name, image):
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = image
    shader = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    for item in ("Base Color", "Alpha"):
        nt.links.new(tex.outputs["Color"], shader.inputs[item])
    return mat, tex, shader


class GateIsolation(unittest.TestCase):
    def setUp(self):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        self.scene = bpy.context.scene.collection

    def test_names_are_not_ownership(self):
        outside = collection(C.COLLECTION_NAME, self.scene)
        grove = collection(C.FOLIAGE_COLLECTION_NAME, outside)
        tree = part("existing", grove)
        cameras = collection(C.CAMERA_COLLECTION_NAME, self.scene)
        cameras["owner_tag"] = C.OWNER_TAG
        for _ in range(2):
            root = collection(C.COLLECTION_NAME, self.scene)
            root["owner_tag"] = C.OWNER_TAG
            ours = foliage._ensure_subcollection(root, C.FOLIAGE_COLLECTION_NAME)
            self.assertNotEqual(ours, grove)
            part("generated", ours)
            gate._mark_members(root)
            self.assertEqual([c for c in bpy.data.collections if C.is_gate_root(c)], [root])
            gate._remove_existing_owned_collections()
            self.assertNotIn("generated", bpy.data.objects)
            self.assertEqual(set(bpy.data.collections), {outside, grove, cameras})
            self.assertEqual(grove.objects.get("existing"), tree)

    def test_shared_links_and_later_edits(self):
        root = collection(C.COLLECTION_NAME, self.scene)
        root["owner_tag"] = C.OWNER_TAG
        group = collection("generated", root)
        shared = part("borrowed", group)
        part("old", group)
        belt = collection("also in scene", root)
        tree = part("linked tree", belt)
        gate._mark_members(root)
        self.scene.objects.link(shared)
        self.scene.children.link(belt)
        extra = part("added later", group)
        gate._remove_existing_owned_collections()
        self.assertNotIn("old", bpy.data.objects)
        self.assertEqual(tuple(shared.users_collection), (self.scene,))
        self.assertEqual(belt.objects.get("linked tree"), tree)
        self.assertEqual(group.objects.get("added later"), extra)
        self.assertFalse(any(C.is_gate_root(c) for c in bpy.data.collections))

    def test_alpha_only_on_new_materials(self):
        image = bpy.data.images.new("shared", width=4, height=4, alpha=True)
        image.colorspace_settings.name = "Non-Color"
        _, other_tex, other = cutout("outside", image)
        prior = set(bpy.data.materials)
        _, tex, shader = cutout("fresh", image)
        self.assertEqual(gate._sanitize_rgba_alpha_materials(set(bpy.data.materials) - prior), ["fresh"])
        self.assertEqual(other.inputs["Alpha"].links[0].from_socket.name, "Color")
        self.assertEqual(other_tex.image.colorspace_settings.name, "Non-Color")
        self.assertEqual(shader.inputs["Alpha"].links[0].from_socket.name, "Alpha")
        self.assertEqual(tex.image.colorspace_settings.name, "sRGB")

    def test_existing_image_and_leaf_shader_are_read_only(self):
        with tempfile.TemporaryDirectory() as work:
            path = Path(work) / "rgba.png"
            image = bpy.data.images.new("pixels", width=4, height=4, alpha=True)
            image.save_render(str(path))
            prior = C.load_texture(path, "Non-Color")
            leaf, _, shader = cutout("leaf", prior)
            shader.inputs["Subsurface Weight"].default_value = 0.25
            color = C.load_texture(path, "sRGB")
            self.assertNotEqual(prior, color)
            gate._pack_external_images({leaf}, {prior, color})
            self.assertIsNone(prior.packed_file)
            self.assertIsNone(color.packed_file)
            self.assertTrue(shader.inputs["Alpha"].links[0].from_node.image.packed_file)
            self.assertEqual(prior.colorspace_settings.name, "Non-Color")
            fresh = leaf.copy()
            mesh = bpy.data.meshes.new("leaf reference")
            mesh.materials.append(leaf)
            mesh.materials.append(fresh)
            audit = foliage._audit_and_sanitize_foliage_materials([mesh], {fresh})
            self.assertEqual(len(audit["sss_adjusted"]), 1)
            self.assertEqual(shader.inputs["Subsurface Weight"].default_value, 0.25)

    def test_autumn_group_diffuse_is_connected(self):
        material = bpy.data.materials.new("island_tree_02_leaves")
        nt = material.node_tree
        group = nt.nodes.new("ShaderNodeGroup")
        group.node_tree = bpy.data.node_groups.new("leaves", "ShaderNodeTree")
        api = group.node_tree.interface
        api.new_socket(name="Diffuse", in_out="INPUT", socket_type="NodeSocketColor")
        api.new_socket(name="Shader", in_out="OUTPUT", socket_type="NodeSocketShader")
        output = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
        tex = nt.nodes.new("ShaderNodeTexImage")
        nt.links.new(tex.outputs["Color"], group.inputs["Diffuse"])
        nt.links.new(group.outputs["Shader"], output.inputs["Surface"])
        copies = {}
        gold = foliage._autumn(material, copies)
        self.assertEqual(foliage._autumn(material, copies), gold)
        self.assertEqual(group.inputs["Diffuse"].links[0].from_node, tex)
        node = gold.node_tree.nodes[group.name].inputs["Diffuse"].links[0].from_node
        self.assertEqual((node.bl_idname, node.data_type), ("ShaderNodeMix", "RGBA"))
        self.assertEqual(node.inputs[6].links[0].from_node.name, tex.name)
        self.assertTrue(node.outputs[2].is_linked)
        self.assertGreater(node.inputs[0].default_value, .3)

    def test_legacy_channel_roundtrip(self):
        # 三个护栏截面、立柱、保留的车道和远栏，按实物相同的材质槽分隔。
        mesh = bpy.data.meshes.new("channel sample")
        points = [(x, y, z) for x in range(7) for y, z in ((0, 0), (1, 0), (1, 1), (0, 1))]
        mesh.from_pydata(points, [], [list(range(i, i+4)) for i in range(0, 28, 4)])
        for key in ("asphalt", "concrete", "frame"):
            mesh.materials.append(bpy.data.materials.new(key))
        for face, slot in zip(mesh.polygons, (0, 1, 2, 2, 2, 2, 2)):
            face.material_index = slot
        obj = bpy.data.objects.new(gate.CHANNEL, mesh)
        self.scene.objects.link(obj)
        bpy.context.view_layer.update()
        digest = gate.mesh_sha256(obj)
        spec = dict(vertices=28, faces=7, mesh_name=mesh.name, beam_offsets=[4, 8],
                    spans=[dict(base=[4, 8], posts=[16, 24])])
        layout = dict(legacy_channel_rails=spec, r74_mesh_sha256={gate.CHANNEL: digest})
        with patch.object(C, "load_layout", return_value=layout):
            for enable in (True, False, True, True, False):
                result = gate.apply_legacy_channel_mask(enable)
                self.assertEqual(result["hidden_vertex_count"], 20 if enable else 0)
                self.assertEqual((len(obj.vertex_groups), len(obj.modifiers)), (int(enable),)*2)
                if enable:
                    mod = obj.modifiers[gate.CHANNEL_MASK_MOD_NAME]
                    self.assertTrue(mod.invert_vertex_group and mod.show_viewport and mod.show_render)
                    self.assertEqual(mod.vertex_group, gate.CHANNEL_VG_NAME)
                evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
                self.assertCountEqual([v.co[:] for v in evaluated.data.vertices],
                                      points[:4]+points[24:] if enable else points)
                self.assertEqual(gate.mesh_sha256(obj), digest)
            mesh.polygons[1].material_index = 0
            with self.assertRaises(ValueError):
                gate.apply_legacy_channel_mask()
            mesh.polygons[1].material_index = 1
            obj.location.y += .01
            bpy.context.view_layer.update()
            with self.assertRaises(ValueError):
                gate.apply_legacy_channel_mask()
            self.assertFalse(obj.modifiers or obj.vertex_groups)

    def test_lamp_mask_roundtrip(self):
        # 将保护灯夹在两根目标灯之间，打散顶点号。每根灯均有独立的杆、臂、灯头。
        layout = C.load_layout()
        first, second = layout["conflict_lamps"]
        far = layout["protected_lamps"][2]
        points, faces = [], []
        for lamp in (second, far, first):
            for spec in lamp["components"].values():
                low, high = spec["bbox"]
                start = len(points)
                points.extend([(x, y, z) for z in (low[2], high[2])
                               for x, y in ((low[0], low[1]), (high[0], low[1]),
                                            (high[0], high[1]), (low[0], high[1]))])
                for face in ((3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4),
                             (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
                    faces.append([start+i for i in face])
        mesh = bpy.data.meshes.new(C.LAMP_OBJ_NAME)
        mesh.from_pydata(points, [], faces)
        obj = bpy.data.objects.new(C.LAMP_OBJ_NAME, mesh)
        self.scene.objects.link(obj)
        bpy.context.view_layer.update()
        original = [v.co[:] for v in mesh.vertices]
        for enable in (True, False, True, True, False):
            result = gate.apply_conflict_lamp_mask(enable)
            self.assertEqual(result["hidden_vertex_count"], 48 if enable else 0)
            self.assertEqual(result["hidden_pole_count"], 2 if enable else 0)
            self.assertEqual((len(obj.vertex_groups), len(obj.modifiers)), (int(enable),)*2)
            if enable:
                self.assertTrue(obj.modifiers[gate.LAMP_MASK_MOD_NAME].invert_vertex_group)
                self.assertEqual({v.index for v in mesh.vertices if v.groups},
                                 set(range(72))-set(range(24, 48)))
            evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
            self.assertCountEqual([v.co[:] for v in evaluated.data.vertices],
                                  original[24:48] if enable else original)
            self.assertEqual([v.co[:] for v in mesh.vertices], original)
        obj.location.x += .01
        bpy.context.view_layer.update()
        with self.assertRaises(ValueError):
            gate.apply_conflict_lamp_mask()
        self.assertEqual((len(obj.vertex_groups), len(obj.modifiers)), (0, 0))


if __name__ == "__main__":
    if not bpy.app.background or bpy.data.filepath:
        raise RuntimeError("Use background Blender with a fresh factory scene")
    unittest.main(argv=[__file__], verbosity=2)
