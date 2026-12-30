# SPDX-License-Identifier: MIT
"""五山实拍工具的完整标准库 unittest 回归。"""

from __future__ import annotations

import copy
import functools
import hashlib
import http.client
import http.server
import io
import json
import math
import secrets
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))

import build
import common
import engine_overlay
import extract_l1
import extract_l2
import render_daemon
import snap_route
import sync_catalog
import validate


FFMPEG = shutil.which("ffmpeg")
FFPROBE = shutil.which("ffprobe")
SPDX_LINE = b"# SPDX-License-Identifier: MIT\n"
SOURCE_FILES = (
    "common.py", "engine_overlay.py", "extract_l1.py", "extract_l2.py", "snap_route.py",
    "validate.py", "build.py", "render_daemon.py",
    "blender_streetview_worker.py", "sync_catalog.py", "test_fieldwork.py",
)
TEXT_HYGIENE_FILES = (
    "docs/progress/fieldwork/schema/route.v1.schema.json",
    "tools/fieldwork/README.md",
    "docs/progress/fieldwork/README.md",
    ".agents/skills/wushan-fieldwork/SKILL.md",
)


def make_route(catalog: dict, video_id: str = "vid-202612-ts-eastfield-01") -> dict:
    road = next(iter(catalog["roads_by_id"].values()))
    building_id = next(iter(catalog["buildings_index"]))
    building = catalog["buildings_index"][building_id]
    x, y = road["xy"][0]
    return {
        "schema_version": 1,
        "video_id": video_id,
        "title": "泰山 · 东区运动场北侧环拍",
        "captured_month": "2026-12",
        "duration_sec": 100.0,
        "districts": [road["district_id"]],
        "capture_mode": "walk",
        "overall_quality": "day_clear",
        "review_status": "unverified",
        "gps_anchor_note": "起点单点定位仅作候选片区提示，路线按沿途地标校准。",
        "segments": [{
            "seg_idx": 0,
            "t_start": 0.0,
            "t_end": 90.0,
            "road": {
                "osm_id": road["osm_id"],
                "part": road["part"],
                "segment_key": road["segment_key"],
                "road_name": road["name"],
                "direction": "forward",
            },
            "quality": "day_clear",
            "night_degraded": False,
            "visible_buildings": [{
                "building_id": building_id,
                "name": building["name"],
                "side": "left",
                "certainty": "observed",
            }],
            "permanent_summary": "测试段：双车道校道与人行道，路面平整。",
            "observations": [{
                "category": "road_surface",
                "detail": "路面平整，两侧有连续人行道与路缘石。",
                "certainty": "observed",
                "basis": "video_frame",
                "permanence": "permanent",
                "t_sec": 10.0,
            }],
            "anchors": [{
                "t_sec": 0.0,
                "xy": [round(x, 1), round(y, 1)],
                "label": "道路起点",
                "certainty": "observed",
            }],
            "review_status": "unverified",
        }],
        "sources_and_license": {
            "road_basis": (
                "src/campus/terrain74/inputs/geo/base.json + "
                "docs/progress/districts/roads.csv"
            ),
            "license": "CC-BY-4.0",
        },
    }


def make_v2(catalog, video_id="vid-202612-test-01"):
    route = make_route(catalog, video_id)
    segment = route["segments"][0]
    del segment["road"], segment["anchors"]
    segment["label"] = "路口至广场"
    route.update(schema_version=2, track_source="human_edit", edit_version=1, track=[
        {"t_sec": 0, "xy": [0, 0]}, {"t_sec": 20, "xy": [60, 0]},
    ])
    return route


def observation(route: dict) -> dict:
    return route["segments"][0]["observations"][0]


class CatalogTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.catalog = common.load_campus_catalog()

    def test_real_catalog_counts(self):
        catalog = self.catalog
        counts = catalog["counts"]
        self.assertEqual(counts["roads_logical"], 606)
        self.assertEqual(counts["roads_segments"], 628)
        self.assertEqual(counts["roads_extensions"], 22)
        self.assertEqual(counts["buildings_registered"], 372)
        self.assertEqual(counts["buildings_mapped"], 244)
        self.assertEqual(counts["buildings_polygons"], 235)
        self.assertEqual(counts["buildings_shared"], 6)
        self.assertEqual(counts["buildings_unmapped"], 128)
        self.assertEqual(counts["buildings_background"], 56)
        self.assertEqual(len(catalog["roads"]), 628)
        self.assertEqual(len(catalog["roads_by_id"]), 606)
        self.assertEqual(len(catalog["buildings_geo"]), 291)
        self.assertEqual(len(catalog["buildings_index"]), 372)
        self.assertEqual(len(catalog["districts"]), 10)
        self.assertEqual(len(catalog["unmapped_buildings"]), 128)
        self.assertEqual(
            sum(len(ids) for ids in catalog["unmapped_by_district"].values()), 128)

    def test_cross_boundary_shared_osm_ids(self):
        catalog = self.catalog
        counts = {}
        for road in catalog["roads"]:
            counts[road["osm_id"]] = counts.get(road["osm_id"], 0) + 1
        shared = [osm_id for osm_id, count in counts.items() if count > 1]
        self.assertEqual(len(shared), 21)
        self.assertEqual(sum(1 for road in catalog["roads"]
                             if not road["primary_in_csv"]), 22)
        for osm_id in shared:
            self.assertIn(osm_id, catalog["roads_by_id"])

    def test_bom_csv_files(self):
        progress = common.REPO_ROOT / "docs/progress/districts"
        for name in ("roads.csv", "exteriors.csv", "buildings.csv"):
            raw = (progress / name).read_bytes()
            self.assertTrue(raw.startswith(b"\xef\xbb\xbf"), name)
            rows = common.read_csv_utf8_sig(progress / name)
            self.assertEqual(len(rows), 606 if name == "roads.csv" else 372, name)

    def test_road_tier_classification_and_primary_counts(self):
        self.assertEqual(
            common.classify_road_tier("residential", "未命名", 4.0), "primary")
        self.assertEqual(
            common.classify_road_tier("service", "紫荆路", 4.0), "primary")
        self.assertEqual(
            common.classify_road_tier("footway", "红满堂步道", 3.0), "foot")
        self.assertEqual(
            common.classify_road_tier("footway", "未命名", 6.0), "primary")
        self.assertEqual(
            common.classify_road_tier("living_street", "未命名", 4.5), "secondary")
        self.assertEqual(
            common.classify_road_tier("service", "未命名", 5.9), "secondary")
        self.assertEqual(
            common.classify_road_tier("steps", "未命名", 2.0), "foot")

        catalog = self.catalog
        counts = catalog["counts"]
        self.assertEqual(counts["primary_roads"], 208)
        self.assertEqual(counts["primary_road_m"], 27204.4)
        for road in catalog["roads"]:
            self.assertIsInstance(road["width_m"], float)
            self.assertEqual(road["width_m"], round(road["width_m"], 1))
            self.assertIn(road["road_tier"], {"primary", "secondary", "foot"})
        self.assertEqual(
            sum(d["primary_roads"] for d in catalog["districts"]),
            counts["primary_roads"],
        )
        self.assertEqual(
            round(sum(d["primary_road_m"] for d in catalog["districts"]), 1),
            counts["primary_road_m"],
        )

    def test_time_of_day_and_rating_inference_helpers(self):
        day_seg = {"quality": "day_clear"}
        shaky_seg = {"quality": "backlight_shaky"}
        night_seg = {"quality": "night", "rating": "poor"}
        self.assertEqual(common.infer_segment_time_of_day(day_seg), "day")
        self.assertEqual(common.infer_segment_time_of_day(shaky_seg), "day")
        self.assertEqual(common.infer_segment_time_of_day(night_seg), "night")
        self.assertEqual(common.infer_segment_rating(day_seg), "good")
        self.assertEqual(common.infer_segment_rating(shaky_seg), "fair")
        self.assertEqual(common.infer_segment_rating(night_seg), "poor")
        self.assertEqual(common.infer_anchor_rating({}, day_seg), "good")
        self.assertEqual(
            common.infer_anchor_rating({"rating": "excellent"}, day_seg),
            "excellent",
        )
        self.assertEqual(
            common.infer_route_time_of_day({"segments": [day_seg, shaky_seg]}),
            "day",
        )
        self.assertEqual(
            common.infer_route_time_of_day({"segments": [day_seg, night_seg]}),
            "mixed",
        )
        self.assertEqual(
            common.infer_route_time_of_day({"segments": [night_seg]}),
            "night",
        )


    def test_road_graph_and_candidates_with_geometry(self):
        graph = common.build_road_graph(self.catalog)
        self.assertTrue(graph["nodes"])
        self.assertTrue(graph["edges"])
        self.assertTrue(graph["intersections"])
        self.assertTrue(any(e["is_connector"] for e in graph["edges"]))
        for inter in graph["intersections"][:30]:
            self.assertTrue(inter["node_id"].startswith("N"))
            self.assertEqual(len(inter["xy"]), 2)
            self.assertFalse(common.looks_like_gps(inter["xy"]))

        cand = common.find_nearby_candidates(
            self.catalog, districts=["taishan"], include_geometry=True
        )
        self.assertTrue(cand["roads"])
        self.assertTrue(cand["buildings"])
        self.assertTrue(cand["intersections"])
        for road in cand["roads"][:20]:
            for key in ("start_xy", "end_xy", "mid_xy", "sample_xy", "length_m"):
                self.assertIn(key, road)
            for pt in (road["start_xy"], road["end_xy"], road["mid_xy"], *road["sample_xy"]):
                self.assertFalse(common.looks_like_gps(pt))
        mapped_with_center = [b for b in cand["buildings"] if "center_xy" in b]
        self.assertTrue(mapped_with_center)
        for b in mapped_with_center[:20]:
            self.assertFalse(common.looks_like_gps(b["center_xy"]))
        dumped = json.dumps(cand, ensure_ascii=False)
        self.assertIsNone(re.search(r"(?<!\d)(?:113|23)\.\d{3,}", dumped))
        self.assertNotIn('"lat"', dumped)
        self.assertNotIn('"lon"', dumped)

    def test_road_graph_t_junction_and_grade_portal(self):
        synthetic = {
            "roads": [
                {
                    "segment_key": "roads:10:0", "osm_id": 10, "part": 0,
                    "name": "主路", "highway": "residential", "layer": 0,
                    "xy": [[0.0, 0.0], [100.0, 0.0]],
                },
                {
                    "segment_key": "roads:11:0", "osm_id": 11, "part": 0,
                    "name": "支路", "highway": "service", "layer": 0,
                    "xy": [[50.0, 8.0], [50.0, 60.0]],
                },
                {
                    "segment_key": "roads:12:0", "osm_id": 12, "part": 0,
                    "name": "跨线桥", "highway": "residential", "layer": 1,
                    "xy": [[100.0, 0.1], [150.0, 0.1]],
                },
            ],
            "context_roads_nearby": [],
        }
        graph = common.build_road_graph(synthetic)
        self.assertTrue(any(e["is_connector"] for e in graph["edges"]))
        self.assertTrue(any(e["is_portal"] for e in graph["edges"]))
        self.assertGreaterEqual(len(graph["road_nodes"]["roads:10:0"]), 3)


class ValidateRouteTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.catalog = common.load_campus_catalog()
        cls.base = make_route(cls.catalog)

    def route(self) -> dict:
        return copy.deepcopy(self.base)

    def errors(self, route: dict) -> list[str]:
        errors, _ = validate.validate_route(route, self.catalog)
        return errors

    def test_valid_example_passes(self):
        errors, warnings = validate.validate_route(self.route(), self.catalog)
        self.assertEqual(errors, [])
        self.assertEqual(warnings, [])

    def test_local_path_is_blocked(self):
        route = self.route()
        route["gps_anchor_note"] = "素材见 D:\\example\\OneDrive\\campus\\clip"
        errors = self.errors(route)
        self.assertTrue(errors)
        self.assertTrue(any("隐私门禁" in message for message in errors))
        self.assertTrue(any("gps_anchor_note" in message for message in errors))

    def test_raw_gps_text_is_blocked(self):
        route = self.route()
        observation(route)["detail"] = "原始定位 113.3001, 23.1002，仅作参考。"
        errors = self.errors(route)
        self.assertTrue(any("原始经度" in message for message in errors))
        self.assertTrue(any("原始纬度" in message for message in errors))

    def test_raw_gps_xy_is_blocked(self):
        route = self.route()
        route["segments"][0]["anchors"][0]["xy"] = [113.3001, 23.1002]
        errors = self.errors(route)
        self.assertTrue(any("anchors[0].xy" in message for message in errors))
        self.assertTrue(any("原始经纬度" in message for message in errors))

    def test_reverse_gps_xy_is_blocked(self):
        self.assertFalse(common.is_campus_xy([23.16, 113.35]))
        self.assertFalse(common.is_campus_xy([113.35, 23.16]))
        self.assertTrue(common.is_campus_xy([-685.9, -473.0]))
        route = self.route()
        route["segments"][0]["anchors"][0]["xy"] = [23.16, 113.35]
        errors = self.errors(route)
        self.assertTrue(any("anchors[0].xy" in message for message in errors))
        self.assertTrue(any("原始经纬度" in message for message in errors))

    def test_chinese_adjacent_gps_and_device_are_blocked(self):
        samples = {
            "起点北纬23.1601偏差较大": "原始纬度",
            "起点东经113.3529偏差较大": "原始经度",
            "全程用HUAWEI拍摄": "手机设备指纹",
            "手机vivo录制": "手机设备指纹",
            "手持OPPO横屏": "手机设备指纹",
            "抹除IMEI信息": "设备序列号",
            "见本机 " + "\\".join(("review", "fieldwork_local", "sheet_01.jpg")): "本机私密素材目录",
            "见本机 " + "/".join(("review", "fieldwork_local", "sheet_01.jpg")): "本机私密素材目录",
        }
        for text, label in samples.items():
            with self.subTest(text=text):
                route = self.route()
                observation(route)["detail"] = text
                errors = self.errors(route)
                self.assertTrue(
                    any(label in message for message in errors),
                    f"{text!r} 未被 {label} 规则拦截：{errors}",
                )

    def test_gps_anchor_note_allows_normal_decimals(self):
        route = self.route()
        route["gps_anchor_note"] = "路线按地标人工校准，全长约123.456米，高差2113.456毫米。"
        observation(route)["detail"] = "两侧 opposite 树池宽约123.456厘米。"
        errors, warnings = validate.validate_route(route, self.catalog)
        self.assertEqual(errors, [])
        self.assertEqual(warnings, [])

        bad = self.route()
        bad["gps_anchor_note"] = "起点北纬23.1601已丢弃"
        bad_errors = self.errors(bad)
        self.assertTrue(any("gps_anchor_note" in m and "不得包含原始经纬度" in m
                            for m in bad_errors), bad_errors)
        self.assertTrue(any("原始纬度" in m for m in bad_errors), bad_errors)

    def test_route_schema_patterns_match_runtime_rules(self):
        schema_path = (common.REPO_ROOT
                       / "docs/progress/fieldwork/schema/route.v1.schema.json")
        schema = common.load_json_strict(schema_path)
        note_pat = re.compile(
            schema["properties"]["gps_anchor_note"]["not"]["pattern"])
        self.assertIsNotNone(note_pat.search("北纬23.1601"))
        self.assertIsNotNone(note_pat.search("113.3529"))
        self.assertIsNone(note_pat.search("全长约123.456米"))
        self.assertIsNone(note_pat.search("累计2113.456毫米"))
        xy_not = schema["$defs"]["anchor"]["properties"]["xy"]["not"]
        self.assertEqual(len(xy_not["anyOf"]), 2)

    def test_plate_phone_student_are_blocked(self):
        samples = {
            "粤A12345": "中国车牌",
            "粤A·12345": "中国车牌",
            "13800138000": "手机号",
            "202312345678": "12 位学号",
        }
        for text, label in samples.items():
            with self.subTest(text=text):
                route = self.route()
                observation(route)["detail"] = f"路边记录：{text}"
                errors = self.errors(route)
                self.assertTrue(
                    any(label in message for message in errors),
                    f"{text} 未被 {label} 规则拦截：{errors}")

    def test_fake_road_and_building_refs_are_blocked(self):
        route = self.route()
        segment = route["segments"][0]
        segment["road"]["osm_id"] = 999999999
        segment["road"]["segment_key"] = "roads:999999999:0"
        segment["visible_buildings"][0]["building_id"] = "ZZ-999"
        errors = self.errors(route)
        self.assertTrue(any(".road.osm_id" in message for message in errors))
        self.assertTrue(any(".road.segment_key" in message for message in errors))
        self.assertTrue(any(".building_id" in message for message in errors))

    def test_night_signage_observed_is_blocked(self):
        route = self.route()
        segment = route["segments"][0]
        segment["quality"] = "night"
        segment["night_degraded"] = False
        segment["observations"] = [{
            "category": "signage",
            "detail": "暗处店招文字",
            "certainty": "observed",
            "basis": "video_frame",
            "permanence": "temp",
            "t_sec": 10.0,
        }]
        errors = self.errors(route)
        self.assertTrue(any("night_degraded" in message for message in errors))
        self.assertTrue(any("night 段禁止 observed" in message for message in errors))

    def test_night_restricted_detail_requires_unreadable(self):
        for quality in ("night", "backlight_shaky"):
            for certainty, basis in (
                    ("observed", "video_frame"), ("estimated", "visual_estimate")):
                with self.subTest(quality=quality, certainty=certainty):
                    route = self.route()
                    segment = route["segments"][0]
                    segment["quality"] = quality
                    segment["night_degraded"] = True
                    item = {
                        "category": "signage",
                        "detail": "暗处店招文字",
                        "certainty": certainty,
                        "basis": basis,
                        "permanence": "temp",
                    }
                    if certainty == "observed":
                        item["t_sec"] = 10.0
                    segment["observations"] = [item]
                    errors = self.errors(route)
                    self.assertTrue(any(
                        f"{quality} 段禁止 {certainty}" in message
                        for message in errors), errors)
            with self.subTest(quality=quality, certainty="unreadable"):
                route = self.route()
                segment = route["segments"][0]
                segment["quality"] = quality
                segment["night_degraded"] = True
                segment["observations"] = [{
                    "category": "signage",
                    "detail": "夜间暗处，无法辨认。",
                    "certainty": "unreadable",
                    "basis": "occluded_or_dark",
                    "permanence": "temp",
                }]
                errors, _ = validate.validate_route(route, self.catalog)
                self.assertEqual(errors, [])

    def test_anchor_outside_segment_is_blocked(self):
        route = self.route()
        route["segments"][0]["anchors"][0]["t_sec"] = 95.0
        errors = self.errors(route)
        self.assertTrue(any(
            "anchors[0].t_sec" in message and "本段" in message
            for message in errors), errors)

    def test_anchor_order_is_blocked(self):
        route = self.route()
        segment = route["segments"][0]
        segment["anchors"].append({
            "t_sec": 20.0,
            "xy": list(segment["anchors"][0]["xy"]),
            "label": "道路中段",
            "certainty": "observed",
        })
        segment["anchors"].append({
            "t_sec": 15.0,
            "xy": list(segment["anchors"][0]["xy"]),
            "label": "道路回退点",
            "certainty": "observed",
        })
        errors = self.errors(route)
        self.assertTrue(any("不得小于上一锚点" in message for message in errors),
                        errors)

    def test_time_relationship_is_blocked(self):
        route = self.route()
        segment = route["segments"][0]
        segment["t_start"] = 90.0
        segment["t_end"] = 90.0
        errors = self.errors(route)
        self.assertTrue(any("必须小于 t_end" in message for message in errors))

    def test_time_beyond_duration_is_blocked(self):
        route = self.route()
        route["segments"][0]["t_end"] = 200.0
        errors = self.errors(route)
        self.assertTrue(any("超出视频时长" in message for message in errors))

    def test_validate_routes_dir_reports_file(self):
        route = self.route()
        route["gps_anchor_note"] = "\\".join(("C:", "Users", "alice", "Pictures", "x.jpg"))
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / f"{route['video_id']}.json"
            common.write_json_lf(path, route)
            errors, _ = validate.validate_routes_dir(Path(temp), self.catalog)
            self.assertTrue(errors)
            self.assertTrue(any(str(path) in message for message in errors))

    def test_v2_time_of_day_rating_scenery_and_categories_pass(self):
        route = self.route()
        route["time_of_day"] = "mixed"
        route["overall_quality"] = "mixed"
        seg0 = route["segments"][0]
        seg0["t_end"] = 45.0
        seg0["time_of_day"] = "day"
        seg0["rating"] = "excellent"
        seg0["observations"] = [
            {
                "category": "greenery",
                "detail": "道路两侧连续高大乔木行道树冠与灌木绿化带。",
                "certainty": "observed",
                "basis": "video_frame",
                "permanence": "permanent",
                "t_sec": 12.0,
            },
            {
                "category": "roadside_facility",
                "detail": "右侧连续青砖矮围墙与金属护栏、路缘花池。",
                "certainty": "observed",
                "basis": "video_frame",
                "permanence": "permanent",
                "t_sec": 20.0,
            },
        ]
        seg0["anchors"][0]["rating"] = "excellent"
        seg0["anchors"][0]["scenery_note"] = "视野通透，两侧行道树与路缘护栏清晰。"

        seg1 = copy.deepcopy(seg0)
        seg1["seg_idx"] = 1
        seg1["t_start"] = 45.0
        seg1["t_end"] = 90.0
        seg1["time_of_day"] = "night"
        seg1["quality"] = "night"
        seg1["night_degraded"] = True
        seg1["rating"] = "good"
        seg1["observations"] = [
            {
                "category": "greenery",
                "detail": "路灯下可见两侧乔木主干与树冠大体轮廓，不猜具体树种。",
                "certainty": "observed",
                "basis": "video_frame",
                "permanence": "permanent",
                "t_sec": 55.0,
            },
            {
                "category": "roadside_facility",
                "detail": "路口岗亭与人行护栏大体位置。",
                "certainty": "estimated",
                "basis": "visual_estimate",
                "permanence": "permanent",
            },
        ]
        seg1["anchors"][0]["t_sec"] = 45.0
        seg1["anchors"][0]["rating"] = "fair"
        seg1["anchors"][0]["scenery_note"] = "夜间仅路灯近处护栏与树干轮廓清楚。"
        route["segments"].append(seg1)
        errors, warnings = validate.validate_route(route, self.catalog)
        self.assertEqual(errors, [])
        self.assertEqual(warnings, [])

    def test_time_of_day_contradictions_are_blocked(self):
        bad_day = self.route()
        bad_day["segments"][0]["time_of_day"] = "night"
        errors = self.errors(bad_day)
        self.assertTrue(any("segments[0].time_of_day" in m for m in errors), errors)

        bad_shaky = self.route()
        bad_shaky["segments"][0]["quality"] = "backlight_shaky"
        bad_shaky["segments"][0]["night_degraded"] = True
        bad_shaky["segments"][0]["time_of_day"] = "night"
        errors = self.errors(bad_shaky)
        self.assertTrue(any("segments[0].time_of_day" in m for m in errors), errors)

        bad_night = self.route()
        bad_night["segments"][0]["quality"] = "night"
        bad_night["segments"][0]["night_degraded"] = True
        bad_night["segments"][0]["time_of_day"] = "day"
        errors = self.errors(bad_night)
        self.assertTrue(any("segments[0].time_of_day" in m for m in errors), errors)

        bad_root = self.route()
        bad_root["time_of_day"] = "night"
        errors = self.errors(bad_root)
        self.assertTrue(any(m.startswith("time_of_day:") for m in errors), errors)

        bad_mixed = self.route()
        bad_mixed["time_of_day"] = "mixed"
        errors = self.errors(bad_mixed)
        self.assertTrue(any(m.startswith("time_of_day:") for m in errors), errors)

    def test_night_excellent_emits_warning_without_blocking(self):
        route = self.route()
        route["time_of_day"] = "night"
        route["overall_quality"] = "night"
        seg = route["segments"][0]
        seg["time_of_day"] = "night"
        seg["quality"] = "night"
        seg["night_degraded"] = True
        seg["rating"] = "excellent"
        seg["observations"] = []
        errors, warnings = validate.validate_route(route, self.catalog)
        self.assertEqual(errors, [])
        self.assertEqual(len(warnings), 1)
        self.assertIn("segments[0].rating", warnings[0])
        self.assertIn("excellent", warnings[0])

    def test_anchor_scenery_note_privacy_and_length_blocked(self):
        route = self.route()
        route["segments"][0]["anchors"][0]["scenery_note"] = (
            "路边停粤A88888，原片见 D:\\Videos\\VID_20261201_120000.mp4"
        )
        errors = self.errors(route)
        self.assertTrue(any("中国车牌" in m for m in errors), errors)
        self.assertTrue(any("本机盘符路径" in m for m in errors), errors)
        self.assertTrue(any("原始视频文件名" in m for m in errors), errors)

        too_long = self.route()
        too_long["segments"][0]["anchors"][0]["scenery_note"] = "绿" * 121
        errors = self.errors(too_long)
        self.assertTrue(any(
            "anchors[0].scenery_note" in m and "120" in m for m in errors
        ), errors)

        blank = self.route()
        blank["segments"][0]["anchors"][0]["scenery_note"] = "   "
        errors = self.errors(blank)
        self.assertTrue(any(
            "anchors[0].scenery_note" in m and "非空文本" in m for m in errors
        ), errors)

    def _make_seg(self, seg_idx: int, road: dict | None, direction: str = "forward",
                  xy: list[float] | None = None, name_override: str | None = None) -> dict:
        t0 = seg_idx * 10.0
        t1 = t0 + 10.0
        if road is None:
            road_obj = None
            pt = xy or [0.0, 0.0]
        else:
            road_obj = {
                "osm_id": road["osm_id"],
                "part": road["part"],
                "segment_key": road["segment_key"],
                "road_name": name_override if name_override is not None else road["name"],
                "direction": direction,
            }
            pt = xy or [seg_idx * 5.0, 0.0]
        return {
            "seg_idx": seg_idx,
            "t_start": t0,
            "t_end": t1,
            "road": road_obj,
            "quality": "day_clear",
            "night_degraded": False,
            "visible_buildings": [],
            "permanent_summary": "对称性测试路段。",
            "observations": [],
            "anchors": [{
                "t_sec": t0,
                "xy": pt,
                "label": f"锚点{seg_idx}",
                "certainty": "observed",
            }],
            "review_status": "unverified",
        }

    def _pick_roads(self, count: int) -> list[dict]:
        return list(self.catalog["roads_by_id"].values())[:count]

    def _write_and_validate(self, routes: list[dict], strict: bool = False):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            for route in routes:
                common.write_json_lf(root / f"{route['video_id']}.json", route)
            errors, warnings = validate.validate_routes_dir(root, self.catalog)
            if strict:
                buf = io.StringIO()
                with redirect_stdout(buf):
                    code = validate.main(["--routes", str(root), "--strict-warnings"])
                return errors, warnings, code, buf.getvalue()
            return errors, warnings

    def test_paired_routes_symmetry_passes_with_dual_carriageway_tolerance(self):
        roads = self._pick_roads(7)
        common_roads = roads[:5]
        extra_a, extra_b = roads[5], roads[6]
        districts = sorted({r["district_id"] for r in roads})

        route_a = make_route(self.catalog, "vid-202612-demo-n2s-01")
        route_a["districts"] = list(districts)
        route_a["duration_sec"] = 80.0
        route_a["segments"] = [
            self._make_seg(i, r, "forward") for i, r in enumerate(common_roads)
        ] + [
            self._make_seg(5, extra_a, "forward"),
            self._make_seg(6, None, xy=[30.0, 0.0]),
        ]

        route_b = make_route(self.catalog, "vid-202612-demo-s2n-01")
        route_b["districts"] = list(reversed(districts))
        route_b["duration_sec"] = 80.0
        route_b["segments"] = [
            self._make_seg(0, extra_b, "reverse"),
        ] + [
            self._make_seg(i + 1, r, "reverse")
            for i, r in enumerate(reversed(common_roads))
        ] + [
            self._make_seg(6, None, xy=[30.0, 0.0]),
        ]

        errors, warnings, code, _ = self._write_and_validate(
            [route_a, route_b], strict=True)
        self.assertEqual(errors, [])
        self.assertEqual(warnings, [])
        self.assertEqual(code, 0)

    def test_paired_routes_detects_district_segment_and_null_mismatch(self):
        roads = self._pick_roads(8)
        base_roads = roads[:4]
        wrong_roads = roads[4:7]
        districts = sorted({r["district_id"] for r in base_roads})
        other_district = next(
            d for d in sorted(common.VALID_DISTRICTS) if d not in districts
        )

        # Case 1: Extra wrong roads + extra unrelated district on one side
        route_a = make_route(self.catalog, "vid-202612-bad-n2s-01")
        route_a["districts"] = list(districts)
        route_a["duration_sec"] = 80.0
        route_a["segments"] = [
            self._make_seg(i, r, "forward") for i, r in enumerate(base_roads)
        ]
        route_b = make_route(self.catalog, "vid-202612-bad-s2n-01")
        route_b["districts"] = list(districts) + [other_district]
        route_b["duration_sec"] = 80.0
        route_b["segments"] = [
            self._make_seg(i, r, "reverse")
            for i, r in enumerate(base_roads + wrong_roads)
        ]
        errors, warnings, code, out = self._write_and_validate(
            [route_a, route_b], strict=True)
        self.assertEqual(errors, [])
        self.assertTrue(any("片区不一致" in w and other_district in w for w in warnings), warnings)
        self.assertTrue(
            any("绑路集合不对称" in w and wrong_roads[0]["segment_key"] in w for w in warnings),
            warnings,
        )
        self.assertEqual(code, 1)
        self.assertIn("警告升级", out)

        # Case 2: Excessive road: null imbalance on one side
        null_a = make_route(self.catalog, "vid-202612-null-n2s-01")
        null_a["districts"] = list(districts)
        null_a["duration_sec"] = 80.0
        null_a["segments"] = [
            self._make_seg(i, r, "forward") for i, r in enumerate(base_roads)
        ]
        null_b = make_route(self.catalog, "vid-202612-null-s2n-01")
        null_b["districts"] = list(districts)
        null_b["duration_sec"] = 80.0
        null_b["segments"] = [
            self._make_seg(0, base_roads[0], "reverse"),
            self._make_seg(1, base_roads[1], "reverse"),
            self._make_seg(2, None, xy=[10.0, 10.0]),
            self._make_seg(3, None, xy=[20.0, 20.0]),
        ]
        errors, warnings, code, _ = self._write_and_validate(
            [null_a, null_b], strict=True)
        self.assertEqual(errors, [])
        self.assertTrue(any("未绑路(road: null)比例失衡" in w for w in warnings), warnings)
        self.assertEqual(code, 1)

    def test_single_file_rt_valid_out_and_back_and_closed_loop_pass(self):
        roads = self._pick_roads(4)
        # Standard out-and-back
        rt = make_route(self.catalog, "vid-202612-demo-rt-01")
        rt["districts"] = sorted({r["district_id"] for r in roads[:2]})
        rt["duration_sec"] = 60.0
        rt["segments"] = [
            self._make_seg(0, roads[0], "forward"),
            self._make_seg(1, roads[1], "forward"),
            self._make_seg(2, roads[1], "reverse"),
            self._make_seg(3, roads[0], "reverse"),
        ]
        errors, warnings, code, _ = self._write_and_validate([rt], strict=True)
        self.assertEqual(errors, [])
        self.assertEqual(warnings, [])
        self.assertEqual(code, 0)

        # Closed-loop parallel carriageway (same named road + same stem at start/end)
        loop = make_route(self.catalog, "vid-202612-loop-rt-01")
        loop["districts"] = sorted({r["district_id"] for r in roads[:3]})
        loop["duration_sec"] = 60.0
        loop["segments"] = [
            self._make_seg(0, roads[0], "reverse", xy=[0.0, 0.0]),
            self._make_seg(1, roads[1], "forward", xy=[10.0, -40.0], name_override="环湖路"),
            self._make_seg(2, roads[2], "forward", xy=[20.0, -40.0], name_override="环湖路"),
            self._make_seg(3, roads[0], "reverse", xy=[5.0, 2.0]),
        ]
        errors, warnings, code, _ = self._write_and_validate([loop], strict=True)
        self.assertEqual(errors, [])
        self.assertEqual(warnings, [])
        self.assertEqual(code, 0)

    def test_single_file_rt_missing_direction_or_disjoint_warns(self):
        roads = self._pick_roads(4)
        # Missing reverse direction (stationary is ignored)
        one_way = make_route(self.catalog, "vid-202612-oneway-rt-01")
        one_way["districts"] = sorted({r["district_id"] for r in roads[:2]})
        one_way["duration_sec"] = 60.0
        one_way["segments"] = [
            self._make_seg(0, roads[0], "forward"),
            self._make_seg(1, roads[1], "forward"),
            self._make_seg(2, roads[1], "stationary"),
        ]
        errors, warnings, code, _ = self._write_and_validate([one_way], strict=True)
        self.assertEqual(errors, [])
        self.assertTrue(any("缺少折返方向" in w and "reverse" in w for w in warnings), warnings)
        self.assertEqual(code, 1)

        # Disjoint forward/reverse bindings (different road names and far endpoints)
        disjoint = make_route(self.catalog, "vid-202612-disjoint-rt-01")
        disjoint["districts"] = sorted({r["district_id"] for r in roads[:2]})
        disjoint["duration_sec"] = 60.0
        disjoint["segments"] = [
            self._make_seg(0, roads[0], "forward", xy=[0.0, 0.0], name_override="甲路"),
            self._make_seg(1, roads[1], "reverse", xy=[400.0, 400.0], name_override="乙路"),
        ]
        errors, warnings, code, _ = self._write_and_validate([disjoint], strict=True)
        self.assertEqual(errors, [])
        self.assertTrue(any("去回程绑路覆盖脱节" in w for w in warnings), warnings)
        self.assertEqual(code, 1)

    def test_paired_routes_cross_version_and_multi_same_direction(self):
        roads = self._pick_roads(8)
        base_roads = roads[:4]
        wrong_roads = roads[4:7]
        districts = sorted({r["district_id"] for r in base_roads})

        # ① 跨版本对向配对（-n2s-01 vs -s2n-02）错绑必触发 WARN 且 strict 退出码为 1
        cross_a = make_route(self.catalog, "vid-202612-cross-n2s-01")
        cross_a["districts"] = list(districts)
        cross_a["duration_sec"] = 80.0
        cross_a["segments"] = [
            self._make_seg(i, r, "forward") for i, r in enumerate(base_roads)
        ]
        cross_b = make_route(self.catalog, "vid-202612-cross-s2n-02")
        cross_b["districts"] = list(districts)
        cross_b["duration_sec"] = 80.0
        cross_b["segments"] = [
            self._make_seg(i, r, "reverse")
            for i, r in enumerate(base_roads[:1] + wrong_roads)
        ]
        errors, warnings, code, _ = self._write_and_validate(
            [cross_a, cross_b], strict=True)
        self.assertEqual(errors, [])
        self.assertTrue(
            any(
                "vid-202612-cross-n2s-01" in w
                and "vid-202612-cross-s2n-02" in w
                and "绑路集合不对称" in w
                for w in warnings
            ),
            warnings,
        )
        self.assertEqual(code, 1)

        # ② 同前缀 3 文件（两个 n2s + 一个 s2n）：同 suffix 先配对，多出项也不静默丢弃
        tri_n1 = make_route(self.catalog, "vid-202612-tri-n2s-01")
        tri_n1["districts"] = list(districts)
        tri_n1["duration_sec"] = 80.0
        tri_n1["segments"] = [
            self._make_seg(i, r, "forward") for i, r in enumerate(base_roads)
        ]
        tri_s1 = make_route(self.catalog, "vid-202612-tri-s2n-01")
        tri_s1["districts"] = list(districts)
        tri_s1["duration_sec"] = 80.0
        tri_s1["segments"] = [
            self._make_seg(i, r, "reverse") for i, r in enumerate(reversed(base_roads))
        ]
        tri_n2 = make_route(self.catalog, "vid-202612-tri-n2s-02")
        tri_n2["districts"] = list(districts)
        tri_n2["duration_sec"] = 80.0
        tri_n2["segments"] = [
            self._make_seg(i, r, "forward") for i, r in enumerate(wrong_roads)
        ]
        errors, warnings, code, _ = self._write_and_validate(
            [tri_n1, tri_s1, tri_n2], strict=True)
        self.assertEqual(errors, [])
        self.assertFalse(any("vid-202612-tri-n2s-01" in w for w in warnings), warnings)
        self.assertTrue(
            any(
                "vid-202612-tri-n2s-02" in w
                and "vid-202612-tri-s2n-01" in w
                and "绑路集合不对称" in w
                for w in warnings
            ),
            warnings,
        )
        self.assertEqual(code, 1)

    def test_single_file_rt_length_imbalance_and_tiny_loop_warn(self):
        roads = self._pick_roads(10)
        # ③ forward 1 段 vs reverse 10 段（仅共 1 段，Jaccard=0.10）必须报警
        imbalanced = make_route(self.catalog, "vid-202612-imbal-rt-01")
        imbalanced["districts"] = sorted({r["district_id"] for r in roads})
        imbalanced["duration_sec"] = 120.0
        imbalanced["segments"] = [
            self._make_seg(0, roads[0], "forward", xy=[0.0, 0.0], name_override="去程路")
        ] + [
            self._make_seg(
                i + 1,
                road,
                "reverse",
                xy=[(i + 1) * 80.0, 0.0],
                name_override="回程路",
            )
            for i, road in enumerate(roads)
        ]
        errors, warnings, code, _ = self._write_and_validate([imbalanced], strict=True)
        self.assertEqual(errors, [])
        self.assertTrue(
            any("去回程绑路覆盖脱节" in w and "1/10=0.10" in w for w in warnings),
            warnings,
        )
        self.assertEqual(code, 1)

        # ④ 仅 2 段的误绑伪闭环（同名近点但每半程不足 2 个有向绑路段）不得豁免
        tiny_loop = make_route(self.catalog, "vid-202612-tiny-rt-01")
        tiny_loop["districts"] = sorted({r["district_id"] for r in roads[:2]})
        tiny_loop["duration_sec"] = 30.0
        tiny_loop["segments"] = [
            self._make_seg(0, roads[0], "forward", xy=[0.0, 0.0], name_override="同名路"),
            self._make_seg(1, roads[1], "reverse", xy=[5.0, 0.0], name_override="同名路"),
        ]
        errors, warnings, code, _ = self._write_and_validate([tiny_loop], strict=True)
        self.assertEqual(errors, [])
        self.assertTrue(
            any("去回程绑路覆盖脱节" in w and "0/2=0.00" in w for w in warnings),
            warnings,
        )
        self.assertEqual(code, 1)


class TrackTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.catalog = common.load_campus_catalog()

    def setUp(self):
        self.route = make_v2(self.catalog)

    def test_v2_semantic_segments_and_track_roundtrip(self):
        route = self.route
        route["track"][0].update(locked=True, t_end_sec=2, rating="fair", scenery_note="树荫")
        route["track"][1]["break_before"] = True
        self.assertEqual(validate.validate_route(route, self.catalog)[0], [])
        bundled = build.build_routes_bundle([route], self.catalog)["routes"][0]
        self.assertEqual(bundled["track"], route["track"])
        self.assertEqual(bundled["segments"][0]["label"], "路口至广场")
        self.assertNotIn("road", bundled["segments"][0])
        self.assertNotIn("anchors", bundled["segments"][0])
        self.assertEqual(bundled["physics_anomalies"][0]["t0"], 2)

    def test_invalid_track_fields_and_private_gpx_path(self):
        for field, value in (("locked", 1), ("break_before", "false"), ("t_end_sec", 21),
                             ("rating", "uncovered"), ("scenery_note", "临时/" + "模拟.GPX")):
            with self.subTest(field=field):
                route = copy.deepcopy(self.route)
                route["track"][0][field] = value
                errors, _ = validate.validate_route(route, self.catalog)
                self.assertIn("track[", str(errors))
                if field == "scenery_note":
                    self.assertIn(".gpx", str(errors))

    def test_physics_modes_and_verification(self):
        for mode, t, x, split, kind, expected_sev in (
            ("walk", 0, 20, False, "SAME_TIME_JUMP", "soft_warn"),
            ("bike", 2, 60, False, "TELEPORT_JUMP", "soft_warn"),
            ("walk", 4, 18, False, None, None),
            ("walk", 4, 19, False, "OVERSPEED", "soft_warn"),
            ("bike", 2, 30, False, None, None),
            ("bike", 2, 31, False, "OVERSPEED", "soft_warn"),
            ("walk", 20, 60, True, "EXPLICIT_BREAK", "hard_break"),
            ("walk", 20, 5000, True, "OUT_OF_BOUNDS", "hard_break"),
        ):
            with self.subTest(mode=mode, t=t, x=x, split=split):
                route = copy.deepcopy(self.route)
                route["capture_mode"] = mode
                route["track"][1].update(t_sec=t, xy=[x, 0], break_before=split)
                anomalies = validate.analyze_track_physics(route)
                errors, warnings = validate.validate_route(route, self.catalog)
                self.assertEqual(errors, [])
                if kind is None:
                    self.assertEqual(warnings, [])
                    continue
                matched = [a for a in anomalies if a["kind"] == kind]
                self.assertTrue(matched, anomalies)
                self.assertEqual(matched[0]["severity"], expected_sev)
                self.assertIn(kind, str(warnings))
                route["review_status"] = "human_verified"
                errors, _ = validate.validate_route(route, self.catalog)
                self.assertIn(kind, str(errors))

    def test_false_explicit_break_is_unconditional_error_and_sparse_gap_is_soft_warn(self):
        # 1. 首点打 break_before=True：草稿态也无条件报 ERROR
        r_first = copy.deepcopy(self.route)
        r_first["track"][0]["break_before"] = True
        errors, _ = validate.validate_route(r_first, self.catalog)
        self.assertTrue(any("FALSE_EXPLICIT_BREAK" in e for e in errors), errors)

        # 2. 连拍同秒 dt==0 打 break_before=True：草稿态也无条件报 ERROR
        r_same = copy.deepcopy(self.route)
        r_same["track"][1]["t_sec"] = 0
        r_same["track"][1]["xy"] = [1, 0]
        r_same["track"][1]["break_before"] = True
        errors, _ = validate.validate_route(r_same, self.catalog)
        self.assertTrue(any("FALSE_EXPLICIT_BREAK" in e for e in errors), errors)

        # 3. SPARSE_GAP：点距 >80 m 或 dt >30 s 且位移 >10 m 始终为软告警（即使 human_verified）
        for xy, t_sec in (([90, 0], 20), ([25, 0], 35)):
            with self.subTest(xy=xy, t_sec=t_sec):
                r_sparse = copy.deepcopy(self.route)
                r_sparse["capture_mode"] = "bike"
                r_sparse["review_status"] = "human_verified"
                r_sparse["segments"][0]["review_status"] = "human_verified"
                r_sparse["track"][1].update(t_sec=t_sec, xy=xy)
                anomalies = validate.analyze_track_physics(r_sparse)
                self.assertEqual([a["kind"] for a in anomalies], ["SPARSE_GAP"])
                self.assertEqual(anomalies[0]["severity"], "soft_warn")
                errors, warnings = validate.validate_route(r_sparse, self.catalog)
                self.assertEqual(errors, [])
                self.assertTrue(any("SPARSE_GAP" in w for w in warnings), warnings)

        # fixed_pan 不报 SPARSE_GAP
        r_pan = copy.deepcopy(self.route)
        r_pan["capture_mode"] = "fixed_pan"
        r_pan["track"][1].update(t_sec=40, xy=[25, 0])
        self.assertEqual(validate.analyze_track_physics(r_pan), [])

    def test_v2_paired_and_rt_symmetry(self):
        # v2 对向配对正常衔接 -> 无告警（按 40 m 加密避免 SPARSE_GAP 干扰）
        n2s = make_v2(self.catalog, "vid-202612-v2demo-n2s-01")
        n2s["track"] = [{"t_sec": i * 10, "xy": [0, -i * 40]} for i in range(5)]
        n2s["duration_sec"] = 50.0
        n2s["segments"][0]["t_end"] = 40.0
        s2n = make_v2(self.catalog, "vid-202612-v2demo-s2n-01")
        s2n["track"] = [{"t_sec": i * 10, "xy": [2, -160 + i * 40]} for i in range(5)]
        s2n["duration_sec"] = 50.0
        s2n["segments"][0]["t_end"] = 40.0
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            for r in (n2s, s2n):
                common.write_json_lf(root / f"{r['video_id']}.json", r)
            errors, warnings = validate.validate_routes_dir(root, self.catalog)
            self.assertEqual(errors, [])
            self.assertEqual(warnings, [])

        # v2 对向配对疑似同向 + 长度失衡 -> 报对称告警
        s2n_bad = copy.deepcopy(s2n)
        s2n_bad["track"] = [{"t_sec": i * 10, "xy": [0, -i * 40]} for i in range(9)]
        s2n_bad["duration_sec"] = 90.0
        s2n_bad["segments"][0]["t_end"] = 80.0
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            for r in (n2s, s2n_bad):
                common.write_json_lf(root / f"{r['video_id']}.json", r)
            errors, warnings = validate.validate_routes_dir(root, self.catalog)
            self.assertEqual(errors, [])
            self.assertTrue(any("轨迹长度失衡" in w for w in warnings), warnings)
            self.assertTrue(any("疑似同向而非对向" in w for w in warnings), warnings)

        # v2 单文件往返(-rt-)：闭合无告警，未闭合报告警
        rt_ok = make_v2(self.catalog, "vid-202612-v2demo-rt-01")
        rt_ok["track"] = [
            {"t_sec": 0, "xy": [0, 0]},
            {"t_sec": 15, "xy": [60, 0]},
            {"t_sec": 30, "xy": [120, 0]},
            {"t_sec": 45, "xy": [60, 2]},
            {"t_sec": 60, "xy": [5, 2]},
        ]
        rt_ok["duration_sec"] = 70.0
        rt_ok["segments"][0]["t_end"] = 60.0
        rt_bad = make_v2(self.catalog, "vid-202612-v2bad-rt-01")
        rt_bad["track"] = [{"t_sec": i * 15, "xy": [i * 60, 0]} for i in range(5)]
        rt_bad["duration_sec"] = 70.0
        rt_bad["segments"][0]["t_end"] = 60.0
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            for r in (rt_ok, rt_bad):
                common.write_json_lf(root / f"{r['video_id']}.json", r)
            errors, warnings = validate.validate_routes_dir(root, self.catalog)
            self.assertEqual(errors, [])
            self.assertFalse(any("vid-202612-v2demo-rt-01" in w for w in warnings), warnings)
            self.assertTrue(
                any("vid-202612-v2bad-rt-01" in w and "轨迹起终点未闭合" in w for w in warnings),
                warnings,
            )

    def test_strict_physics_cli_and_local_start_threshold(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            route = self.route
            for x in (350, 351):
                common.write_json_lf(root / "source_map.local.json", {
                    "start_xy": {route["video_id"]: [x, 0]},
                })
                errors, warnings = validate.validate_route(route, self.catalog, local_dir=root)
                self.assertEqual(errors, [])
                self.assertEqual("350 m" in str(warnings), x > 350)
            route["track"][0]["t_end_sec"] = 19
            path = root / f"{route['video_id']}.json"
            common.write_json_lf(path, route)
            with redirect_stdout(io.StringIO()) as output:
                self.assertEqual(validate.main(["--routes", str(path), "--strict-physics"]), 1)
            self.assertIn("TELEPORT_JUMP", output.getvalue())


class GeometryTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.catalog = common.load_campus_catalog()

    def setUp(self):
        self.route = make_v2(self.catalog)
        self.road = dict(segment_key="a", osm_id=1, xy=[[0, 0], [100, 0]],
                         primary_in_csv=True, road_tier="primary")

    def match(self, *other):
        return build.match_track_to_roads(self.route, [self.road, *other],
                                          validate.analyze_track_physics(self.route))

    def test_lateral_heading_and_minimum_overlap(self):
        a, b = self.route["track"]
        for y, angle, length, expected in (
            (4, 0, 12, True), (4.01, 0, 12, False), (0, 0, 11.99, False),
            (-4, 30, 12, True), (-4, 30.01, 12, False),
        ):
            with self.subTest(y=y, angle=angle, length=length):
                a["xy"] = [0, y]
                b["xy"] = [length, y + length * math.tan(math.radians(angle))]
                self.assertEqual(bool(self.match()["matched_roads"]), expected)
        self.road["xy"][1] = [10, 0]
        a["xy"] = [0, 0]
        for length in (6.99, 7):
            b["xy"] = [length, 0]
            self.assertEqual(bool(self.match()["matched_roads"]), length == 7)

    def test_parallel_roads_and_grade_separation(self):
        parallel = dict(self.road, segment_key="b", osm_id=2, xy=[[0, 8], [100, 8]])
        for point in self.route["track"]:
            point["xy"][1] = 4
        result = self.match(parallel)
        self.assertEqual(result["matched_roads"], [])
        self.assertEqual(set(result["ambiguous_matches"][0]["segment_keys"]), {"a", "b"})
        self.road.update(bridge=True, xy=[[0, 4], [100, 4]])
        parallel.update(tunnel=True, xy=[[0, 7], [100, 7]])
        self.assertEqual(self.match(parallel)["matched_roads"], [])
        for label, key in (("桥面", "a"), ("隧道", "b")):
            self.route["segments"][0]["label"] = label
            self.assertEqual([r["segment_key"] for r in self.match(parallel)["matched_roads"]], [key])

    def test_turnaround_union_and_day_night_buckets(self):
        self.route["track"].append({"t_sec": 40, "xy": [20, 0]})
        seg = self.route["segments"][0]
        seg["t_end"] = 20
        self.route["segments"].append(dict(seg, seg_idx=1, t_start=20, t_end=40,
                                           quality="night", night_degraded=True, rating="poor"))
        catalog = dict(self.catalog, roads=[self.road], roads_by_id={1: self.road},
                       context_roads_nearby=[])
        bundle = build.build_routes_bundle([self.route], catalog)
        self.assertEqual(len(bundle["routes"][0]["passes"]), 2)
        self.assertEqual(bundle["stats"]["symmetry"], {
            "forward_m": 60, "reverse_m": 40, "both_m": 40, "union_m": 60, "ratio": 0.66667,
        })
        day = bundle["road_passes"]["a"]["day"][0]
        night = bundle["road_passes"]["a"]["night"][0]
        self.assertNotEqual(day["pass_id"], night["pass_id"])
        self.assertEqual((day["direction"], night["direction"]), ("forward", "reverse"))
        self.assertEqual((night["u0"], night["u1"], night["rating"]), (0.2, 0.6, "poor"))

    def test_no_coverage_for_break_fixed_or_indoor_and_soft_warn_keeps_pass(self):
        for t, split, mode, label in (
            (20, True, "walk", "室外"),
            (20, False, "fixed_pan", "室外"),
            (20, False, "walk", "馆内"),
        ):
            with self.subTest(t=t, mode=mode, label=label):
                self.route["track"][1].update(t_sec=t, break_before=split)
                self.route["capture_mode"] = mode
                self.route["segments"][0]["label"] = label
                self.assertEqual(self.match()["matched_roads"], [])

        # 新契约：OVERSPEED / TELEPORT_JUMP 为 soft_warn，_track_passes 不切断连拍轨迹
        for t, mode, expected_kind in (
            (2, "bike", "TELEPORT_JUMP"),
            (3.5, "bike", "OVERSPEED"),
        ):
            with self.subTest(soft_warn=expected_kind):
                self.route["track"][1].update(t_sec=t, xy=[60, 0], break_before=False)
                self.route["capture_mode"] = mode
                self.route["segments"][0]["label"] = "室外"
                anomalies = validate.analyze_track_physics(self.route)
                self.assertEqual([a["kind"] for a in anomalies], [expected_kind])
                self.assertEqual(anomalies[0]["severity"], "soft_warn")
                res = self.match()
                self.assertEqual(len(res["passes"]), 1)
                self.assertEqual(len(res["matched_roads"]), 1)
                self.assertAlmostEqual(res["matched_roads"][0]["length_m"], 60.0, places=2)

        # OUT_OF_BOUNDS 为 hard_break，必须切轨
        oob_route = copy.deepcopy(self.route)
        oob_route["track"] = [
            {"t_sec": 0, "xy": [0, 0]},
            {"t_sec": 10, "xy": [30, 0]},
            {"t_sec": 20, "xy": [9999, 0]},
            {"t_sec": 30, "xy": [60, 0]},
            {"t_sec": 40, "xy": [90, 0]},
        ]
        anomalies = validate.analyze_track_physics(oob_route)
        self.assertTrue(any(a["kind"] == "OUT_OF_BOUNDS" and a["severity"] == "hard_break" for a in anomalies))
        passes = build._track_passes(oob_route["track"], anomalies)
        self.assertEqual(len(passes), 2)

    def test_same_pass_short_gap_stitching_threshold(self):
        # 同 pass 同路 <=18 m 过渡缝隙自动缝合为 1 段连续覆盖
        self.route["capture_mode"] = "bike"
        self.route["track"] = [
            {"t_sec": 0, "xy": [0, 0]},
            {"t_sec": 4, "xy": [40, 0]},
            {"t_sec": 5, "xy": [48, 5]},
            {"t_sec": 6, "xy": [56, 0]},
            {"t_sec": 10, "xy": [100, 0]},
        ]
        stitched = self.match()["matched_roads"]
        self.assertEqual(len(stitched), 1)
        self.assertAlmostEqual(stitched[0]["u0"], 0.0, places=3)
        self.assertAlmostEqual(stitched[0]["u1"], 1.0, places=3)

        # 超过 18 m 的真实空隙（~26 m）不缝合
        self.route["track"] = [
            {"t_sec": 0, "xy": [0, 0]},
            {"t_sec": 3, "xy": [34, 0]},
            {"t_sec": 4.5, "xy": [47, 8]},
            {"t_sec": 6, "xy": [62, 0]},
            {"t_sec": 10, "xy": [100, 0]},
        ]
        unstitched = self.match()["matched_roads"]
        self.assertEqual(len(unstitched), 2)


class SnapRouteTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.catalog = common.load_campus_catalog()
        cls.graph = common.build_road_graph(cls.catalog)

    def _synthetic_catalog(self):
        # L 型路网（含弧形拐弯）+ 支路，方便精确检验寻路、弯道加密、插值与 off_road
        roads = [
            {
                "segment_key": "roads:100:0", "osm_id": 100, "part": 0,
                "name": "主干道东段", "highway": "residential", "layer": 0,
                "district_id": "taishan", "co_districts": [],
                "xy": [[0.0, 0.0], [80.0, 0.0]],
            },
            {
                "segment_key": "roads:101:0", "osm_id": 101, "part": 0,
                "name": "弯道北段", "highway": "residential", "layer": 0,
                "district_id": "taishan", "co_districts": [],
                "xy": [[80.0, 0.0], [95.0, 15.0], [100.0, 35.0], [100.0, 100.0]],
            },
            {
                "segment_key": "roads:102:0", "osm_id": 102, "part": 0,
                "name": "绕行支路", "highway": "service", "layer": 0,
                "district_id": "taishan", "co_districts": [],
                "xy": [[0.0, 0.0], [0.0, 100.0], [100.0, 100.0]],
            },
        ]
        return {
            "meta": self.catalog["meta"],
            "roads": roads,
            "roads_by_key": {r["segment_key"]: r for r in roads},
            "roads_by_id": {r["osm_id"]: r for r in roads},
            "context_roads_nearby": [],
            "buildings_index": self.catalog["buildings_index"],
            "buildings_geo": self.catalog["buildings_geo"],
        }

    def test_dijkstra_densify_monotonic_time_and_zero_false_break(self):
        cat = self._synthetic_catalog()
        graph = common.build_road_graph(cat)
        start_nid = graph["road_nodes"]["roads:100:0"][0]
        end_nid = graph["road_nodes"]["roads:101:0"][-1]
        payload = {
            "video_id": "vid-202612-snap-demo-01",
            "title": "泰山 · 两段式寻路连线测试",
            "captured_month": "2026-12",
            "duration_sec": 60.0,
            "districts": ["taishan"],
            "capture_mode": "bike",
            "waypoints": [
                {
                    "t_sec": 0.0,
                    "node_id": start_nid,
                    "label": "起点路口",
                    "certainty": "observed",
                    "break_before": True,  # 首点假断轨必须被剥离
                },
                {
                    "t_sec": 50.0,
                    "node_id": end_nid,
                    "via_road_keys": ["roads:100:0", "roads:101:0"],
                    "label": "终点路口",
                    "certainty": "observed",
                },
                {
                    "t_sec": 50.0,
                    "node_id": end_nid,
                    "break_before": True,  # 同秒假断轨必须被剥离
                    "scenery_note": "终点周边树荫清晰。",
                },
            ],
            "segments": [{
                "t_start": 0.0, "t_end": 50.0, "label": "东段经弯道北上",
                "quality": "day_clear", "permanent_summary": "双车道校道与弯道。",
            }],
        }
        route_v2, report = snap_route.snap_route(payload, catalog=cat, graph=graph)
        self.assertEqual(route_v2["schema_version"], 2)
        self.assertEqual(route_v2["track_source"], "road_snapped")
        self.assertEqual(report["validation_errors"], [])
        self.assertEqual(
            [a for a in report["physics_anomalies"] if a["kind"] == "FALSE_EXPLICIT_BREAK"],
            [],
        )
        track = route_v2["track"]
        self.assertGreaterEqual(len(track), 8)
        # 必须走 roads:100:0 + roads:101:0（经过 [80, 0] 附近），而非绕行支路 [0, 100]
        self.assertTrue(any(abs(pt["xy"][0] - 80.0) <= 2.0 and abs(pt["xy"][1]) <= 2.0 for pt in track))
        self.assertFalse(any(abs(pt["xy"][0]) <= 2.0 and abs(pt["xy"][1] - 100.0) <= 2.0 for pt in track))
        # 相邻点距 <= 30 m，且时间戳严格单调递增
        for a, b in zip(track, track[1:]):
            self.assertLessEqual(math.dist(a["xy"], b["xy"]), 30.0)
            self.assertGreater(b["t_sec"], a["t_sec"])
            self.assertFalse(b.get("break_before", False))
        self.assertEqual(track[-1].get("scenery_note"), "终点周边树荫清晰。")

    def test_multi_slice_merge_dedup_and_off_road_shape(self):
        cat = self._synthetic_catalog()
        graph = common.build_road_graph(cat)
        n0 = graph["road_nodes"]["roads:100:0"][0]
        n_mid = graph["road_nodes"]["roads:100:0"][-1]
        slice1 = {
            "video_id": "vid-202612-snap-merge-01",
            "title": "泰山 · 多切片与操场保形测试",
            "captured_month": "2026-12",
            "duration_sec": 40.0,
            "districts": ["taishan"],
            "capture_mode": "walk",
            "waypoints": [
                {"t_sec": 0.0, "node_id": n0, "label": "路口A", "certainty": "observed"},
                {"t_sec": 20.0, "node_id": n_mid, "label": "转角B"},
            ],
            "segments": [{
                "t_start": 0.0, "t_end": 20.0, "label": "东段",
                "quality": "day_clear", "permanent_summary": "校道东段。",
            }],
        }
        slice2 = {
            "video_id": "vid-202612-snap-merge-01",
            "duration_sec": 55.0,
            "districts": ["taishan"],
            "capture_mode": "walk",
            "waypoints": [
                # 重叠窗内同路口，应与 slice1 的 20.0s 打卡合并去重，保留更全信息
                {
                    "t_sec": 21.0, "node_id": n_mid, "certainty": "observed",
                    "scenery_note": "转角广场入口清晰。",
                },
                # off_road 保形：直接保留指定坐标，不被吸附到道路
                {
                    "t_sec": 50.0, "xy": [140.0, -45.0], "off_road": True,
                    "label": "运动场跑道外侧", "certainty": "observed",
                },
            ],
            "segments": [
                {
                    "t_start": 0.0, "t_end": 20.0, "label": "东段",
                    "quality": "day_clear", "permanent_summary": "校道东段（更完整描述）。",
                },
                {
                    "t_start": 20.0, "t_end": 50.0, "label": "操场外围",
                    "quality": "day_clear", "permanent_summary": "塑胶跑道外侧步道。",
                },
            ],
        }
        merged = snap_route.merge_inputs([slice1, slice2])
        self.assertEqual(len(merged["waypoints"]), 3)
        self.assertEqual(merged["waypoints"][1]["scenery_note"], "转角广场入口清晰。")
        self.assertEqual(len(merged["segments"]), 2)
        self.assertIn("更完整描述", merged["segments"][0]["permanent_summary"])

        route_v2, report = snap_route.snap_route(merged, catalog=cat, graph=graph)
        self.assertEqual(report["validation_errors"], [])
        self.assertEqual(route_v2["track"][-1]["xy"], [140.0, -45.0])
        self.assertEqual(report["waypoint_snaps"][-1]["method"], "off_road")
        self.assertEqual(report["waypoint_snaps"][-1]["snap_dist_m"], 0.0)
        for a, b in zip(route_v2["track"], route_v2["track"][1:]):
            self.assertLessEqual(math.dist(a["xy"], b["xy"]), 30.0)
            self.assertGreater(b["t_sec"], a["t_sec"])

    def test_multi_slice_partial_segment_overlap_trimmed_and_preserves_observations(self):
        cat = self._synthetic_catalog()
        graph = common.build_road_graph(cat)
        n0 = graph["road_nodes"]["roads:100:0"][0]
        n1 = graph["road_nodes"]["roads:100:0"][-1]
        n2 = graph["road_nodes"]["roads:101:0"][-1]
        building_ids = list(cat["buildings_index"].keys())[:2]
        b0 = cat["buildings_index"][building_ids[0]]
        b1 = cat["buildings_index"][building_ids[1]]
        slice1 = {
            "video_id": "vid-202612-snap-trim-01",
            "title": "泰山 · 跨切片段落边界裁平测试",
            "captured_month": "2026-12",
            "duration_sec": 60.0,
            "districts": ["taishan"],
            "capture_mode": "bike",
            "waypoints": [
                {"t_sec": 0.0, "node_id": n0, "label": "起点", "certainty": "observed"},
                {"t_sec": 30.0, "node_id": n1, "label": "中转路口", "certainty": "observed"},
            ],
            "segments": [{
                "t_start": 0.0, "t_end": 30.0, "label": "东段",
                "quality": "day_clear", "permanent_summary": "双车道沥青校道。",
                "visible_buildings": [{
                    "building_id": building_ids[0], "name": b0["name"],
                    "side": "left", "certainty": "observed",
                }],
                "observations": [{
                    "category": "road_surface", "detail": "前段沥青路面平整。",
                    "certainty": "observed", "basis": "video_frame",
                    "permanence": "permanent", "t_sec": 12.0,
                }],
            }],
        }
        slice2 = {
            "video_id": "vid-202612-snap-trim-01",
            "duration_sec": 60.0,
            "districts": ["taishan"],
            "capture_mode": "bike",
            "waypoints": [
                {"t_sec": 30.5, "node_id": n1, "label": "中转路口", "certainty": "observed"},
                {"t_sec": 60.0, "node_id": n2, "label": "终点", "certainty": "observed"},
            ],
            "segments": [
                {
                    # 与 slice1 [0, 30] 存在 10s 轻微重叠（33% < 80%），起点应自动裁平至 30.0
                    "t_start": 20.0, "t_end": 60.0, "label": "弯道北段",
                    "quality": "day_clear", "permanent_summary": "转弯北上校道。",
                    "observations": [
                        {
                            "category": "greenery", "detail": "重叠窗内两侧高大乔木成排。",
                            "certainty": "observed", "basis": "video_frame",
                            "permanence": "permanent", "t_sec": 25.0,
                        },
                        {
                            "category": "roadside_facility", "detail": "北段东侧连续路缘护栏。",
                            "certainty": "observed", "basis": "video_frame",
                            "permanence": "permanent", "t_sec": 42.0,
                        },
                    ],
                },
                {
                    # 裁平后时长 <= 0 的重叠子段，其独有楼栋与观察记录应合并进前段而不丢弃
                    "t_start": 48.0, "t_end": 58.0, "label": "子段补充",
                    "quality": "day_clear", "permanent_summary": "子段补充摘要。",
                    "visible_buildings": [{
                        "building_id": building_ids[1], "name": b1["name"],
                        "side": "right", "certainty": "observed",
                    }],
                    "observations": [{
                        "category": "elevation", "detail": "末端呈轻微缓上坡。",
                        "certainty": "observed", "basis": "video_frame",
                        "permanence": "permanent", "t_sec": 52.0,
                    }],
                },
            ],
        }
        merged = snap_route.merge_inputs([slice1, slice2])
        segs = merged["segments"]
        self.assertEqual(len(segs), 2)
        self.assertEqual((segs[0]["t_start"], segs[0]["t_end"]), (0.0, 30.0))
        self.assertEqual((segs[1]["t_start"], segs[1]["t_end"]), (30.0, 60.0))
        for prev_seg, next_seg in zip(segs, segs[1:]):
            self.assertLessEqual(prev_seg["t_end"], next_seg["t_start"])
        # 重叠窗内 t_sec=25.0 的观察迁入前段，非重叠及被吞并子段观察与楼栋全部保留
        seg0_details = {o["detail"] for o in segs[0]["observations"]}
        seg1_details = {o["detail"] for o in segs[1]["observations"]}
        self.assertIn("前段沥青路面平整。", seg0_details)
        self.assertIn("重叠窗内两侧高大乔木成排。", seg0_details)
        self.assertIn("北段东侧连续路缘护栏。", seg1_details)
        self.assertIn("末端呈轻微缓上坡。", seg1_details)
        self.assertEqual(
            {b["building_id"] for b in segs[1]["visible_buildings"]},
            {building_ids[1]},
        )

        route_v2, report = snap_route.snap_route(merged, catalog=cat, graph=graph)
        self.assertEqual(report["validation_errors"], [])
        self.assertEqual(report["validation_warnings"], [])
        self.assertEqual(len(route_v2["segments"]), 2)


class GPXTest(unittest.TestCase):
    def import_track(self, shift=0, info=None, offset=None, duration=10):
        line = [(1400 + i * 5, 0) for i in range(5)] + [(1420, 5), (1420, 10)]
        meta = common.campus_meta()
        catalog = {"meta": meta, "roads": [{"xy": line}], "context_roads_nearby": []}
        points = []
        for i, (x, y) in enumerate(line):
            lon, lat = common.campus_xy_to_wgs84(x + shift, y, meta)
            points.append(f'<trkpt lon="{lon}" lat="{lat}">'
                          f'<time>2026-12-01T08:00:{i:02d}Z</time></trkpt>')
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "synthetic.gpx"
            common.write_text_lf(path, '<gpx xmlns="http://www.topografix.com/GPX/1/1" '
                                 'version="1.1" creator="test"><trk><trkseg>' +
                                 ''.join(points) + '</trkseg></trk></gpx>')
            return extract_l1.import_gpx_track(
                path, "vid-202612-demo-01", info or {}, {}, duration, catalog, offset=offset
            )

    def test_wgs84_simplifies_straights_and_locks_ends(self):
        track = self.import_track()
        self.assertEqual([p["t_sec"] for p in track], [0, 4, 6])
        for point, xy in zip(track, [(1400, 0), (1420, 0), (1420, 10)]):
            self.assertEqual(set(point), {"xy", "t_sec", "locked"})
            self.assertLess(math.dist(point["xy"], xy), 0.01)
        self.assertTrue(track[0]["locked"] and track[-1]["locked"])

    def test_gpx_offset_explicitly_overrides_creation_time_and_draft_merges_gpx(self):
        # creation_time 偏差 600 秒时，不传 offset 会因无重合报错；显式传 offset=1.5 必须优先生效
        info = {"format": {"tags": {"creation_time": "2026-12-01T07:50:00Z"}}}
        with self.assertRaisesRegex(ValueError, "无有效重合"):
            self.import_track(info=info, offset=None, duration=10)
        track = self.import_track(info=info, offset=1.5, duration=10)
        self.assertEqual([p["t_sec"] for p in track], [1.5, 5.5, 7.5])

        catalog = common.load_campus_catalog()
        with tempfile.TemporaryDirectory() as temp:
            local = Path(temp)
            draft = extract_l1._write_draft(
                local, "vid-202612-gpx-draft-01", "泰山 · GPX 合入草稿测试",
                "2026-12", 10.0, ["taishan"], "bike", gpx_track=track,
            )
            self.assertEqual(draft["schema_version"], 2)
            self.assertEqual(draft["track_source"], "gpx")
            self.assertEqual([p["t_sec"] for p in draft["track"]], [1.5, 5.5, 7.5])
            errors, _ = validate.validate_route(draft, catalog)
            self.assertEqual(errors, [])

    def test_gcj02_systematic_offset_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "GCJ-02"):
            self.import_track(shift=500)


class EditorTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.catalog = common.load_campus_catalog()

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.out = self.root / "out"
        self.routes = self.root / "routes"
        self.routes.mkdir()
        self.route = make_v2(self.catalog)
        self.video_id = self.route["video_id"]
        self.target = self.routes / f"{self.video_id}.json"
        common.write_json_lf(self.target, self.route)
        token = secrets.token_hex(32)
        handler = functools.partial(build._LocalHandler, directory=str(self.out),
                                    routes_dir=self.routes, editor_enabled=True, edit_token=token,
                                    edit_versions=build._editor_versions(self.routes))
        server = build._LocalHTTPServer(("127.0.0.1", 0), handler)
        self.addCleanup(server.server_close)
        thread = threading.Thread(target=server.serve_forever, args=(0.02,), daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)
        self.port = server.server_port
        status, _, data = StreetviewServeTest._request(self.port, "GET", "/api/editor-config")
        self.assertEqual(status, 200)
        config = json.loads(data)
        self.assertTrue(config["editable"])
        self.assertEqual(config["edit_versions"], {self.video_id: 1})
        self.assertEqual(config["token"], token)
        self.headers = {"Origin": f"http://127.0.0.1:{self.port}", "Content-Type": "application/json",
                        "X-Fieldwork-Token": config["token"]}

    def save(self, status, headers=None, **updates):
        body = {**self.route, "expected_edit_version": 1, **updates}
        code, _, data = StreetviewServeTest._request(
            self.port, "POST", "/api/save-route", json.dumps(body).encode(),
            {**self.headers, **(headers or {})})
        self.assertEqual(code, status, data)
        return json.loads(data)

    def test_only_same_origin_token_and_allowlisted_id(self):
        self.save(403, {"Origin": "https://example.invalid"})
        self.save(403, {"X-Fieldwork-Token": "wrong"})
        for video_id in ("vid-202612-unknown-01", "../" + self.video_id):
            self.assertEqual(self.save(403, video_id=video_id)["error"], "unknown_video_id")
        self.assertEqual(common.load_json_strict(self.target), self.route)

    def test_reject_symlink_after_startup(self):
        outside = self.root / "outside.json"
        self.target.rename(outside)
        try:
            self.target.symlink_to(outside)
        except OSError as exc:
            self.skipTest(f"当前系统不允许创建符号链接：{exc}")
        self.assertEqual(build._editor_versions(self.routes), {})
        self.assertEqual(self.save(403)["error"], "unsafe_route_path")
        self.assertEqual(common.load_json_strict(outside), self.route)

    def test_version_conflict_and_verification_gates(self):
        self.assertEqual(self.save(409, expected_edit_version=2)["current_edit_version"], 1)
        self.assertEqual(self.save(422, review_status="human_verified")["error"],
                         "confirm_verified_required")
        self.route["track"][1]["t_sec"] = 1
        rejected = self.save(422, review_status="human_verified", confirm_verified=True)
        self.assertIn("TELEPORT_JUMP", str(rejected["errors"]))
        self.assertEqual(common.load_json_strict(self.target), make_v2(self.catalog))

    def test_atomic_draft_then_verified_and_bundle_refresh(self):
        for version, state in ((1, "unverified"), (2, "human_verified")):
            verified = state == "human_verified"
            self.route["segments"][0]["review_status"] = state
            self.route["track"][1]["t_sec"] = 20 if verified else 1
            original = self.target.read_bytes()
            with mock.patch.object(os, "replace", wraps=os.replace) as replace:
                saved = self.save(200, review_status=state, expected_edit_version=version,
                                  confirm_verified=verified)
            self.assertTrue(any(Path(call.args[0]).parent == self.routes and
                                Path(call.args[1]) == self.target for call in replace.call_args_list))
            self.assertEqual((self.routes / f".{self.target.name}.backup").read_bytes(), original)
            self.assertTrue(saved["bundle_rebuilt"])
            self.assertEqual(saved["edit_version"], version + 1)
            bundle = common.load_json_strict(self.out / "data/routes.bundle.json")
            for route in (common.load_json_strict(self.target), bundle["routes"][0]):
                self.assertEqual(route["track"], self.route["track"])
                self.assertEqual(route["review_status"], state)
                self.assertEqual(route["edit_version"], version + 1)
                self.assertNotIn("confirm_verified", route)
                self.assertNotIn("expected_edit_version", route)
            self.assertEqual(bundle["stats"]["physics_anomalies"], int(not verified))
            self.assertEqual(self.save(409, expected_edit_version=version)["current_edit_version"],
                             version + 1)


class BuildTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.catalog = common.load_campus_catalog()
        cls.route = make_route(cls.catalog)

    def test_build_end_to_end(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            routes = root / "routes"
            routes.mkdir()
            common.write_json_lf(
                routes / f"{self.route['video_id']}.json", self.route)
            web = root / "web"
            web.mkdir()
            (web / "index.html").write_text("<!doctype html>", encoding="utf-8")
            (web / "assets").mkdir()
            (web / "assets/app.css").write_text("body{}", encoding="utf-8")
            out = root / "out"
            code = build.main([
                "--routes", str(routes), "--web-dir", str(web), "--out", str(out),
            ])
            self.assertEqual(code, 0)
            map_path = out / "data/campus_map.min.json"
            bundle_path = out / "data/routes.bundle.json"
            self.assertTrue(map_path.is_file())
            self.assertTrue(bundle_path.is_file())
            self.assertLess(map_path.stat().st_size, 1500 * 1024)
            self.assertEqual((out / "index.html").read_text(encoding="utf-8"),
                             "<!doctype html>")
            self.assertEqual((out / "assets/app.css").read_text(encoding="utf-8"),
                             "body{}")
            campus = common.load_json_strict(map_path)
            bundle = common.load_json_strict(bundle_path)
            self.assertEqual(set(campus), {
                "meta", "districts", "roads", "context_roads_nearby", "buildings_geo",
                "buildings_index", "unmapped_buildings", "backdrop",
            })
            meta = campus["meta"]
            self.assertEqual(meta["generated_from"],
                             "base.json + extension.json + districts/*.csv")
            self.assertIn("OpenStreetMap", meta["copyright"])
            self.assertIn("East Asian Buildings", meta["copyright"])
            self.assertEqual(meta["counts"]["roads_logical"], 606)
            self.assertEqual(meta["counts"]["roads_segments"], 628)
            self.assertEqual(meta["counts"]["buildings_registered"], 372)
            self.assertEqual(len(campus["districts"]), 10)
            for district in campus["districts"]:
                self.assertEqual(len(district["bbox"]), 4)
                self.assertLessEqual(district["bbox"][0], district["bbox"][2])
                self.assertLessEqual(district["bbox"][1], district["bbox"][3])
            self.assertEqual(len(campus["roads"]), 628)
            self.assertTrue(campus["roads"])
            self.assertTrue(all(
                "todo" in road and "scope" in road
                and "width_m" in road and "road_tier" in road
                for road in campus["roads"]))
            self.assertEqual(
                {road["road_tier"] for road in campus["roads"]},
                {"primary", "secondary", "foot"})
            self.assertEqual(
                {road["scope"] for road in campus["roads"]},
                {"primary", "context_extension"})
            self.assertEqual(len(campus["buildings_geo"]), 291)
            self.assertEqual(len(campus["buildings_index"]), 372)
            first_building_id = next(iter(self.catalog["buildings_index"]))
            self.assertEqual(
                campus["buildings_index"][first_building_id]["next_step"],
                self.catalog["buildings_index"][first_building_id]["next_step"])
            self.assertEqual(len(campus["unmapped_buildings"]["all"]), 128)
            self.assertEqual(
                sum(len(ids) for ids in campus["unmapped_buildings"]["by_district"].values()),
                128)
            self.assertEqual(len(campus["backdrop"]["boundary"]), 3)
            self.assertEqual(len(campus["backdrop"]["water"]), 10)
            self.assertEqual(len(campus["backdrop"]["sport"]), 85)
            self.assertEqual(len(campus["backdrop"]["plazas"]), 5)
            self.assertEqual(len(campus["backdrop"]["extension"]), 13)
            self.assertTrue(any(poly["holes"] for poly in campus["buildings_geo"]))
            self.assertTrue(all(
                coord == round(coord, 1)
                for road in campus["roads"] for point in road["xy"] for coord in point))
            self.assertEqual(bundle["schema_version"], 2)
            self.assertEqual(bundle["route_count"], 1)
            stats = bundle["stats"]
            self.assertEqual(stats["roads_total"], 606)
            # v1 的单点和 road 声明不能单独点亮道路。
            self.assertEqual(stats["roads_covered"], 0)
            self.assertEqual(stats["roads_uncovered"], 606)
            self.assertEqual(stats["buildings_total"], 372)
            self.assertEqual(stats["buildings_day_clear"], 1)
            self.assertEqual(stats["priority_gap_roads"], 606)
            self.assertEqual(len(bundle["building_coverage"]), 372)
            self.assertEqual(stats["by_time"]["day"]["primary_roads_total"], 208)
            migrated = bundle["routes"][0]
            self.assertEqual(migrated["track_source"], "migrated_v1")
            self.assertEqual(migrated["track"], self.route["segments"][0]["anchors"])
            self.assertNotIn("road", migrated["segments"][0])
            self.assertNotIn("anchors", migrated["segments"][0])
            self.assertEqual(migrated["matched_roads"], [])
            building_id = self.route["segments"][0]["visible_buildings"][0]["building_id"]
            building = bundle["building_coverage"][building_id]
            self.assertEqual(building["best_quality"], "day_clear")
            self.assertEqual(building["best_rating"], "good")
            self.assertEqual(building["by_time"]["day"]["best_rating"], "good")
            self.assertEqual(building["by_time"]["night"]["best_rating"], "uncovered")
            self.assertEqual(building["route_refs"][0]["t_start"], 0.0)

    def test_empty_routes_and_missing_web_do_not_crash(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            routes = root / "empty-routes"
            routes.mkdir()
            out = root / "out"
            code = build.main([
                "--routes", str(routes),
                "--web-dir", str(root / "missing-web"),
                "--out", str(out),
            ])
            self.assertEqual(code, 0)
            bundle = common.load_json_strict(out / "data/routes.bundle.json")
            self.assertEqual(bundle["route_count"], 0)
            self.assertEqual(bundle["routes"], [])
            self.assertEqual(bundle["stats"]["roads_uncovered"], 606)
            self.assertEqual(bundle["stats"]["buildings_day_clear"], 0)

    def test_build_aborts_on_bad_route(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            routes = root / "routes"
            routes.mkdir()
            route = copy.deepcopy(self.route)
            route["gps_anchor_note"] = "D:\\example\\OneDrive\\media\\x.mp4"
            common.write_json_lf(
                routes / f"{route['video_id']}.json", route)
            out = root / "out"
            code = build.main([
                "--routes", str(routes), "--web-dir", str(root / "web"),
                "--out", str(out),
            ])
            self.assertEqual(code, 1)
            self.assertFalse((out / "data/routes.bundle.json").exists())

    def test_local_handler_mime_directory_and_path_safety(self):
        class QuietHandler(build._LocalHandler):
            def log_message(self, fmt, *args):
                pass

        with tempfile.TemporaryDirectory() as temp:
            base = Path(temp)
            root = base / "site"
            outside = base / "outside"
            (root / "data").mkdir(parents=True)
            outside.mkdir()
            common.write_text_lf(root / "index.html", "<!doctype html>ok")
            common.write_text_lf(root / "app.js", "export const ok = 1;\n")
            common.write_text_lf(root / "app.mjs", "export const m = 1;\n")
            common.write_text_lf(root / "data/routes.json", "{}\n")
            common.write_text_lf(root / "sym.js", "export const s = 1;\n")
            common.write_text_lf(root / "junc.txt", "safe")
            secret = outside / "secret.txt"
            common.write_text_lf(secret, "TOP_SECRET")

            real_symlink_created = False
            real_link = root / "real_link.txt"
            try:
                os.symlink(secret, real_link)
                real_symlink_created = True
            except (OSError, NotImplementedError):
                pass

            handler = functools.partial(QuietHandler, directory=str(root.resolve()))
            server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
            port = server.server_address[1]
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                def request(url_path: str):
                    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
                    try:
                        conn.request("GET", url_path)
                        resp = conn.getresponse()
                        body = resp.read().decode("utf-8", errors="replace")
                        return resp.status, resp.getheader("Content-Type", ""), body
                    finally:
                        conn.close()

                status, ctype, body = request("/")
                self.assertEqual(status, 200)
                self.assertIn("text/html", ctype)
                self.assertEqual(body, "<!doctype html>ok")

                status, ctype, body = request("/app.js")
                self.assertEqual(status, 200)
                self.assertIn("text/javascript", ctype)
                self.assertEqual(body, "export const ok = 1;\n")

                status, ctype, _ = request("/app.mjs")
                self.assertEqual(status, 200)
                self.assertIn("text/javascript", ctype)

                status, ctype, _ = request("/data/routes.json")
                self.assertEqual(status, 200)
                self.assertIn("application/json", ctype)

                for dir_url in ("/data/", "/data"):
                    status, _, body = request(dir_url)
                    self.assertEqual(status, 404, dir_url)
                    self.assertNotIn("routes.json", body)

                for escape_url in ("/../outside/secret.txt",
                                   "/..%2foutside%2fsecret.txt",
                                   "/..%5coutside%5csecret.txt"):
                    status, _, body = request(escape_url)
                    self.assertEqual(status, 404, escape_url)
                    self.assertNotIn("TOP_SECRET", body)

                with mock.patch.object(
                        QuietHandler, "translate_path", return_value=str(secret)):
                    status, _, body = request("/escaped.txt")
                    self.assertEqual(status, 404)
                    self.assertNotIn("TOP_SECRET", body)

                orig_is_symlink = Path.is_symlink
                with mock.patch.object(
                        Path, "is_symlink", autospec=True,
                        side_effect=lambda p: p.name == "sym.js" or orig_is_symlink(p)):
                    status, _, _ = request("/sym.js")
                    self.assertEqual(status, 404)

                orig_resolve = Path.resolve
                secret_resolved = orig_resolve(secret)
                with mock.patch.object(
                        Path, "resolve", autospec=True,
                        side_effect=lambda p, *a, **kw: (
                            secret_resolved if p.name == "junc.txt"
                            else orig_resolve(p, *a, **kw))):
                    status, _, body = request("/junc.txt")
                    self.assertEqual(status, 404)
                    self.assertNotIn("TOP_SECRET", body)

                if real_symlink_created:
                    status, _, body = request("/real_link.txt")
                    self.assertEqual(status, 404)
                    self.assertNotIn("TOP_SECRET", body)
            finally:
                server.shutdown()
                server.server_close()
                thread.join(timeout=5)

    def test_local_handler_media_whitelist_and_http_range(self):
        class QuietHandler(build._LocalHandler):
            def log_message(self, fmt, *args):
                pass

        with tempfile.TemporaryDirectory() as temp:
            base = Path(temp)
            site = base / "site"
            local = base / "local"
            site.mkdir()
            (local / "videos").mkdir(parents=True)
            (local / "thumbs").mkdir(parents=True)
            (local / "contact_sheets").mkdir(parents=True)
            common.write_text_lf(site / "index.html", "<!doctype html>ok")

            sample_bytes = b"0123456789ABCDEFGHIJKLMNOPQRSTUV"
            (local / "videos/clip.mp4").write_bytes(sample_bytes)
            (local / "thumbs/t_0000.jpg").write_bytes(b"\xff\xd8\xff\xe0THUMB")
            (local / "contact_sheets/sheet_01.jpg").write_bytes(b"SHEET_NOT_ALLOWED")
            (local / "unregistered.mp4").write_bytes(b"UNREGISTERED_SECRET")
            common.write_json_lf(local / "manifest.local.json", {
                "schema_version": 1,
                "local_root_hint": "D:/private/OneDrive/secret_hint",
                "videos": {
                    "vid-202612-ts-eastfield-01": {
                        "media_relpath": "videos/clip.mp4",
                        "thumbs_dir": "thumbs",
                        "thumb_interval_sec": 2.0,
                        "thumb_files": [
                            {"t_sec": 0.0, "relpath": "thumbs/t_0000.jpg"},
                        ],
                        "contact_sheets": ["contact_sheets/sheet_01.jpg"],
                        "duration_sec": 12.0,
                    },
                },
            })

            def fetch(port: int, path: str, headers: dict | None = None,
                      method: str = "GET"):
                conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
                try:
                    conn.request(method, path, headers=headers or {})
                    resp = conn.getresponse()
                    raw = resp.read()
                    hdrs = {k.lower(): v for k, v in resp.getheaders()}
                    return resp.status, hdrs, raw
                finally:
                    conn.close()

            # Case 1: Without --local-dir -> /__local__/manifest.json returns 404
            no_local_handler = functools.partial(
                QuietHandler, directory=str(site.resolve()))
            server_no_local = http.server.ThreadingHTTPServer(
                ("127.0.0.1", 0), no_local_handler)
            thread_no_local = threading.Thread(
                target=server_no_local.serve_forever, daemon=True)
            thread_no_local.start()
            try:
                status, _, _ = fetch(
                    server_no_local.server_address[1], "/__local__/manifest.json")
                self.assertEqual(status, 404)
            finally:
                server_no_local.shutdown()
                server_no_local.server_close()
                thread_no_local.join(timeout=5)

            # Case 2: With --local-dir -> whitelist + HTTP 200 / 206 / 416
            with_local_handler = functools.partial(
                QuietHandler, directory=str(site.resolve()), local_dir=local)
            server = http.server.ThreadingHTTPServer(
                ("127.0.0.1", 0), with_local_handler)
            port = server.server_address[1]
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                status, hdrs, raw = fetch(port, "/__local__/manifest.json")
                self.assertEqual(status, 200)
                self.assertIn("application/json", hdrs.get("content-type", ""))
                self.assertEqual(hdrs.get("cache-control"), "no-store")
                text = raw.decode("utf-8")
                self.assertNotIn("local_root_hint", text)
                self.assertNotIn("OneDrive", text)
                self.assertNotIn("contact_sheets", text)
                parsed = json.loads(text)
                self.assertEqual(parsed["schema_version"], 1)
                self.assertEqual(
                    parsed["videos"]["vid-202612-ts-eastfield-01"]["media_relpath"],
                    "videos/clip.mp4",
                )

                # Unregistered & non-whitelisted files return 404
                for blocked in (
                    "/__local__/media/unregistered.mp4",
                    "/__local__/media/contact_sheets/sheet_01.jpg",
                    "/__local__/manifest.local.json",
                    "/__local__/media/../manifest.local.json",
                    "/__local__/media/videos%5cclip.mp4",
                ):
                    status, _, body = fetch(port, blocked)
                    self.assertEqual(status, 404, blocked)
                    self.assertNotIn(b"UNREGISTERED_SECRET", body)
                    self.assertNotIn(b"SHEET_NOT_ALLOWED", body)

                # Full GET without Range -> 200 + Accept-Ranges: bytes
                status, hdrs, raw = fetch(port, "/__local__/media/videos/clip.mp4")
                self.assertEqual(status, 200)
                self.assertEqual(hdrs.get("content-type"), "video/mp4")
                self.assertEqual(hdrs.get("accept-ranges"), "bytes")
                self.assertEqual(hdrs.get("content-length"), "32")
                self.assertEqual(raw, sample_bytes)

                # Valid Range: bytes=0-9 -> 206 + exact 10 bytes
                status, hdrs, raw = fetch(
                    port, "/__local__/media/videos/clip.mp4",
                    headers={"Range": "bytes=0-9"},
                )
                self.assertEqual(status, 206)
                self.assertEqual(hdrs.get("accept-ranges"), "bytes")
                self.assertEqual(hdrs.get("content-range"), "bytes 0-9/32")
                self.assertEqual(hdrs.get("content-length"), "10")
                self.assertEqual(raw, b"0123456789")

                # Open-ended and suffix Range -> 206
                status, hdrs, raw = fetch(
                    port, "/__local__/media/videos/clip.mp4",
                    headers={"Range": "bytes=26-"},
                )
                self.assertEqual(status, 206)
                self.assertEqual(hdrs.get("content-range"), "bytes 26-31/32")
                self.assertEqual(raw, b"QRSTUV")

                status, hdrs, raw = fetch(
                    port, "/__local__/media/videos/clip.mp4",
                    headers={"Range": "bytes=-6"},
                )
                self.assertEqual(status, 206)
                self.assertEqual(hdrs.get("content-range"), "bytes 26-31/32")
                self.assertEqual(raw, b"QRSTUV")

                # Out-of-bounds / invalid Range -> 416 Range Not Satisfiable
                for bad_range in ("bytes=32-40", "bytes=100-", "bytes=20-10", "bytes=-0"):
                    status, hdrs, _ = fetch(
                        port, "/__local__/media/videos/clip.mp4",
                        headers={"Range": bad_range},
                    )
                    self.assertEqual(status, 416, bad_range)
                    self.assertEqual(hdrs.get("content-range"), "bytes */32", bad_range)
            finally:
                server.shutdown()
                server.server_close()
                thread.join(timeout=5)

    def test_baseline_routes_whitelist_traversal_and_range(self):
        class QuietHandler(build._LocalHandler):
            def log_message(self, fmt, *args):
                pass

        def make_pack(pack_dir: Path, baseline_id: str, with_gaps: bool = True):
            (pack_dir / "frames_real").mkdir(parents=True)
            (pack_dir / "frames_render").mkdir(parents=True)
            (pack_dir / "frames_real/t_000.jpg").write_bytes(b"\xff\xd8\xff\xe0REAL")
            (pack_dir / "frames_render/t_000.webp").write_bytes(b"RIFF\x00\x00\x00\x00WEBP")
            (pack_dir / "frames_real/unlisted.jpg").write_bytes(b"UNLISTED_IMAGE")
            (pack_dir / "note.txt").write_bytes(b"DISALLOWED_EXT")
            (pack_dir / "script.py").write_bytes(b"print('nope')")
            mp4_bytes = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
            (pack_dir / "compare.mp4").write_bytes(mp4_bytes)
            manifest = {
                "schema_version": 1,
                "baseline_id": baseline_id,
                "video_id": "vid-202612-zj-heishan-01",
                "title": f"对照包 {baseline_id}",
                "t_start": 0,
                "t_end": 1,
                "fps": 1,
                "local_root_hint": "D:/private/never_leak",
                "camera_model": {"focal_mm": 26.0, "sensor_width_mm": 36.0, "height_m": 1.3},
                "video_compare_relpath": "compare.mp4",
                "gaps_relpath": "gaps.json" if with_gaps else None,
                "frames": [{
                    "t_sec": 0,
                    "real_relpath": "frames_real/t_000.jpg",
                    "render_relpath": "frames_render/t_000.webp",
                    "xy": [755.0, -477.4],
                    "z": 12.34,
                    "yaw_deg": 180.0,
                    "pitch_deg": -2.0,
                    "pose_source": "hybrid",
                    "pose_confidence": "high",
                    "label": "东区起点",
                }],
            }
            common.write_json_lf(pack_dir / "baseline_manifest.json", manifest)
            if with_gaps:
                common.write_json_lf(pack_dir / "gaps.json", {
                    "schema_version": 1,
                    "baseline_id": baseline_id,
                    "summary": "测试差异清单",
                    "modules": [],
                    "by_second": {},
                })
            return mp4_bytes

        def fetch(port: int, path: str, headers: dict | None = None,
                  method: str = "GET"):
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
            try:
                conn.request(method, path, headers=headers or {})
                resp = conn.getresponse()
                raw = resp.read()
                hdrs = {k.lower(): v for k, v in resp.getheaders()}
                return resp.status, hdrs, raw
            finally:
                conn.close()

        with tempfile.TemporaryDirectory() as temp:
            base = Path(temp)
            site = base / "site"
            site.mkdir()
            common.write_text_lf(site / "index.html", "<!doctype html>ok")
            outside = base / "outside"
            outside.mkdir()
            secret = outside / "secret.json"
            common.write_text_lf(secret, '{"secret":"TOP_SECRET"}')

            # Case 1: without --baseline-dir -> status.json returns 200 enabled=false (no 404)
            s_none = http.server.ThreadingHTTPServer(
                ("127.0.0.1", 0),
                functools.partial(QuietHandler, directory=str(site.resolve())),
            )
            t_none = threading.Thread(target=s_none.serve_forever, daemon=True)
            t_none.start()
            try:
                port = s_none.server_address[1]
                st, hdrs, raw = fetch(port, "/_local/baseline/status.json")
                self.assertEqual(st, 200)
                self.assertIn("application/json", hdrs.get("content-type", ""))
                self.assertEqual(
                    json.loads(raw.decode("utf-8")),
                    {"schema_version": 1, "enabled": False, "packs": []},
                )
                st, _, _ = fetch(port, "/_local/baseline/east/baseline_manifest.json")
                self.assertEqual(st, 404)
            finally:
                s_none.shutdown()
                s_none.server_close()
                t_none.join(timeout=5)

            # Case 2: single pack dir -> status, sanitized manifest, whitelist, Range 206, traversal
            single = base / "single_pack"
            mp4_bytes = make_pack(single, "east-approach-0-45s", with_gaps=True)
            total = len(mp4_bytes)
            symlink_created = False
            try:
                os.symlink(secret, single / "link.json")
                symlink_created = True
            except (OSError, NotImplementedError):
                pass

            s_one = http.server.ThreadingHTTPServer(
                ("127.0.0.1", 0),
                functools.partial(
                    QuietHandler, directory=str(site.resolve()), baseline_dir=single),
            )
            t_one = threading.Thread(target=s_one.serve_forever, daemon=True)
            t_one.start()
            try:
                port = s_one.server_address[1]
                st, hdrs, raw = fetch(port, "/_local/baseline/status.json")
                self.assertEqual(st, 200)
                text = raw.decode("utf-8")
                self.assertNotIn("single_pack", text)
                self.assertNotIn("never_leak", text)
                status_obj = json.loads(text)
                self.assertTrue(status_obj["enabled"])
                self.assertEqual(len(status_obj["packs"]), 1)
                self.assertTrue(status_obj["packs"][0]["has_video"])
                self.assertTrue(status_obj["packs"][0]["has_gaps"])

                st, hdrs, raw = fetch(
                    port, "/_local/baseline/east-approach-0-45s/baseline_manifest.json")
                self.assertEqual(st, 200)
                self.assertEqual(hdrs.get("cache-control"), "no-store")
                m_text = raw.decode("utf-8")
                self.assertNotIn("local_root_hint", m_text)
                self.assertNotIn("never_leak", m_text)

                st, hdrs, raw = fetch(
                    port, "/_local/baseline/east-approach-0-45s/frames_real/t_000.jpg")
                self.assertEqual(st, 200)
                self.assertEqual(hdrs.get("content-type"), "image/jpeg")
                self.assertTrue(raw.startswith(b"\xff\xd8"))

                st, hdrs, raw = fetch(
                    port, "/_local/baseline/east-approach-0-45s/frames_render/t_000.webp")
                self.assertEqual(st, 200)
                self.assertEqual(hdrs.get("content-type"), "image/webp")

                st, hdrs, raw = fetch(
                    port, "/_local/baseline/east-approach-0-45s/gaps.json")
                self.assertEqual(st, 200)
                self.assertIn("application/json", hdrs.get("content-type", ""))

                st, hdrs, raw = fetch(
                    port, "/_local/baseline/east-approach-0-45s/compare.mp4",
                    headers={"Range": "bytes=0-9"},
                )
                self.assertEqual(st, 206)
                self.assertEqual(hdrs.get("content-type"), "video/mp4")
                self.assertEqual(hdrs.get("accept-ranges"), "bytes")
                self.assertEqual(hdrs.get("content-range"), f"bytes 0-9/{total}")
                self.assertEqual(hdrs.get("content-length"), "10")
                self.assertEqual(raw, mp4_bytes[:10])

                st, hdrs, raw = fetch(
                    port, "/_local/baseline/east-approach-0-45s/compare.mp4",
                    headers={"Range": "bytes=-6"},
                )
                self.assertEqual(st, 206)
                self.assertEqual(raw, mp4_bytes[-6:])

                st, hdrs, raw = fetch(
                    port, "/_local/baseline/east-approach-0-45s/compare.mp4",
                    headers={"Range": "bytes=0-3"},
                    method="HEAD",
                )
                self.assertEqual(st, 206)
                self.assertEqual(hdrs.get("content-length"), "4")
                self.assertEqual(raw, b"")

                st, hdrs, _ = fetch(
                    port, "/_local/baseline/east-approach-0-45s/compare.mp4",
                    headers={"Range": f"bytes={total}-"},
                )
                self.assertEqual(st, 416)

                blocked_urls = [
                    "/_local/baseline/east-approach-0-45s/note.txt",
                    "/_local/baseline/east-approach-0-45s/script.py",
                    "/_local/baseline/east-approach-0-45s/frames_real/unlisted.jpg",
                    "/_local/baseline/east-approach-0-45s/../outside/secret.json",
                    "/_local/baseline/east-approach-0-45s/..%2foutside%2fsecret.json",
                    "/_local/baseline/east-approach-0-45s/frames_real%5ct_000.jpg",
                    "/_local/baseline/../status.json",
                    "/_local/baseline/unknown-pack/baseline_manifest.json",
                ]
                if symlink_created:
                    blocked_urls.append("/_local/baseline/east-approach-0-45s/link.json")
                for bad in blocked_urls:
                    st, _, body = fetch(port, bad)
                    self.assertEqual(st, 404, bad)
                    self.assertNotIn(b"TOP_SECRET", body)
                    self.assertNotIn(b"DISALLOWED_EXT", body)
                    self.assertNotIn(b"UNLISTED_IMAGE", body)
            finally:
                s_one.shutdown()
                s_one.server_close()
                t_one.join(timeout=5)

            # Case 3: parent dir with multiple packs
            multi = base / "multi_packs"
            make_pack(multi / "alpha", "pack-alpha", with_gaps=True)
            make_pack(multi / "beta", "pack-beta", with_gaps=False)
            s_multi = http.server.ThreadingHTTPServer(
                ("127.0.0.1", 0),
                functools.partial(
                    QuietHandler, directory=str(site.resolve()), baseline_dir=multi),
            )
            t_multi = threading.Thread(target=s_multi.serve_forever, daemon=True)
            t_multi.start()
            try:
                port = s_multi.server_address[1]
                st, _, raw = fetch(port, "/_local/baseline/status.json")
                self.assertEqual(st, 200)
                packs = json.loads(raw.decode("utf-8"))["packs"]
                self.assertEqual([p["baseline_id"] for p in packs], ["pack-alpha", "pack-beta"])
                self.assertTrue(packs[0]["has_gaps"])
                self.assertFalse(packs[1]["has_gaps"])
                st, _, _ = fetch(port, "/_local/baseline/pack-beta/frames_real/t_000.jpg")
                self.assertEqual(st, 200)
            finally:
                s_multi.shutdown()
                s_multi.server_close()
                t_multi.join(timeout=5)

    def test_multiple_baseline_dirs_keep_first_id_and_build_without_media(self):
        def make_pack(directory: Path, pack_id: str, title: str) -> Path:
            directory.mkdir(parents=True)
            common.write_json_lf(directory / "baseline_manifest.json", {
                "schema_version": 1,
                "baseline_id": pack_id,
                "title": title,
                "frames": [{"t_sec": 0, "real_relpath": "frame.jpg"}],
            })
            (directory / "frame.jpg").write_bytes(b"fixture only")
            return directory

        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            first = make_pack(root / "z-final", "final", "先展示成品")
            parent = root / "a-packs"
            make_pack(parent / "a-duplicate", "final", "重复 ID")
            make_pack(parent / "b-before", "before", "改造前")
            make_pack(parent / "group" / "nested", "other", "两层子目录")
            make_pack(parent / "group" / "container" / "deep", "too-deep", "超过两层")
            for skipped in (".git", "__pycache__", "pose_venv"):
                make_pack(parent / skipped / "pack", "ignored", "跳过目录")
            make_pack(parent / "invalid", "bad/id", "无效 ID")

            dirs = [first, str(parent)]
            packs = build.discover_baseline_packs(dirs)
            self.assertEqual(list(packs), ["final", "before", "other"])
            self.assertEqual(packs["final"]["summary"]["title"], "先展示成品")
            self.assertEqual(list(build.discover_baseline_packs(str(first))), ["final"])

            out = root / "out"
            stdout = io.StringIO()
            with mock.patch.object(build, "_LocalHTTPServer") as server, redirect_stdout(stdout):
                self.assertEqual(build.main([
                    "--out", str(out), "--serve", "4387",
                    "--routes", str(root / "routes"), "--routes-dir", str(root / "routes"),
                    "--baseline-dir", str(first), "--baseline-dir", str(parent),
                ]), 0)
            handler = server.call_args.args[1]
            self.assertEqual(handler.keywords["baseline_dir"], [str(first), str(parent)])
            self.assertIn("  1. 先展示成品\n  2. 改造前\n  3. 两层子目录\n", stdout.getvalue())
            self.assertTrue((out / "index.html").is_file())
            self.assertFalse(list(out.rglob("*.jpg")))
            self.assertFalse(list(out.rglob("baseline_manifest.json")))

    def test_local_http_server_refuses_an_occupied_port(self):
        if os.name == "nt":
            self.assertFalse(build._LocalHTTPServer.allow_reuse_address)
        with build._LocalHTTPServer(("127.0.0.1", 0), build._LocalHandler) as first:
            if os.name == "nt" and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
                self.assertTrue(first.socket.getsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE))
            port = first.server_address[1]
            stderr = io.StringIO()
            with redirect_stderr(stderr):
                self.assertEqual(build._serve(common.REPO_ROOT, port), 1)
            self.assertIn(f"端口 {port} 已被占用", stderr.getvalue())
            self.assertIn("关闭旧预览窗口，或改用其他端口", stderr.getvalue())

    def test_build_site_never_copies_media_or_local_paths(self):
        with tempfile.TemporaryDirectory() as temp:
            out = Path(temp) / "out"
            routes = Path(temp) / "routes"
            routes.mkdir()
            common.write_json_lf(routes / f"{self.route['video_id']}.json", self.route)
            code = build.main([
                "--routes", str(routes),
                "--web-dir", str(common.REPO_ROOT / "tools/fieldwork/web"),
                "--out", str(out),
            ])
            self.assertEqual(code, 0)
            media_exts = {".jpg", ".jpeg", ".png", ".webp", ".mp4", ".mov", ".webm"}
            for path in out.rglob("*"):
                if not path.is_file():
                    continue
                self.assertNotIn(path.suffix.lower(), media_exts, str(path))
                if path.suffix.lower() in {".html", ".js", ".css", ".json"}:
                    text = path.read_text(encoding="utf-8")
                    self.assertIsNone(
                        re.search(r"[A-Za-z]:[/\\]{1,2}", text),
                        f"发现盘符路径：{path}",
                    )

    def test_backdrop_context_roads_include_piaoxiang_connectors(self):
        campus = build.build_campus_map(self.catalog)
        self.assertEqual(campus["meta"]["counts"]["roads_logical"], 606)
        self.assertEqual(campus["meta"]["counts"]["roads_segments"], 628)
        self.assertEqual(campus["meta"]["counts"]["buildings_registered"], 372)
        self.assertEqual(len(campus["roads"]), 628)
        official_ids = {road["osm_id"] for road in campus["roads"]}
        context_roads = campus["backdrop"]["context_roads"]
        self.assertTrue(context_roads)
        context_ids = {road["osm_id"] for road in context_roads}
        self.assertIn(852603753, context_ids)
        self.assertIn(865860600, context_ids)
        self.assertEqual(context_ids & official_ids, set())
        excluded = {"motorway", "motorway_link", "trunk", "trunk_link"}
        for road in context_roads:
            self.assertEqual(
                set(road), {"osm_id", "part", "name", "highway", "xy"})
            self.assertNotIn(road["highway"], excluded)
            self.assertTrue(all(
                coord == round(coord, 1) for pt in road["xy"] for coord in pt))


class SourceHygieneTest(unittest.TestCase):
    def test_sources_are_lf_and_spdx(self):
        root = Path(__file__).resolve().parent
        for name in SOURCE_FILES:
            raw = (root / name).read_bytes()
            self.assertFalse(raw.startswith(b"\xef\xbb\xbf"), name)
            self.assertTrue(raw.startswith(SPDX_LINE), name)
            self.assertNotIn(b"\r\n", raw, name)
        for rel in TEXT_HYGIENE_FILES:
            raw = (common.REPO_ROOT / rel).read_bytes()
            self.assertFalse(raw.startswith(b"\xef\xbb\xbf"), rel)
            self.assertNotIn(b"\r\n", raw, rel)
        web_dir = root / "web"
        for name in (
            "index.html", "app.css", "app.js", "map.js", "sidebar.js",
            "local_mount.js", "compare.js", "streetview.js", "editor.js",
        ):
            raw = (web_dir / name).read_bytes()
            self.assertFalse(raw.startswith(b"\xef\xbb\xbf"), f"web/{name}")
            self.assertNotIn(b"\r\n", raw, f"web/{name}")
            self.assertIn(b"SPDX-License-Identifier: MIT", raw[:100], f"web/{name}")


class StreetviewServeTest(unittest.TestCase):
    @staticmethod
    def _request(port: int, method: str, path: str, body: bytes | None = None,
                 headers: dict[str, str] | None = None):
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
        try:
            conn.request(method, path, body=body, headers=headers or {})
            resp = conn.getresponse()
            raw = resp.read()
            hdrs = {k.lower(): v for k, v in resp.getheaders()}
            return resp.status, hdrs, raw
        finally:
            conn.close()

    def test_validate_render_params_and_cache_key_determinism(self):
        base = {"x": 120.2, "y": -85.1, "yaw_deg": 45.0}
        validated = render_daemon.validate_render_params(base)
        self.assertEqual(validated["pitch_deg"], -4.0)
        self.assertEqual(validated["fov_deg"], 68.0)
        self.assertEqual(validated["eye_height"], 1.6)
        self.assertEqual(validated["width"], 960)
        self.assertEqual(validated["height"], 540)
        self.assertEqual(validated["samples"], 24)
        self.assertEqual(validated["time_of_day"], "day")
        self.assertFalse(validated["force"])

        key1 = render_daemon.render_cache_key(base)
        key2 = render_daemon.render_cache_key({**base, "force": True})
        key_quant = render_daemon.render_cache_key({"x": 120.24, "y": -85.12, "yaw_deg": 45.4})
        key_night = render_daemon.render_cache_key({**base, "time_of_day": "night"})
        key_west_pos = render_daemon.render_cache_key({"x": 0.0, "y": 0.0, "yaw_deg": 180.0})
        key_west_neg = render_daemon.render_cache_key({"x": 0.0, "y": 0.0, "yaw_deg": -180.0})
        self.assertRegex(key1, r"^[0-9a-f]{24}$")
        self.assertEqual(key1, key2)
        self.assertEqual(key1, key_quant)
        self.assertNotEqual(key1, key_night)
        self.assertEqual(key_west_pos, key_west_neg)

        invalid_cases = [
            "not-a-dict",
            {"x": 113.35, "y": 23.16, "yaw_deg": 0},
            {"x": float("nan"), "y": 0.0, "yaw_deg": 0},
            {"x": True, "y": 0.0, "yaw_deg": 0},
            {"x": 0.0, "y": 0.0, "yaw_deg": 0, "pitch_deg": 95},
            {"x": 0.0, "y": 0.0, "yaw_deg": 0, "fov_deg": 15},
            {"x": 0.0, "y": 0.0, "yaw_deg": 0, "eye_height": 0.05},
            {"x": 0.0, "y": 0.0, "yaw_deg": 0, "width": 100},
            {"x": 0.0, "y": 0.0, "yaw_deg": 0, "width": True},
            {"x": 0.0, "y": 0.0, "yaw_deg": 0, "samples": 256},
            {"x": 0.0, "y": 0.0, "yaw_deg": 0, "time_of_day": "noon"},
            {"x": 0.0, "y": 0.0, "yaw_deg": 0, "force": "yes"},
        ]
        for bad in invalid_cases:
            with self.subTest(bad=bad):
                with self.assertRaises(ValueError):
                    render_daemon.validate_render_params(bad)

    def test_engine_static_serving_gzip_rules_and_traversal_blocking(self):
        class QuietHandler(build._LocalHandler):
            def log_message(self, fmt, *args):
                pass

        with tempfile.TemporaryDirectory() as temp:
            base = Path(temp)
            site = base / "site"
            engine = base / "engine_dist"
            outside = base / "outside"
            site.mkdir()
            (engine / "worlds/campus").mkdir(parents=True)
            outside.mkdir()
            common.write_text_lf(site / "index.html", "<!doctype html>map")
            html_bytes = b"<!doctype html><title>3D</title>"
            gz_html_bytes = b"\x1f\x8b\x08\x00FAKE_PRECOMPRESSED_HTML"
            raw_chunk_gz = b"\x1f\x8b\x08\x00ENGINE_SELF_DECOMPRESS"
            (engine / "index.html").write_bytes(html_bytes)
            (engine / "index.html.gz").write_bytes(gz_html_bytes)
            (engine / "app.js").write_bytes(b"console.log(1);\n")
            (engine / "core.wasm").write_bytes(b"\x00asm\x01\x00\x00\x00")
            (engine / "meta.json").write_bytes(b'{"v":1}')
            (engine / "worlds/campus/chunk.gz").write_bytes(raw_chunk_gz)
            (engine / "worlds/campus/mesh.bin").write_bytes(b"\x01\x02\x03")
            (engine / "wip.part").write_bytes(b"TEMP")
            (engine / "wip.tmp").write_bytes(b"TEMP")
            secret = outside / "secret.txt"
            secret.write_bytes(b"ENGINE_SECRET")

            symlink_created = False
            try:
                os.symlink(secret, engine / "link.txt")
                symlink_created = True
            except (OSError, NotImplementedError):
                pass

            server = build._LocalHTTPServer(
                ("127.0.0.1", 0),
                functools.partial(
                    QuietHandler, directory=str(site.resolve()), engine_dir=engine),
            )
            port = server.server_address[1]
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                # Default index without gzip -> raw HTML, no Content-Encoding, no X-Frame-Options: DENY
                st, hdrs, raw = self._request(port, "GET", "/_local/engine/")
                self.assertEqual(st, 200)
                self.assertEqual(hdrs.get("content-type"), "text/html; charset=utf-8")
                self.assertEqual(hdrs.get("cache-control"), "no-store")
                self.assertNotIn("content-encoding", hdrs)
                self.assertNotEqual(hdrs.get("x-frame-options", "").upper(), "DENY")
                self.assertEqual(raw, html_bytes)

                # Precompressed sibling .gz served when Accept-Encoding includes gzip
                st, hdrs, raw = self._request(
                    port, "GET", "/_local/engine/index.html",
                    headers={"Accept-Encoding": "gzip, deflate"},
                )
                self.assertEqual(st, 200)
                self.assertEqual(hdrs.get("content-type"), "text/html; charset=utf-8")
                self.assertEqual(hdrs.get("content-encoding"), "gzip")
                self.assertEqual(hdrs.get("vary"), "Accept-Encoding")
                self.assertEqual(raw, gz_html_bytes)

                # Range request bypasses precompressed .gz
                st, hdrs, raw = self._request(
                    port, "GET", "/_local/engine/index.html",
                    headers={"Accept-Encoding": "gzip", "Range": "bytes=0-8"},
                )
                self.assertEqual(st, 206)
                self.assertNotIn("content-encoding", hdrs)
                self.assertEqual(raw, html_bytes[:9])

                # Engine's own .gz asset MUST NOT get Content-Encoding: gzip
                st, hdrs, raw = self._request(
                    port, "GET", "/_local/engine/worlds/campus/chunk.gz",
                    headers={"Accept-Encoding": "gzip, br"},
                )
                self.assertEqual(st, 200)
                self.assertEqual(hdrs.get("content-type"), "application/octet-stream")
                self.assertNotIn("content-encoding", hdrs)
                self.assertEqual(raw, raw_chunk_gz)

                # Other engine asset MIME types
                for path, expected_mime in (
                    ("/_local/engine/app.js", "text/javascript; charset=utf-8"),
                    ("/_local/engine/core.wasm", "application/wasm"),
                    ("/_local/engine/meta.json", "application/json"),
                    ("/_local/engine/worlds/campus/mesh.bin", "application/octet-stream"),
                ):
                    st, hdrs, _ = self._request(port, "HEAD", path)
                    self.assertEqual(st, 200, path)
                    self.assertEqual(hdrs.get("content-type"), expected_mime, path)

                # POST to engine static route returns 405
                st, hdrs, _ = self._request(port, "POST", "/_local/engine/index.html", b"")
                self.assertEqual(st, 405)
                self.assertIn("GET", hdrs.get("allow", ""))

                # Traversal, forbidden extensions, symlink blocked
                blocked = [
                    "/_local/engine/wip.part",
                    "/_local/engine/wip.tmp",
                    "/_local/engine/../outside/secret.txt",
                    "/_local/engine/..%2foutside%2fsecret.txt",
                    "/_local/engine/worlds%5ccampus%5cchunk.gz",
                    "/_local/engine/index.html%00.txt",
                ]
                if symlink_created:
                    blocked.append("/_local/engine/link.txt")
                for bad in blocked:
                    st, _, body = self._request(port, "GET", bad)
                    self.assertEqual(st, 404, bad)
                    self.assertNotIn(b"ENGINE_SECRET", body)
            finally:
                server.shutdown()
                server.server_close()
                thread.join(timeout=5)

    def test_streetview_api_disabled_enabled_cache_and_nonblocking(self):
        class QuietHandler(build._LocalHandler):
            def log_message(self, fmt, *args):
                pass

        render_entered = threading.Event()
        release_render = threading.Event()

        class MockDaemon:
            def __init__(self, cache_dir: Path):
                self.cache_dir = cache_dir
                self.state = "idle"
                self.device = None
                self.closed = False
                self.warmup_calls = 0

            def status(self):
                count = build._count_streetview_cache(self.cache_dir)
                return {
                    "available": True,
                    "state": self.state,
                    "device": self.device,
                    "error": None,
                    "cache_count": count,
                }

            def warmup(self):
                self.warmup_calls += 1
                self.state = "loading"
                return self.status()

            def render(self, params, force=False):
                key = render_daemon.render_cache_key(params)
                if params["x"] == 77.0:
                    return {"ok": False, "superseded": True}
                if params["x"] == 88.0:
                    render_entered.set()
                    release_render.wait(timeout=5)
                target = self.cache_dir / f"{key}.jpg"
                if not force and target.is_file():
                    return {
                        "ok": True,
                        "key": key,
                        "path": str(target),
                        "cached": True,
                        "elapsed_ms": 0,
                        "device": "OPTIX",
                    }
                target.write_bytes(b"\xff\xd8\xff\xe0MOCK_RENDER")
                self.state = "ready"
                self.device = "OPTIX"
                return {
                    "ok": True,
                    "key": key,
                    "path": str(target),
                    "cached": False,
                    "elapsed_ms": 1234,
                    "device": "OPTIX",
                    "z": 14.6,
                    "ground_z": 13.0,
                    "ground_object": "车行道_01",
                }

            def close(self):
                self.closed = True

        with tempfile.TemporaryDirectory() as temp:
            base = Path(temp)
            site = base / "site"
            engine = base / "engine_dist"
            cache = base / "sv_cache"
            outside = base / "outside"
            for d in (site, engine, cache, outside):
                d.mkdir()
            common.write_text_lf(site / "index.html", "<!doctype html>ok")
            common.write_text_lf(engine / "index.html", "<!doctype html>3d")
            existing_key = "a1b2c3d4e5f60718293a4b5c"
            (cache / f"{existing_key}.jpg").write_bytes(b"\xff\xd8\xff\xe0EXISTING")
            secret_jpg = outside / "0123456789abcdef01234567.jpg"
            secret_jpg.write_bytes(b"SECRET_JPG")
            symlink_created = False
            try:
                os.symlink(secret_jpg, cache / "0123456789abcdef01234567.jpg")
                symlink_created = True
            except (OSError, NotImplementedError):
                pass

            # 1. Disabled mode (no engine, no daemon)
            s_off = build._LocalHTTPServer(
                ("127.0.0.1", 0),
                functools.partial(QuietHandler, directory=str(site.resolve())),
            )
            t_off = threading.Thread(target=s_off.serve_forever, daemon=True)
            t_off.start()
            try:
                port = s_off.server_address[1]
                st, _, raw = self._request(port, "GET", "/_local/streetview/status")
                self.assertEqual(st, 200)
                data = json.loads(raw.decode("utf-8"))
                self.assertFalse(data["engine_available"])
                self.assertIsNone(data["engine_url"])
                self.assertFalse(data["blender_available"])
                self.assertEqual(data["blender_state"], "disabled")
                self.assertFalse(data["available"])
                self.assertEqual(data["state"], "disabled")
                self.assertEqual(data["cache_count"], 0)
                self.assertEqual(data["stage"], "disabled")
                self.assertIn("stage_label", data)
                self.assertEqual(data["progress"], 0.0)
                self.assertEqual(data["elapsed_sec"], 0.0)
                self.assertIsNone(data["eta_sec"])
                self.assertIsNone(data["sample"])
                self.assertIsNone(data["total_samples"])
                self.assertFalse(data["first_frame_done"])

                st, _, raw = self._request(
                    port, "POST", "/_local/streetview/stop", b"{}",
                    headers={"Content-Type": "application/json"},
                )
                self.assertEqual(st, 200)
                stopped_off = json.loads(raw.decode("utf-8"))
                self.assertTrue(stopped_off["ok"])
                self.assertEqual(stopped_off["blender_state"], "disabled")
                self.assertEqual(stopped_off["stage"], "disabled")

                st, _, raw = self._request(
                    port, "POST", "/_local/streetview/warmup", b"{}",
                    headers={"Content-Type": "application/json"},
                )
                self.assertEqual(st, 200)
                warm = json.loads(raw.decode("utf-8"))
                self.assertFalse(warm["ok"])
                self.assertFalse(warm["available"])
                self.assertEqual(warm["state"], "disabled")

                st, _, raw = self._request(
                    port, "POST", "/_local/streetview/render",
                    json.dumps({"x": 10, "y": 20, "yaw_deg": 90}).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                )
                self.assertEqual(st, 200)
                res = json.loads(raw.decode("utf-8"))
                self.assertFalse(res["ok"])
                self.assertIsNone(res["image_url"])
                self.assertTrue(res["error"])
            finally:
                s_off.shutdown()
                s_off.server_close()
                t_off.join(timeout=5)

            # 2. Enabled mode with MockDaemon + concurrency + cleanup
            mock_daemon = MockDaemon(cache)
            s_on = build._LocalHTTPServer(
                ("127.0.0.1", 0),
                functools.partial(
                    QuietHandler,
                    directory=str(site.resolve()),
                    engine_dir=engine,
                    streetview_daemon=mock_daemon,
                    streetview_cache=cache,
                ),
                streetview_daemon=mock_daemon,
            )
            t_on = threading.Thread(target=s_on.serve_forever, daemon=True)
            t_on.start()
            try:
                port = s_on.server_address[1]
                st, _, raw = self._request(port, "GET", "/_local/streetview/status")
                self.assertEqual(st, 200)
                data = json.loads(raw.decode("utf-8"))
                self.assertTrue(data["engine_available"])
                self.assertEqual(data["engine_url"], "/_local/engine/index.html")
                self.assertTrue(data["blender_available"])
                self.assertEqual(data["blender_state"], "idle")
                self.assertEqual(data["cache_count"], 1)

                # Warmup
                st, _, raw = self._request(
                    port, "POST", "/_local/streetview/warmup", b"{}",
                    headers={"Content-Type": "application/json"},
                )
                self.assertEqual(st, 200)
                warm = json.loads(raw.decode("utf-8"))
                self.assertTrue(warm["ok"])
                self.assertTrue(warm["available"])
                self.assertEqual(warm["state"], "loading")
                self.assertEqual(warm["blender_state"], "loading")
                self.assertEqual(mock_daemon.warmup_calls, 1)

                # Normal render -> fresh + no local path leaked
                pose_req = {"x": 50.0, "y": -20.0, "yaw_deg": 120.0, "time_of_day": "day"}
                st, _, raw = self._request(
                    port, "POST", "/_local/streetview/render",
                    json.dumps(pose_req).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                )
                self.assertEqual(st, 200)
                res = json.loads(raw.decode("utf-8"))
                self.assertTrue(res["ok"])
                self.assertFalse(res["cached"])
                self.assertFalse(res["superseded"])
                self.assertEqual(res["elapsed_ms"], 1234)
                self.assertEqual(res["device"], "OPTIX")
                self.assertRegex(res["key"], r"^[0-9a-f]{24}$")
                self.assertEqual(res["image_url"], f"/_local/streetview/cache/{res['key']}.jpg")
                self.assertEqual(res["pose"]["z"], 14.6)
                self.assertEqual(res["pose"]["ground_object"], "车行道_01")
                self.assertNotIn("path", res)
                self.assertNotIn(str(cache), raw.decode("utf-8"))

                # Cache hit on same pose
                st, _, raw = self._request(
                    port, "POST", "/_local/streetview/render",
                    json.dumps(pose_req).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                )
                self.assertEqual(st, 200)
                hit = json.loads(raw.decode("utf-8"))
                self.assertTrue(hit["ok"])
                self.assertTrue(hit["cached"])
                self.assertEqual(hit["elapsed_ms"], 0)
                self.assertEqual(hit["key"], res["key"])

                # Fetch rendered JPEG from cache
                st, hdrs, raw = self._request(port, "GET", hit["image_url"])
                self.assertEqual(st, 200)
                self.assertEqual(hdrs.get("content-type"), "image/jpeg")
                self.assertTrue(raw.startswith(b"\xff\xd8"))

                # Superseded request
                st, _, raw = self._request(
                    port, "POST", "/_local/streetview/render",
                    json.dumps({"x": 77.0, "y": 0.0, "yaw_deg": 0.0}).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                )
                self.assertEqual(st, 200)
                sup = json.loads(raw.decode("utf-8"))
                self.assertFalse(sup["ok"])
                self.assertTrue(sup["superseded"])
                self.assertIsNone(sup["image_url"])

                # Bad params -> 400; invalid JSON -> 400; oversized body -> 413
                st, _, raw = self._request(
                    port, "POST", "/_local/streetview/render",
                    json.dumps({"x": 99999.0, "y": 0.0, "yaw_deg": 0.0}).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                )
                self.assertEqual(st, 400)
                self.assertFalse(json.loads(raw.decode("utf-8"))["ok"])

                st, _, _ = self._request(
                    port, "POST", "/_local/streetview/render", b"{bad json",
                    headers={"Content-Type": "application/json"},
                )
                self.assertEqual(st, 400)

                st, _, _ = self._request(
                    port, "POST", "/_local/streetview/warmup",
                    b" " * (build.STREETVIEW_MAX_BODY_BYTES + 1),
                    headers={"Content-Type": "application/json"},
                )
                self.assertEqual(st, 413)

                # Invalid cache filenames & symlink blocked
                bad_cache_urls = [
                    "/_local/streetview/cache/short.jpg",
                    "/_local/streetview/cache/A1B2C3D4E5F60718293A4B5C.jpg",
                    f"/_local/streetview/cache/{existing_key}.png",
                    "/_local/streetview/cache/../outside/0123456789abcdef01234567.jpg",
                    "/_local/streetview/cache/..%2foutside%2f0123456789abcdef01234567.jpg",
                ]
                if symlink_created:
                    bad_cache_urls.append(
                        "/_local/streetview/cache/0123456789abcdef01234567.jpg"
                    )
                for bad in bad_cache_urls:
                    st, _, body = self._request(port, "GET", bad)
                    self.assertEqual(st, 404, bad)
                    self.assertNotIn(b"SECRET_JPG", body)

                # Method guards
                st, _, _ = self._request(port, "GET", "/_local/streetview/warmup")
                self.assertEqual(st, 405)
                st, _, _ = self._request(port, "GET", "/_local/streetview/stop")
                self.assertEqual(st, 405)
                st, _, _ = self._request(port, "POST", "/_local/streetview/status", b"")
                self.assertEqual(st, 405)

                # Stop route invokes daemon.stop() and returns ok: true + status fields
                mock_daemon.stop_calls = 0

                def fake_stop():
                    mock_daemon.stop_calls += 1
                    mock_daemon.state = "idle"
                    mock_daemon.device = None
                    return {
                        **mock_daemon.status(),
                        "stage": "idle",
                        "stage_label": "待命",
                        "progress": 0.0,
                        "elapsed_sec": 0.0,
                        "eta_sec": None,
                        "sample": None,
                        "total_samples": None,
                        "first_frame_done": False,
                    }

                mock_daemon.stop = fake_stop
                st, _, raw = self._request(
                    port, "POST", "/_local/streetview/stop", b"{}",
                    headers={"Content-Type": "application/json"},
                )
                self.assertEqual(st, 200)
                stop_res = json.loads(raw.decode("utf-8"))
                self.assertTrue(stop_res["ok"])
                self.assertEqual(stop_res["state"], "idle")
                self.assertEqual(stop_res["stage"], "idle")
                self.assertIsNone(stop_res["device"])
                self.assertFalse(stop_res["first_frame_done"])
                self.assertEqual(mock_daemon.stop_calls, 1)

                # Non-blocking threading check: static & status respond while render waits
                slow_result = {}

                def do_slow_render():
                    slow_result["resp"] = self._request(
                        port, "POST", "/_local/streetview/render",
                        json.dumps({"x": 88.0, "y": 0.0, "yaw_deg": 0.0}).encode("utf-8"),
                        headers={"Content-Type": "application/json"},
                    )

                worker_t = threading.Thread(target=do_slow_render)
                worker_t.start()
                self.assertTrue(render_entered.wait(timeout=3))
                try:
                    st_root, _, _ = self._request(port, "GET", "/")
                    st_eng, _, _ = self._request(port, "GET", "/_local/engine/index.html")
                    st_stat, _, _ = self._request(port, "GET", "/_local/streetview/status")
                    self.assertEqual((st_root, st_eng, st_stat), (200, 200, 200))
                finally:
                    release_render.set()
                    worker_t.join(timeout=5)
                self.assertEqual(slow_result["resp"][0], 200)
            finally:
                s_on.shutdown()
                s_on.server_close()
                t_on.join(timeout=5)
            self.assertTrue(mock_daemon.closed)

    def test_cli_streetview_flags_and_clean_static_output(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            out = root / "out"
            engine = root / "engine_dist"
            engine.mkdir()
            common.write_text_lf(engine / "index.html", "<!doctype html>3d")
            blend = root / "campus.blend"
            blend.write_bytes(b"BLENDER")
            cache = root / "cache"

            stdout = io.StringIO()
            with mock.patch.object(build, "_LocalHTTPServer") as server, redirect_stdout(stdout):
                code = build.main([
                    "--out", str(out), "--serve", "4387",
                    "--routes", str(root / "routes"), "--routes-dir", str(root / "routes"),
                    "--engine-dir", "",
                ])
            self.assertEqual(code, 0)
            self.assertIsNone(server.call_args.args[1].keywords["engine_dir"])

            stdout = io.StringIO()
            with mock.patch.object(build, "_LocalHTTPServer") as server, redirect_stdout(stdout):
                code = build.main([
                    "--out", str(out), "--serve", "4387",
                    "--routes", str(root / "routes"), "--routes-dir", str(root / "routes"),
                    "--engine-dir", str(engine),
                    "--blend-file", str(blend),
                    "--streetview-cache", str(cache),
                ])
            self.assertEqual(code, 0)
            handler = server.call_args.args[1]
            self.assertEqual(handler.keywords["engine_dir"], engine)
            self.assertEqual(handler.keywords["streetview_cache"], cache)
            self.assertIsNotNone(handler.keywords["streetview_daemon"])
            # Static output stays 100% clean (no engine or cache copied)
            self.assertFalse((out / "engine_dist").exists())
            self.assertFalse((out / "streetview_renders").exists())

    def test_cycles_progress_parsing_and_eta_non_negative(self):
        self.assertEqual(
            render_daemon.parse_cycles_progress("Fra:1 Mem:2048M | Sample 12/24"),
            {"stage": "rendering", "sample": 12, "total_samples": 24},
        )
        self.assertEqual(
            render_daemon.parse_cycles_progress("Rendering 5 / 24 samples"),
            {"stage": "rendering", "sample": 5, "total_samples": 24},
        )
        self.assertEqual(
            render_daemon.parse_cycles_progress("Fra:1 | Denoising"),
            {"stage": "denoising"},
        )
        for keyword in ("Updating Mesh", "Synchronizing object", "Loading render kernels", "Building BVH"):
            self.assertEqual(
                render_daemon.parse_cycles_progress(keyword),
                {"stage": "preparing"},
                keyword,
            )
        self.assertIsNone(render_daemon.parse_cycles_progress("Sample 0/0"))
        self.assertIsNone(render_daemon.parse_cycles_progress("Saved: out.jpg"))

        # _read_messages parses both SVJSON and \r-delimited Cycles progress
        stream = io.BytesIO(
            b"Updating Scene\rFra:1 | Sample 12/24\rFra:1 | Denoising\n"
            b'SVJSON:{"event":"ready","device":"OPTIX"}\n'
        )
        msgs = __import__("queue").Queue()
        seen = []
        render_daemon._read_messages(stream, msgs, on_progress=seen.append)
        self.assertEqual(
            seen,
            [
                {"stage": "preparing"},
                {"stage": "rendering", "sample": 12, "total_samples": 24},
                {"stage": "denoising"},
            ],
        )
        self.assertEqual(msgs.get_nowait(), {"event": "ready", "device": "OPTIX"})
        self.assertIsNone(msgs.get_nowait())

        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            blend = root / "campus.blend"
            blend.write_bytes(b"BLENDER")
            daemon = render_daemon.StreetviewRenderDaemon(
                blend, root / "cache", blender_exe=sys.executable
            )
            with daemon._condition:
                # Simulate loading exceeding estimate -> eta_sec becomes None (never negative), progress capped at 0.95
                daemon.state = "loading"
                daemon._stage = "loading"
                daemon._stage_started_at = 100.0
                snap_over = daemon._progress_snapshot_locked(now=200.0)
                self.assertEqual(snap_over["progress"], 0.95)
                self.assertIsNone(snap_over["eta_sec"])
                self.assertEqual(snap_over["elapsed_sec"], 100.0)
                self.assertIn("第 1 步", snap_over["stage_label"])

                # Simulate rendering at 12/24 -> progress == 0.15 + 0.80 * 0.5 == 0.55
                daemon.state = "rendering"
                daemon._stage = "rendering"
                daemon._render_started_at = 10.0
                daemon._stage_started_at = 12.0
                daemon._sample = 12
                daemon._total_samples = 24
                snap_mid = daemon._progress_snapshot_locked(now=18.0)
                self.assertAlmostEqual(snap_mid["progress"], 0.55, places=3)
                self.assertIn("12 / 24", snap_mid["stage_label"])
                self.assertTrue(snap_mid["eta_sec"] is None or snap_mid["eta_sec"] >= 0.0)

                # Simulate denoising -> 0.96
                daemon._stage = "denoising"
                daemon._stage_started_at = 25.0
                snap_denoise = daemon._progress_snapshot_locked(now=26.0)
                self.assertEqual(snap_denoise["progress"], 0.96)
                self.assertEqual(snap_denoise["stage_label"], "第 2 步：3080 智能降噪收尾中")

                # Simulate ready -> 1.0
                daemon.state = "ready"
                daemon._stage = "ready"
                snap_ready = daemon._progress_snapshot_locked(now=27.0)
                self.assertEqual(snap_ready["progress"], 1.0)

    def test_daemon_stop_resets_and_allows_relaunch(self):
        launches = []

        class FakeProc:
            def __init__(self, idx: int):
                self.idx = idx
                self.killed = False
                self._exited = threading.Event()
                self._r_fd, self._w_fd = os.pipe()
                self.stdout = os.fdopen(self._r_fd, "rb", buffering=0)
                self._writer = os.fdopen(self._w_fd, "wb", buffering=0)
                self.stdin = self._FakeStdin(self)
                self._writer.write(b'SVJSON:{"event":"ready","device":"OPTIX"}\n')
                self._writer.flush()

            class _FakeStdin:
                def __init__(self, proc):
                    self.proc = proc
                    self.closed = False

                def write(self, data: bytes):
                    if self.closed:
                        raise OSError("closed")
                    msg = json.loads(data.decode("ascii"))
                    if msg.get("cmd") == "quit":
                        self.proc._finish()
                    elif msg.get("out_path"):
                        Path(msg["out_path"]).parent.mkdir(parents=True, exist_ok=True)
                        Path(msg["out_path"]).write_bytes(b"\xff\xd8FAKE")
                        self.proc._writer.write(
                            b"Fra:1 | Sample 12/24\n"
                            + b"SVJSON:"
                            + json.dumps({
                                "event": "done",
                                "id": msg["id"],
                                "ok": True,
                                "device": "OPTIX",
                                "elapsed_ms": 100,
                            }).encode("ascii")
                            + b"\n"
                        )
                        self.proc._writer.flush()

                def flush(self):
                    pass

                def close(self):
                    self.closed = True

            def _finish(self):
                if not self._exited.is_set():
                    self._exited.set()
                    try:
                        self._writer.close()
                    except OSError:
                        pass

            def poll(self):
                return 0 if self._exited.is_set() else None

            def wait(self, timeout=None):
                self._exited.wait(timeout=timeout or 2)
                return 0

            def kill(self):
                self.killed = True
                self._finish()

        def fake_popen(*args, **kwargs):
            proc = FakeProc(len(launches))
            launches.append(proc)
            return proc

        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            blend = root / "campus.blend"
            blend.write_bytes(b"BLENDER")
            cache = root / "cache"
            daemon = render_daemon.StreetviewRenderDaemon(
                blend, cache, blender_exe=sys.executable
            )
            with mock.patch.object(render_daemon.subprocess, "Popen", side_effect=fake_popen):
                try:
                    res1 = daemon.render({"x": 10.0, "y": 20.0, "yaw_deg": 0.0})
                    self.assertTrue(res1["ok"])
                    self.assertEqual(len(launches), 1)
                    st1 = daemon.status()
                    self.assertEqual(st1["state"], "ready")
                    self.assertEqual(st1["stage"], "ready")
                    self.assertTrue(st1["first_frame_done"])

                    stopped = daemon.stop()
                    self.assertEqual(stopped["state"], "idle")
                    self.assertEqual(stopped["stage"], "idle")
                    self.assertIsNone(stopped["device"])
                    self.assertFalse(stopped["first_frame_done"])
                    self.assertTrue(stopped["available"])
                    self.assertFalse(daemon._closed)
                    self.assertTrue(launches[0].killed)

                    # Re-launch seamlessly on next render
                    res2 = daemon.render({"x": 10.0, "y": 20.0, "yaw_deg": 0.0}, force=True)
                    self.assertTrue(res2["ok"])
                    self.assertEqual(len(launches), 2)
                    self.assertEqual(daemon.status()["state"], "ready")
                finally:
                    daemon.close()

    def test_daemon_stop_timeout_kills_process_and_resets_stopping(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            blend = root / "campus.blend"
            blend.write_bytes(b"BLENDER")
            cache = root / "cache"
            daemon = render_daemon.StreetviewRenderDaemon(
                blend, cache, blender_exe=sys.executable
            )

            class StuckThread:
                def __init__(self, release_on_kill: bool):
                    self.join_calls = []
                    self.alive = True
                    self.release_on_kill = release_on_kill

                def is_alive(self):
                    return self.alive

                def join(self, timeout=None):
                    self.join_calls.append(timeout)

            class StuckProc:
                def __init__(self, thread: StuckThread):
                    self.thread = thread
                    self.killed = False
                    self.waited = False

                def kill(self):
                    self.killed = True
                    if self.thread.release_on_kill:
                        self.thread.alive = False

                def wait(self, timeout=None):
                    self.waited = True
                    return 0

            # Case 1: thread still alive after first join -> kills proc and recovers cleanly
            t1 = StuckThread(release_on_kill=True)
            p1 = StuckProc(t1)
            with daemon._condition:
                daemon._thread = t1
                daemon._process = p1
                daemon.state = "rendering"
                daemon._stage = "rendering"
            st1 = daemon.stop()
            self.assertTrue(p1.killed)
            self.assertTrue(p1.waited)
            self.assertFalse(daemon._stopping)
            self.assertIsNone(daemon._thread)
            self.assertIsNone(daemon._process)
            self.assertEqual(st1["state"], "idle")
            self.assertEqual(t1.join_calls, [15, 5])

            # Case 2: extreme hang even after kill -> decouples thread, resets _stopping, no deadlock
            t2 = StuckThread(release_on_kill=False)
            p2 = StuckProc(t2)
            with daemon._condition:
                daemon._thread = t2
                daemon._process = p2
                daemon.state = "rendering"
                daemon._stage = "rendering"
            st2 = daemon.stop()
            self.assertTrue(p2.killed)
            self.assertFalse(daemon._stopping)
            self.assertIsNone(daemon._thread)
            self.assertIsNone(daemon._process)
            self.assertEqual(st2["state"], "idle")
            self.assertIn("脱钩", st2["error"])

            # Subsequent render must NOT hang because _stopping was cleared and _thread decoupled
            launches = []

            class QuickProc:
                def __init__(self):
                    self._exited = threading.Event()
                    r_fd, w_fd = os.pipe()
                    self.stdout = os.fdopen(r_fd, "rb", buffering=0)
                    self._writer = os.fdopen(w_fd, "wb", buffering=0)
                    self.stdin = self._Stdin(self)
                    self._writer.write(b'SVJSON:{"event":"ready","device":"OPTIX"}\n')
                    self._writer.flush()

                class _Stdin:
                    def __init__(self, proc):
                        self.proc = proc

                    def write(self, data: bytes):
                        msg = json.loads(data.decode("ascii"))
                        if msg.get("cmd") == "quit":
                            self.proc.kill()
                        elif msg.get("out_path"):
                            Path(msg["out_path"]).parent.mkdir(parents=True, exist_ok=True)
                            Path(msg["out_path"]).write_bytes(b"\xff\xd8OK")
                            self.proc._writer.write(
                                b"SVJSON:" + json.dumps({
                                    "event": "done", "id": msg["id"], "ok": True, "device": "OPTIX"
                                }).encode("ascii") + b"\n"
                            )
                            self.proc._writer.flush()

                    def flush(self):
                        pass

                    def close(self):
                        pass

                def poll(self):
                    return 0 if self._exited.is_set() else None

                def wait(self, timeout=None):
                    self._exited.wait(timeout=timeout or 2)
                    return 0

                def kill(self):
                    if not self._exited.is_set():
                        self._exited.set()
                        try:
                            self._writer.close()
                        except OSError:
                            pass

            def fake_popen(*args, **kwargs):
                p = QuickProc()
                launches.append(p)
                return p

            with mock.patch.object(render_daemon.subprocess, "Popen", side_effect=fake_popen):
                try:
                    res = daemon.render({"x": 12.0, "y": 24.0, "yaw_deg": 0.0})
                    self.assertTrue(res["ok"])
                    self.assertEqual(len(launches), 1)
                finally:
                    daemon.close()


class HelperTest(unittest.TestCase):
    def test_district_parsing(self):
        self.assertEqual(extract_l1.parse_districts("taishan"), ["taishan"])
        self.assertEqual(extract_l1.parse_districts("泰山, south"), ["taishan", "south"])
        self.assertEqual(extract_l1.parse_districts("泰山 南区"), ["taishan", "south"])
        with self.assertRaises(ValueError):
            extract_l1.parse_districts("不存在")

    def test_location_parsing(self):
        self.assertEqual(
            extract_l1._parse_location("+23.1601+113.3529/"), (23.1601, 113.3529))
        self.assertEqual(
            extract_l1._parse_location("23.1601, 113.3529"), (23.1601, 113.3529))
        self.assertEqual(
            extract_l1._parse_location("113.3529, 23.1601"), (23.1601, 113.3529))

    def test_default_fps(self):
        self.assertEqual(extract_l1.default_fps(None, 30), 0.5)
        self.assertEqual(extract_l1.default_fps(None, 60), 0.25)
        self.assertEqual(extract_l1.default_fps(None, 120, "walk"), 0.25)
        self.assertEqual(extract_l1.default_fps(None, 120, "bike"), 0.5)
        self.assertEqual(extract_l1.default_fps(None, 45, "walk"), 0.5)
        self.assertEqual(extract_l1.default_fps(1.5, 30), 1.5)
        with self.assertRaises(ValueError):
            extract_l1.default_fps(0, 30)

    def test_parse_keyframe_secs(self):
        self.assertEqual(extract_l1.parse_keyframe_secs("12.5,01:00,12.5", 100.0), [12.5, 60.0])
        self.assertEqual(extract_l1.parse_keyframe_secs(None, 100.0), [])
        with self.assertRaises(ValueError):
            extract_l1.parse_keyframe_secs("105", 100.0)

    def test_l2_frame_cap(self):
        effective, count = extract_l2.clamp_fps(0, 100, 1.0)
        self.assertEqual(count, 40)
        self.assertAlmostEqual(effective, 0.4)
        effective, count = extract_l2.clamp_fps(0.5, 3.5, 2.0)
        self.assertEqual(count, 6)
        self.assertEqual(effective, 2.0)


@unittest.skipUnless(FFMPEG and FFPROBE, "需要 ffmpeg 与 ffprobe")
class ExtractIntegrationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.catalog = common.load_campus_catalog()
        cls.temp = tempfile.TemporaryDirectory()
        cls.root = Path(cls.temp.name)
        cls.media = cls.root / "media"
        cls.media.mkdir()
        cls.local = cls.root / "local"
        cls.source = cls.media / "sample.mp4"
        result = subprocess.run([
            FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
            "-f", "lavfi", "-i", "testsrc=size=320x240:rate=10:duration=6",
            "-f", "lavfi", "-i", "sine=frequency=440:duration=6",
            "-c:v", "libx264", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-shortest", str(cls.source),
        ], capture_output=True, text=True, encoding="utf-8", errors="replace")
        if result.returncode != 0:
            raise unittest.SkipTest(f"合成测试视频失败：{result.stderr}")

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def test_l1_then_l2(self):
        video_id = "vid-202612-ts-eastfield-01"
        code = extract_l1.main([
            "--input", str(self.source),
            "--video-id", video_id,
            "--title", "泰山 · 合成测试环拍",
            "--districts", "taishan",
            "--local-dir", str(self.local),
            "--preview-video",
            "--ffmpeg", FFMPEG,
            "--ffprobe", FFPROBE,
        ])
        self.assertEqual(code, 0)
        manifest_path = self.local / "manifest.local.json"
        manifest = common.load_json_strict(manifest_path)
        entry = manifest["videos"][video_id]
        self.assertEqual(entry["media_relpath"], f"videos/{video_id}.mp4")
        self.assertEqual(entry["thumb_interval_sec"], 2.0)
        self.assertEqual(entry["duration_sec"], 6.0)
        self.assertEqual([item["t_sec"] for item in entry["thumb_files"]],
                         [0.0, 2.0, 4.0])
        self.assertEqual(entry["contact_sheets"],
                         [f"contact_sheets/{video_id}/sheet_01.jpg"])
        self.assertTrue((self.local / entry["media_relpath"]).is_file())
        for item in entry["thumb_files"]:
            path = self.local / item["relpath"]
            self.assertTrue(path.is_file())
            self.assertEqual(path.read_bytes()[:2], b"\xff\xd8")
        sheet = self.local / entry["contact_sheets"][0]
        self.assertTrue(sheet.is_file())
        self.assertEqual(sheet.read_bytes()[:2], b"\xff\xd8")
        candidate_path = self.local / "candidates" / f"{video_id}.candidates.json"
        candidate_text = candidate_path.read_text(encoding="utf-8")
        self.assertNotIn(str(self.root), candidate_text)
        self.assertIsNone(re.search(r"(?<!\d)(?:113|23)\.\d{3,}", candidate_text))
        candidate = json.loads(candidate_text)
        self.assertEqual(candidate["schema_version"], 2)
        self.assertFalse(candidate["gps_hint_used"])
        self.assertIn("taishan", candidate["districts"])
        self.assertTrue(candidate["intersections"])
        self.assertIn("start_xy", candidate["roads"][0])
        manifest_text = manifest_path.read_text(encoding="utf-8")
        self.assertNotIn(str(self.root), manifest_text)
        self.assertNotIn("OneDrive", manifest_text)
        draft = common.load_json_strict(
            self.local / "drafts" / f"{video_id}.draft.json")
        self.assertEqual(draft["schema_version"], 2)
        self.assertEqual(draft["track_source"], "ai_draft")
        errors, warnings = validate.validate_route(draft, self.catalog)
        self.assertEqual(errors, [])
        self.assertEqual(warnings, [])

        # 重跑 --no-preview-video 保留既有 media_relpath，且 --keyframe-sec 可精抽转弯原画帧
        code = extract_l1.main([
            "--input", str(self.source),
            "--video-id", video_id,
            "--title", "泰山 · 合成测试环拍",
            "--districts", "taishan",
            "--local-dir", str(self.local),
            "--no-preview-video",
            "--keyframe-sec", "1.5,4",
            "--ffmpeg", FFMPEG,
            "--ffprobe", FFPROBE,
        ])
        self.assertEqual(code, 0)
        manifest2 = common.load_json_strict(manifest_path)
        entry2 = manifest2["videos"][video_id]
        self.assertEqual(entry2["media_relpath"], f"videos/{video_id}.mp4")
        self.assertEqual([k["t_sec"] for k in entry2["keyframes"]], [1.5, 4.0])
        for kf in entry2["keyframes"]:
            kf_path = self.local / kf["relpath"]
            self.assertTrue(kf_path.is_file())
            self.assertEqual(kf_path.read_bytes()[:2], b"\xff\xd8")
        code = extract_l2.main([
            "--local-dir", str(self.local),
            "--video-id", video_id,
            "--site-id", "TS-013",
            "--start", "0.5",
            "--end", "3.5",
            "--fps", "2",
            "--dossier",
            "--ffmpeg", FFMPEG,
        ])
        self.assertEqual(code, 0)
        frames_dir = self.local / "l2_frames/TS-013"
        payload = common.load_json_strict(frames_dir / "frames.json")
        self.assertEqual(payload["frame_count"], 6)
        self.assertEqual(payload["effective_fps"], 2.0)
        self.assertEqual(payload["frames"][0]["t_sec"], 0.5)
        self.assertEqual(payload["frames"][-1]["t_sec"], 3.0)
        for frame in payload["frames"]:
            path = frames_dir / frame["relpath"]
            self.assertTrue(path.is_file())
            self.assertEqual(path.read_bytes()[:2], b"\xff\xd8")
        dossier = (self.local / "l2_dossiers/TS-013.md").read_text(encoding="utf-8")
        self.assertIn("永久/临时", dossier)
        self.assertIn("observed", dossier)
        self.assertNotIn(str(self.root), dossier)

    def test_same_path_input_preserves_original_without_preview_overwrite(self):
        video_id = "vid-202612-ts-samepath-01"
        local_same = self.root / "local_same"
        same_video = local_same / "videos" / f"{video_id}.mp4"
        same_video.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(self.source, same_video)
        before_sha = hashlib.sha256(same_video.read_bytes()).hexdigest()

        buf = io.StringIO()
        with mock.patch.object(
            extract_l1, "_make_preview",
            side_effect=AssertionError("同路径原片不得调用 _make_preview 覆写"),
        ), redirect_stdout(buf):
            code = extract_l1.main([
                "--input", str(same_video),
                "--video-id", video_id,
                "--title", "泰山 · 同路径防覆写原片测试",
                "--districts", "taishan",
                "--local-dir", str(local_same),
                "--ffmpeg", FFMPEG,
                "--ffprobe", FFPROBE,
            ])
        self.assertEqual(code, 0)
        after_sha = hashlib.sha256(same_video.read_bytes()).hexdigest()
        self.assertEqual(after_sha, before_sha)
        manifest = common.load_json_strict(local_same / "manifest.local.json")
        self.assertEqual(
            manifest["videos"][video_id]["media_relpath"],
            f"videos/{video_id}.mp4",
        )
        self.assertIn("已跳过转码并保留原片", buf.getvalue())


class SyncCatalogTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.catalog = common.load_campus_catalog()

    def _build_fixture(self, root: Path):
        media = root / "media_lib"
        routes = root / "routes"
        local = root / "local_work"
        (media / "walk_group").mkdir(parents=True)
        (media / "night_group").mkdir(parents=True)
        routes.mkdir(parents=True)
        (local / "videos").mkdir(parents=True)
        (local / "l2_frames" / "TS-901").mkdir(parents=True)
        (local / "l2_dossiers").mkdir(parents=True)

        # Synthetic media & photos (never touch real user directories)
        f_verified = media / "walk_group" / "campus tour (1).mp4"
        f_night = media / "night_group" / "evening_loop.mov"
        f_new = media / "walk_group" / "fresh_clip.mkv"
        p1 = media / "walk_group" / "snap_01.jpg"
        p2 = media / "walk_group" / "snap_02.png"
        f_verified.write_bytes(b"FAKE_MP4_A" * 20)
        f_night.write_bytes(b"FAKE_MOV_B" * 30)
        f_new.write_bytes(b"FAKE_MKV_C" * 10)
        p1.write_bytes(b"JPG1")
        p2.write_bytes(b"PNG2")

        route_v = make_route(self.catalog, "vid-202612-demo-walk-01")
        route_v["title"] = "泰山 · 合成核验步行测试"
        route_v["review_status"] = "human_verified"
        route_v["segments"][0]["rating"] = "excellent"
        route_v["segments"][0]["review_status"] = "human_verified"
        common.write_json_lf(routes / f"{route_v['video_id']}.json", route_v)

        route_n = make_v2(self.catalog, "vid-202612-demo-night-01")
        route_n["track"][1]["break_before"] = True
        route_n["title"] = "南区 · 合成夜景待核测试"
        route_n["capture_mode"] = "bike"
        route_n["time_of_day"] = "night"
        route_n["overall_quality"] = "night"
        seg_n = route_n["segments"][0]
        seg_n["time_of_day"] = "night"
        seg_n["quality"] = "night"
        seg_n["rating"] = "poor"
        seg_n["night_degraded"] = True
        seg_n["observations"] = [
            {
                "category": "lighting",
                "detail": "路段双侧路灯连续照明。",
                "certainty": "observed",
                "basis": "video_frame",
                "permanence": "permanent",
                "t_sec": 12.0,
            },
            {
                "category": "signage",
                "detail": "夜间逆光下牌匾小字无法辨认。",
                "certainty": "unreadable",
                "basis": "occluded_or_dark",
                "permanence": "permanent",
            },
        ]
        common.write_json_lf(routes / f"{route_n['video_id']}.json", route_n)

        common.write_json_lf(local / "source_map.local.json", {
            "schema_version": 1,
            "mappings": {
                "walk_group/campus tour (1).mp4": route_v["video_id"],
                "night_group/evening_loop.mov": route_n["video_id"],
                "night_group/gone_clip.mp4": "vid-202612-demo-missing-01",
            },
        })

        proxy = local / "videos" / f"{route_n['video_id']}.mp4"
        proxy.write_bytes(b"PROXY")
        common.write_json_lf(local / "manifest.local.json", {
            "schema_version": 1,
            "videos": {
                route_n["video_id"]: {
                    "media_relpath": f"videos/{route_n['video_id']}.mp4",
                    "thumb_files": [{"t_sec": 0.0, "relpath": "thumbs/t0.jpg"}],
                    "contact_sheets": ["contact_sheets/s1.jpg", "contact_sheets/s2.jpg"],
                    "duration_sec": 100.0,
                },
            },
        })
        common.write_json_lf(local / "l2_frames" / "TS-901" / "frames.json", {
            "schema_version": 1,
            "video_id": route_n["video_id"],
            "site_id": "TS-901",
            "start_sec": 10.0,
            "end_sec": 25.0,
            "frame_count": 15,
        })
        common.write_text_lf(
            local / "l2_dossiers" / "TS-901.md",
            f"# L2 建档模板 · TS-901\n\n- 视频：`{route_n['video_id']}`\n",
        )
        return media, routes, local, (f_verified, f_night, f_new, p1, p2)

    def test_sync_catalog_statuses_links_l2_and_idempotency(self):
        with tempfile.TemporaryDirectory() as temp:
            media, routes, local, raw_files = self._build_fixture(Path(temp))
            before_bytes = {p.name: p.read_bytes() for p in raw_files}

            res = sync_catalog.sync_catalog(
                media_root=media,
                routes_dir=routes,
                local_dir=local,
                generated_date="2026-12-29",
            )
            self.assertEqual(res["video_total"], 3)
            self.assertEqual(res["indexed_total"], 2)
            self.assertEqual(res["verified_total"], 1)
            self.assertEqual(res["unindexed_total"], 1)
            self.assertEqual(res["missing_total"], 1)
            self.assertEqual(res["photo_total"], 2)
            self.assertEqual(res["sidecar_total"], 3)
            self.assertEqual(res["physics_anomaly_total"], 1)
            self.assertEqual(res["actions"], {"create": 4})

            # Original videos and photos are strictly untouched
            for path in raw_files:
                self.assertEqual(path.read_bytes(), before_bytes[path.name])

            catalog_path = media / "视频索引与状态总览.md"
            self.assertTrue(catalog_path.is_file())
            self.assertNotIn(b"\r\n", catalog_path.read_bytes())
            catalog_text = catalog_path.read_text(encoding="utf-8")
            self.assertIn("✅ 已人工核验", catalog_text)
            self.assertIn("✅ 已标 L1（待人工核验 `unverified`）", catalog_text)
            self.assertIn("🆕 待入库", catalog_text)
            self.assertIn("⚠️ 原片缺失", catalog_text)
            self.assertIn("实拍照片 2 张", catalog_text)
            self.assertIn("`TS-901`", catalog_text)
            # URL encoding handles space and parentheses cleanly
            self.assertIn("walk_group/campus%20tour%20%281%29.md", catalog_text)
            self.assertNotIn("gone_clip.md", catalog_text)
            self.assertFalse((media / "night_group" / "gone_clip.md").exists())

            # Verified sidecar
            sc_v = media / "walk_group" / "campus tour (1).md"
            self.assertTrue(sc_v.is_file())
            sc_v_text = sc_v.read_text(encoding="utf-8")
            self.assertIn("../%E8%A7%86%E9%A2%91%E7%B4%A2%E5%BC%95%E4%B8%8E%E7%8A%B6%E6%80%81%E6%80%BB%E8%A7%88.md", sc_v_text)
            self.assertIn("泰山 · 合成核验步行测试", sc_v_text)
            self.assertIn("已人工核验", sc_v_text)
            self.assertIn("很好", sc_v_text)

            # Night sidecar with manifest assets, L2 dossier, unreadable & poor warnings
            sc_n = media / "night_group" / "evening_loop.md"
            sc_n_text = sc_n.read_text(encoding="utf-8")
            self.assertIn("缩略图 1 张", sc_n_text)
            self.assertIn("九宫格 2 张", sc_n_text)
            self.assertIn("代理视频已生成", sc_n_text)
            self.assertIn("`TS-901`（15 帧，含建档笔记）", sc_n_text)
            self.assertIn("无法辨认 / 建议补拍项", sc_n_text)
            self.assertIn("画质较差路段", sc_n_text)
            self.assertIn("夜景受限提醒", sc_n_text)

            # Unindexed sidecar includes intake reminder
            sc_new = media / "walk_group" / "fresh_clip.md"
            sc_new_text = sc_new.read_text(encoding="utf-8")
            self.assertIn("🆕 待入库", sc_new_text)
            self.assertIn("待入库提醒", sc_new_text)
            self.assertIn("extract_l1.py", sc_new_text)

            self.assertIn("Schema v2", sc_n_text)
            self.assertIn("物理异常红点明细", sc_n_text)
            self.assertIn("物理异常红点共 **1**", catalog_text)
            self.assertFalse((media / sync_catalog.ROADS_ARCHIVE_DIR).exists())

            # Second run is completely idempotent
            res2 = sync_catalog.sync_catalog(
                media_root=media,
                routes_dir=routes,
                local_dir=local,
                generated_date="2026-12-29",
            )
            self.assertEqual(res2["actions"], {"unchanged": 4})

    def test_sync_catalog_same_stem_collision_uses_ext_suffix(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            media = root / "media"
            routes = root / "routes"
            (media / "dup").mkdir(parents=True)
            routes.mkdir()
            (media / "dup" / "same_name.mp4").write_bytes(b"MP4")
            (media / "dup" / "same_name.mov").write_bytes(b"MOV")

            res = sync_catalog.sync_catalog(
                media_root=media,
                routes_dir=routes,
                generated_date="2026-12-29",
            )
            self.assertEqual(res["video_total"], 2)
            self.assertEqual(res["sidecar_total"], 2)
            self.assertTrue((media / "dup" / "same_name.mp4.md").is_file())
            self.assertTrue((media / "dup" / "same_name.mov.md").is_file())
            self.assertFalse((media / "dup" / "same_name.md").exists())
            cat_text = (media / "视频索引与状态总览.md").read_text(encoding="utf-8")
            self.assertIn("dup/same_name.mp4.md", cat_text)
            self.assertIn("dup/same_name.mov.md", cat_text)

    def test_sync_catalog_dry_run_and_explicit_source_map(self):
        with tempfile.TemporaryDirectory() as temp:
            media, routes, local, _ = self._build_fixture(Path(temp))
            buf = io.StringIO()
            with redirect_stdout(buf):
                code = sync_catalog.main([
                    "--media-root", str(media),
                    "--routes", str(routes),
                    "--local-dir", str(local),
                    "--dry-run",
                ])
            self.assertEqual(code, 0)
            self.assertIn("[DRY-RUN]", buf.getvalue())
            self.assertEqual(list(media.rglob("*.md")), [])

            # Explicit --source-map overrides default local map
            override_map = Path(temp) / "override.json"
            common.write_json_lf(override_map, {
                "walk_group/fresh_clip.mkv": "vid-202612-demo-walk-01",
            })
            res = sync_catalog.sync_catalog(
                media_root=media,
                routes_dir=routes,
                local_dir=local,
                source_map_path=override_map,
                generated_date="2026-12-29",
            )
            self.assertEqual(res["indexed_total"], 1)
            self.assertEqual(res["missing_total"], 0)
            self.assertIn(
                "vid-202612-demo-walk-01",
                (media / "walk_group" / "fresh_clip.md").read_text(encoding="utf-8"),
            )

            # Missing explicit --source-map fails with exit code 1
            err_buf = io.StringIO()
            with redirect_stderr(err_buf):
                bad_code = sync_catalog.main([
                    "--media-root", str(media),
                    "--routes", str(routes),
                    "--source-map", str(Path(temp) / "nope.json"),
                ])
            self.assertEqual(bad_code, 1)
            self.assertIn("找不到映射文件", err_buf.getvalue())

    def test_cleanup_only_marked_top_level_markdown(self):
        with tempfile.TemporaryDirectory() as temp:
            media, routes, local, _ = self._build_fixture(Path(temp))
            archive = media / sync_catalog.ROADS_ARCHIVE_DIR
            (archive / "子目录").mkdir(parents=True)
            marker = "由 tools/fieldwork/sync_catalog.py 于 2026-12-29 自动同步生成"
            generated = archive / "旧索引.md"
            common.write_text_lf(generated, marker)
            kept = {archive / "手记.md": "手工记录，提及 tools/fieldwork/sync_catalog.py",
                    archive / "原片.mp4": marker, archive / "子目录/手记.md": marker,
                    media / "个人记录.md": marker}
            for path, content in kept.items():
                common.write_text_lf(path, content)
            for dry_run in (True, False):
                result = sync_catalog.sync_catalog(media, routes, local, dry_run=dry_run)
                self.assertEqual(result["deleted_files"], [generated.relative_to(media).as_posix()])
                self.assertEqual(generated.exists(), dry_run)
                self.assertFalse(result["removed_road_archive_dir"])
                for path, content in kept.items():
                    self.assertEqual(path.read_bytes(), content.encode())

    def test_sync_catalog_source_contains_no_private_paths(self):
        base = Path(__file__).resolve().parent
        for fname in ("sync_catalog.py", "render_daemon.py", "build.py", "engine_overlay.py"):
            src = (base / fname).read_text(encoding="utf-8")
            self.assertIsNone(re.search(r"(?<![A-Za-z])[A-Za-z]:[/\\]", src), fname)
            self.assertNotIn("".join(("One", "Drive")), src, fname)


class EngineOverlayTest(unittest.TestCase):
    @staticmethod
    def _write_fake_glb_gz(path: Path, gltf: dict):
        import gzip
        import struct

        path.parent.mkdir(parents=True, exist_ok=True)
        body = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
        pad = (4 - (len(body) % 4)) % 4
        body += b" " * pad
        total = 12 + 8 + len(body)
        glb = struct.pack("<III", 0x46546C67, 2, total) + struct.pack("<II", len(body), 0x4E4F534A) + body
        path.write_bytes(gzip.compress(glb))

    @staticmethod
    def _load_worker_module():
        import importlib.util
        import types

        fake_bpy = types.SimpleNamespace(data=types.SimpleNamespace(), ops=types.SimpleNamespace(), context=types.SimpleNamespace())
        fake_mathutils = types.SimpleNamespace(Vector=object, Matrix=object)
        worker_path = Path(__file__).resolve().with_name("blender_streetview_worker.py")
        spec = importlib.util.spec_from_file_location("_test_sv_worker", worker_path)
        mod = importlib.util.module_from_spec(spec)
        with mock.patch.dict(sys.modules, {"bpy": fake_bpy, "mathutils": fake_mathutils}):
            spec.loader.exec_module(mod)
        return mod

    def test_coord_yaw_bounds_and_quantized_glb(self):
        self.assertEqual(engine_overlay.engine_to_blender_pos([0.0, -6.13, 0.0]), [0.0, 0.0, 0.0])
        self.assertEqual(engine_overlay.engine_to_blender_pos([0.0, 0.0, 0.0]), [0.0, 0.0, 6.13])
        self.assertEqual(engine_overlay.engine_to_blender_pos([433, 2.5, 482]), [433.0, -482.0, 8.63])
        self.assertEqual(
            engine_overlay.engine_bounds_to_blender_xy([[625.0, 1.0, 492.0], [806.0, 29.0, 550.0]]),
            [625.0, -550.0, 806.0, -492.0],
        )
        self.assertEqual(
            engine_overlay.engine_bounds_to_blender_xy([10, 20, 30, 40]),
            [10.0, -40.0, 30.0, -20.0],
        )
        with tempfile.TemporaryDirectory() as temp:
            glb = Path(temp) / "quant.glb.gz"
            self._write_fake_glb_gz(glb, {
                "asset": {"version": "2.0"},
                "scene": 0,
                "scenes": [{"nodes": [0]}],
                "nodes": [{"mesh": 0, "scale": [10, 20, 30], "translation": [5, 0, -4]}],
                "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}]}],
                "accessors": [{
                    "componentType": 5122,
                    "normalized": True,
                    "min": [-32767, 0, -32767],
                    "max": [32767, 32767, 32767],
                }],
            })
            local = engine_overlay.compute_glb_local_bounds(glb)
            self.assertIsNotNone(local)
            self.assertAlmostEqual(local[0][0], -5.0, places=3)
            self.assertAlmostEqual(local[1][0], 15.0, places=3)
            bxy = engine_overlay.local_glb_bounds_to_blender_xy(local, [100.0, 0.0, 50.0], yaw_rad=0.003)
            self.assertLess(bxy[0], 96.0)
            self.assertGreater(bxy[2], 114.0)

    def test_exclusions_base_skip_and_deterministic_fingerprint(self):
        for bad in ("workshop", "blue", "yellow", "cycle", "moped", "coach", "wagon",
                    "fastback", "hatch", "sedan", "so7", "hsCanopyTrike", "hsCanopyTrikeNear",
                    "wear-cen", "f76Arrow", "f76ArrowNear", "cove", "hn001", "bird", "huizeDetail"):
            self.assertTrue(engine_overlay.is_excluded_asset(bad), bad)
        for good in ("eastlab", "zijingspan", "eastapproach", "tsexpress", "zhuyuan", "hs17", "jsrf", "hsarch"):
            self.assertFalse(engine_overlay.is_excluded_asset(good), good)

        def build_fixture(root: Path) -> tuple[Path, Path]:
            eng = root / "engine"
            (eng / "public/models").mkdir(parents=True)
            (eng / "content/packs").mkdir(parents=True)
            (eng / "content/authoring/districts").mkdir(parents=True)
            (eng / "content/authoring/blender").mkdir(parents=True)
            (eng / "content/authoring/shop").mkdir(parents=True)
            kit = root / "Wushan-kit/Wushan"
            (kit / "r79").mkdir(parents=True)
            (kit / "r78").mkdir(parents=True)
            for name in ("huarui", "eastlab", "zijingspan", "eastapproach", "tsexpress",
                         "zhuyuan", "infobldg", "northfield", "ts13", "sichuang36", "blue", "hn001", "hs17"):
                self._write_fake_glb_gz(eng / "public/models" / f"{name}.glb.gz", {
                    "asset": {"version": "2.0"},
                    "scenes": [{"nodes": [0]}],
                    "nodes": [{"mesh": 0}],
                    "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}]}],
                    "accessors": [{"min": [-2, 0, -2], "max": [2, 3, 2]}],
                })
            common.write_json_lf(eng / "content/packs/campus.demo.json", {
                "id": "campus.demo",
                "models": {n: f"models/{n}.glb.gz" for n in (
                    "huarui", "eastlab", "zijingspan", "eastapproach", "tsexpress",
                    "zhuyuan", "infobldg", "northfield", "ts13", "sichuang36", "blue", "hn001", "hs17")},
                "entities": [
                    {"id": "d.huarui", "p": [-509, 0, 314], "view": {"kind": "model", "asset": "huarui"}},
                    {"id": "d.eastlab", "p": [0, 0, 0], "view": {"kind": "model", "asset": "eastlab"}},
                    {"id": "d.zijing", "p": [433, 0, 482], "view": {"kind": "model", "asset": "zijingspan"}},
                    {"id": "d.eastapproach", "p": [670, 0, 481], "view": {"kind": "model", "asset": "eastapproach"}},
                    {"id": "d.tsexpress", "p": [1102, 0, 645], "view": {"kind": "model", "asset": "tsexpress"}},
                    {"id": "d.zhuyuan", "p": [-212, 8, 283], "view": {"kind": "model", "asset": "zhuyuan"}},
                    {"id": "d.infobldg", "p": [-532, 10, 41], "view": {"kind": "model", "asset": "infobldg"}},
                    {"id": "d.northfield", "p": [618, 0, 265], "view": {"kind": "model", "asset": "northfield"}},
                    {"id": "d.ts13", "p": [0, 0, 0], "view": {"kind": "model", "asset": "ts13"}},
                    {"id": "d.sichuang36", "p": [895, -5, -223], "view": {"kind": "model", "asset": "sichuang36"}},
                    {"id": "d.hs17", "p": [-1039, 6.5, -384], "yaw": 0.003, "view": {"kind": "model", "asset": "hs17"}},
                    {"id": "v.blue", "p": [0, 0, 0], "ride": {}, "view": {"kind": "vehicle", "asset": "blue"}},
                    {"id": "p.hn001", "p": [87, 0.1, 468], "view": {"kind": "model", "asset": "hn001"}},
                ],
            })
            common.write_json_lf(eng / "content/authoring/districts/index.json", {
                "schema": 1,
                "sites": [
                    {"id": "south-huarui", "asset": "huarui", "codes": ["NQ-023"], "parcel": "693383712", "source": "00 · R79"},
                    {"id": "center-zhuyuan", "asset": "zhuyuan", "parcel": "986109451", "source": "校核.blend / R80 / 竹园"},
                    {"id": "center-info-building", "asset": "infobldg", "parcel": "614119185", "source": "infobldg_local.blend", "glbSHA256": "stale-index-sha"},
                    {"id": "taishan-northfield", "asset": "northfield", "codes": ["TS-013"], "source": "Fnw-quqi #59"},
                    {"id": "taishan-eastlab", "asset": "eastlab", "parcel": "205381523", "bounds": [[625, 1, 492], [806, 29, 550]]},
                    {"id": "qilin-sichuang36", "asset": "sichuang36", "parcel": "1159609640"},
                    {"id": "huashan-dorm-12-13", "asset": "hs17", "parcel": "613986275"},
                ],
            })
            common.write_json_lf(eng / "content/authoring/shop/index.json", {
                "schema": 1,
                "sites": [{"id": "ts-shop-13", "asset": "ts13", "parcel": "205502524"}],
            })
            common.write_json_lf(kit / "r79/Campus.json", {
                "base": "00 · R78 四区现场巡看",
                "zones": {"south": {"sites": ["south-huarui"]}, "taishan": {"sites": ["TS-013"]}},
            })
            common.write_json_lf(kit / "r78/Campus.json", {
                "sites": [
                    {"id": "center-zhuyuan", "pad": "986109451"},
                    {"id": "center-lib-info", "pad": "614119185"},
                    {"id": "ts-shop-13", "pad": "205502524"},
                ],
            })
            blend = kit / "r79/Campus.blend"
            blend.write_bytes(b"FAKE")
            return eng, blend

        with tempfile.TemporaryDirectory() as t1, tempfile.TemporaryDirectory() as t2:
            eng1, blend1 = build_fixture(Path(t1) / "a")
            eng2, blend2 = build_fixture(Path(t2) / "b")
            m1 = engine_overlay.build_overlay_manifest(eng1, blend1)
            m2 = engine_overlay.build_overlay_manifest(eng2, blend2)
            self.assertEqual(m1["fingerprint"], m2["fingerprint"])
            assets = {e["asset"] for e in m1["entries"]}
            self.assertTrue({"zijingspan", "eastapproach", "tsexpress", "zhuyuan", "sichuang36", "hs17"}.issubset(assets))
            self.assertNotIn("eastlab", assets)
            self.assertNotIn("infobldg", assets)
            self.assertNotIn("huarui", assets)
            self.assertNotIn("northfield", assets)
            self.assertNotIn("ts13", assets)
            self.assertNotIn("blue", assets)
            self.assertNotIn("hn001", assets)
            skipped_by_asset = {s["asset"]: s["reason"] for s in m1["skipped"]}
            self.assertEqual(skipped_by_asset["eastlab"], "base>=R60_contains:eastlab")
            self.assertEqual(skipped_by_asset["infobldg"], "in_prev_base_pad:614119185")

            # 无同名 .json 的文件名版本解析（如 Wushan-R74.4.blend -> base_rev=74）亦跳过 eastlab
            r74_blend = blend1.parent.parent / "Wushan-R74.4.blend"
            r74_blend.write_bytes(b"FAKE74")
            m_r74 = engine_overlay.build_overlay_manifest(eng1, r74_blend)
            self.assertEqual(m_r74["base_rev"], 74)
            self.assertNotIn("eastlab", {e["asset"] for e in m_r74["entries"]})

            # R78 底本直接通过 current_pads 跳过 infobldg，但仍保留 R80 center-zhuyuan
            r78_blend = blend1.parent.parent / "r78/Campus.blend"
            r78_blend.write_bytes(b"FAKE78")
            m_r78 = engine_overlay.build_overlay_manifest(eng1, r78_blend)
            self.assertNotIn("infobldg", {e["asset"] for e in m_r78["entries"]})
            self.assertIn("zhuyuan", {e["asset"] for e in m_r78["entries"]})

            # 真实磁盘 GLB 内容改动（即使索引 glbSHA256 未更新）必须改变指纹
            self._write_fake_glb_gz(eng1 / "public/models/zijingspan.glb.gz", {
                "asset": {"version": "2.0"},
                "scenes": [{"nodes": [0]}],
                "nodes": [{"mesh": 0}],
                "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}]}],
                "accessors": [{"min": [-3, 0, -2], "max": [3, 4, 2]}],
            })
            m1_changed = engine_overlay.build_overlay_manifest(eng1, blend1)
            self.assertNotEqual(m1["fingerprint"], m1_changed["fingerprint"])

            by_asset = {e["asset"]: e for e in m1["entries"]}
            self.assertEqual(by_asset["hs17"]["yaw_rad"], 0.003)
            self.assertTrue(by_asset["sichuang36"]["skip_parcel_hide"])

            # Hard protection & explicit hide checks
            self.assertTrue(engine_overlay.should_hide_object("紫荆桥 · 188244779", ["R79 · 桥隧与快速路"], 243.6, by_asset["zijingspan"]))
            self.assertFalse(engine_overlay.should_hide_object("华南快速 · 12", ["R79 · 桥隧与快速路"], 400.0, by_asset["zijingspan"]))
            self.assertFalse(engine_overlay.should_hide_object("紫荆桥 · 188244779", ["EngineOverlay · district.zijing.span"], 243.6, by_asset["zijingspan"]))
            self.assertFalse(engine_overlay.should_hide_object("校园车行道", ["R74 · 道路"], 3260.0, by_asset["zijingspan"]))
            self.assertFalse(engine_overlay.should_hide_object("住宅 ｜ 1159609640", ["现场 / 启林南 36 栋"], 60.0, by_asset["sichuang36"]))
            self.assertTrue(engine_overlay.should_hide_object("屋面25 ｜ 住宅 ｜ 613986275", ["默认"], 30.0, by_asset["hs17"]))

    def test_hysteresis_load_unload_and_hide_ref_tracker(self):
        self.assertEqual(engine_overlay.DEFAULT_RADIUS_M, 350.0)
        self.assertEqual(engine_overlay.DEFAULT_UNLOAD_RADIUS_M, 500.0)
        self.assertEqual(engine_overlay.parse_revision_from_filename("Wushan-R74.4"), 74)
        self.assertEqual(engine_overlay.parse_revision_from_filename("campus_r78"), 78)
        entries = [
            {"id": "a", "bounds_xy": [-10, -10, 10, 10]},
            {"id": "b", "bounds_xy": [420, -10, 440, 10]},
        ]
        # 340m 内加载 a，410m 外暂不加载 b
        to_load, to_unload = engine_overlay.plan_overlay_changes(entries, {}, 0.0, 0.0)
        self.assertEqual([e["id"] for e in to_load], ["a"])
        self.assertEqual(to_unload, [])
        loaded = {"a": entries[0]["bounds_xy"]}
        # 位于 350~500m 滞回带（x=450，距 a 右沿 440m）：不卸载 a，加载 b
        to_load, to_unload = engine_overlay.plan_overlay_changes(entries, loaded, 450.0, 0.0)
        self.assertEqual([e["id"] for e in to_load], ["b"])
        self.assertEqual(to_unload, [])
        loaded["b"] = entries[1]["bounds_xy"]
        # 超过 500m（x=520，距 a 右沿 510m）：卸载 a，保留 b
        to_load, to_unload = engine_overlay.plan_overlay_changes(entries, loaded, 520.0, 0.0)
        self.assertEqual(to_load, [])
        self.assertEqual(to_unload, ["a"])

        tracker = engine_overlay.HideRefTracker()
        self.assertTrue(tracker.hide("a", "old_shared"))
        self.assertTrue(tracker.hide("a", "old_only_a"))
        self.assertFalse(tracker.hide("b", "old_shared"))
        self.assertEqual(tracker.hidden_count, 2)
        # 卸载 a 时仅恢复 old_only_a，old_shared 因 b 仍活跃保持隐藏
        self.assertEqual(tracker.release("a"), ["old_only_a"])
        self.assertTrue(tracker.is_hidden("old_shared"))
        self.assertFalse(tracker.is_hidden("old_only_a"))
        # 卸载 b 后 old_shared 引用归零恢复
        self.assertEqual(tracker.release("b"), ["old_shared"])
        self.assertEqual(tracker.hidden_count, 0)

    def test_daemon_cache_fingerprint_cli_and_worker_ground(self):
        params = {"x": 120.0, "y": -85.0, "yaw_deg": 45.0}
        k_plain = render_daemon.render_cache_key(params)
        self.assertEqual(k_plain, render_daemon.render_cache_key(params, scene_fingerprint=None))
        self.assertEqual(k_plain, render_daemon.render_cache_key(params, scene_fingerprint=""))
        k_a = render_daemon.render_cache_key(params, scene_fingerprint="fp-aaa")
        k_b = render_daemon.render_cache_key(params, scene_fingerprint="fp-bbb")
        self.assertNotEqual(k_plain, k_a)
        self.assertNotEqual(k_a, k_b)

        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            blend = root / "Campus.blend"
            blend.write_bytes(b"BLENDER")
            cache = root / "cache"
            manifest = cache / "overlay_manifest.json"
            common.write_json_lf(manifest, {
                "schema_version": 1,
                "fingerprint": "abc123def456",
                "entry_count": 2,
                "engine_dir": str(root / "engine"),
                "entries": [],
            })
            daemon = render_daemon.StreetviewRenderDaemon(
                blend, cache, blender_exe=sys.executable, overlay_manifest=manifest,
            )
            try:
                st = daemon.status()
                self.assertTrue(st["overlay_enabled"])
                self.assertEqual(st["overlay_count"], 2)
                self.assertEqual(st["overlay_fingerprint"], "abc123def456")
                self.assertIsNotNone(daemon.scene_fingerprint)
                captured = {}

                def fake_popen(cmd, **kwargs):
                    captured["cmd"] = cmd
                    raise OSError("stop")

                with mock.patch.object(render_daemon.subprocess, "Popen", side_effect=fake_popen):
                    with self.assertRaises(OSError):
                        daemon._session(daemon._stop_epoch)
                self.assertIn("--engine-overlay", captured["cmd"])
                self.assertIn(str(manifest.resolve()), captured["cmd"])
            finally:
                daemon.close()

            out = root / "out"
            routes = root / "routes"
            with mock.patch.object(build, "_LocalHTTPServer") as server, redirect_stdout(io.StringIO()):
                code = build.main([
                    "--out", str(out), "--serve", "4387",
                    "--routes", str(routes), "--routes-dir", str(routes),
                    "--blend-file", str(blend),
                    "--streetview-cache", str(cache),
                    "--engine-overlay-dir", "",
                ])
            self.assertEqual(code, 0)
            disabled_daemon = server.call_args.args[1].keywords["streetview_daemon"]
            self.assertFalse(disabled_daemon.status()["overlay_enabled"])

        worker = self._load_worker_module()
        self.assertEqual(worker.parse_args(["blender", "--", "--engine-overlay", "m.json"])["engine_overlay"], "m.json")
        self.assertIsNone(worker.parse_args(["blender", "--"])["engine_overlay"])
        for ground_name in (
            "zijing_0_mineral", "eastapproach_0_paving", "eastapproach_0_mineral",
            "eastapproach_0_slope", "express_yard_matte", "express_hall_matte",
            "hsarch-613986242-0", "hsarch-banks",
        ):
            self.assertTrue(worker.is_ground(type("O", (), {"name": ground_name})()), ground_name)
        for non_ground in (
            "zijing_0_foliage", "zijing_0_light", "zijing_0_steel", "zijing_0_enamel",
            "eastapproach_0_metal", "eastapproach_0_brick", "express_tent_篷布",
            "express_tent_遮光网", "hsbank", "archives", "华南农业大学档案馆",
        ):
            self.assertFalse(worker.is_ground(type("O", (), {"name": non_ground})()), non_ground)


if __name__ == "__main__":
    unittest.main(verbosity=2)
