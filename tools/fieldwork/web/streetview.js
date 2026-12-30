/* SPDX-License-Identifier: MIT */
import { RATING_LABEL, RATING_RANK, segTimeOfDay } from './map.js';

const $ = id => document.getElementById(id);
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const compass = degrees => Math.round(((90 - degrees) % 360 + 360) % 360) % 360;
const PITCH = -4;
const TELEPORT_THROTTLE_MS = 65;
const TELEPORT_POS_EPS_M = 0.1;
const TELEPORT_ANGLE_EPS_DEG = 0.8;
const STRAIGHT_BLEND_ZONE_M = 12;
const LANE_RAMP_ZONE_M = 8;
const ANOMALY_MESSAGE = '⚠ 当前位于待纠偏断跳附近';
const isFinitePoint = xy => Array.isArray(xy) && xy.length >= 2 && Number.isFinite(xy[0]) && Number.isFinite(xy[1]);
const distance = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const yaw = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
const smoothstep = t => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};
const NO_ENGINE = '本机未挂载实时 3D 校园，左侧实拍与道路进度仍可正常使用。';

function humanizeLabel(text) {
  return String(text || '').replace(/\bOPTIX\b\s*/gi, '智能').replace(/\bCycles\b/gi, '照片级')
    .replace(/\bCUDA\b/gi, '显卡').replace(/整校底本/g, '校园场景').replace(/\s{2,}/g, ' ').trim();
}
function humanizeDevice(device) {
  if (!device) return '';
  const text = String(device);
  if (/3080|optix|cuda|gpu/i.test(text)) return '3080';
  if (/cpu/i.test(text)) return 'CPU';
  return humanizeLabel(text);
}

function durationOf(route) { return Number.isFinite(route?.duration_sec) ? Math.max(0, route.duration_sec) : 0; }
function normalizeSecond(route, value) { return clamp(Number.isFinite(Number(value)) ? Number(value) : 0, 0, durationOf(route)); }

function pointDepartTime(point) {
  if (!point) return 0;
  const start = Number(point.t_sec) || 0;
  return Number.isFinite(point.t_end_sec) ? Math.max(start, point.t_end_sec) : start;
}

function isDwellPoint(point) {
  if (!point || !Number.isFinite(point.t_end_sec)) return false;
  const start = Number(point.t_sec) || 0;
  return point.t_end_sec > start + 1e-6;
}

function anomalySeverity(item) {
  if (item?.severity === 'hard_break' || item?.severity === 'soft_warn') return item.severity;
  const code = item?.kind || item?.code;
  if (code === 'OUT_OF_BOUNDS') return 'hard_break';
  if (code === 'EXPLICIT_BREAK') {
    const dt = Number(item?.dt_sec);
    return (!Number.isFinite(dt) || dt > 1e-9) ? 'hard_break' : 'soft_warn';
  }
  return 'soft_warn';
}

export function normalizeAngleDeg(deg) {
  if (!Number.isFinite(deg)) return 0;
  const wrapped = ((deg % 360) + 360) % 360;
  return wrapped > 180 ? wrapped - 360 : wrapped;
}

function shortestAngleDeltaDeg(fromDeg, toDeg) {
  if (!Number.isFinite(fromDeg) || !Number.isFinite(toDeg)) return 0;
  return ((((toDeg - fromDeg) % 360) + 540) % 360) - 180;
}

export function lerpAngleDeg(fromDeg, toDeg, t) {
  const f = clamp(Number.isFinite(t) ? t : 0, 0, 1);
  return normalizeAngleDeg(fromDeg + shortestAngleDeltaDeg(fromDeg, toDeg) * f);
}

function poseDeltaSignificant(prev, next, hour = null) {
  if (!prev || !next) return true;
  if (hour != null && prev.hour != null && prev.hour !== hour) return true;
  const moved = Math.hypot((next.x ?? 0) - (prev.x ?? 0), (next.y ?? 0) - (prev.y ?? 0));
  if (moved >= TELEPORT_POS_EPS_M - 1e-9) return true;
  const dYaw = Math.abs(shortestAngleDeltaDeg(prev.yaw_deg ?? 0, next.yaw_deg ?? 0));
  if (dYaw >= TELEPORT_ANGLE_EPS_DEG - 1e-9) return true;
  const dPitch = Math.abs((next.pitch_deg ?? 0) - (prev.pitch_deg ?? 0));
  return dPitch >= TELEPORT_ANGLE_EPS_DEG - 1e-9;
}

export function blockedTrackEdges(route) {
  const blocked = new Set();
  const track = Array.isArray(route?.track) ? route.track : [];
  for (const item of Array.isArray(route?.physics_anomalies) ? route.physics_anomalies : []) {
    if (anomalySeverity(item) !== 'hard_break') continue;
    const idx = item?.index;
    if (Number.isInteger(idx) && idx > 0) blocked.add(idx);
    const code = item?.kind || item?.code;
    if (code === 'OUT_OF_BOUNDS' && Number.isInteger(idx) && idx + 1 < track.length) {
      blocked.add(idx + 1);
    }
  }
  for (let index = 1; index < track.length; index++) {
    if (track[index]?.break_before !== true) continue;
    const dt = (Number(track[index]?.t_sec) || 0) - pointDepartTime(track[index - 1]);
    if (dt > 1e-9) blocked.add(index);
  }
  return blocked;
}

function trackHeading(track, anchorIndex, blocked) {
  if (!track.length || !isFinitePoint(track[anchorIndex]?.xy)) return 0;
  let left = anchorIndex, right = anchorIndex;
  while (left > 0 && !blocked.has(left)) left--;
  while (right + 1 < track.length && !blocked.has(right + 1)) right++;
  const origin = track[anchorIndex].xy;
  let behind = anchorIndex, ahead = anchorIndex;
  for (let index = left; index <= anchorIndex; index++) {
    if (isFinitePoint(track[index]?.xy) && distance(track[index].xy, origin) >= 3) behind = index;
  }
  for (let index = anchorIndex + 1; index <= right; index++) {
    if (isFinitePoint(track[index]?.xy) && distance(track[index].xy, origin) >= 3) { ahead = index; break; }
  }
  if (behind < anchorIndex && ahead > anchorIndex && distance(track[behind].xy, track[ahead].xy) >= 3) {
    return yaw(track[behind].xy, track[ahead].xy);
  }
  if (ahead > anchorIndex && distance(origin, track[ahead].xy) > 1e-5) return yaw(origin, track[ahead].xy);
  if (behind < anchorIndex && distance(track[behind].xy, origin) > 1e-5) return yaw(track[behind].xy, origin);
  for (let index = Math.max(1, left); index <= right; index++) {
    if (!blocked.has(index) && isFinitePoint(track[index - 1]?.xy) && isFinitePoint(track[index]?.xy) &&
        distance(track[index - 1].xy, track[index].xy) > 1e-5) return yaw(track[index - 1].xy, track[index].xy);
  }
  return 0;
}

function vertexTurnDeg(track, anchorIndex, blocked) {
  if (!track.length || !isFinitePoint(track[anchorIndex]?.xy)) return 0;
  const origin = track[anchorIndex].xy;
  let inYaw = null, inYawWide = null;
  for (let index = anchorIndex - 1; index >= 0; index--) {
    if (blocked.has(index + 1)) break;
    if (!isFinitePoint(track[index]?.xy)) continue;
    const d = distance(track[index].xy, origin);
    if (inYaw == null && d > 1e-3) inYaw = yaw(track[index].xy, origin);
    if (d >= 3) {
      inYawWide = yaw(track[index].xy, origin);
      break;
    }
  }
  let outYaw = null, outYawWide = null;
  for (let index = anchorIndex + 1; index < track.length; index++) {
    if (blocked.has(index)) break;
    if (!isFinitePoint(track[index]?.xy)) continue;
    const d = distance(origin, track[index].xy);
    if (outYaw == null && d > 1e-3) outYaw = yaw(origin, track[index].xy);
    if (d >= 3) {
      outYawWide = yaw(origin, track[index].xy);
      break;
    }
  }
  const nearTurn = inYaw != null && outYaw != null ? Math.abs(shortestAngleDeltaDeg(inYaw, outYaw)) : 0;
  const wideTurn = inYawWide != null && outYawWide != null ? Math.abs(shortestAngleDeltaDeg(inYawWide, outYawWide)) : 0;
  return Math.max(nearTurn, wideTurn);
}

function isZeroOffsetVertex(track, index, blocked) {
  if (!track[index]) return true;
  if (isDwellPoint(track[index])) return true;
  if (index > 0 && blocked.has(index)) return true;
  if (index + 1 < track.length && blocked.has(index + 1)) return true;
  return false;
}

