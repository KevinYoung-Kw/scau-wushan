# SPDX-License-Identifier: GPL-3.0-only
"""飘香路 01 段，标准库自检。直接运行 python -E -S -B test_config.py。"""
from __future__ import annotations

import ast
import json
import math
from pathlib import Path
import re
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch

PKG = Path(__file__).resolve().parent
if str(PKG) not in sys.path:
    sys.path.insert(0, str(PKG))

import config as C  # noqa: E402
import textures  # noqa: E402

SPDX = "# SPDX-License-Identifier: GPL-3.0-only"
OFFSETS = [-24, -18, -12, -8, -5, -3.5, -2, 0, 2, 3.5, 5, 8, 12, 16, 20]
POINTS = [
    (0, 556.216, 240.959, -8.39135),
    (29.289099, 585.482, 239.796, -8.15392),
    (33.624714, 589.814, 239.619, -8.10285),
    (45.317566, 599.122, 232.542, -7.98370),
    (51.265655, 604.283, 229.585, -7.98296),
]


class GateConfigTests(unittest.TestCase):
    def test_text_only(self):
        private = re.compile(r"(?<!\w)[a-z]:[\\/]|[/\\](?:Users|home)[/\\]|"
                             + "re" + r"view[\\/]|" + "One" + "Drive", re.IGNORECASE)
        for path in PKG.rglob("*"):
            if path.is_dir() or "__pycache__" in path.parts:
                continue
            with self.subTest(file=path.name):
                self.assertIn(path.suffix.lower(), {".py", ".json", ".md", ".txt"})
                data = path.read_bytes()
                self.assertFalse(data.startswith(b"\xef\xbb\xbf"))
                self.assertNotIn(b"\0", data)
                self.assertNotIn(b"\r", data)
                self.assertTrue(data.endswith(b"\n"))
                source = data.decode("utf-8")
                self.assertIsNone(private.search(source))
                if path.suffix == ".py":
                    self.assertEqual(source.splitlines()[0], SPDX)
                    ast.parse(source, filename=path.name)
                if path.suffix == ".json":
                    json.loads(source)
        self.assertIn("SIL OPEN FONT LICENSE", (PKG/"OFL-Noto.txt").read_text(encoding="utf-8"))

    def test_manifest(self):
        data = C.load_layout()
        expected = [f"P01_{area}{i:02}" for area, count in zip("ABCDEFG", (11, 12, 7, 7, 10, 3, 5))
                    for i in range(1, count+1)]
        objects = data["objects_manifest"]
        self.assertEqual([o["id"] for o in objects], expected)
        self.assertTrue(all(o["frames"] and o["placements"] for o in objects))
        signs = data["signs_manifest"]
        self.assertEqual([s["id"] for s in signs], [f"S{i:02}" for i in range(1, 36)])
        for sign in signs:
            self.assertTrue(sign["hosts"] and set(sign["hosts"]).issubset(expected))
            self.assertTrue(sign["transcription"] and sign["frames"])
        self.assertEqual(len(signs[24]["transcription"].split(" / ")), 11)
        self.assertEqual(len(data["cameras_8"]), 8)
        self.assertEqual(set(C.CAMERAS), {f"CAM{i:02}" for i in range(1, 9)})
        for eye, target, lens in C.CAMERAS.values():
            self.assertEqual((len(eye), len(target)), (3, 3))
            self.assertIn(lens, (19, 27))

    def test_video(self):
        video = C.load_layout()["video_a_trajectory"]
        keys = video["keyframes"]
        self.assertEqual([keys[0]["t_sec"], keys[-1]["t_sec"]], [0, 34])
        self.assertEqual([k["recommended_frame"] for k in keys if k["t_sec"] in (14, 34)], [0, 600])
        arm = video["P01_B06"]["keyframes"]
        self.assertEqual([k["recommended_frame"] for k in arm], [225, 240, 248, 255, 263, 270, 278, 285, 293])
        self.assertEqual([k["angle_deg"] for k in arm], [0, 0, 2, 12, 36, 60, 78, 85, 85])
        for k in keys + arm:
            self.assertEqual(k["frame"], math.floor(k["t_sec"]*30+.5))

    def test_gate_and_camera_offsets(self):
        layout = C.load_layout()
        pos = {obj["id"][4:]: obj["placements"] for obj in layout["objects_manifest"]}
        self.assertTrue(all(-3.5 < v["n"]-.14 for v in pos["B05"]))
        self.assertTrue(all(q["n"] <= 2.95 for q in pos["B11"]))
        balls = pos["C03"]
        for left, right in zip(balls[:3], balls[1:4]):
            self.assertTrue(1.39 <= right["n"]-left["n"] <= 1.6)
        for frame in layout["video_a_trajectory"]["keyframes"]:
            if 28 <= frame["t_sec"] <= 31:
                self.assertAlmostEqual(C.xy_to_sn(*frame["location"][:2])[1], -1.05, places=4)

    def test_polyline_and_profile(self):
        self.assertEqual(C.POLYLINE, tuple(p[:3] for p in POINTS))
        length = sum(math.dist(a[1:3], b[1:3]) for a, b in zip(POINTS, POINTS[1:]))
        self.assertAlmostEqual(length, 51.265655, delta=1e-6)
        for s, x, y, z in POINTS:
            self.assertLess(math.dist(C.sn_to_xy(s, 0), (x, y)), 1e-8)
            self.assertAlmostEqual(C.road_z(s), z, delta=1e-5)
        rows = C.load_layout()["profile_samples"]
        stations = [row["s"] for row in rows]
        self.assertEqual(stations, sorted(set(stations)))
        self.assertTrue(set(range(-16, 57, 2)).issubset(stations))
        self.assertTrue({29.289, 33.625, 45.318, 51.266}.issubset(stations))
        for row in rows:
            s = row["s"]
            self.assertAlmostEqual(C.road_z(s), row["center_z"])
            self.assertEqual(list(map(float, row["lateral"])), OFFSETS)
            for n in OFFSETS:
                hit = row["lateral"][str(n)]
                z = hit["road_z"] if hit["road_z"] is not None else hit["dsm_z"]
                self.assertAlmostEqual(C.ground_z(s, n), z)
                self.assertLess(math.dist(C.sn_to_xy(s, n), (hit["x"], hit["y"])), 1e-6)
        middle = sum(C.ground_z(s, n) for s in (16, 18) for n in (2, 3.5)) / 4
        self.assertAlmostEqual(C.ground_z(17, 2.75), middle)

    def test_frame_and_inverse(self):
        stations = [p[0] for p in POINTS] + [i*.5 for i in range(-32, 113)]
        for s in stations:
            x, y, tx, ty, nx, ny, z = C.road_frame(s)
            self.assertAlmostEqual(math.hypot(tx, ty), 1)
            self.assertAlmostEqual(math.hypot(nx, ny), 1)
            self.assertAlmostEqual(tx*nx + ty*ny, 0)
            self.assertAlmostEqual(tx*ny - ty*nx, 1)
            self.assertAlmostEqual(z, C.road_z(s))
            for n in OFFSETS:
                point = C.sn_to_xy(s, n)
                self.assertLess(math.dist(point, (x+n*nx, y+n*ny)), 1e-8)
                self.assertLess(math.dist(C.xy_to_sn(*point), (s, n)), 1e-7, (s, n))

    def test_ramps(self):
        for s, lift in ((-16, 0), (-2.5, 0), (.5, .275), (3.5, .55), (18, .55),
                        (25.5, .55), (29.25, .275), (33, 0), (51.265655, 0)):
            self.assertAlmostEqual(C.deck_z(s) - C.road_z(s), lift)

    def test_lamp_scope_and_anchors(self):
        data = C.load_layout()
        lamps = data["conflict_lamps"]
        self.assertEqual([q["island_id"] for q in lamps], [35023, 35047])
        self.assertEqual([q["island_id"] for q in data["protected_lamps"]], [29167, 29191, 35119])
        vertices = set()
        for lamp, base in zip(lamps, [(558.0555, 236.5022, -8.5520), (592.9662, 242.6492, -8.2967)]):
            self.assertLess(math.dist(lamp["base_xyz"], base), .0001)
            group = lamp["group_vertices"]
            for part in lamp["components"].values():
                self.assertEqual(part["vertex_count"], 8)
                self.assertTrue(set(range(part["first_vertex"], part["island_id"]+1)).issubset(group))
            self.assertEqual(len(group), 24)
            vertices.update(group)
        self.assertEqual(len(vertices), 48)
        for lamp in data["protected_lamps"]:
            self.assertTrue(vertices.isdisjoint(lamp["group_vertices"]))
        for bridge in ("华南快速 · 7", "华南快速 · 9"):
            self.assertAlmostEqual(data["r74_context_anchors"][bridge]["beam_bottom_z"], -.52, delta=.01)
        self.assertTrue(all(d["materials"] and d["object_name"] for d in data["r74_foliage_donors"]))

    def test_package_output_guard(self):
        for path in (PKG, PKG/"nested", PKG/"tmp"/".."/"cache"):
            with self.assertRaises(ValueError):
                textures.ensure_textures(path)

    def test_owner_and_shared_images(self):
        class Collection(dict):
            name = C.COLLECTION_NAME
            library = None

        col = Collection()
        self.assertFalse(C.is_gate_root(col))
        col["owner_tag"] = C.OWNER_TAG
        self.assertTrue(C.is_gate_root(col))
        col["ng_child"] = True
        self.assertFalse(C.is_gate_root(col))
        col.clear()
        col["owner_tag"] = C.OWNER_TAG
        col.library = object()
        self.assertFalse(C.is_gate_root(col))

        class Images(list):
            def load(self, name, *, check_existing):
                if check_existing:
                    return self[0]
                self.append(SimpleNamespace(source="FILE", filepath=name, library=None, users=0,
                                            colorspace_settings=SimpleNamespace(name="sRGB")))
                return self[-1]

        images = Images()
        fake = SimpleNamespace(data=SimpleNamespace(images=images),
                               path=SimpleNamespace(abspath=lambda path, library: path))
        with patch.dict(sys.modules, bpy=fake):
            path = PKG / "shared.png"
            old = images.load(str(path), check_existing=False)
            self.assertIs(C.load_texture(path, "sRGB"), old)
            new = C.load_texture(path, "Non-Color")
            self.assertIsNot(old, new)
            self.assertEqual(old.colorspace_settings.name, "sRGB")
            self.assertIs(new, C.load_texture(path, "Non-Color"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
