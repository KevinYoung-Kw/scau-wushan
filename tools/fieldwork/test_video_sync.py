# SPDX-License-Identifier: MIT
"""五山实拍视频同步、预览片 CFR/GOP 与全自动时间纠偏专项单元测试。"""

from __future__ import annotations

import copy
import datetime as dt
import io
import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
import textwrap
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))

import common
import extract_l1
import sync_timing
import validate

try:
    import numpy as _NP
    from scipy import ndimage as _NDIMAGE
except ImportError:
    _NP = None
    _NDIMAGE = None


NODE = shutil.which("node")
FIELDWORK_DIR = Path(__file__).resolve().parent
WEB_DIR = FIELDWORK_DIR / "web"


def _run_node_esm(script: str) -> dict:
    """在 Node ESM 模式下执行测试脚本并解析末尾 JSON 输出。"""
    proc = subprocess.run(
        [NODE, "--input-type=module", "-e", script],
        cwd=str(common.REPO_ROOT),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if proc.returncode != 0:
        raise AssertionError(
            f"Node ESM 测试失败 (exit={proc.returncode}):\n"
            f"STDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}"
        )
    lines = [line.strip() for line in proc.stdout.splitlines() if line.strip()]
    if not lines:
        return {}
    return json.loads(lines[-1])


def _make_v2_route(
    catalog: dict,
    *,
    video_id: str = "vid-202612-sync-unit-01",
    capture_mode: str = "bike",
    duration_sec: float = 40.0,
    track: list[dict] | None = None,
    segments: list[dict] | None = None,
) -> dict:
    road = next(iter(catalog["roads_by_id"].values()))
    district_id = road["district_id"]
    if track is None:
        track = [
            {"t_sec": 0.0, "xy": [0.0, 0.0], "label": "起点", "certainty": "observed"},
            {"t_sec": 10.0, "xy": [40.0, 0.0]},
            {"t_sec": 20.0, "xy": [80.0, 0.0], "label": "中点", "certainty": "observed"},
            {"t_sec": 30.0, "xy": [120.0, 0.0]},
            {"t_sec": 40.0, "xy": [160.0, 0.0], "label": "终点", "certainty": "observed"},
        ]
    if segments is None:
        half = round(duration_sec / 2.0, 1)
        segments = [
            {
                "seg_idx": 0,
                "t_start": 0.0,
                "t_end": half,
                "label": "前半段直道",
                "time_of_day": "day",
                "quality": "day_clear",
                "rating": "good",
                "night_degraded": False,
                "visible_buildings": [],
                "permanent_summary": "双车道沥青校道，两侧有行道树。",
                "observations": [
                    {
                        "category": "road_surface",
                        "detail": "沥青路面平整，路缘石连续。",
                        "certainty": "observed",
                        "basis": "video_frame",
                        "permanence": "permanent",
                        "t_sec": round(half * 0.5, 1),
                    }
                ],
                "review_status": "unverified",
            },
            {
                "seg_idx": 1,
                "t_start": half,
                "t_end": duration_sec,
                "label": "后半段直道",
                "time_of_day": "day",
                "quality": "day_clear",
                "rating": "good",
                "night_degraded": False,
                "visible_buildings": [],
                "permanent_summary": "沥青直道接路口斑马线。",
                "observations": [
                    {
                        "category": "roadside_facility",
                        "detail": "路侧有连续金属护栏与照明灯杆。",
                        "certainty": "observed",
                        "basis": "video_frame",
                        "permanence": "permanent",
                        "t_sec": round(half + (duration_sec - half) * 0.5, 1),
                    }
                ],
                "review_status": "unverified",
            },
        ]
    return {
        "schema_version": 2,
        "edit_version": 1,
        "track_source": "human_edit",
        "video_id": video_id,
        "title": "五山 · 视频同步单元测试路线",
        "captured_month": "2026-12",
        "duration_sec": duration_sec,
        "districts": [district_id],
        "capture_mode": capture_mode,
        "time_of_day": "day",
        "overall_quality": "day_clear",
        "review_status": "unverified",
        "gps_anchor_note": "路线按沿途地标校准，仅含校内平面米制坐标。",
        "track": track,
        "segments": segments,
        "sources_and_license": {
            "road_basis": (
                "src/campus/terrain74/inputs/geo/base.json + "
                "docs/progress/districts/roads.csv"
            ),
            "license": "CC-BY-4.0",
        },
    }


@unittest.skipUnless(NODE, "需要 node 运行前端 ESM 逻辑单测")
class FrontendStreetviewSyncTest(unittest.TestCase):
    """前端 streetview.js 与 compare.js 同步与几何核心逻辑单测（via Node ESM）。"""

    def test_blocked_edges_and_sample_track_pose_severity(self):
        sv_url = (WEB_DIR / "streetview.js").resolve().as_uri()
        script = textwrap.dedent(f"""
            import assert from 'node:assert/strict';
            import {{ blockedTrackEdges, sampleTrackPose }} from {json.dumps(sv_url)};

            // 1) soft_warn (SPARSE_GAP / OVERSPEED / TELEPORT_JUMP) 不断插值
            const softRoute = {{
              capture_mode: 'bike',
              duration_sec: 100,
              track: [
                {{ t_sec: 0, xy: [0, 0] }},
                {{ t_sec: 40, xy: [100, 0] }},
                {{ t_sec: 42, xy: [150, 0] }},
                {{ t_sec: 43, xy: [220, 0] }},
              ],
              physics_anomalies: [
                {{ kind: 'SPARSE_GAP', index: 1, severity: 'soft_warn', t0: 0, t1: 40 }},
                {{ kind: 'OVERSPEED', index: 2, severity: 'soft_warn', t0: 40, t1: 42 }},
                {{ kind: 'TELEPORT_JUMP', index: 3, t0: 42, t1: 43 }},
              ],
            }};
            const softBlocked = blockedTrackEdges(softRoute);
            assert.equal(softBlocked.size, 0, 'soft_warn 不应阻断任何边');

            const midSparse = sampleTrackPose(softRoute, 20);
            assert.ok(Math.abs(midSparse.center_xy[0] - 50) < 1e-6, 'SPARSE_GAP 应平滑插值');
            assert.equal(midSparse.onAnomaly, true);

            const midOverspeed = sampleTrackPose(softRoute, 41);
            assert.ok(Math.abs(midOverspeed.center_xy[0] - 125) < 1e-6, 'OVERSPEED 应平滑插值');

            const midTeleport = sampleTrackPose(softRoute, 42.5);
            assert.ok(Math.abs(midTeleport.center_xy[0] - 185) < 1e-6, 'TELEPORT_JUMP(soft_warn) 应平滑插值');

            // 2) hard_break / OUT_OF_BOUNDS / 有效 break_before 正确截断；dt===0 的 break_before 不截断
            const hardRoute = {{
              capture_mode: 'walk',
              duration_sec: 60,
              track: [
                {{ t_sec: 0, xy: [0, 0] }},
                {{ t_sec: 10, xy: [20, 0] }},
                {{ t_sec: 20, xy: [200, 0], break_before: true }},
                {{ t_sec: 20, xy: [201, 0], break_before: true }},
                {{ t_sec: 30, xy: [99999, 99999] }},
                {{ t_sec: 40, xy: [240, 0] }},
                {{ t_sec: 50, xy: [260, 0] }},
              ],
              physics_anomalies: [
                {{ kind: 'OUT_OF_BOUNDS', index: 4, severity: 'hard_break', t0: 20, t1: 30 }},
                {{ kind: 'CUSTOM_HARD', index: 6, severity: 'hard_break', t0: 40, t1: 50 }},
              ],
            }};
            const hardBlocked = blockedTrackEdges(hardRoute);
            assert.ok(hardBlocked.has(2), 'dt>0 的 break_before 应阻断边 2');
            assert.ok(!hardBlocked.has(3), 'dt===0 的 break_before 不应阻断边 3');
            assert.ok(hardBlocked.has(4) && hardBlocked.has(5), 'OUT_OF_BOUNDS 应同时阻断入边 4 与出边 5');
            assert.ok(hardBlocked.has(6), '显式 hard_break 应阻断边 6');

            // 截断边内部不应线性插值，而是吸附到近端端点并标记 onAnomaly
            const pBreakEarly = sampleTrackPose(hardRoute, 12);
            assert.equal(pBreakEarly.center_xy[0], 20);
            assert.equal(pBreakEarly.onAnomaly, true);
            const pBreakLate = sampleTrackPose(hardRoute, 18);
            assert.equal(pBreakLate.center_xy[0], 200);
            assert.equal(pBreakLate.onAnomaly, true);

            console.log(JSON.stringify({{ ok: true, blocked: [...hardBlocked].sort() }}));
        """)
        out = _run_node_esm(script)
        self.assertTrue(out["ok"])
        self.assertEqual(out["blocked"], [2, 4, 5, 6])

    def test_lerp_angle_deg_shortest_arc(self):
        sv_url = (WEB_DIR / "streetview.js").resolve().as_uri()
        script = textwrap.dedent(f"""
            import assert from 'node:assert/strict';
            import {{ lerpAngleDeg }} from {json.dumps(sv_url)};

            // 355° -> 5° 最短弧为 +10°，中点为 0°
            assert.ok(Math.abs(lerpAngleDeg(355, 5, 0.5)) < 1e-9);
            assert.ok(Math.abs(lerpAngleDeg(355, 5, 0.25) - (-2.5)) < 1e-9);
            assert.ok(Math.abs(lerpAngleDeg(355, 5, 0.75) - 2.5) < 1e-9);

            // 5° -> 355° 最短弧为 -10°，中点为 0°
            assert.ok(Math.abs(lerpAngleDeg(5, 355, 0.5)) < 1e-9);
            assert.ok(Math.abs(lerpAngleDeg(5, 355, 0.25) - 2.5) < 1e-9);

            // 175° -> -175° 最短弧经 ±180°
            assert.ok(Math.abs(Math.abs(lerpAngleDeg(175, -175, 0.5)) - 180) < 1e-9);

            console.log(JSON.stringify({{ ok: true }}));
        """)
        out = _run_node_esm(script)
        self.assertTrue(out["ok"])

    def test_compute_right_lane_offset_geometry_and_clamps(self):
        sv_url = (WEB_DIR / "streetview.js").resolve().as_uri()
        script = textwrap.dedent(f"""
            import assert from 'node:assert/strict';
            import {{ computeRightLaneOffset, sampleTrackPose }} from {json.dumps(sv_url)};

            // 1) 未知路宽上限：bike/mixed 钳制为 1.4m，walk 钳制为 1.0m
            const unknownBike = computeRightLaneOffset({{ captureMode: 'bike', yawDeg: 90 }});
            assert.ok(Math.abs(unknownBike.dx - 1.4) < 1e-9, '未知路宽向北骑行应偏 +X 1.4m');
            assert.ok(Math.abs(unknownBike.dy) < 1e-9);
            assert.ok(Math.abs(unknownBike.offset_m - 1.4) < 1e-9);

            const unknownWalk = computeRightLaneOffset({{ captureMode: 'walk', yawDeg: 0 }});
            assert.ok(Math.abs(unknownWalk.dx) < 1e-9);
            assert.ok(Math.abs(unknownWalk.dy - (-1.0)) < 1e-9, '未知路宽向东步行应偏 -Y 1.0m');
            assert.ok(Math.abs(unknownWalk.offset_m - 1.0) < 1e-9);

            // 2) 已知宽路（8.0m -> 0.28*8=2.24m > base）：按满额 base 偏移
            const wideBike = computeRightLaneOffset({{ captureMode: 'bike', yawDeg: 90, roadWidthM: 8.0 }});
            assert.ok(Math.abs(wideBike.dx - 1.6) < 1e-9, '宽路向北骑行应偏 +X 1.6m');
            const wideWalk = computeRightLaneOffset({{ captureMode: 'walk', yawDeg: 0, roadWidthM: 8.0 }});
            assert.ok(Math.abs(wideWalk.dy - (-1.2)) < 1e-9, '宽路向东步行应偏 -Y 1.2m');

            // 3) 窄路宽度 <= 0.28 * width 钳制
            const narrow = computeRightLaneOffset({{ captureMode: 'bike', yawDeg: 90, roadWidthM: 3.0 }});
            assert.ok(narrow.offset_m <= 0.28 * 3.0 + 1e-9);
            assert.ok(Math.abs(narrow.offset_m - 0.84) < 1e-9);

            // 4) 弯道衰减：<=35° 满额，35°..110° 线性衰减，>=110° 与 180° 掉头归零
            const straight = computeRightLaneOffset({{ captureMode: 'bike', yawDeg: 90, roadWidthM: 8.0, turnDeg: 35 }});
            const midTurn = computeRightLaneOffset({{ captureMode: 'bike', yawDeg: 90, roadWidthM: 8.0, turnDeg: 72.5 }});
            const cutoffTurn = computeRightLaneOffset({{ captureMode: 'bike', yawDeg: 90, roadWidthM: 8.0, turnDeg: 110 }});
            const uturn = computeRightLaneOffset({{ captureMode: 'bike', yawDeg: 90, roadWidthM: 8.0, turnDeg: 180 }});
            assert.ok(Math.abs(straight.offset_m - 1.6) < 1e-9);
            assert.ok(Math.abs(midTurn.offset_m - 0.8) < 1e-9, '72.5° 中点应衰减至 0.5x');
            assert.deepEqual(cutoffTurn, {{ dx: 0, dy: 0, offset_m: 0 }});
            assert.deepEqual(uturn, {{ dx: 0, dy: 0, offset_m: 0 }});

            // 5) fixed_pan 与原地停留 (moving: false) 归零
            const fixedPan = computeRightLaneOffset({{ captureMode: 'fixed_pan', yawDeg: 90, roadWidthM: 8.0 }});
            const stopped = computeRightLaneOffset({{ captureMode: 'bike', yawDeg: 90, roadWidthM: 8.0, moving: false }});
            assert.deepEqual(fixedPan, {{ dx: 0, dy: 0, offset_m: 0 }});
            assert.deepEqual(stopped, {{ dx: 0, dy: 0, offset_m: 0 }});

            // 6) 跨段宽度平滑插值：起点窄路 3.0m (0.84m) -> 终点宽路 10.0m (1.6m) 线性过渡无跳变
            const widthTransitionRoute = {{
              capture_mode: 'bike',
              duration_sec: 20,
              track: [
                {{ t_sec: 0, xy: [0, 0], road_width_m: 3.0 }},
                {{ t_sec: 20, xy: [100, 0], road_width_m: 10.0 }},
              ],
            }};
            const p0 = sampleTrackPose(widthTransitionRoute, 0);
            const p25 = sampleTrackPose(widthTransitionRoute, 5);
            const p50 = sampleTrackPose(widthTransitionRoute, 10);
            const p75 = sampleTrackPose(widthTransitionRoute, 15);
            const p100 = sampleTrackPose(widthTransitionRoute, 20);
            assert.ok(Math.abs(p0.lane_offset_m - 0.84) < 1e-6);
            assert.ok(Math.abs(p25.lane_offset_m - (0.84 + (1.6 - 0.84) * 0.25)) < 1e-6);
            assert.ok(Math.abs(p50.lane_offset_m - (0.84 + (1.6 - 0.84) * 0.50)) < 1e-6);
            assert.ok(Math.abs(p75.lane_offset_m - (0.84 + (1.6 - 0.84) * 0.75)) < 1e-6);
            assert.ok(Math.abs(p100.lane_offset_m - 1.6) < 1e-6);

            // 7) 180° 折返掉头点处偏移归零
            const uturnRoute = {{
              capture_mode: 'bike',
              duration_sec: 20,
              track: [
                {{ t_sec: 0, xy: [0, 0], road_width_m: 8.0 }},
                {{ t_sec: 10, xy: [50, 0], road_width_m: 8.0 }},
                {{ t_sec: 20, xy: [0, 0], road_width_m: 8.0 }},
              ],
            }};
            const apex = sampleTrackPose(uturnRoute, 10);
            assert.equal(apex.lane_offset_m, 0, '180° 掉头顶点偏移必须归零');
            assert.deepEqual(apex.xy, apex.center_xy);

            console.log(JSON.stringify({{ ok: true }}));
        """)
        out = _run_node_esm(script)
        self.assertTrue(out["ok"])

    def test_update_at_time_and_sync_from_video_time_no_reverse_seek_and_throttle(self):
        sv_url = (WEB_DIR / "streetview.js").resolve().as_uri()
        script = textwrap.dedent(f"""
            import assert from 'node:assert/strict';

            // 构造最小 DOM / Window / Performance 桩，验证 StreetviewWorkbench 播放同步、死区、终帧补发与 play() 拒绝保护
            let fakeNow = 1000;
            let rafCalls = 0;
            let cafCalls = 0;
            globalThis.performance = {{ now: () => fakeNow }};
            globalThis.requestAnimationFrame = () => {{ rafCalls += 1; return rafCalls; }};
            globalThis.cancelAnimationFrame = () => {{ cafCalls += 1; }};

            function makeEl(id = '') {{
              const attrs = new Map();
              const classes = new Set();
              return {{
                id,
                hidden: false,
                disabled: false,
                textContent: '',
                title: '',
                value: '0',
                min: '0',
                max: '100',
                step: '0.1',
                dataset: {{}},
                style: {{ setProperty() {{}} }},
                parentElement: {{ classList: {{ add() {{}}, remove() {{}} }} }},
                classList: {{
                  add(c) {{ classes.add(c); }},
                  remove(c) {{ classes.delete(c); }},
                  toggle(c, on) {{ if (on) classes.add(c); else classes.delete(c); }},
                }},
                setAttribute(k, v) {{ attrs.set(k, String(v)); }},
                getAttribute(k) {{ return attrs.get(k); }},
                hasAttribute(k) {{ return attrs.has(k); }},
                removeAttribute(k) {{ attrs.delete(k); }},
                addEventListener() {{}},
                querySelectorAll() {{ return []; }},
                replaceChildren() {{}},
                append() {{}},
                prepend() {{}},
              }};
            }}
            const domMap = new Map();
            globalThis.document = {{
              getElementById(id) {{
                if (!domMap.has(id)) domMap.set(id, makeEl(id));
                return domMap.get(id);
              }},
              createElement(tag) {{ return makeEl(tag); }},
              addEventListener() {{}},
            }};
            globalThis.window = {{
              location: {{ origin: 'http://127.0.0.1:8000', hostname: '127.0.0.1' }},
              addEventListener() {{}},
            }};

            const {{ StreetviewWorkbench }} = await import({json.dumps(sv_url)});
            const route = {{
              video_id: 'vid-202612-unit-01',
              title: '单元测试路线',
              capture_mode: 'bike',
              duration_sec: 100,
              track: [
                {{ t_sec: 0, xy: [0, 0] }},
                {{ t_sec: 100, xy: [100, 0] }},
              ],
              segments: [
                {{ seg_idx: 0, t_start: 0, t_end: 100, time_of_day: 'day', quality: 'day_clear', rating: 'good', permanent_summary: '测试' }},
              ],
            }};
            const wb = new StreetviewWorkbench({{
              map: {{ timeMode: 'day', setCameraPose() {{}}, screen: () => [200, 200], w: 400, h: 400, followPoint() {{}} }},
              routesById: new Map([[route.video_id, route]]),
              local: {{}},
              compare: {{ manifest: null }},
            }});
            wb.open = true;
            wb.ready = true;
            wb.follow = true;
            wb.cycles = false;
            document.getElementById('sv-progress-card').hidden = true;
            wb.target = {{
              route,
              passes: [],
              pass: null,
              tSec: 0,
              t_sec: 0,
              pose: null,
              yawOffsetDeg: 0,
              pitchOffsetDeg: 0,
              label: route.title,
            }};
            wb.video = {{
              hidden: false,
              readyState: 4,
              duration: 100,
              currentTime: 0,
              paused: true,
              pause() {{ this.paused = true; }},
            }};

            let seekCalls = 0;
            const origSeek = wb.seekVideoTo.bind(wb);
            wb.seekVideoTo = second => {{ seekCalls += 1; return origSeek(second); }};

            let teleportCalls = [];
            wb.postEngine = payload => {{
              if (payload?.type === 'wushan.streetview.teleport') teleportCalls.push(payload);
              return true;
            }};

            // A) updateAtTime(..., {{ syncMedia: false }}) 绝不调用 seekVideoTo
            wb.updateAtTime(5.0, true, {{ syncMedia: false }});
            assert.equal(seekCalls, 0, 'syncMedia:false 不得触发 seekVideoTo');

            // B) 播放期间 syncFromVideoTime 绝不反向调用 seekVideoTo，且首次立刻触发 teleport
            fakeNow = 1000;
            wb.syncFromVideoTime(10.0);
            assert.equal(seekCalls, 0, 'syncFromVideoTime 播放期绝不得反向 seekVideoTo');
            assert.equal(teleportCalls.length, 1, '首次 syncFromVideoTime 应发送一次 teleport');

            // C) 65ms 节流测试：间隔 40ms (<65ms) 即使位移很大也不得发送
            fakeNow = 1040;
            wb.syncFromVideoTime(20.0);
            assert.equal(seekCalls, 0);
            assert.equal(teleportCalls.length, 1, '<65ms 节流窗口内不得重复 teleport');

            // D) 超过 65ms 且位移 >= 0.1m -> 放行发送
            fakeNow = 1070;
            wb.syncFromVideoTime(21.0);
            assert.equal(seekCalls, 0);
            assert.equal(teleportCalls.length, 2, '>=65ms 且位移 >=0.1m 应发送 teleport');

            // E) 超过 65ms 但位移 < 0.1m 且偏航/俯仰变化 < 0.8° -> 死区拦截
            fakeNow = 1200;
            wb.syncFromVideoTime(21.08); // 位移 0.08m < 0.1m，航向 0° 不变
            assert.equal(teleportCalls.length, 2, '<0.1m & <0.8° 死区应拦截 teleport');

            // F) 超过 65ms 且位移 >= 0.1m -> 突破位置死区放行
            fakeNow = 1300;
            wb.syncFromVideoTime(21.12); // 相对上次 lastSent (21.0) 位移 0.12m >= 0.1m
            assert.equal(teleportCalls.length, 3, '>=0.1m 应突破位置死区');

            // G) 偏航角变化 < 0.8° 仍被死区拦截；>= 0.8° 则放行
            fakeNow = 1400;
            wb.viewAdjustment = {{ yaw_deg: 0.5, pitch_deg: 0 }};
            wb.syncFromVideoTime(21.121);
            assert.equal(teleportCalls.length, 3, '偏航变化 0.5° (<0.8°) 应被死区拦截');

            fakeNow = 1500;
            wb.viewAdjustment = {{ yaw_deg: 0.9, pitch_deg: 0 }};
            wb.syncFromVideoTime(21.122);
            assert.equal(teleportCalls.length, 4, '偏航变化 0.9° (>=0.8°) 应突破角度死区');

            // H) 俯仰角变化 < 0.8° 拦截；>= 0.8° 放行
            fakeNow = 1600;
            wb.viewAdjustment = {{ yaw_deg: 0.9, pitch_deg: 0.5 }};
            wb.syncFromVideoTime(21.123);
            assert.equal(teleportCalls.length, 4, '俯仰变化 0.5° (<0.8°) 应被死区拦截');

            fakeNow = 1700;
            wb.viewAdjustment = {{ yaw_deg: 0.9, pitch_deg: 0.95 }};
            wb.syncFromVideoTime(21.124);
            assert.equal(teleportCalls.length, 5, '俯仰变化 0.95° (>=0.8°) 应突破角度死区');
            assert.equal(seekCalls, 0, '全程 syncFromVideoTime 不得调用 seekVideoTo');

            // I) 暂停时 flushPendingTeleport 补发被节流吞掉的终帧，且二次 flush 不重复发送
            fakeNow = 1720; // <65ms 节流窗口
            wb.syncFromVideoTime(25.0);
            assert.equal(teleportCalls.length, 5, '节流窗口内 25.0s 暂未发送');
            wb.stopWalking(false);
            assert.equal(teleportCalls.length, 6, '暂停时 stopWalking(false) 应补发终帧 teleport');
            assert.ok(Math.abs(teleportCalls.at(-1).x - 25.0) < 1e-6, '补发终帧位置应为 25.0m');
            assert.equal(wb.flushPendingTeleport(), false, '位姿未变时二次 flush 不应重复发送');
            assert.equal(teleportCalls.length, 6);

            // J) flush:false 时暂停不补发终帧；结束时 stopWalking(true) 吸附终点并发送终帧
            fakeNow = 1740;
            wb.syncFromVideoTime(28.0);
            assert.equal(teleportCalls.length, 6);
            wb.stopWalking(false, {{ flush: false }});
            assert.equal(teleportCalls.length, 6, 'flush:false 不应补发');
            wb.stopWalking(true);
            assert.equal(teleportCalls.length, 7, '结束时 stopWalking(true) 应补发终点帧');
            assert.ok(Math.abs(teleportCalls.at(-1).x - 100.0) < 1e-6, '结束终帧应落到终点 100.0m');

            // K) play() 异步拒绝与同步抛出保护：状态回退未播放，按钮恢复，不残留 rAF 播放循环
            wb.target.tSec = 10.0;
            wb.target.t_sec = 10.0;
            const rafBeforeReject = rafCalls;
            wb.video.play = () => Promise.reject(new Error('Autoplay blocked'));
            wb.startWalking();
            await new Promise(resolve => setTimeout(resolve, 0));
            assert.equal(wb.walking, false, 'play() reject 后必须退出 walking 状态');
            assert.equal(domMap.get('sv-walk').getAttribute('aria-pressed'), 'false');
            assert.equal(rafCalls, rafBeforeReject, 'play() reject 后不得启动 walk rAF 循环');

            wb.video.play = () => {{ throw new Error('sync play error'); }};
            wb.startWalking();
            await new Promise(resolve => setTimeout(resolve, 0));
            assert.equal(wb.walking, false, 'play() 同步抛出后必须安全退出 walking 状态');
            assert.equal(rafCalls, rafBeforeReject);

            console.log(JSON.stringify({{ ok: true, teleports: teleportCalls.length }}));
        """)
        out = _run_node_esm(script)
        self.assertTrue(out["ok"])
        self.assertEqual(out["teleports"], 7)

    def test_compare_js_relative_time_subtracts_t_start(self):
        cmp_url = (WEB_DIR / "compare.js").resolve().as_uri()
        script = textwrap.dedent(f"""
            import assert from 'node:assert/strict';

            let fakeNow = 5000;
            globalThis.performance = {{ now: () => fakeNow }};
            globalThis.document = {{
              getElementById: () => null,
              querySelector: () => null,
              addEventListener() {{}},
              createElement() {{ return {{ className: '', append() {{}}, prepend() {{}}, setAttribute() {{}}, style: {{}} }}; }},
            }};
            globalThis.window = {{
              location: {{ hostname: '127.0.0.1' }},
              addEventListener() {{}},
            }};

            const {{ CompareWorkbench }} = await import({json.dumps(cmp_url)});
            const cmp = new CompareWorkbench({{
              map: {{ setCameraPose() {{}}, followPoint() {{}} }},
              notify() {{}},
              onBeforeOpen() {{}},
            }});
            cmp.manifest = {{
              t_start: 100,
              t_end: 130,
              video_compare_relpath: 'compare.mp4',
              frames: [
                {{ t_sec: 100 }},
                {{ t_sec: 110 }},
                {{ t_sec: 120 }},
                {{ t_sec: 130 }},
              ],
            }};
            cmp.mode = 'video';
            cmp.frameIdx = 1;

            let setCount = 0;
            let current = 10.0; // 已位于相对 10s (对应绝对 110s)
            cmp.videoEl = {{
              readyState: 4,
              duration: 30,
              get currentTime() {{ return current; }},
              set currentTime(v) {{ setCount += 1; current = v; }},
            }};

            // 绝对秒 110.2 对应相对秒 10.2，与当前 10.0 仅差 0.2s <= 0.35s，不应误触发重寻帧
            await cmp.ensureVideoLoaded(110.2);
            assert.equal(setCount, 0, 'manifest.t_start > 0 时相对误差 <= 0.35s 不得误触发重寻帧');
            assert.equal(current, 10.0);

            // 绝对秒 120.0 对应相对秒 20.0，与当前 10.0 相差 10s > 0.35s，应准确寻帧至 20.0（而非 120.0）
            await cmp.ensureVideoLoaded(120.0);
            assert.equal(setCount, 1, '超出 0.35s 阈值时应寻帧一次');
            assert.equal(current, 20.0, '应扣除 t_start=100 寻帧到相对时刻 20.0s');

            // goToIndex 切到第 3 帧 (t_sec=130) 同样应扣除 t_start 写入 30.0
            cmp.renderView = () => {{}};
            cmp.goToIndex(3, true);
            assert.equal(current, 30.0, 'goToIndex 应扣除 t_start 寻帧至相对 30.0s');

            console.log(JSON.stringify({{ ok: true, setCount, finalCurrent: current }}));
        """)
        out = _run_node_esm(script)
        self.assertTrue(out["ok"])
        self.assertEqual(out["setCount"], 2)
        self.assertEqual(out["finalCurrent"], 30.0)


class ExtractL1SyncTest(unittest.TestCase):
    """extract_l1.py GPX 时间对齐、密集关键帧 CFR 参数与旧缩略图修正幂等性单测。"""

    def test_infer_gpx_time_offset_modes_and_explicit_priority(self):
        t0 = dt.datetime(2026, 12, 26, 8, 0, 0, tzinfo=dt.timezone.utc)
        duration = 120.0
        gpx_times = [t0 + dt.timedelta(seconds=s) for s in range(0, 121, 5)]

        # 1) 开拍时间对齐
        c_start = extract_l1._infer_gpx_time_offset(t0, duration, gpx_times)
        self.assertEqual(c_start["alignment_mode"], "start")
        self.assertEqual(c_start["tz_shift_hours"], 0)
        self.assertAlmostEqual(c_start["offset_sec"], 0.0, places=3)
        self.assertGreaterEqual(c_start["overlap_ratio"], 0.99)

        # 2) 录完时间减时长对齐
        c_end = extract_l1._infer_gpx_time_offset(
            t0 + dt.timedelta(seconds=duration), duration, gpx_times
        )
        self.assertEqual(c_end["alignment_mode"], "end_minus_duration")
        self.assertEqual(c_end["tz_shift_hours"], 0)
        self.assertEqual(c_end["video_start"], t0)
        self.assertGreaterEqual(c_end["overlap_ratio"], 0.99)

        # 3) +8h 与 -8h 时区错标自动修复
        c_plus8 = extract_l1._infer_gpx_time_offset(
            t0 + dt.timedelta(hours=8), duration, gpx_times
        )
        self.assertEqual(c_plus8["tz_shift_hours"], -8)
        self.assertEqual(c_plus8["video_start"], t0)
        self.assertGreaterEqual(c_plus8["overlap_ratio"], 0.99)

        c_minus8 = extract_l1._infer_gpx_time_offset(
            t0 - dt.timedelta(hours=8) + dt.timedelta(seconds=duration),
            duration,
            gpx_times,
        )
        self.assertEqual(c_minus8["tz_shift_hours"], 8)
        self.assertEqual(c_minus8["video_start"], t0)
        self.assertGreaterEqual(c_minus8["overlap_ratio"], 0.99)

        # 4) 显式 --gpx-offset 最高优先级（覆盖 creation_time）
        info = {"format": {"tags": {"creation_time": (t0 + dt.timedelta(hours=8)).isoformat()}}}
        diag: dict = {}
        aligned = extract_l1._align_gpx_points(
            gpx_times, info, {}, offset=12.5, duration=duration, diagnostics=diag
        )
        self.assertEqual(diag["alignment_mode"], "explicit_offset")
        self.assertEqual(diag["tz_shift_hours"], 0)
        self.assertAlmostEqual(aligned[0], 12.5, places=3)
        self.assertAlmostEqual(aligned[1], 17.5, places=3)

    def test_make_preview_ffmpeg_cfr_and_dense_gop_args(self):
        captured: list[list[str]] = []

        def fake_run(cmd):
            captured.append([str(item) for item in cmd])
            return subprocess.CompletedProcess(cmd, 0, "", "")

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            src = root / "orig.mp4"
            dst = root / "preview.mp4"
            src.write_bytes(b"fake")

            with mock.patch.object(extract_l1, "_run", side_effect=fake_run):
                fps_out, gop, gop_sec = extract_l1._make_preview(
                    Path("ffmpeg"), src, dst, has_audio=True, source_fps=29.97
                )

            self.assertEqual(fps_out, 30)
            self.assertLessEqual(gop_sec, 0.55)
            self.assertEqual(len(captured), 1)
            cmd = captured[0]

            def assert_flag_pair(flag: str, expected: str):
                self.assertIn(flag, cmd)
                idx = cmd.index(flag)
                self.assertEqual(cmd[idx + 1], expected)

            assert_flag_pair("-fps_mode", "cfr")
            assert_flag_pair("-r", str(fps_out))
            assert_flag_pair("-g", str(gop))
            assert_flag_pair("-keyint_min", str(gop))
            assert_flag_pair("-sc_threshold", "0")
            assert_flag_pair("-movflags", "+faststart")

            # 同文件保护：禁止覆写输入原片
            with self.assertRaises(RuntimeError):
                extract_l1._make_preview(Path("ffmpeg"), src, src, has_audio=False)

    def test_refresh_local_fix_legacy_thumb_times_is_idempotent(self):
        with tempfile.TemporaryDirectory() as tmp:
            local_dir = Path(tmp)
            manifest_path = local_dir / "manifest.local.json"
            initial_manifest = {
                "schema_version": 1,
                "local_root_hint": "tmp",
                "videos": {
                    "vid-202612-legacy-01": {
                        "media_relpath": "videos/vid-202612-legacy-01.mp4",
                        "thumbs_dir": "thumbs/vid-202612-legacy-01",
                        "thumb_interval_sec": 2.0,
                        "duration_sec": 10.0,
                        "thumb_files": [
                            {"t_sec": 0.0, "relpath": "thumbs/vid-202612-legacy-01/t_0000.jpg"},
                            {"t_sec": 2.0, "relpath": "thumbs/vid-202612-legacy-01/t_0001.jpg"},
                            {"t_sec": 4.0, "relpath": "thumbs/vid-202612-legacy-01/t_0002.jpg"},
                            {"t_sec": 6.0, "relpath": "thumbs/vid-202612-legacy-01/t_0003.jpg"},
                            {"t_sec": 8.0, "relpath": "thumbs/vid-202612-legacy-01/t_0004.jpg"},
                            {"t_sec": 10.0, "relpath": "thumbs/vid-202612-legacy-01/t_0005.jpg"},
                        ],
                    }
                },
            }
            common.write_json_lf(manifest_path, initial_manifest)

            with redirect_stdout(io.StringIO()):
                code1 = extract_l1.main([
                    "--refresh-local",
                    "--local-dir", str(local_dir),
                    "--fix-legacy-thumb-times",
                ])
            self.assertEqual(code1, 0)
            after1 = common.load_json_strict(manifest_path)["videos"]["vid-202612-legacy-01"]
            self.assertEqual(after1["thumb_timestamp_mode"], "shifted_legacy_half_step")
            times1 = [item["t_sec"] for item in after1["thumb_files"]]
            self.assertEqual(times1, [1.0, 3.0, 5.0, 7.0, 9.0, 10.0])

            # 再次运行不得双倍叠加半格偏移
            with redirect_stdout(io.StringIO()):
                code2 = extract_l1.main([
                    "--refresh-local",
                    "--local-dir", str(local_dir),
                    "--fix-legacy-thumb-times",
                ])
            self.assertEqual(code2, 0)
            after2 = common.load_json_strict(manifest_path)["videos"]["vid-202612-legacy-01"]
            times2 = [item["t_sec"] for item in after2["thumb_files"]]
            self.assertEqual(times2, times1)

    def test_infer_gpx_time_offset_ambiguous_short_video_in_long_gpx(self):
        t0 = dt.datetime(2026, 12, 26, 8, 0, 0, tzinfo=dt.timezone.utc)
        # 30 分钟长 GPX，每 10s 一个点；短视频 60s 的 creation_time 落在正中（08:15:00）
        long_gpx = [t0 + dt.timedelta(seconds=s) for s in range(0, 1801, 10)]
        mid_creation = t0 + dt.timedelta(minutes=15)

        err_buf = io.StringIO()
        with redirect_stderr(err_buf):
            res = extract_l1._infer_gpx_time_offset(mid_creation, 60.0, long_gpx)
        self.assertTrue(res["ambiguous"], "短视频完全落在长 GPX 内部时必须标记 ambiguous=True")
        self.assertEqual(res.get("ambiguous_candidates"), ["start", "end_minus_duration"])
        self.assertAlmostEqual(res.get("duration_sec", 0.0), 60.0, places=3)
        stderr_text = err_buf.getvalue()
        self.assertIn("[警告]", stderr_text)
        self.assertIn("--gpx-offset", stderr_text)

        # 对照：起止边界吻合的非歧义场景应返回 ambiguous=False 且不打告警
        exact_gpx = [t0 + dt.timedelta(seconds=s) for s in range(0, 61, 5)]
        err_clean = io.StringIO()
        with redirect_stderr(err_clean):
            clean = extract_l1._infer_gpx_time_offset(t0, 60.0, exact_gpx)
        self.assertFalse(clean["ambiguous"])
        self.assertEqual(err_clean.getvalue(), "")

    def test_refresh_local_cfr_idempotent_skip_and_force_refresh(self):
        with tempfile.TemporaryDirectory() as tmp:
            local_dir = Path(tmp)
            videos_dir = local_dir / "videos"
            videos_dir.mkdir(parents=True)
            preview = videos_dir / "vid-202612-cfr-01.mp4"
            preview.write_bytes(b"already-cfr-preview")
            orig = local_dir / "orig_cfr.mp4"
            orig.write_bytes(b"original-source-video")

            common.write_json_lf(local_dir / "source_map.local.json", {
                "schema_version": 1,
                "mappings": {"orig_cfr.mp4": "vid-202612-cfr-01"},
            })
            manifest_path = local_dir / "manifest.local.json"
            common.write_json_lf(manifest_path, {
                "schema_version": 1,
                "local_root_hint": "tmp",
                "videos": {
                    "vid-202612-cfr-01": {
                        "media_relpath": "videos/vid-202612-cfr-01.mp4",
                        "preview_cfr": True,
                        "preview_gop_sec": 0.5,
                        "duration_sec": 30.0,
                    }
                },
            })

            fake_info = {
                "format": {"duration": "30.0"},
                "streams": [{"codec_type": "video", "avg_frame_rate": "30/1", "r_frame_rate": "30/1"}],
            }

            def fake_make_preview(_ffmpeg, _src, dst: Path, _has_audio: bool, source_fps=None):
                Path(dst).write_bytes(b"reencoded-preview-bytes")
                return 30, 15, 0.5

            # 1) 默认 --refresh-previews 应幂等跳过已达标 CFR 预览片，不调用 _make_preview
            out1 = io.StringIO()
            with (
                mock.patch.object(extract_l1, "_ffmpeg_paths", return_value=(Path("ffmpeg"), Path("ffprobe"))),
                mock.patch.object(extract_l1, "_probe", return_value=fake_info),
                mock.patch.object(extract_l1, "_make_preview", side_effect=fake_make_preview) as m_prev,
                redirect_stdout(out1),
            ):
                code1 = extract_l1.main([
                    "--refresh-local",
                    "--local-dir", str(local_dir),
                    "--refresh-previews",
                ])
            self.assertEqual(code1, 0)
            self.assertEqual(m_prev.call_count, 0, "已 CFR 预览片默认不得重新编码")
            self.assertIn("skipped_already_cfr", out1.getvalue())

            # 2) 传入 --force-refresh-previews 才强制重编
            out2 = io.StringIO()
            with (
                mock.patch.object(extract_l1, "_ffmpeg_paths", return_value=(Path("ffmpeg"), Path("ffprobe"))),
                mock.patch.object(extract_l1, "_probe", return_value=fake_info),
                mock.patch.object(extract_l1, "_make_preview", side_effect=fake_make_preview) as m_prev2,
                redirect_stdout(out2),
            ):
                code2 = extract_l1.main([
                    "--refresh-local",
                    "--local-dir", str(local_dir),
                    "--refresh-previews",
                    "--force-refresh-previews",
                ])
            self.assertEqual(code2, 0)
            self.assertEqual(m_prev2.call_count, 1, "--force-refresh-previews 必须触发重编")
            self.assertEqual(preview.read_bytes(), b"reencoded-preview-bytes")

    def test_refresh_local_os_replace_permission_error_resilience(self):
        with tempfile.TemporaryDirectory() as tmp:
            local_dir = Path(tmp)
            videos_dir = local_dir / "videos"
            videos_dir.mkdir(parents=True)
            orig1 = local_dir / "orig1.mp4"
            orig2 = local_dir / "orig2.mp4"
            orig1.write_bytes(b"src-1")
            orig2.write_bytes(b"src-2")
            prev1 = videos_dir / "vid-202612-perm-01.mp4"
            prev2 = videos_dir / "vid-202612-perm-02.mp4"
            prev1.write_bytes(b"old-1")
            prev2.write_bytes(b"old-2")

            common.write_json_lf(local_dir / "source_map.local.json", {
                "schema_version": 1,
                "mappings": {
                    "orig1.mp4": "vid-202612-perm-01",
                    "orig2.mp4": "vid-202612-perm-02",
                },
            })
            manifest_path = local_dir / "manifest.local.json"
            common.write_json_lf(manifest_path, {
                "schema_version": 1,
                "local_root_hint": "tmp",
                "videos": {
                    "vid-202612-perm-01": {"media_relpath": "videos/vid-202612-perm-01.mp4", "duration_sec": 20.0},
                    "vid-202612-perm-02": {"media_relpath": "videos/vid-202612-perm-02.mp4", "duration_sec": 20.0},
                },
            })

            fake_info = {
                "format": {"duration": "20.0"},
                "streams": [{"codec_type": "video", "avg_frame_rate": "30/1", "r_frame_rate": "30/1"}],
            }

            def fake_make_preview(_ffmpeg, _src, dst: Path, _has_audio: bool, source_fps=None):
                Path(dst).write_bytes(b"fresh-cfr-data")
                return 30, 15, 0.5

            real_replace = os.replace

            def flaky_replace(src_p, dst_p):
                if Path(dst_p).name == "vid-202612-perm-01.mp4":
                    raise PermissionError("locked by browser")
                return real_replace(src_p, dst_p)

            out_buf = io.StringIO()
            err_buf = io.StringIO()
            with (
                mock.patch.object(extract_l1, "_ffmpeg_paths", return_value=(Path("ffmpeg"), Path("ffprobe"))),
                mock.patch.object(extract_l1, "_probe", return_value=fake_info),
                mock.patch.object(extract_l1, "_make_preview", side_effect=fake_make_preview) as m_prev,
                mock.patch.object(os, "replace", side_effect=flaky_replace),
                redirect_stdout(out_buf),
                redirect_stderr(err_buf),
            ):
                code = extract_l1.main([
                    "--refresh-local",
                    "--local-dir", str(local_dir),
                    "--refresh-previews",
                ])

            self.assertEqual(code, 1, "存在失败项时应返回非零退出码")
            self.assertEqual(m_prev.call_count, 2, "单条 PermissionError 不得中断后续视频刷新循环")
            self.assertEqual(prev1.read_bytes(), b"old-1", "失败条目的原预览片应保持完好")
            self.assertEqual(prev2.read_bytes(), b"fresh-cfr-data", "后续条目应正常完成替换")
            self.assertEqual(list(videos_dir.glob("*.tmp.mp4")), [], "临时文件必须被清理")
            updated_manifest = common.load_json_strict(manifest_path)["videos"]
            self.assertNotIn("preview_cfr", updated_manifest["vid-202612-perm-01"])
            self.assertTrue(updated_manifest["vid-202612-perm-02"]["preview_cfr"])
            self.assertIn("vid-202612-perm-01", err_buf.getvalue())


class SyncTimingEngineTest(unittest.TestCase):
    """sync_timing.py 三阶段核心逻辑、物理门禁与本机账本幂等性单测。"""

    @classmethod
    def setUpClass(cls):
        cls.catalog = common.load_campus_catalog()

    def test_stage1_half_step_protection_and_ledger_idempotency(self):
        track = [
            {"t_sec": 0.0, "xy": [0.0, 0.0], "label": "起点", "certainty": "observed"},
            {"t_sec": 10.0, "xy": [12.0, 0.0]},
            {"t_sec": 20.0, "xy": [24.0, 0.0]},
            {"t_sec": 29.0, "xy": [35.0, 0.0]},
            {"t_sec": 30.0, "xy": [36.0, 0.0], "label": "终点", "certainty": "observed"},
        ]
        shifted, stats = sync_timing.apply_half_step_to_track(
            track, half_step_sec=2.0, capture_mode="walk", duration_sec=30.0
        )
        self.assertTrue(stats["applied"])
        self.assertEqual(shifted[0]["t_sec"], 0.0, "首点 0.0 必须保持 0.0")
        self.assertEqual(shifted[1]["t_sec"], 12.0)
        self.assertEqual(shifted[2]["t_sec"], 22.0)
        self.assertLessEqual(shifted[-1]["t_sec"], 30.0, "末点必须钳制在 duration_sec 内")
        for a, b in zip(shifted, shifted[1:]):
            self.assertGreater(b["t_sec"], a["t_sec"], "轨迹时刻必须严格单调递增")

        # 通过 CLI + 临时本机账本验证幂等保护（步行 >=60s 默认 +2.0s；二次 --apply 不得叠加半格）
        walk_long_track = [
            {"t_sec": 0.0, "xy": [0.0, 0.0], "label": "起点", "certainty": "observed"},
            {"t_sec": 20.0, "xy": [24.0, 0.0]},
            {"t_sec": 40.0, "xy": [48.0, 0.0]},
            {"t_sec": 79.0, "xy": [94.0, 0.0]},
            {"t_sec": 80.0, "xy": [96.0, 0.0], "label": "终点", "certainty": "observed"},
        ]
        route = _make_v2_route(
            self.catalog,
            video_id="vid-202612-idem-01",
            capture_mode="walk",
            duration_sec=80.0,
            track=walk_long_track,
        )
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            route_path = root / "vid-202612-idem-01.json"
            local_dir = root / "local"
            local_dir.mkdir()
            common.write_json_lf(route_path, route)

            with redirect_stdout(io.StringIO()):
                code1 = sync_timing.main([
                    "--route", str(route_path),
                    "--local-dir", str(local_dir),
                    "--no-visual",
                    "--apply",
                ])
            self.assertEqual(code1, 0)
            after1 = common.load_json_strict(route_path)
            times1 = [pt["t_sec"] for pt in after1["track"]]
            self.assertEqual(times1[0], 0.0)
            self.assertEqual(times1[1], 22.0)
            self.assertEqual(after1["edit_version"], 2)

            ledger = sync_timing.load_sync_state(local_dir)
            self.assertTrue(ledger["routes"]["vid-202612-idem-01"]["half_step_applied"])

            with redirect_stdout(io.StringIO()):
                code2 = sync_timing.main([
                    "--route", str(route_path),
                    "--local-dir", str(local_dir),
                    "--no-visual",
                    "--apply",
                ])
            self.assertEqual(code2, 0)
            after2 = common.load_json_strict(route_path)
            times2 = [pt["t_sec"] for pt in after2["track"]]
            self.assertEqual(times2, times1, "二次运行不得重复叠加半格回拨")
            self.assertEqual(after2["edit_version"], 2)

    def test_stage3b_velocity_redistribution_pause_and_acceleration(self):
        # 构造 0..40s 匀速 80m 直线（9 点，每段 10m），合成先停顿后加速的 v_eff 曲线
        duration = 40.0
        track = [
            {"t_sec": float(i * 5), "xy": [float(i * 10), 0.0]}
            for i in range(9)
        ]
        track[0]["label"] = "起点"
        track[-1]["label"] = "终点"

        # 0..16s 停顿/极慢 (v_eff=0.05), 16..24s 正常 (1.0), 24..40s 加速 (2.2)
        m_times = [round(k * 0.25, 2) for k in range(161)]
        m_veff = []
        for t in m_times:
            if t < 16.0:
                m_veff.append(0.05)
            elif t < 24.0:
                m_veff.append(1.0)
            else:
                m_veff.append(2.2)
        motion = {
            "t_sec": m_times,
            "omega_vis": [0.0] * len(m_times),
            "v_eff": m_veff,
            "conf": [0.85] * len(m_times),
        }

        redist, stats = sync_timing.redistribute_track_timing(
            track,
            motion,
            capture_mode="bike",
            duration_sec=duration,
            segments=[{"t_start": 0.0, "t_end": duration}],
            orig_track=copy.deepcopy(track),
            aligned_indices=set(),
        )
        self.assertGreater(stats["points_redistributed"], 0)
        self.assertEqual(redist[0]["t_sec"], 0.0)
        self.assertEqual(redist[-1]["t_sec"], duration)

        # 全程严格单调
        dts = [redist[i]["t_sec"] - redist[i - 1]["t_sec"] for i in range(1, len(redist))]
        self.assertTrue(all(dt_val > 0 for dt_val in dts), f"存在非单调边：{dts}")

        # 停顿段（前两段 0->20m）耗时显著拉长，加速段（后两段 60->80m）耗时显著缩短
        dt_slow_start = redist[1]["t_sec"] - redist[0]["t_sec"]
        dt_fast_end = redist[-1]["t_sec"] - redist[-2]["t_sec"]
        self.assertGreater(dt_slow_start, 10.0, f"停顿段推进应变慢：{dt_slow_start}")
        self.assertLess(dt_fast_end, 4.0, f"加速段推进应变快：{dt_fast_end}")
        self.assertGreater(dt_slow_start, dt_fast_end * 3.0)

        # 物理门禁：不触发任何 OVERSPEED / 异常
        route = _make_v2_route(
            self.catalog,
            capture_mode="bike",
            duration_sec=duration,
            track=redist,
            segments=[{
                "seg_idx": 0, "t_start": 0.0, "t_end": duration,
                "label": "变速测试段", "time_of_day": "day", "quality": "day_clear",
                "rating": "good", "night_degraded": False, "visible_buildings": [],
                "permanent_summary": "变速重分配测试直道。", "observations": [],
                "review_status": "unverified",
            }],
        )
        anomalies = validate.analyze_track_physics(route)
        self.assertEqual(anomalies, [], f"不应触发 OVERSPEED 或其他物理异常：{anomalies}")

    def test_stage3a_turn_alignment_sign_and_window_constraints(self):
        # 轨迹含：#1 左转 +90° (t=20s), #2 右转 -90° (t=40s), #3 左转 +90° (t=60s, 仅反向脉冲), #4 右转 -90° (t=80s, 仅窗外脉冲)
        duration = 100.0
        track = [
            {"t_sec": 0.0, "xy": [0.0, 0.0], "label": "起点"},
            {"t_sec": 20.0, "xy": [40.0, 0.0], "label": "左转弯口"},
            {"t_sec": 40.0, "xy": [40.0, 40.0], "label": "右转弯口"},
            {"t_sec": 60.0, "xy": [80.0, 40.0], "label": "左转反向测试"},
            {"t_sec": 80.0, "xy": [80.0, 80.0], "label": "右转超窗测试"},
            {"t_sec": 100.0, "xy": [120.0, 80.0], "label": "终点"},
        ]

        m_times = [round(k * 0.25, 2) for k in range(401)]
        omegas = [0.0] * len(m_times)

        def add_pulse(center: float, amp: float, sigma: float = 0.5):
            for idx, t in enumerate(m_times):
                omegas[idx] += amp * math.exp(-0.5 * ((t - center) / sigma) ** 2)

        # #1 左转(+90°): 在 t=22.0 (+2.0s，窗内) 放正脉冲 -> 应命中并右移至 ~22.0s
        add_pulse(22.0, +45.0)
        # #2 右转(-90°): 在 t=38.2 (-1.8s，窗内) 放负脉冲 -> 应命中并左移至 ~38.2s
        add_pulse(38.2, -45.0)
        # #3 左转(+90°): 在 t=61.0 放负脉冲（符号相反）-> 应拒绝
        add_pulse(61.0, -45.0)
        # #4 右转(-90°): 在 t=86.0 (+6.0s，超出 ±3.5s 窗口) 放负脉冲 -> 应拒绝
        add_pulse(86.0, -45.0)

        motion = {
            "t_sec": m_times,
            "omega_vis": omegas,
            "v_eff": [1.0] * len(m_times),
            "conf": [0.85] * len(m_times),
            "yaw_conf": [0.85] * len(m_times),
        }

        aligned, matched_idxs, stats = sync_timing.align_turns(
            track,
            motion,
            capture_mode="bike",
            duration_sec=duration,
            segments=[{"t_start": 0.0, "t_end": duration}],
        )
        self.assertEqual(matched_idxs, {1, 2}, f"应仅命中符号正确且在窗内的 #1 和 #2：{stats}")
        self.assertAlmostEqual(aligned[1]["t_sec"], 22.0, delta=0.3)
        self.assertAlmostEqual(aligned[2]["t_sec"], 38.2, delta=0.3)
        self.assertEqual(aligned[3]["t_sec"], 60.0, "符号相反的脉冲不得触发吸附")
        self.assertEqual(aligned[4]["t_sec"], 80.0, "超出 ±3.5s 窗口的脉冲不得触发吸附")

    def test_segments_observations_sync_and_validate_clean(self):
        route = _make_v2_route(
            self.catalog,
            video_id="vid-202612-e2e-sync-01",
            capture_mode="bike",
            duration_sec=40.0,
        )
        m_times = [round(k * 0.25, 2) for k in range(161)]
        m_veff = [0.2 if t < 10.0 else (1.8 if t > 25.0 else 1.0) for t in m_times]
        motion = {
            "t_sec": m_times,
            "omega_vis": [0.0] * len(m_times),
            "v_eff": m_veff,
            "conf": [0.8] * len(m_times),
            "yaw_conf": [0.8] * len(m_times),
            "frame_count": len(m_times),
            "mean_conf": 0.8,
            "mean_luma": 120.0,
            "pause_windows": [],
            "total_pause_sec": 0.0,
            "elapsed_sec": 0.01,
        }

        updated, report = sync_timing.sync_route_timing(
            route,
            motion=motion,
            half_step_sec=1.0,
            apply_half_step_flag=True,
            half_step_reason="unit_test",
            catalog=self.catalog,
        )
        self.assertTrue(report["changed"])
        self.assertEqual(updated["edit_version"], 2)

        # segments[] 首尾连续且与轨道新时间对齐
        segs = updated["segments"]
        self.assertEqual(segs[0]["t_start"], 0.0)
        self.assertEqual(segs[-1]["t_end"], 40.0)
        self.assertEqual(segs[0]["t_end"], segs[1]["t_start"])
        self.assertGreater(segs[0]["t_end"], 20.0, "半格回拨后段界应同步后移")

        # observations[].t_sec 已同步且严格位于所属段内
        for seg in segs:
            for obs in seg["observations"]:
                self.assertGreaterEqual(obs["t_sec"], seg["t_start"])
                self.assertLessEqual(obs["t_sec"], seg["t_end"])
        self.assertGreater(report["stage3c"]["obs_updated"], 0)

        # 完整通过 validate.py 0 报错且无任何私密路径泄露
        errors, warnings = validate.validate_route(updated, self.catalog)
        self.assertEqual(errors, [], f"同步后路书必须 0 报错：{errors}")
        self.assertEqual(warnings, [], f"同步后路书应无告警：{warnings}")
        self.assertEqual(validate.analyze_track_physics(updated), [])
        priv_errors: list[str] = []
        validate._scan_privacy(updated, "", priv_errors)
        self.assertEqual(priv_errors, [], f"同步后路书不得泄露私密路径：{priv_errors}")
        dumped = json.dumps(updated, ensure_ascii=False)
        self.assertNotIn("fieldwork_local", dumped)
        self.assertNotIn("OneDrive", dumped)

    def test_stage1_half_step_preserves_segment_boundary_anchor_in_stage3(self):
        # 构造无标签分段边界点（index=2, t=20.0s），强非均匀速度下验证阶段 1 (+1.0s) 后阶段 3B 仍将其锁定为锚点
        track = [
            {"t_sec": 0.0, "xy": [0.0, 0.0], "label": "起点", "certainty": "observed"},
            {"t_sec": 10.0, "xy": [40.0, 0.0]},
            {"t_sec": 20.0, "xy": [80.0, 0.0]},  # 无 label，但正好落在 segments[0].t_end / segments[1].t_start
            {"t_sec": 30.0, "xy": [120.0, 0.0]},
            {"t_sec": 40.0, "xy": [160.0, 0.0], "label": "终点", "certainty": "observed"},
        ]
        route = _make_v2_route(
            self.catalog,
            video_id="vid-202612-seg-anchor-01",
            capture_mode="bike",
            duration_sec=40.0,
            track=track,
        )
        m_times = [round(k * 0.25, 2) for k in range(161)]
        # 前半段极慢 (0.15) 后半段极快 (2.2)，若 index=2 失去锚点身份会被大幅拉向 ~29s
        m_veff = [0.15 if t < 20.0 else 2.2 for t in m_times]
        motion = {
            "t_sec": m_times,
            "omega_vis": [0.0] * len(m_times),
            "v_eff": m_veff,
            "conf": [0.9] * len(m_times),
            "yaw_conf": [0.9] * len(m_times),
            "frame_count": len(m_times),
            "mean_conf": 0.9,
            "mean_luma": 120.0,
            "pause_windows": [],
            "total_pause_sec": 0.0,
            "elapsed_sec": 0.01,
        }

        updated, _report = sync_timing.sync_route_timing(
            route,
            motion=motion,
            half_step_sec=1.0,
            apply_half_step_flag=True,
            half_step_reason="unit_test",
            catalog=self.catalog,
        )
        self.assertEqual(
            updated["track"][2]["t_sec"],
            21.0,
            "阶段 1 回拨 +1.0s 后，segments 边界点在阶段 3B 必须保持锚点身份停留在 21.0s，不得移漂",
        )
        self.assertEqual(updated["segments"][0]["t_end"], 21.0)
        self.assertEqual(updated["segments"][1]["t_start"], 21.0)

        # 对照验证：若缺少边界序号集合，index=2 会被当作普通中间点大幅移漂
        track_s1, _ = sync_timing.apply_half_step_to_track(
            track, half_step_sec=1.0, capture_mode="bike", duration_sec=40.0
        )
        drifted, _ = sync_timing.redistribute_track_timing(
            track_s1,
            motion,
            capture_mode="bike",
            duration_sec=40.0,
            segments=route["segments"],
            orig_track=track,
            aligned_indices=set(),
            segment_boundary_indices=set(),
        )
        self.assertGreater(abs(drifted[2]["t_sec"] - 21.0), 3.0)

    def test_manifest_exact_apply_requires_local_dir_and_post_hash_idempotency(self):
        route = _make_v2_route(
            self.catalog,
            video_id="vid-202612-guard-01",
            capture_mode="bike",
            duration_sec=40.0,
        )

        # 1) manifest thumb_timestamp_mode == "exact" 自动跳过半格回拨（除非 --force-half-step）
        exact_entry = {"thumb_interval_sec": 2.0, "thumb_timestamp_mode": "exact"}
        self.assertEqual(sync_timing.determine_half_step(route, exact_entry), (0.0, "manifest_exact"))
        apply_hs, hs_sec, reason = sync_timing.decide_half_step(route, manifest_entry=exact_entry)
        self.assertFalse(apply_hs)
        self.assertEqual(hs_sec, 0.0)
        self.assertEqual(reason, "manifest_exact")
        force_apply, force_sec, _ = sync_timing.decide_half_step(
            route, manifest_entry=exact_entry, force_half_step=True
        )
        self.assertTrue(force_apply)
        self.assertEqual(force_sec, 1.0)

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            route_path = root / "vid-202612-guard-01.json"
            local_dir = root / "local"
            local_dir.mkdir()
            common.write_json_lf(route_path, route)
            common.write_json_lf(local_dir / "manifest.local.json", {
                "schema_version": 1,
                "videos": {"vid-202612-guard-01": exact_entry},
            })

            # CLI 集成验证：manifest exact 时 --apply 跳过阶段 1，不改动轨迹
            with redirect_stdout(io.StringIO()):
                rc_exact = sync_timing.main([
                    "--route", str(route_path),
                    "--local-dir", str(local_dir),
                    "--no-visual",
                    "--apply",
                ])
            self.assertEqual(rc_exact, 0)
            after_exact = common.load_json_strict(route_path)
            self.assertEqual(after_exact["track"], route["track"])
            self.assertEqual(after_exact["edit_version"], 1)

            # 2) --apply 缺 --local-dir（且未传 --skip-half-step）必须报错拦截
            err_buf = io.StringIO()
            with redirect_stderr(err_buf):
                with self.assertRaises(SystemExit) as cm:
                    sync_timing.main([
                        "--route", str(route_path),
                        "--no-visual",
                        "--apply",
                    ])
            self.assertEqual(cm.exception.code, 2)
            self.assertIn("--local-dir", err_buf.getvalue())

            # 传 --skip-half-step 时允许不传 --local-dir
            with redirect_stdout(io.StringIO()):
                rc_skip = sync_timing.main([
                    "--route", str(route_path),
                    "--no-visual",
                    "--skip-half-step",
                    "--apply",
                ])
            self.assertEqual(rc_skip, 0)

            # 3) post_hash 幂等保护：即使 half_step_applied=False，只要 post_hash 命中即自动跳过
            current_hash = sync_timing.compute_track_hash(route)
            apply_h, hs_h, reason_h = sync_timing.decide_half_step(
                route,
                manifest_entry={"thumb_interval_sec": 2.0, "thumb_timestamp_mode": "shifted_legacy_half_step"},
                ledger_entry={"half_step_applied": False, "post_hash": current_hash},
            )
            self.assertFalse(apply_h)
            self.assertEqual(hs_h, 0.0)
            self.assertIn("post_hash", reason_h)

            # 哈希变化且 half_step_applied=False 时才会重新允许回拨
            apply_miss, hs_miss, _ = sync_timing.decide_half_step(
                route,
                manifest_entry={"thumb_interval_sec": 2.0, "thumb_timestamp_mode": "shifted_legacy_half_step"},
                ledger_entry={"half_step_applied": False, "post_hash": "sha256:different"},
            )
            self.assertTrue(apply_miss)
            self.assertEqual(hs_miss, 1.0)

    @unittest.skipUnless(
        _NP is not None and _NDIMAGE is not None,
        "需要 numpy 与 scipy 运行真合成图像光流到道路转角对位端到端验证",
    )
    def test_synthetic_image_pairs_optical_flow_to_turn_alignment_sign_e2e(self):
        np = _NP
        h, w = 90, 160
        fps = 4.0

        # 构造具宽带 2D 纹理的宽全景背景图（确定性伪随机平滑纹理，避免纯正弦波导致相位相关旁瓣过高）
        pano_w = w + 1200
        rng = np.random.default_rng(202612)
        pano_noise = _NDIMAGE.gaussian_filter(
            rng.standard_normal((h, pano_w)).astype(np.float32), sigma=1.2
        )
        pano_noise = (pano_noise - pano_noise.mean()) / (pano_noise.std() + 1e-6)
        pano = np.clip(128.0 + 42.0 * pano_noise, 20.0, 235.0).astype(np.uint8)

        # A) 直接验证 _phase_corr_batch 符号：
        #    景物向右移 +6px（镜头左转 CCW）-> dx ≈ +6.0
        #    景物向左移 -6px（镜头右转 CW） -> dx ≈ -6.0
        win = sync_timing._make_hann2d(np, h, w)
        f_base = pano[:, 600:600 + w].astype(np.float32)[None, :, :]
        f_scene_right = pano[:, 594:594 + w].astype(np.float32)[None, :, :]  # I_{k+1}(x+6) = I_k(x)
        f_scene_left = pano[:, 606:606 + w].astype(np.float32)[None, :, :]   # I_{k+1}(x-6) = I_k(x)
        dx_ccw, _, q_ccw = sync_timing._phase_corr_batch(np, f_base, f_scene_right, win, 20, 4)
        dx_cw, _, q_cw = sync_timing._phase_corr_batch(np, f_base, f_scene_left, win, 20, 4)
        self.assertGreater(float(q_ccw[0]), 0.5)
        self.assertGreater(float(q_cw[0]), 0.5)
        self.assertAlmostEqual(float(dx_ccw[0]), +6.0, delta=0.4, msg="镜头左转(景物右移)应得正 dx")
        self.assertAlmostEqual(float(dx_cw[0]), -6.0, delta=0.4, msg="镜头右转(景物左移)应得负 dx")

        # B) 端到端流水线：60s@4fps (241 帧) 合成原始灰度视频流 -> extract_visual_motion -> align_turns
        #    在 t=22.0s 附近景物持续右移（镜头左转 CCW），在 t=38.0s 附近景物持续左移（镜头右转 CW）
        n_frames = int(60 * fps) + 1
        crop_x = 600.0
        raw_frames = bytearray()
        for k in range(n_frames):
            x0 = int(round(crop_x))
            raw_frames.extend(pano[:, x0:x0 + w].tobytes())
            t_pair = (k + 0.5) / fps
            # 景物右移 = 窗口向左滚 (crop_x 减小)；景物左移 = 窗口向右滚 (crop_x 增大)
            if 21.0 <= t_pair <= 23.0:
                crop_x -= 9.0
            elif 37.0 <= t_pair <= 39.0:
                crop_x += 9.0

        class _FakeProc:
            def __init__(self, payload: bytes):
                self.stdout = io.BytesIO(payload)
                self.stderr = io.BytesIO(b"")

            def wait(self) -> int:
                return 0

        with tempfile.TemporaryDirectory() as tmp:
            dummy_vid = Path(tmp) / "synth.mp4"
            dummy_vid.write_bytes(b"synth")
            with (
                mock.patch.object(sync_timing, "find_ffmpeg", return_value=Path("ffmpeg")),
                mock.patch.object(subprocess, "Popen", return_value=_FakeProc(bytes(raw_frames))),
            ):
                motion = sync_timing.extract_visual_motion(
                    dummy_vid,
                    fps=fps,
                    width=w,
                    height=h,
                    capture_mode="bike",
                )

        # 验证视觉提取得到的 omega_vis 在 t=22s 为显著正峰、在 t=38s 为显著负峰
        idx_22 = min(range(len(motion["t_sec"])), key=lambda i: abs(motion["t_sec"][i] - 22.0))
        idx_38 = min(range(len(motion["t_sec"])), key=lambda i: abs(motion["t_sec"][i] - 38.0))
        self.assertGreater(motion["omega_vis"][idx_22], 20.0)
        self.assertLess(motion["omega_vis"][idx_38], -20.0)

        # 构造道路折线：#1 左转 +90° (初始 t=20s) + #2 右转 -90° (初始 t=40s)
        track = [
            {"t_sec": 0.0, "xy": [0.0, 0.0], "label": "起点"},
            {"t_sec": 20.0, "xy": [60.0, 0.0], "label": "左转路口"},
            {"t_sec": 40.0, "xy": [60.0, 60.0], "label": "右转路口"},
            {"t_sec": 60.0, "xy": [120.0, 60.0], "label": "终点"},
        ]
        aligned, matched, stats = sync_timing.align_turns(
            track,
            motion,
            capture_mode="bike",
            duration_sec=60.0,
            segments=[{"t_start": 0.0, "t_end": 60.0}],
        )
        self.assertEqual(matched, {1, 2}, f"合成图像光流应准确对位左右两弯：{stats}")
        self.assertAlmostEqual(aligned[1]["t_sec"], 22.0, delta=0.5)
        self.assertAlmostEqual(aligned[2]["t_sec"], 38.0, delta=0.5)

        # 反向几何校验：将道路左右转反转后，同一份合成光流不得误吸附
        mirrored_track = [
            {"t_sec": 0.0, "xy": [0.0, 0.0], "label": "起点"},
            {"t_sec": 20.0, "xy": [60.0, 0.0], "label": "右转路口"},
            {"t_sec": 40.0, "xy": [60.0, -60.0], "label": "左转路口"},
            {"t_sec": 60.0, "xy": [120.0, -60.0], "label": "终点"},
        ]
        _, mirrored_matched, _ = sync_timing.align_turns(
            mirrored_track,
            motion,
            capture_mode="bike",
            duration_sec=60.0,
            segments=[{"t_start": 0.0, "t_end": 60.0}],
        )
        self.assertEqual(mirrored_matched, set(), "左右转向符号相反时必须拒绝吸附")


if __name__ == "__main__":
    unittest.main()