function resolveRoadWidthM(route, tSec, anchor, next, options) {
  const direct = Number(options?.roadWidthM ?? options?.road_width_m);
  if (Number.isFinite(direct) && direct > 0) return direct;
  for (const pt of [anchor, next]) {
    const w = Number(pt?.road_width_m ?? pt?.width_m);
    if (Number.isFinite(w) && w > 0) return w;
  }
  const roadsByKey = options?.roadsByKey;
  const matched = Array.isArray(route?.matched_roads)
    ? route.matched_roads.find(m =>
        Number.isFinite(m?.t_start) && Number.isFinite(m?.t_end) &&
        tSec >= m.t_start - 1e-6 && tSec <= m.t_end + 1e-6)
    : null;
  if (matched) {
    const mw = Number(matched.road_width_m ?? matched.width_m);
    if (Number.isFinite(mw) && mw > 0) return mw;
    if (matched.segment_key && roadsByKey) {
      const road = roadsByKey instanceof Map ? roadsByKey.get(matched.segment_key) : roadsByKey[matched.segment_key];
      const rw = Number(road?.width_m ?? road?.road_width_m);
      if (Number.isFinite(rw) && rw > 0) return rw;
    }
  }
  const seg = segmentAtTime(route, tSec);
  const sw = Number(seg?.road_width_m ?? seg?.width_m);
  if (Number.isFinite(sw) && sw > 0) return sw;
  const rw = Number(route?.road_width_m ?? route?.width_m);
  if (Number.isFinite(rw) && rw > 0) return rw;
  return null;
}

export function computeRightLaneOffset({
  captureMode = 'walk',
  yawDeg = 0,
  roadWidthM = null,
  turnDeg = 0,
  moving = true,
  edgeScale = 1,
} = {}) {
  if (!moving || captureMode === 'fixed_pan' || !Number.isFinite(yawDeg)) {
    return { dx: 0, dy: 0, offset_m: 0 };
  }
  const isFastMode = captureMode === 'bike' || captureMode === 'mixed';
  const base = isFastMode ? 1.6 : 1.2;
  const unknownWidthCap = isFastMode ? 1.4 : 1.0;
  const widthNum = Number(roadWidthM);
  const widthCap = Number.isFinite(widthNum) && widthNum > 0 ? 0.28 * widthNum : unknownWidthCap;
  const absTurn = Number.isFinite(turnDeg) ? Math.abs(shortestAngleDeltaDeg(0, turnDeg)) : 0;
  const turnFactor = absTurn <= 35
    ? 1
    : absTurn >= 110
      ? 0
      : (110 - absTurn) / (110 - 35);
  const scale = clamp(Number.isFinite(edgeScale) ? edgeScale : 1, 0, 1);
  const offsetM = Math.min(base, widthCap) * turnFactor * scale;
  if (offsetM <= 1e-6) return { dx: 0, dy: 0, offset_m: 0 };
  const rad = yawDeg * Math.PI / 180;
  // Campus XY (+X=East, +Y=North): forward (cos, sin) -> right-hand normal (sin, -cos)
  return {
    dx: Math.sin(rad) * offsetM,
    dy: -Math.cos(rad) * offsetM,
    offset_m: offsetM,
  };
}

function poseResult(track, index, centerXy, second, yawDeg, onAnomaly = false, fraction = 0, laneOffset = null) {
  const dx = laneOffset?.dx || 0;
  const dy = laneOffset?.dy || 0;
  const x = centerXy[0] + dx;
  const y = centerXy[1] + dy;
  return {
    x,
    y,
    xy: [x, y],
    center_xy: [centerXy[0], centerXy[1]],
    lane_offset_m: laneOffset?.offset_m || 0,
    yaw_deg: normalizeAngleDeg(yawDeg),
    t_sec: second,
    point: track[index] || null,
    index,
    fraction,
    onAnomaly,
  };
}

export function sampleTrackPose(route, tSec, options = {}) {
  const track = Array.isArray(route?.track) ? route.track : [];
  if (!track.length) return null;
  const blocked = blockedTrackEdges(route);
  const anomalies = Array.isArray(route?.physics_anomalies) ? route.physics_anomalies : [];
  const requested = Number.isFinite(Number(tSec)) ? Number(tSec) : Number(track[0]?.t_sec) || 0;
  let lo = 0, hi = track.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (Number(track[mid]?.t_sec) <= requested) lo = mid + 1;
    else hi = mid;
  }
  const index = clamp(lo - 1, 0, track.length - 1);
  const anchor = track[index];
  if (!isFinitePoint(anchor?.xy)) return null;
  const start = Number(anchor.t_sec) || 0;
  const end = pointDepartTime(anchor);
  if (requested <= start || requested <= end || index >= track.length - 1) {
    const previous = index > 0 ? track[index - 1] : null;
    const breakWindow = Boolean(previous && blocked.has(index) && Number.isFinite(anchor.t_sec) &&
      requested >= pointDepartTime(previous) && requested <= anchor.t_sec);
    const anomalyHere = anomalies.some(item =>
      item && item.index === index && Number.isFinite(item.t0) && Number.isFinite(item.t1) &&
      requested >= item.t0 && requested <= item.t1);
    const yawDeg = trackHeading(track, index, blocked);
    const hasPrevEdge = index > 0 && !blocked.has(index) && isFinitePoint(track[index - 1]?.xy) &&
      distance(track[index - 1].xy, anchor.xy) > 1e-3;
    const hasNextEdge = index + 1 < track.length && !blocked.has(index + 1) && isFinitePoint(track[index + 1]?.xy) &&
      distance(anchor.xy, track[index + 1].xy) > 1e-3;
    const moving = !breakWindow && !isZeroOffsetVertex(track, index, blocked) && (hasPrevEdge || hasNextEdge);
    const roadWidthM = moving ? resolveRoadWidthM(route, requested, anchor, null, options) : null;
    const turnDeg = moving ? vertexTurnDeg(track, index, blocked) : 0;
    const laneOffset = computeRightLaneOffset({
      captureMode: route?.capture_mode,
      yawDeg,
      roadWidthM,
      turnDeg,
      moving,
    });
    return poseResult(track, index, anchor.xy, requested, yawDeg, breakWindow || anomalyHere, 0, laneOffset);
  }
  const next = track[index + 1];
  if (!isFinitePoint(next?.xy)) {
    const yawDeg = trackHeading(track, index, blocked);
    return poseResult(track, index, anchor.xy, requested, yawDeg);
  }
  const nextStart = Number(next.t_sec);
  const isBlocked = blocked.has(index + 1);
  const anomaly = anomalies.some(item =>
    item && item.index === index + 1 && (
      (Number.isFinite(item.t0) && Number.isFinite(item.t1))
        ? (requested >= item.t0 && requested <= item.t1)
        : true
    ));
  if (isBlocked) {
    const takeNext = Math.abs(requested - nextStart) < Math.abs(requested - end);
    const pickedIndex = takeNext ? index + 1 : index;
    const yawDeg = trackHeading(track, pickedIndex, blocked);
    return poseResult(track, pickedIndex, track[pickedIndex].xy, requested, yawDeg, true);
  }
  if (!Number.isFinite(nextStart) || nextStart <= end || requested >= nextStart) {
    const yawDeg = trackHeading(track, index + 1, blocked);
    const moving = !isZeroOffsetVertex(track, index + 1, blocked) && distance(anchor.xy, next.xy) > 1e-3;
    const roadWidthM = moving ? resolveRoadWidthM(route, requested, next, null, options) : null;
    const turnDeg = moving ? vertexTurnDeg(track, index + 1, blocked) : 0;
    const laneOffset = computeRightLaneOffset({
      captureMode: route?.capture_mode,
      yawDeg,
      roadWidthM,
      turnDeg,
      moving,
    });
    return poseResult(track, index + 1, next.xy, requested, yawDeg, anomaly, 0, laneOffset);
  }
  const fraction = clamp((requested - end) / (nextStart - end), 0, 1);
  const centerXy = [
    anchor.xy[0] + (next.xy[0] - anchor.xy[0]) * fraction,
    anchor.xy[1] + (next.xy[1] - anchor.xy[1]) * fraction,
  ];
  const yawA = trackHeading(track, index, blocked);
  const yawB = trackHeading(track, index + 1, blocked);
  const smoothF = smoothstep(fraction);
  const segLen = distance(anchor.xy, next.xy);
  let yawDeg = lerpAngleDeg(yawA, yawB, smoothF);
  const dStart = fraction * segLen;
  const dEnd = (1 - fraction) * segLen;
  let segYaw = yawDeg;
  if (segLen > 1e-3) {
    segYaw = yaw(anchor.xy, next.xy);
    const segBlend = smoothstep(dStart / STRAIGHT_BLEND_ZONE_M) * smoothstep(dEnd / STRAIGHT_BLEND_ZONE_M);
    if (segBlend > 1e-4) yawDeg = lerpAngleDeg(yawDeg, segYaw, segBlend);
  }
  const moving = segLen > 1e-3;
  let laneOffset = null;
  if (moving) {
    const cornerZone = Math.min(STRAIGHT_BLEND_ZONE_M, segLen);
    const turnA = vertexTurnDeg(track, index, blocked);
    const turnB = vertexTurnDeg(track, index + 1, blocked);
    const cornerA = cornerZone > 1e-6 ? turnA * (1 - smoothstep(dStart / cornerZone)) : 0;
    const cornerB = cornerZone > 1e-6 ? turnB * (1 - smoothstep(dEnd / cornerZone)) : 0;
    const headingTurn = Math.abs(shortestAngleDeltaDeg(segYaw, yawDeg));
    const turnDeg = Math.max(cornerA, cornerB, headingTurn);
    const headingScale = headingTurn <= 60
      ? 1
      : headingTurn >= 90
        ? 0
        : 1 - smoothstep((headingTurn - 60) / 30);
    const rampZone = Math.min(LANE_RAMP_ZONE_M, segLen * 0.5);
    const sStart = isZeroOffsetVertex(track, index, blocked) && rampZone > 1e-6
      ? smoothstep(dStart / rampZone) : 1;
    const sEnd = isZeroOffsetVertex(track, index + 1, blocked) && rampZone > 1e-6
      ? smoothstep(dEnd / rampZone) : 1;
    const edgeScale = sStart * sEnd * headingScale;
    const widthA = resolveRoadWidthM(route, end, anchor, null, options);
    const widthB = resolveRoadWidthM(route, nextStart, next, null, options);
    const offsetA = computeRightLaneOffset({
      captureMode: route?.capture_mode,
      yawDeg,
      roadWidthM: widthA,
      turnDeg,
      moving: true,
      edgeScale,
    });
    if (widthA === widthB) {
      laneOffset = offsetA;
    } else {
      const offsetB = computeRightLaneOffset({
        captureMode: route?.capture_mode,
        yawDeg,
        roadWidthM: widthB,
        turnDeg,
        moving: true,
        edgeScale,
      });
      laneOffset = {
        dx: offsetA.dx + (offsetB.dx - offsetA.dx) * fraction,
        dy: offsetA.dy + (offsetB.dy - offsetA.dy) * fraction,
        offset_m: offsetA.offset_m + (offsetB.offset_m - offsetA.offset_m) * fraction,
      };
    }
  }
  return poseResult(track, fraction < 0.5 ? index : index + 1, centerXy, requested, yawDeg, anomaly, fraction, laneOffset);
}

function nearestTrackPoint(route, xy) {
  if (!isFinitePoint(xy) || !Array.isArray(route?.track) || !route.track.length) return null;
  const track = route.track, blocked = blockedTrackEdges(route);
  let best = null;
  const offer = (t, point) => {
    if (!isFinitePoint(point)) return;
    const metres = distance(xy, point);
    if (!best || metres < best.metres) best = { t_sec: t, metres };
  };
  for (let index = 0; index < track.length; index++) {
    const point = track[index];
    if (!isFinitePoint(point?.xy)) continue;
    offer(Number(point.t_sec) || 0, point.xy);
    if (Number.isFinite(point.t_end_sec)) offer(point.t_end_sec, point.xy);
    const next = track[index + 1];
    if (!next || blocked.has(index + 1) || !isFinitePoint(next.xy)) continue;
    const a = point.xy, b = next.xy, dx = b[0] - a[0], dy = b[1] - a[1];
    const denom = dx * dx + dy * dy;
    const fraction = denom ? clamp(((xy[0] - a[0]) * dx + (xy[1] - a[1]) * dy) / denom, 0, 1) : 0;
    const projected = [a[0] + fraction * dx, a[1] + fraction * dy];
    const moveStart = Number.isFinite(point.t_end_sec) ? point.t_end_sec : point.t_sec;
    offer(moveStart + fraction * (next.t_sec - moveStart), projected);
  }
  return best;
}

function validWorldPoint(value) {
  if (isFinitePoint(value)) return [value[0], value[1]];
  return value && Number.isFinite(value.x) && Number.isFinite(value.y) ? [value.x, value.y] : null;
}
function timeRank(route, mode) {
  return mode === 'all' || (route?.segments || []).some(segment => segTimeOfDay(segment) === mode) ? 0 : 1;
}

function routeTrackForMap(route) {
  const track = Array.isArray(route?.track) ? route.track : [];
  const blocked = blockedTrackEdges(route);
  const chunks = [];
  let points = [], chunkLength = 0, totalLength = 0;
  const finish = () => { if (points.length > 1) chunks.push({ points, length: chunkLength }); points = []; chunkLength = 0; };
  for (let index = 0; index < track.length; index++) {
    const current = track[index];
    if (!isFinitePoint(current?.xy)) continue;
    if (!points.length) points.push(current.xy);
    else if (blocked.has(index)) { finish(); points.push(current.xy); }
    else {
      points.push(current.xy);
      const span = distance(track[index - 1].xy, current.xy);
      chunkLength += span;
      totalLength += span;
    }
  }
  finish();
  chunks.sort((a, b) => b.length - a.length);
  const chosen = chunks[0];
  if (!chosen) return null;
  const path = new Path2D();
  path.moveTo(chosen.points[0][0], chosen.points[0][1]);
  for (let index = 1; index < chosen.points.length; index++) path.lineTo(chosen.points[index][0], chosen.points[index][1]);
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const point of chosen.points) {
    box[0] = Math.min(box[0], point[0]); box[1] = Math.min(box[1], point[1]);
    box[2] = Math.max(box[2], point[0]); box[3] = Math.max(box[3], point[1]);
  }
  return { route, path, points: chosen.points, box, length: totalLength, shortLabel: route.title || '实拍路线', rating: route.overall_rating };
}

function buildPassList(route) {
  return (Array.isArray(route?.passes) ? route.passes : [])
    .filter(pass => Number.isFinite(pass?.t_start) && Number.isFinite(pass?.t_end))
    .slice().sort((a, b) => a.t_start - b.t_start || a.t_end - b.t_end || (a.pass_idx ?? 0) - (b.pass_idx ?? 0));
}
function passAtTime(passes, tSec) {
  if (!passes.length) return null;
  const match = passes.find(pass => pass.t_start <= tSec && tSec <= pass.t_end);
  if (match) return match;
  return passes.reduce((best, pass) => {
    const gap = tSec < pass.t_start ? pass.t_start - tSec : tSec - pass.t_end;
    return !best || gap < best.gap ? { pass, gap } : best;
  }, null)?.pass || null;
}
function segmentAtTime(route, tSec) {
  const segments = Array.isArray(route?.segments) ? route.segments : [];
  const match = segments.find(segment => segment.t_start <= tSec && tSec <= segment.t_end);
  if (match) return match;
  return segments.reduce((best, segment) => {
    const gap = tSec < segment.t_start ? segment.t_start - tSec : tSec - segment.t_end;
    return !best || gap < best.gap ? { segment, gap } : best;
  }, null)?.segment || null;
}
function nearestAnchor(route, tSec) {
  let picked = null, best = Infinity;
  for (const point of route?.track || []) {
    if (!Number.isFinite(point?.t_sec)) continue;
    const held = tSec >= point.t_sec && tSec <= (point.t_end_sec ?? point.t_sec);
    const gap = held ? 0 : Math.abs(tSec - point.t_sec);
    if (gap < best) { best = gap; picked = point; }
  }
  return picked;
}
function formatClock(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
}
function qualityLabel(segment) {
  if (!segment) return '未分类';
  const rating = RATING_LABEL[segment.rating] || '未评级';
  const quality = ({ day_clear: '白天清晰', night: '夜景', backlight_shaky: '逆光或晃动', needs_reshoot: '待补拍' })[segment.quality] || segment.quality || '';
  return [quality, rating].filter(Boolean).join(' · ');
}
function pathPose(_target, progress, _pass = null, route = null) {
  return route ? sampleTrackPose(route, clamp(Number(progress) || 0, 0, 1) * durationOf(route)) : null;
}
export const roadPoseAt = pathPose;

export function engineUrl({ x, y, yaw_deg }, hour) {
  return '/_local/engine/index.html?embed=streetview#here_' + Math.round(x * 10) + '_' + Math.round(y * 10) +
    '_' + compass(yaw_deg) + '_1_' + hour * 60;
}

export class StreetviewWorkbench {
  constructor({ map, routesById, local, compare, notify, onBeforeOpen, onTimeChange, onClose } = {}) {
    Object.assign(this, { map, routesById, local, compare, notify, onBeforeOpen, onTimeChange, onClose });
    this.workspace = $('workspace');
    this.dock = $('streetview-dock');
    this.frame = $('sv-engine');
    this.scrub = $('sv-scrub');
    this.open = false;
    this.follow = true;
    this.cycles = false;
    this.enginePaused = false;
    this.daemonActive = false;
    this.vramReleased = false;
    this.walking = false;
    this.walkFrame = 0;
    this.lastWalkTime = 0;
    this.lastSent = null;
    this.scrubbing = false;
    this.mediaLoading = false;
    this.statusTimer = 0;
    this.bootPct = 0;
    this.bootDismissed = false;
    this.bootStarting = false;
    this.target = null;
    this.pose = null;
    this.modeButtons = this.dock?.querySelectorAll('[data-sv-mode]') || [];
    this.packs = new Map();
    this.mapFocus = null;
    this.roadCacheSource = null;
    this.roadsByKeyCache = null;
    this.viewAdjustment = { yaw_deg: 0, pitch_deg: 0 };

    $('sv-close').onclick = () => this.close();
    $('sv-fullscreen').onclick = () => this.layout(this.fullscreen ? 'split' : 'fullscreen');
    $('sv-mount').onclick = () => this.local?.choose?.();
    $('sv-boot-dismiss').onclick = () => { this.bootDismissed = true; this.hideBootOverlay(); };
    $('sv-follow').onclick = () => {
      this.follow = !this.follow;
      $('sv-follow').setAttribute('aria-pressed', String(this.follow));
      if (this.follow && this.ready && !this.cycles) this.teleport();
    };
    $('sv-render').onclick = () => this.render(false);
    $('sv-render-cancel').onclick = () => this.returnToLive3D();
    $('sv-free').onclick = () => this.releaseVram();
    $('sv-pack').onclick = () => this.openPack();
    $('sv-walk').onclick = () => this.walking ? this.stopWalking(false) : this.startWalking();
    for (const button of this.modeButtons) button.onclick = () => this.setMode(button.dataset.svMode);
    $('sv-wipe').oninput = event => $('sv-layers').style.setProperty('--wipe', event.target.value + '%');
    this.scrub.addEventListener('pointerdown', () => { this.scrubbing = true; });
    this.scrub.addEventListener('pointerup', () => { this.scrubbing = false; });
    this.scrub.addEventListener('pointercancel', () => { this.scrubbing = false; });
    this.scrub.addEventListener('input', () => {
      if (!this.target) return;
      this.stopWalking(false, { flush: false });
      this.returnToLive3D(true, false);
      this.seekTime(Number(this.scrub.value), true, false);
    });
    this.scrub.addEventListener('change', () => {
      this.scrubbing = false;
      if (this.target) this.seekTime(Number(this.scrub.value), true, false);
    });
    window.addEventListener('message', event => this.onMessage(event));
    window.addEventListener('pagehide', () => this.close());
    document.addEventListener('keydown', event => {
      if (!this.open || event.defaultPrevented || event.key !== 'Escape' || !$('lightbox').hidden) return;
      if (!$('results').hidden || !$('more-panel').hidden) return;
      if (event.target.matches?.('input:not([type="range"]), select, textarea')) return;
      if (this.fullscreen) this.layout('split');
      else this.close();
    });
  }

  get timeOfDay() {
    if (!this.target) return this.map?.timeMode === 'night' ? 'night' : 'day';
    const segment = segmentAtTime(this.target.route, this.target.tSec);
    if (this.map?.timeMode === 'all') return segment?.time_of_day || this.target.route.time_of_day || 'day';
    return this.map?.timeMode || segment?.time_of_day || 'day';
  }
  get hour() { return this.timeOfDay === 'night' ? 20 : 14; }
  routeById(id) { return this.routesById instanceof Map ? this.routesById.get(id) || null : this.routesById?.[id] || null; }

  getCurrentState() {
    const route = this.target?.route;
    const pass = route ? passAtTime(this.target.passes, this.target.tSec) : null;
    return { open: Boolean(this.open), videoId: this.open && route ? route.video_id : null,
      tSec: this.open && this.target ? this.target.tSec : null, passIdx: this.open && pass ? pass.pass_idx : null };
  }

  getRoadsByKey() {
    const roads = this.map?.bundle?.roads;
    if (!Array.isArray(roads) || !roads.length) return null;
    if (this.roadCacheSource !== roads) {
      this.roadCacheSource = roads;
      this.roadsByKeyCache = new Map();
      for (const road of roads) {
        if (road?.segment_key) this.roadsByKeyCache.set(road.segment_key, road);
      }
    }
    return this.roadsByKeyCache;
  }

  setViewAdjustment({ yaw_deg = 0, pitch_deg = 0 } = {}) {
    this.viewAdjustment = { yaw_deg: Number.isFinite(yaw_deg) ? yaw_deg : 0,
      pitch_deg: Number.isFinite(pitch_deg) ? pitch_deg : 0 };
    if (this.target) this.updateAtTime(this.target.tSec, true, { syncMedia: false });
  }

  findVideoAtPoint(point) {
    const routes = this.routesById instanceof Map ? [...this.routesById.values()] : Object.values(this.routesById || {});
    let best = null;
    for (const route of routes) {
      const match = nearestTrackPoint(route, point);
      if (!match) continue;
      const rank = timeRank(route, this.map?.timeMode);
      if (!best || rank < best.rank || (rank === best.rank && match.metres < best.metres)) {
        best = { route, tSec: match.t_sec, metres: match.metres, rank };
      }
    }
    return best;
  }

  findReferenceCandidate(refs, point, hintTime = null) {
    let best = null;
    const seen = new Set();
    for (const ref of refs) {
      const route = this.routeById(ref?.video_id);
      if (!route?.track?.length) continue;
      const key = route.video_id + '|' + String(ref.pass_idx ?? ref.seg_idx ?? '') + '|' + String(ref.t_start ?? '');
      if (seen.has(key)) continue;
      seen.add(key);
      const start = Number.isFinite(ref.t_start) ? ref.t_start : 0;
      const end = Number.isFinite(ref.t_end) ? Math.max(start, ref.t_end) : start;
      const times = [start, end, (start + end) / 2];
      if (Number.isFinite(hintTime)) times.push(clamp(hintTime, start, end));
      let picked = null;
      for (const time of times) {
        const pose = sampleTrackPose(route, time);
        if (!pose) continue;
        const metres = isFinitePoint(point) ? distance(point, pose.center_xy || pose.xy) : 0;
        if (!picked || metres < picked.metres) picked = { tSec: time, metres };
      }
      if (!picked) continue;
      const score = picked.metres + timeRank(route, this.map?.timeMode) * 2 + (RATING_RANK[ref.rating] ?? 5) * 0.3;
      if (!best || score < best.score) best = { route, tSec: picked.tSec, score, ref };
    }
    return best;
  }

  open(target, hitInfo = null, worldPoint = null) {
    if (target?.video_id) {
      const explicit = Number.isFinite(hitInfo) ? hitInfo :
        Number.isFinite(hitInfo?.tSec) ? hitInfo.tSec : Number.isFinite(hitInfo?.t_sec) ? hitInfo.t_sec : undefined;
      return this.openVideo(target.video_id, explicit, { play: Boolean(hitInfo?.play),
        passIdx: hitInfo?.passIdx, worldPoint });
    }
    const point = validWorldPoint(worldPoint) || validWorldPoint(hitInfo?.xy) || validWorldPoint(target?.center) ||
      validWorldPoint(target?.xy?.[0]) || [Number(this.map?.x) || 0, Number(this.map?.y) || 0];
    const bundle = this.map?.bundle || {};
    const refs = [];
    const key = typeof target?.segment_key === 'string' ? target.segment_key : null;
    const osmId = target?.osm_id == null ? null : String(target.osm_id);
    if (key) refs.push(...(bundle.road_coverage_by_segment?.[key]?.route_refs || []));
    if (osmId) refs.push(...(bundle.road_coverage?.[osmId]?.route_refs || []));
    const buildingIds = [...(Array.isArray(target?.building_ids) ? target.building_ids : []),
      target?.building_id, target?.exterior_id, target?.id, target?.poly_id].filter(id => id != null);
    for (const id of buildingIds) refs.push(...(bundle.building_coverage?.[String(id)]?.route_refs || []));
    for (const route of bundle.routes || []) {
      for (const ref of route.matched_roads || []) {
        if ((key && ref.segment_key === key) || (osmId && String(ref.osm_id) === osmId)) refs.push(ref);
      }
    }
    let candidate = null;
    const pass = hitInfo?.pass;
    if (pass?.video_id) {
      const route = this.routeById(pass.video_id);
      if (route) {
        let tSec = Number.isFinite(pass.t_start) ? pass.t_start : 0;
        if (Number.isFinite(hitInfo?.u) && Number.isFinite(pass.u0) && Number.isFinite(pass.u1)) {
          const fraction = pass.u1 > pass.u0 ? clamp((hitInfo.u - pass.u0) / (pass.u1 - pass.u0), 0, 1) : 0;
          tSec = pass.direction === 'reverse'
            ? pass.t_end - fraction * (pass.t_end - pass.t_start)
            : pass.t_start + fraction * (pass.t_end - pass.t_start);
        }
        candidate = { route, tSec };
      }
    }
    candidate ||= this.findReferenceCandidate(refs, point, pass?.t_start);
    candidate ||= this.findVideoAtPoint(point);
    return candidate?.route ? this.openVideo(candidate.route.video_id, candidate.tSec || 0,
      { passIdx: candidate.ref?.pass_idx }) : false;
  }
  openAt(target, hitInfo = null, worldPoint = null) { return this.open(target, hitInfo, worldPoint); }
  openRoute(route, tSec = 0, play = false) { return this.openVideo(route?.video_id, tSec, { play }); }
  initialTarget() {
    const picked = this.findVideoAtPoint([Number(this.map?.x) || 0, Number(this.map?.y) || 0]);
    return picked ? this.openVideo(picked.route.video_id, picked.tSec) : false;
  }

  openVideo(videoId, tSec, opts = {}) {
    const route = this.routeById(videoId);
    if (!route || !Array.isArray(route.track) || !route.track.length) return false;
    const passes = buildPassList(route);
    const hasRequestedSecond = tSec !== undefined && tSec !== null && Number.isFinite(Number(tSec));
    let second = normalizeSecond(route, hasRequestedSecond ? tSec : 0);
    if (Number.isInteger(opts?.passIdx)) {
      const selected = passes.find(item => item.pass_idx === opts.passIdx) || passes[opts.passIdx];
      if (selected && !hasRequestedSecond) second = normalizeSecond(route, selected.t_start);
    }
    if (!this.open) {
      this.mapFocus = this.map ? { x: this.map.x, y: this.map.y, z: this.map.z } : null;
      this.onBeforeOpen?.();
      this.open = true;
      if (this.map) this.map.pickNearest = true;
      this.dock.hidden = false;
      this.workspace.classList.add('streetview-active');
      this.workspace.parentElement.classList.add('streetview-active');
      this.legendOpen = $('legend').open;
      $('legend').open = false;
      $('streetview-toggle').setAttribute('aria-pressed', 'true');
      this.layout('split');
      this.loadPacks();
      this.syncDaemonBadge();
    }
    this.stopWalking(false, { flush: false });
    this.returnToLive3D(true, false);
    this.hideJuncMenu();
    const spot = routeTrackForMap(route);
    if (spot) this.map?.setSpotlightTrack(spot);
    const worldFocus = validWorldPoint(opts?.worldPoint);
    if (worldFocus) this.map?.followPoint(worldFocus);
    this.target = { route, passes, pass: null, tSec: second, t_sec: second, pose: null,
      yawOffsetDeg: Number.isFinite(opts?.yawOffsetDeg) ? opts.yawOffsetDeg : 0,
      pitchOffsetDeg: Number.isFinite(opts?.pitchOffsetDeg) ? opts.pitchOffsetDeg : 0,
      label: route.title || route.video_id, spot };
    this.viewAdjustment = { yaw_deg: 0, pitch_deg: 0 };
    this.updateAtTime(second, false);
    this.showEngine();
    this.refreshMedia(Boolean(opts?.play));
    return true;
  }

  syncPass(second) {
    if (!this.target) return null;
    this.target.pass = passAtTime(this.target.passes, second);
    this.target.passIdx = this.target.pass?.pass_idx ?? null;
    if (this.map) this.map.selectedPass = null;
    return this.target.pass;
  }

  updateAtTime(value, moving = false, options = {}) {
    if (!this.open || !this.target) return;
    const { syncMedia = true } = options || {};
    const route = this.target.route, second = normalizeSecond(route, value);
    const pose = sampleTrackPose(route, second, { roadsByKey: this.getRoadsByKey() });
    if (!pose) return;
    pose.yaw_deg = normalizeAngleDeg(pose.yaw_deg + this.target.yawOffsetDeg + this.viewAdjustment.yaw_deg);
    pose.pitch_deg = clamp(PITCH + this.target.pitchOffsetDeg + this.viewAdjustment.pitch_deg, -71.6, 64.2);
    this.target.tSec = this.target.t_sec = second;
    this.target.pose = pose;
    this.pose = { x: pose.x, y: pose.y, yaw_deg: pose.yaw_deg, pitch_deg: pose.pitch_deg, fov_deg: 68 };
    this.syncPass(second);
    this.target.segment = segmentAtTime(route, second);
    this.target.nearAnchor = nearestAnchor(route, second);
    this.target.onAnomaly = pose.onAnomaly;
    this.onTimeChange?.(route.video_id, second);
    this.renderRoadHeader();
    this.syncScrubberUI();
    this.updatePose(this.pose, moving);
    if (syncMedia && this.video && !this.video.hidden) this.seekVideoTo(second);
    this.updateKeyframeFallback(second);
  }

  seekTime(value, syncMedia = true, _autoPlay = false) {
    if (!this.target) return;
    const second = normalizeSecond(this.target.route, value);
    this.updateAtTime(second, true, { syncMedia });
    if (syncMedia && this.video?.hidden) this.seekVideoTo(second);
    if (this.follow && this.ready && !this.cycles) this.teleport();
  }
  seekVideoTo(second) {
    if (!this.video || this.video.readyState < 1) return;
    const duration = Number.isFinite(this.video.duration) ? this.video.duration : durationOf(this.target?.route);
    const bounded = clamp(second, 0, duration || second);
    if (Math.abs(this.video.currentTime - bounded) > 0.04) this.video.currentTime = bounded;
  }
  syncFromVideoTime(second) {
    if (!this.target || !Number.isFinite(second)) return;
    const clamped = normalizeSecond(this.target.route, second);
    const sameTime = Boolean(this.target.pose) && Math.abs(this.target.tSec - clamped) < 1e-4;
    if (!sameTime) this.updateAtTime(clamped, true, { syncMedia: false });
    if (!this.follow || !this.ready || this.cycles || !this.target.pose) return;
    const previous = this.lastSent;
    const now = performance.now();
    if (!previous || (now - previous.at >= TELEPORT_THROTTLE_MS &&
        poseDeltaSignificant(previous, this.target.pose, this.hour))) {
      if (sameTime) {
        this.pose = {
          x: this.target.pose.x,
          y: this.target.pose.y,
          yaw_deg: this.target.pose.yaw_deg,
          pitch_deg: this.target.pose.pitch_deg,
          fov_deg: this.pose?.fov_deg ?? 68,
        };
      }
      this.teleport();
    }
  }
  changeTime() {
    if (!this.open || !this.target) return;
    this.updateAtTime(this.target.tSec, false, { syncMedia: false });
    if (this.follow && this.ready && !this.cycles) this.teleport();
  }

  layout(mode) {
    this.fullscreen = mode === 'fullscreen';
    this.workspace.classList.toggle('streetview-full', this.fullscreen);
    $('sv-fullscreen').setAttribute('aria-pressed', String(this.fullscreen));
    $('sv-fullscreen').textContent = this.fullscreen ? '↙' : '⛶';
    $('sv-fullscreen').title = this.fullscreen ? '恢复分屏' : '全屏';
  }

  close() {
    this.stopWalking(false, { flush: false });
    this.stopStatusPolling();
    this.cancelRender();
    this.engineRequest?.abort();
    this.engineRequest = null;
    clearTimeout(this.engineTimer);
    if (!this.open) { this.clearMedia(); return; }
    this.open = false;
    this.hideJuncMenu();
    this.hideBootOverlay();
    this.bootStarting = false;
    this.bootDismissed = false;
    this.bootPct = 0;
    this.layout('split');
    this.clearMedia();
    this.frame.removeAttribute('src');
    this.frame.hidden = true;
    this.ready = this.cycles = this.enginePaused = false;
    this.dock.hidden = true;
    this.workspace.classList.remove('streetview-active');
    this.workspace.parentElement.classList.remove('streetview-active');
    $('streetview-toggle').setAttribute('aria-pressed', 'false');
    $('legend').open = Boolean(this.legendOpen);
    if (this.map) {
      this.map.setCameraPose(null);
      this.map.setSpotlightTrack(null);
      this.map.selectedPass = null;
      this.map.selectedU = null;
      if (this.mapFocus) {
        this.map.fit = this.map.flight = null;
        this.map.x = this.mapFocus.x;
        this.map.y = this.mapFocus.y;
        this.map.z = this.mapFocus.z;
        this.map.invalidate();
      }
    }
    this.target = this.pose = this.mapFocus = this.lastSent = null;
    this.onClose?.();
  }

  renderRoadHeader() {
    if (!this.target) return;
    const route = this.target.route;
    $('sv-location').textContent = this.target.label;
    $('sv-location').title = route.video_id;
    const badge = $('sv-kind-badge');
    badge.textContent = this.target.segment ? qualityLabel(this.target.segment) : '整条视频';
    badge.classList.toggle('is-branch', this.target.segment?.time_of_day === 'night');
    badge.hidden = false;
    $('sv-dirs').replaceChildren();
    $('sv-dirs').hidden = true;
    this.renderPasses();
  }
  renderPasses() {
    const container = $('sv-passes');
    container.replaceChildren();
    const passes = this.target?.passes || [];
    if (!passes.length) { container.hidden = true; return; }
    const current = this.target.pass || passAtTime(passes, this.target.tSec);
    const index = Math.max(0, passes.indexOf(current));
    const active = document.createElement('button');
    active.type = 'button'; active.className = 'sv-pass-pill';
    active.textContent = '第 ' + (index + 1) + ' / ' + passes.length + ' 趟 · ' + formatClock(this.target.tSec);
    active.title = '视频完整时间轴持续播放，点击定位到当前趟次起点';
    active.setAttribute('aria-pressed', 'true');
    active.onclick = () => this.seekTime(current.t_start, true, false);
    container.append(active);
    if (passes.length > 1) {
      const next = document.createElement('button');
      next.type = 'button'; next.className = 'sv-pass-pill';
      next.textContent = '下一趟 ⏭';
      next.title = '定位到同一视频下一趟，末趟后回到第一趟';
      next.onclick = () => this.seekTime(passes[(index + 1) % passes.length].t_start, true, false);
      container.append(next);
    }
    container.hidden = false;
  }
  hideJuncMenu() {
    const menu = $('sv-junc-menu');
    if (menu) { menu.hidden = true; menu.replaceChildren(); }
    const tip = $('sv-junc-tip');
    if (tip) tip.hidden = true;
  }
  renderJunctionMarkers() {
    const items = $('sv-junctions');
    items.replaceChildren();
    items.hidden = true;
  }

  syncScrubberUI() {
    const route = this.target?.route;
    if (!route) return;
    const duration = durationOf(route);
    this.scrub.min = '0'; this.scrub.max = String(Math.max(duration, 0.1));
    this.scrub.step = '0.1'; this.scrub.disabled = duration <= 0;
    this.scrub.value = String(clamp(this.target.tSec, 0, duration));
    this.scrub.style.setProperty('--sv-track', this.timeOfDay === 'night' ? '#10b981' : '#16a34a');
    const track = route.track || [];
    const segment = this.target.segment, anchor = this.target.nearAnchor;
    const buildings = (segment?.visible_buildings || []).map(item => item.name || item.building_id).filter(Boolean);
    const summary = String(segment?.permanent_summary || segment?.label || '沿实拍视频整段连续定位').trim();
    const observation = (segment?.observations || []).map(item => item.detail).find(Boolean) || '';
    const anchorInfo = anchor ? [anchor.label, anchor.rating && (RATING_LABEL[anchor.rating] || anchor.rating), anchor.scenery_note]
      .filter(Boolean).join(' · ') : '';
    const shortSummary = summary.length > 46 ? summary.slice(0, 45) + '…' : summary;
    const locationInfo = anchor?.label || track.at(-1)?.label || route.title || route.video_id;
    const clockText = formatClock(this.target.tSec) + ' / ' + formatClock(duration);
    const startDetail = (segment ? qualityLabel(segment) : '实拍全程') + ' · ' + shortSummary;
    $('sv-start-label').textContent = this.target.onAnomaly
      ? ANOMALY_MESSAGE + ' · ' + startDetail
      : startDetail;
    $('sv-start-label').title = (this.target.onAnomaly ? ANOMALY_MESSAGE + '\n' : '') +
      summary + (observation ? '\n' + observation : '');
    const shortObservation = observation.length > 32 ? observation.slice(0, 31) + '…' : observation;
    $('sv-end-label').textContent = (buildings.length ? '可见 ' + buildings.slice(0, 3).join('、') : locationInfo) +
      (shortObservation ? ' · ' + shortObservation : '');
    $('sv-end-label').title = [locationInfo, buildings.join('、'), anchorInfo].filter(Boolean).join(' · ');
    const pieces = [clockText, segment ? qualityLabel(segment) : '实拍全程'];
    if (buildings.length) pieces.push('可见 ' + buildings.slice(0, 4).join('、') + (buildings.length > 4 ? '等' : ''));
    if (summary) pieces.push(summary);
    if (observation) pieces.push(observation);
    if (anchorInfo) pieces.push('锚点 ' + anchorInfo);
    if (this.target.onAnomaly) pieces.push(ANOMALY_MESSAGE);
    $('sv-hud').textContent = clockText;
    $('sv-hud').title = pieces.join('\n');
    $('sv-hud').setAttribute('aria-label', pieces.join('。'));
    this.renderPasses();
  }

  updateKeyframeFallback(second) {
    const route = this.target?.route;
    if (!route || (this.video && !this.video.hidden)) return;
    const frame = this.local?.getFrames?.(route.video_id, second, second, 1)?.[0];
    if (!frame || this.currentThumbPath === frame.relpath) return;
    this.currentThumbPath = frame.relpath;
    const target = this.target, thumb = $('sv-thumb');
    Promise.resolve(this.local.resolveUrl(frame.relpath)).then(url => {
      if (!this.open || this.target !== target || !url || (this.video && !this.video.hidden)) return;
      thumb.src = url; thumb.hidden = false;
      $('sv-real-empty').hidden = true;
      $('sv-real-label').textContent = '实拍画面';
      this.hasReal = true;
      this.updateModes();
    });
  }
  setWalkButton(active) {
    this.walking = active;
    $('sv-walk').setAttribute('aria-pressed', String(active));
    $('sv-walk').textContent = active ? '⏸ 暂停' : '▶ 沿路走';
  }
  flushPendingTeleport() {
    if (!this.open || !this.target || !this.pose || !this.follow || !this.ready || this.cycles) return false;
    const prev = this.lastSent;
    const next = this.pose;
    const unchanged = Boolean(
      prev &&
      prev.hour === this.hour &&
      Math.hypot((next.x ?? 0) - (prev.x ?? 0), (next.y ?? 0) - (prev.y ?? 0)) < 1e-6 &&
      Math.abs(shortestAngleDeltaDeg(prev.yaw_deg ?? 0, next.yaw_deg ?? 0)) < 1e-6 &&
      Math.abs((next.pitch_deg ?? 0) - (prev.pitch_deg ?? 0)) < 1e-6
    );
    if (unchanged) return false;
    this.teleport();
    return true;
  }
  startWalking() {
    const target = this.target;
    if (!target) return;
    this.returnToLive3D(true, true);
    if (target.tSec >= durationOf(target.route) - 0.1) this.seekTime(0, true, false);
    this.setWalkButton(true);
    this.lastWalkTime = performance.now();
    if (this.video && !this.video.hidden && typeof this.video.play === 'function') {
      const video = this.video;
      this.seekVideoTo(target.tSec);
      let playResult;
      try {
        playResult = video.play();
      } catch {
        playResult = Promise.reject(new Error('play rejected'));
      }
      Promise.resolve(playResult).then(() => {
        if (!this.walking || this.target !== target || this.video !== video) {
          if (!video.paused) video.pause();
          return;
        }
        this.lastWalkTime = performance.now();
        this.runWalkLoop();
      }).catch(() => {
        if (this.walking && this.target === target) {
          this.stopWalking(false);
        }
      });
      return;
    }
    this.runWalkLoop();
  }
  stopWalking(snapToEnd = false, { flush = true } = {}) {
    cancelAnimationFrame(this.walkFrame);
    this.walkFrame = 0;
    this.setWalkButton(false);
    if (this.video && !this.video.paused) this.video.pause();
    if (snapToEnd && this.target) {
      this.seekTime(durationOf(this.target.route), true, false);
    } else if (flush) {
      this.flushPendingTeleport();
    }
  }
  runWalkLoop() {
    cancelAnimationFrame(this.walkFrame);
    const step = now => {
      if (!this.walking || !this.open || !this.target) return;
      const target = this.target;
      const delta = Math.max(0, Math.min(0.25, (now - this.lastWalkTime) / 1000));
      this.lastWalkTime = now;
      if (this.video && !this.video.hidden) {
        if (this.video.ended) {
          this.stopWalking(true);
          return;
        }
        if (this.video.paused) {
          this.stopWalking(false);
          return;
        }
        if (!this.scrubbing && !this.video.seeking) this.syncFromVideoTime(this.video.currentTime);
      } else if (!this.mediaLoading && target.tSec + delta >= durationOf(target.route)) {
        this.stopWalking(true);
        return;
      } else if (!this.mediaLoading) {
        this.syncFromVideoTime(target.tSec + delta);
      }
      this.walkFrame = requestAnimationFrame(step);
    };
    this.walkFrame = requestAnimationFrame(step);
  }

  clearMedia(keepVideo = false) {
    this.mediaSession = null;
    this.mediaLoading = false;
    this.currentThumbPath = null;
    if (this.video) {
      this.video.pause(); this.video.hidden = true;
      if (!keepVideo) {
        this.video.removeAttribute('src'); this.video.load(); this.video.remove(); this.video = null;
      }
    }
    this.videoEntry = null;
    $('sv-thumb').hidden = true;
    $('sv-thumb').removeAttribute('src');
    $('sv-real-empty').hidden = false;
    $('sv-mount').hidden = true;
    this.hasReal = false;
    this.setMode('side');
  }

  async refreshMedia(play = false) {
    if (!this.open || !this.target) return;
    const wasWalking = this.walking;
    const shouldPlay = Boolean(play || wasWalking);
    const target = this.target, route = target.route, id = route.video_id;
    const entry = this.local?.entries?.[id];
    const reuse = Boolean(this.video && entry && this.videoEntry === entry && !this.video.error);
    this.clearMedia(reuse);
    const session = this.mediaSession = Symbol();
    const current = () => this.mediaSession === session && this.target === target;
    const label = $('sv-real-label'), status = $('sv-real-status'), thumb = $('sv-thumb');
    label.textContent = '实拍路况'; label.title = route.video_id;
    const frame = this.local?.getFrames?.(id, target.tSec, target.tSec, 1)?.[0];
    const reveal = node => { node.hidden = false; $('sv-real-empty').hidden = true; this.hasReal = true; this.updateModes(); };
    const missing = () => {
      if (!current() || this.hasReal) return;
      $('sv-real-empty').hidden = false; this.setMode('side');
      status.textContent = this.local?.isReady?.()
        ? '本机暂未找到这段道路的实拍画面，仍可直接逛右侧 3D 校园。'
        : '这条路已有实拍记录，挂载本地素材后即可边看实拍边逛。';
      $('sv-mount').hidden = false;
      if (shouldPlay && !this.cycles && !this.walking) this.startWalking();
    };
    status.textContent = '正在读取实拍画面…';
    let videoPending = Boolean(entry?.media_relpath);
    this.mediaLoading = videoPending;
    if (frame) {
      this.currentThumbPath = frame.relpath;
      const url = await this.local.resolveUrl(frame.relpath);
      if (!current()) return;
      if (url) {
        thumb.onload = () => {
          if (!current() || (this.video && !this.video.hidden)) return;
          label.textContent = '实拍画面'; reveal(thumb);
          if (shouldPlay && !videoPending && !this.cycles && !this.walking) this.startWalking();
        };
        thumb.onerror = () => { if (!videoPending) missing(); };
        thumb.src = url;
      } else if (!videoPending) missing();
    }
    if (!videoPending) {
      this.mediaLoading = false;
      if (!frame) missing();
      else if (shouldPlay && !this.walking) this.startWalking();
      return;
    }
    const src = await this.local.resolveUrl(entry.media_relpath);
    if (!current()) return;
    if (!src) {
      videoPending = false; this.mediaLoading = false;
      if (!this.hasReal) missing();
      if (shouldPlay && !this.walking) this.startWalking();
      return;
    }
    const video = this.video ||= document.createElement('video');
    this.videoEntry = entry;
    video.controls = false; video.playsInline = true; video.hidden = true; video.preload = 'auto';
    video.setAttribute('aria-label', '当前整条视频实拍画面');
    let seekingInitial = true;
    const seekToInitial = () => {
      if (!current()) return;
      const cap = Number.isFinite(video.duration) ? video.duration : durationOf(this.target.route);
      const desired = clamp(this.target.tSec, 0, cap);
      if (Math.abs(video.currentTime - desired) > 0.02) video.currentTime = desired;
      showVideo();
    };
    const showVideo = () => {
      if (!current() || !seekingInitial || video.seeking || video.readyState < 2) return;
      seekingInitial = false; this.mediaLoading = false; thumb.hidden = true;
      label.textContent = '实拍路况'; reveal(video);
      if (shouldPlay && !this.cycles) this.startWalking();
    };
    video.onloadedmetadata = seekToInitial;
    video.onloadeddata = video.oncanplay = showVideo;
    video.onseeked = () => { if (current() && seekingInitial) showVideo(); };
    video.ontimeupdate = () => {
      if (current() && this.walking && this.video === video && !video.paused && !video.seeking && !this.scrubbing) {
        this.syncFromVideoTime(video.currentTime);
      }
    };
    video.onpause = () => {
      if (!current() || !this.walking || this.video !== video || video.ended) return;
      if (!this.scrubbing && !video.seeking && Number.isFinite(video.currentTime)) {
        this.updateAtTime(video.currentTime, true, { syncMedia: false });
      }
      this.stopWalking(false);
    };
    video.onended = () => { if (current() && this.walking) this.stopWalking(true); };
    video.onerror = () => {
      if (!current()) return;
      videoPending = false; this.mediaLoading = false; video.hidden = true; this.hasReal = false;
      if (frame && thumb.naturalWidth) {
        label.textContent = '实拍画面'; reveal(thumb);
        if (shouldPlay && !this.cycles && !this.walking) this.startWalking();
      } else missing();
    };
    if (!reuse) { $('sv-real').prepend(video); video.src = src; }
    else if (video.readyState >= 1) seekToInitial();
  }

  updatePose({ x, y, yaw_deg, pitch_deg = PITCH, fov_deg = 68 }, moving = false) {
    this.pose = { x, y, yaw_deg, pitch_deg, fov_deg };
    this.map?.setCameraPose({ xy: [x, y], yaw_deg, pitch_deg, fov_deg });
    if (moving && this.map) {
      const [px, py] = this.map.screen([x, y]);
      const mx = Math.min(48, this.map.w * 0.12), my = Math.min(36, this.map.h * 0.12);
      if (px < mx || px > this.map.w - mx || py < my || py > this.map.h - my) this.map.followPoint([x, y]);
    }
    this.updatePack();
  }

  showBootOverlay(pct = 5, text = '正在启动 3D 校园引擎…') {
    if (this.ready || this.bootDismissed) return;
    $('sv-boot-overlay').hidden = false;
    this.updateBootOverlay(pct, text);
  }
  updateBootOverlay(pct, text) {
    if (Number.isFinite(Number(pct))) this.bootPct = Math.max(this.bootPct, clamp(Math.round(Number(pct)), 0, 100));
    $('sv-boot-fill').style.width = this.bootPct + '%';
    $('sv-boot-pct').textContent = this.bootPct + '%';
    if (typeof text === 'string' && text.trim()) {
      const clean = text.trim();
      $('sv-boot-text').textContent = clean;
      if (this.bootDismissed && !this.ready && !this.cycles) this.modelStatus(clean);
    }
  }
  hideBootOverlay() { $('sv-boot-overlay').hidden = true; }

  modelStatus(text) {
    $('sv-model-status').textContent = text;
    $('sv-model-status').hidden = !text;
  }

  postEngine(payload) {
    if (!this.ready || !this.frame.hasAttribute('src') || !this.frame.contentWindow) return false;
    try {
      this.frame.contentWindow.postMessage(payload, window.location.origin);
      return true;
    } catch {
      return false;
    }
  }

  async showEngine() {
    this.cycles = false;
    $('sv-model-label').textContent = '实时 3D 校园';
    $('sv-progress-card').hidden = true;
    $('sv-image').hidden = $('sv-metrics').hidden = true;
    $('sv-modes').hidden = true;
    if (!this.engineRequest) {
      this.engineRequest = new AbortController();
      this.status = fetch('/_local/streetview/status', {
        cache: 'no-store', signal: this.engineRequest.signal,
      }).then(r => r.ok ? r.json() : null).catch(() => null);
    }
    if (this.ready) {
      this.hideBootOverlay();
      this.modelStatus('');
      this.frame.hidden = false;
      if (this.enginePaused) {
        this.postEngine({ type: 'wushan.streetview.resume' });
        this.enginePaused = false;
      }
      this.teleport();
      return;
    }
    if (this.bootStarting || this.frame.hasAttribute('src')) return;
    this.modelStatus('正在打开实时 3D 校园…');
    const request = this.engineRequest;
    const status = await this.status;
    if (request.signal.aborted || !this.open || this.cycles) return;
    if (status) this.applyDaemonStatus(status);
    if (!status?.engine_available) {
      this.hideBootOverlay();
      return this.modelStatus(NO_ENGINE);
    }
    this.frame.hidden = false;
    if (this.frame.hasAttribute('src') || this.bootStarting) return;

    // Paint the full-page translucent warning card BEFORE assigning iframe src so users see it across shader freeze.
    this.bootStarting = true;
    this.bootDismissed = false;
    this.bootPct = 0;
    this.showBootOverlay(5, '正在启动 3D 校园引擎…');
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    this.bootStarting = false;
    if (request.signal.aborted || !this.open || this.cycles || this.frame.hasAttribute('src')) {
      this.hideBootOverlay();
      return;
    }
    this.frame.src = engineUrl(this.pose, this.hour);
    this.engineTimer = setTimeout(() => {
      if (!this.ready && !this.cycles) {
        const msg = '实时 3D 加载较慢，请确认本机引擎资源已就绪。';
        this.modelStatus(msg);
        const overlay = $('sv-boot-overlay');
        if (overlay && !overlay.hidden) {
          const bootText = $('sv-boot-text');
          if (bootText) bootText.textContent = msg;
        }
      }
    }, 45000);
  }

  returnToLive3D(skipIfLive = false, shouldTeleport = true) {
    const wasActive = this.cycles || this.enginePaused || Boolean(this.renderRequest) || !$('sv-progress-card').hidden;
    this.stopStatusPolling();
    this.cancelRender();
    if (skipIfLive && !wasActive) return;
    this.cycles = false;
    $('sv-model-label').textContent = '实时 3D 校园';
    $('sv-progress-card').hidden = true;
    this.setMode('side');
    if (this.ready) {
      this.modelStatus('');
      this.frame.hidden = false;
      if (this.enginePaused) {
        this.postEngine({ type: 'wushan.streetview.resume' });
        this.enginePaused = false;
      }
      if (shouldTeleport) this.teleport();
    } else if (this.open && shouldTeleport) {
      this.showEngine();
    }
  }

  teleport() {
    if (!this.ready || this.cycles || !this.pose) return;
    const { x, y, yaw_deg, pitch_deg } = this.pose;
    this.postEngine({
      type: 'wushan.streetview.teleport',
      x, y, yaw_deg, pitch_deg,
      hour: this.hour,
      first_person: true,
    });
    this.lastSent = { x, y, yaw_deg, pitch_deg, hour: this.hour, at: performance.now() };
  }

  onMessage(event) {
    if (!this.open || !this.frame.hasAttribute('src') || event.origin !== window.location.origin ||
        event.source !== this.frame.contentWindow) return;
    const msg = event.data;
    if (msg?.type === 'wushan.streetview.progress') {
      if (!this.ready && !this.cycles) {
        this.updateBootOverlay(msg.pct, msg.text);
      }
    } else if (msg?.type === 'wushan.streetview.ready') {
      this.ready = true;
      clearTimeout(this.engineTimer);
      this.hideBootOverlay();
      if (this.cycles) {
        this.postEngine({ type: 'wushan.streetview.pause' });
        this.enginePaused = true;
      } else {
        this.modelStatus('');
        this.teleport();
      }
    } else if (this.ready && !this.cycles && msg?.type === 'wushan.streetview.pose' &&
        [msg.x, msg.y, msg.yaw_deg, msg.pitch_deg, msg.fov_deg].every(Number.isFinite)) {
      this.updatePose(msg, true);
    }
  }

  applyDaemonStatus(st) {
    if (!st) return;
    const state = st.state || st.blender_state;
    this.daemonActive = ['loading', 'preparing', 'rendering', 'denoising', 'ready'].includes(state);
    if (this.daemonActive) this.vramReleased = false;
    this.updateFreeButton();
  }

  async syncDaemonBadge() {
    try {
      const res = await fetch('/_local/streetview/status', { cache: 'no-store' });
      if (res.ok) this.applyDaemonStatus(await res.json());
    } catch { /* ignore */ }
  }

  updateFreeButton() {
    const show = !this.vramReleased && (this.daemonActive || !$('sv-image').hidden);
    $('sv-free').hidden = !show;
  }

  stopStatusPolling() {
    if (this.statusTimer) {
      clearInterval(this.statusTimer);
      this.statusTimer = 0;
    }
  }

  updateProgressCard(st) {
    const rawPct = Number.isFinite(st?.progress) ? clamp(st.progress * 100, 0, 100) : 0;
    const pct = Math.round(rawPct);
    $('sv-progress-fill').style.width = `${rawPct.toFixed(1)}%`;
    $('sv-progress-pct').textContent = `${pct}%`;

    const stageLabel = st?.stage_label
      ? humanizeLabel(st.stage_label)
      : '正在连接本机 3080 服务…';
    $('sv-progress-stage').textContent = stageLabel;

    const elapsed = Number.isFinite(st?.elapsed_sec) ? Math.max(0, Math.round(st.elapsed_sec)) : 0;
    const eta = Number.isFinite(st?.eta_sec) ? Math.max(0, Math.ceil(st.eta_sec)) : null;
    if (eta != null) {
      $('sv-progress-time').textContent = `已用 ${elapsed} 秒 · 预计还剩 ${eta} 秒`;
    } else if (st?.stage === 'idle' || !st) {
      $('sv-progress-time').textContent = `已用 ${elapsed} 秒 · 正在准备…`;
    } else {
      $('sv-progress-time').textContent = `已用 ${elapsed} 秒 · 正在收尾出图…`;
    }
  }

  startStatusPolling(signal) {
    this.stopStatusPolling();
    const poll = async () => {
      if (signal.aborted || !this.cycles) {
        this.stopStatusPolling();
        return;
      }
      try {
        const res = await fetch('/_local/streetview/status', { cache: 'no-store', signal });
        if (!res.ok || signal.aborted) return;
        const st = await res.json();
        if (signal.aborted || !this.cycles) return;
        this.applyDaemonStatus(st);
        this.updateProgressCard(st);
      } catch {
        // Ignore transient aborted or offline polling errors while render request reports truth.
      }
    };
    poll();
    this.statusTimer = setInterval(poll, 400);
  }

  cancelRender() {
    this.renderRequest?.abort();
    this.renderRequest = null;
    this.stopStatusPolling();
    $('sv-progress-card').hidden = true;
    $('sv-image').hidden = $('sv-metrics').hidden = true;
    $('sv-image').removeAttribute('src');
    this.setMode('side');
    this.updateFreeButton();
  }

  async render(force = false) {
    if (!this.pose) return;
    this.hideBootOverlay();
    this.stopWalking(false, { flush: false });
    if (this.ready) {
      this.postEngine({ type: 'wushan.streetview.pause' });
      this.enginePaused = true;
    }
    this.cancelRender();
    this.cycles = true;
    this.frame.hidden = true;
    this.modelStatus('');
    $('sv-model-label').textContent = '照片级对比 · 渲染中';

    const card = $('sv-progress-card');
    card.hidden = false;
    $('sv-progress-fill').style.width = '0%';
    $('sv-progress-pct').textContent = '0%';
    $('sv-progress-stage').textContent = '正在连接本机 3080 服务…';
    $('sv-progress-time').textContent = '已用 0 秒 · 正在准备…';

    const controller = this.renderRequest = new AbortController();
    const { signal } = controller;
    this.startStatusPolling(signal);

    const params = {
      ...this.pose,
      fov_deg: clamp(this.pose.fov_deg, 20, 120),
      time_of_day: this.timeOfDay,
      force,
    };
    try {
      const response = await fetch('/_local/streetview/render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
        signal,
      });
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (signal.aborted) return;
      if (result.ok === false || !/^[0-9a-f]{24}$/.test(result.key)) throw new Error();

      this.stopStatusPolling();
      const image = $('sv-image');
      image.src = `/_local/streetview/cache/${result.key}.jpg`;
      await image.decode();
      if (signal.aborted) return;

      $('sv-layers').style.setProperty('--ratio', image.naturalWidth / image.naturalHeight);
      card.hidden = true;
      this.modelStatus('');
      image.hidden = false;
      $('sv-model-label').textContent = '照片级对比';
      if (!result.cached) {
        this.daemonActive = true;
        this.vramReleased = false;
      }

      const metrics = [];
      const dev = humanizeDevice(result.device);
      if (dev) metrics.push(dev);
      metrics.push(result.cached ? '命中缓存' : '新拍');
      if (Number.isFinite(result.elapsed_ms) && !result.cached) {
        metrics.push(`${(result.elapsed_ms / 1000).toFixed(1)} 秒`);
      }
      $('sv-metrics').textContent = metrics.join(' · ');
      $('sv-metrics').hidden = false;
      this.updateFreeButton();
      this.updateModes();
    } catch {
      if (signal.aborted) return;
      this.stopStatusPolling();
      card.hidden = true;
      this.cycles = false;
      $('sv-model-label').textContent = '照片级对比';
      this.modelStatus('本机 3080 渲染暂不可用，请确认服务已启动或直接点下方道路进度条回到实时 3D。');
      this.updateFreeButton();
    } finally {
      if (this.renderRequest === controller) this.renderRequest = null;
    }
  }

  async releaseVram() {
    if (this.renderRequest) {
      this.returnToLive3D();
    }
    $('sv-free').disabled = true;
    try {
      const res = await fetch('/_local/streetview/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (!res.ok) throw new Error();
      this.daemonActive = false;
      this.vramReleased = true;
      this.updateFreeButton();
      this.notify?.('已释放 3080 显存与内存，下次点击「3080 拍此处」会自动重连。');
    } catch {
      this.notify?.('未能释放 3080 显存，请检查本机服务是否运行。');
    } finally {
      $('sv-free').disabled = false;
    }
  }

  setMode(mode) {
    if (mode !== 'side') this.stopWalking(false);
    if (this.video) this.video.controls = false;
    $('sv-layers').dataset.mode = mode;
    $('sv-wipe').hidden = mode !== 'wipe';
    this.updateModes();
  }

  updateModes() {
    $('sv-modes').hidden = $('sv-image').hidden;
    for (const button of this.modeButtons) {
      button.disabled = button.dataset.svMode !== 'side' && !this.hasReal;
      button.setAttribute('aria-pressed', String(button.dataset.svMode === $('sv-layers').dataset.mode));
    }
  }

  async loadPacks() {
    await this.compare.init();
    await Promise.all(this.compare.serverPacks.map(async summary => {
      if (this.packs.has(summary.baseline_id)) return;
      try {
        const response = await fetch(summary.manifest_url, { cache: 'no-store' });
        if (!response.ok) return;
        const { frames } = await response.json();
        if (Array.isArray(frames)) this.packs.set(summary.baseline_id, { ...summary, frames });
      } catch { /* optional pack */ }
    }));
    if (this.open) this.updatePack();
  }

  updatePack() {
    if (!this.target || !this.pose) {
      $('sv-pack').hidden = true;
      return;
    }
    const { route, t_sec } = this.target;
    let best = 40, match = null;
    for (const pack of [this.compare.manifest, ...this.packs.values()]) {
      if (!pack?.frames.length) continue;
      if (route && pack.video_id === route.video_id && t_sec >= pack.t_start && t_sec <= pack.t_end) {
        match = { pack, t_sec };
        break;
      }
      for (const frame of pack.frames) {
        if (!frame.xy) continue;
        const d = Math.hypot(frame.xy[0] - this.pose.x, frame.xy[1] - this.pose.y);
        if (d <= best) {
          best = d;
          match = { pack, t_sec: frame.t_sec };
        }
      }
    }
    this.match = match;
    $('sv-pack').hidden = !match;
    if (match) $('sv-pack').title = match.pack.title;
  }

  async openPack() {
    if (!this.match) return;
    const { pack, t_sec } = this.match;
    const compare = this.compare;
    await compare.setOpen(true);
    if (compare.open && compare.activePackId !== pack.baseline_id) {
      await compare.loadServerPack(pack.baseline_id);
    }
    if (!compare.open || compare.activePackId !== pack.baseline_id) return;
    const frames = compare.manifest.frames;
    const index = frames.reduce((best, frame, i) =>
      Math.abs(frame.t_sec - t_sec) < Math.abs(frames[best].t_sec - t_sec) ? i : best, 0);
    if (compare.mode === 'video') compare.setMode('wipe');
    compare.goToIndex(index);
  }
}

export function createStreetview(options, ...args) {
  const settings = options?.map || args.length === 0 ? (options || {}) : {
    map: options, routesById: args[0], local: args[1], compare: args[2], notify: args[3],
    onBeforeOpen: args[4], onClose: args[5],
  };
  return new StreetviewWorkbench(settings);
}
