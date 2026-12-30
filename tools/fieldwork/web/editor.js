// SPDX-License-Identifier: MIT
// Native ES Module local track editor for Wushan fieldwork routes (Schema v2).

export const SPEED_LIMITS = {
  walk: 4.5,
  bike: 15.0,
  mixed: 15.0,
  fixed_pan: 6.0,
};

const TRACK_PAD_M = 800.0;
const EPS = 1e-9;
const DEFAULT_SNAP_PX = 10;
const NODE_HIT_PX = 11;
const EDGE_HIT_PX = 10;
const MAX_HISTORY = 100;

const ROOT_V2_ALLOWED = new Set([
  'schema_version', 'video_id', 'title', 'captured_month', 'duration_sec',
  'districts', 'capture_mode', 'overall_quality', 'review_status',
  'segments', 'sources_and_license', 'gps_anchor_note', 'time_of_day',
  'track', 'track_source', 'edit_version',
]);

const SEGMENT_V2_ALLOWED = new Set([
  'seg_idx', 't_start', 't_end', 'quality', 'night_degraded',
  'visible_buildings', 'permanent_summary', 'observations',
  'review_status', 'time_of_day', 'rating', 'label',
]);

const POINT_PRESERVED_TEXT_KEYS = ['label', 'certainty', 'rating', 'scenery_note'];

const RATING_TEXT = {
  excellent: '很好',
  good: '好',
  fair: '中',
  poor: '差',
};

const CERTAINTY_TEXT = {
  observed: '实拍确认',
  estimated: '估算/地图',
  unreadable: '待核',
};

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const round1 = v => Math.round(Number(v) * 10) / 10;
const round3 = v => Math.round(Number(v) * 1000) / 1000;

export function formatClock(seconds, exact = true) {
  const safe = Math.max(0, Number(seconds) || 0);
  const ms = Math.round(safe * 1000);
  const pad = n => String(n).padStart(2, '0');
  const mins = Math.floor(ms / 60000);
  const secs = Math.floor(ms / 1000) % 60;
  const rem = ms % 1000;
  const suffix = exact && rem ? `.${String(rem).padStart(3, '0').replace(/0+$/, '')}` : '';
  return `${pad(mins)}:${pad(secs)}${suffix}`;
}

export function looksLikeGps(xy) {
  if (!Array.isArray(xy) || xy.length !== 2) return false;
  const [x, y] = xy;
  return ((x >= 113 && x < 114 && y >= 23 && y < 24) ||
          (x >= 23 && x < 24 && y >= 113 && y < 114));
}

export function isCampusXy(xy, bbox = null, paddingM = TRACK_PAD_M) {
  if (!Array.isArray(xy) || xy.length !== 2) return false;
  const [x, y] = xy;
  if (!Number.isFinite(x) || !Number.isFinite(y) || looksLikeGps(xy)) return false;
  if (!Array.isArray(bbox) || bbox.length !== 4) return true;
  const [xmin, ymin, xmax, ymax] = bbox;
  return (x >= xmin - paddingM && x <= xmax + paddingM &&
          y >= ymin - paddingM && y <= ymax + paddingM);
}

export function getDepartTime(point) {
  if (!point) return 0;
  return typeof point.t_end_sec === 'number' && Number.isFinite(point.t_end_sec)
    ? point.t_end_sec
    : Number(point.t_sec) || 0;
}

export function hasDwellTime(point) {
  return Boolean(
    point &&
    typeof point.t_end_sec === 'number' &&
    Number.isFinite(point.t_end_sec)
  );
}

export function cloneTrackPoint(point) {
  const copy = {
    t_sec: round3(point.t_sec),
    xy: [round1(point.xy[0]), round1(point.xy[1])],
    locked: Boolean(point.locked),
  };
  if (hasDwellTime(point)) {
    copy.t_end_sec = round3(Math.max(copy.t_sec, point.t_end_sec));
  }
  if (point.break_before === true) copy.break_before = true;
  if (point._explicitUnlock === true) copy._explicitUnlock = true;
  for (const key of POINT_PRESERVED_TEXT_KEYS) {
    if (typeof point[key] === 'string' && point[key].trim()) {
      copy[key] = point[key];
    }
  }
  return copy;
}

export function cloneTrack(track) {
  return (track || []).map(cloneTrackPoint);
}

export function extractRawTrack(route) {
  if (!route) return [];
  if (Array.isArray(route.track) && route.track.length) return route.track;
  const points = [];
  for (const seg of route.segments || []) {
    for (const anchor of seg.anchors || []) points.push(anchor);
  }
  return points;
}

export function isHardBreakAnomaly(item) {
  if (!item) return false;
  if (item.severity === 'hard_break') return true;
  if (item.severity === 'soft_warn') return false;
  if (item.kind === 'OUT_OF_BOUNDS' || item.kind === 'TIME_ORDER' ||
      item.kind === 'DWELL_ORDER' || item.kind === 'PAST_DURATION') {
    return true;
  }
  if (item.kind === 'EXPLICIT_BREAK') {
    const dt = Number(item.dt_sec);
    return !Number.isFinite(dt) || dt > 1e-9;
  }
  return false;
}

export function isVerifyBlockingAnomaly(item) {
  return Boolean(item && item.kind !== 'SPARSE_GAP');
}

export function analyzeTrackPhysics(route, campusMeta = null) {
  const track = Array.isArray(route) ? route : extractRawTrack(route);
  const mode = (!Array.isArray(route) && route?.capture_mode) || 'mixed';
  const duration = !Array.isArray(route) && Number.isFinite(route?.duration_sec)
    ? route.duration_sec
    : Infinity;
  const limit = SPEED_LIMITS[mode] ?? 15.0;
  const jumpLimit = mode === 'walk' ? 8.0 : 18.0;
  const bbox = campusMeta?.bbox || null;
  const anomalies = [];

  for (let index = 0; index < track.length; index++) {
    const point = track[index];
    const prev = index > 0 ? track[index - 1] : point;
    const t0 = index > 0 ? getDepartTime(prev) : point.t_sec;
    const t1 = point.t_sec;
    const xy0 = prev.xy;
    const xy1 = point.xy;
    const dist = Math.hypot(xy1[0] - xy0[0], xy1[1] - xy0[1]);
    const dt = t1 - t0;
    const speed = dt > 0 ? dist / dt : null;
    const info = {
      index,
      t0: round3(t0),
      t1: round3(t1),
      xy0: [xy0[0], xy0[1]],
      xy1: [xy1[0], xy1[1]],
      dist_m: Number.isFinite(dist) ? round3(dist) : null,
      dt_sec: round3(dt),
      speed_mps: speed != null && Number.isFinite(speed) ? round3(speed) : null,
    };

    if (!isCampusXy(xy1, bbox)) {
      anomalies.push({
        ...info,
        kind: 'OUT_OF_BOUNDS',
        severity: 'hard_break',
        message: '超出校园外扩 800 m 范围',
      });
    }
    if (index > 0 && dt < -1e-9) {
      anomalies.push({
        ...info,
        kind: 'TIME_ORDER',
        severity: 'hard_break',
        message: `时间倒退 ${dt.toFixed(2)} s（早于上一点离开时间 ${t0.toFixed(1)} s）`,
      });
    }
    if (hasDwellTime(point) && Number.isFinite(t1) && point.t_end_sec < t1 - 1e-9) {
      anomalies.push({
        ...info,
        kind: 'DWELL_ORDER',
        severity: 'hard_break',
        message: `停留结束 ${point.t_end_sec.toFixed(1)} s 早于到达 ${t1.toFixed(1)} s`,
      });
    }
    if (getDepartTime(point) > duration + 1e-6) {
      anomalies.push({
        ...info,
        kind: 'PAST_DURATION',
        severity: 'hard_break',
        message: `时标 ${getDepartTime(point).toFixed(1)} s 超出视频时长 ${duration} s`,
      });
    }
    if (point.break_before) {
      if (index === 0 || dt <= 1e-9) {
        anomalies.push({
          ...info,
          kind: 'FALSE_EXPLICIT_BREAK',
          severity: 'soft_warn',
          message: index === 0
            ? '首点误标断轨标记'
            : `同秒/无时间差 (${dt.toFixed(1)} s) 滥用断轨标记，按连续轨迹处理`,
        });
      } else {
        anomalies.push({
          ...info,
          kind: 'EXPLICIT_BREAK',
          severity: 'hard_break',
          message: '显式断轨，禁止插值',
        });
      }
    } else if (index > 0 && Math.abs(dt) <= 1e-9 && dist > 3.0) {
      anomalies.push({
        ...info,
        kind: 'SAME_TIME_JUMP',
        severity: 'soft_warn',
        message: `同秒异位 ${dist.toFixed(1)} m`,
      });
    } else if (index > 0 && dt > 0 && dist > 45.0 && speed > jumpLimit) {
      anomalies.push({
        ...info,
        kind: 'TELEPORT_JUMP',
        severity: 'soft_warn',
        message: `跳变 ${dist.toFixed(1)} m，速度 ${speed.toFixed(1)} m/s`,
      });
    } else if (index > 0 && dt > 0 && dist > 15.0 && speed > limit) {
      anomalies.push({
        ...info,
        kind: 'OVERSPEED',
        severity: 'soft_warn',
        message: `速度 ${speed.toFixed(1)} m/s 超过 ${mode} 上限 ${limit} m/s`,
      });
    } else if (index > 0 && mode !== 'fixed_pan' && dt > 0 && (dist > 80.0 || (dt > 30.0 && dist > 10.0))) {
      anomalies.push({
        ...info,
        kind: 'SPARSE_GAP',
        severity: 'soft_warn',
        message: `稀疏点距 ${dist.toFixed(1)} m / ${dt.toFixed(1)} s，建议沿路插点补密`,
      });
    }
  }
  return anomalies;
}

export function computeRawPasses(track, anomalies = []) {
  if (!Array.isArray(track) || track.length === 0) return [];
  const breaks = new Set();
  for (const item of anomalies) {
    if (!isHardBreakAnomaly(item)) continue;
    if (item.index > 0) breaks.add(item.index);
    if (item.kind === 'OUT_OF_BOUNDS') breaks.add(item.index + 1);
  }
  const passes = [];
  let start = 0;
  let length = 0;
  let heading = null;

  const finish = end => {
    if (length > EPS) {
      passes.push({
        pass_idx: passes.length,
        start_idx: start,
        end_idx: end,
        t_start: track[start].t_sec,
        t_end: getDepartTime(track[end]),
        length_m: round3(length),
      });
    }
  };

  for (let i = 1; i < track.length; i++) {
    const a = track[i - 1];
    const b = track[i];
    const validExplicitBreak = Boolean(b.break_before && (Number(b.t_sec) - getDepartTime(a)) > 1e-9);
    if (breaks.has(i) || validExplicitBreak) {
      finish(i - 1);
      start = i;
      length = 0;
      heading = null;
      continue;
    }
    const dx = b.xy[0] - a.xy[0];
    const dy = b.xy[1] - a.xy[1];
    const dist = Math.hypot(dx, dy);
    if (dist < EPS) continue;
    if (heading && (dx * heading[0] + dy * heading[1]) < -0.5 * dist - EPS) {
      finish(i - 1);
      start = i - 1;
      length = 0;
    }
    heading = [dx / dist, dy / dist];
    length += dist;
  }
  finish(track.length - 1);
  return passes;
}

export function findTurnaroundIndices(track, anomalies = []) {
  const raw = computeRawPasses(track, anomalies);
  const turnarounds = new Set();
  for (let i = 1; i < raw.length; i++) {
    if (raw[i].start_idx === raw[i - 1].end_idx) {
      turnarounds.add(raw[i].start_idx);
    }
  }
  return turnarounds;
}

export function computeEditorPasses(track, anomalies = []) {
  if (!Array.isArray(track) || !track.length) return [];
  const raw = computeRawPasses(track, anomalies);
  if (!raw.length) {
    return [{
      pass_idx: 0,
      start_idx: 0,
      end_idx: track.length - 1,
      t_start: track[0].t_sec,
      t_end: getDepartTime(track[track.length - 1]),
      length_m: 0,
    }];
  }
  const passes = raw.map(p => ({ ...p }));
  const hasHardBreakAt = idx => Boolean(
    idx > 0 && idx < track.length && track[idx].break_before &&
    (Number(track[idx].t_sec) - getDepartTime(track[idx - 1])) > 1e-9
  );
  // Extend first and last pass across leading/trailing zero-displacement dwell points
  // unless separated by a valid explicit break, so no vertex is ever orphaned in pass mode.
  while (passes[0].start_idx > 0 && !hasHardBreakAt(passes[0].start_idx)) {
    passes[0].start_idx -= 1;
    passes[0].t_start = track[passes[0].start_idx].t_sec;
  }
  const last = passes[passes.length - 1];
  while (last.end_idx < track.length - 1 && !hasHardBreakAt(last.end_idx + 1)) {
    last.end_idx += 1;
    last.t_end = getDepartTime(track[last.end_idx]);
  }
  return passes;
}

export function selectPassForTime(passes, tSec) {
  if (!Array.isArray(passes) || passes.length <= 1) return 'all';
  const t = Number.isFinite(tSec) ? tSec : 0;
  const direct = passes.find(p => t >= p.t_start - 1e-6 && t <= p.t_end + 1e-6);
  if (direct) return direct.pass_idx;
  let best = passes[0];
  let bestGap = Infinity;
  for (const p of passes) {
    const gap = Math.min(Math.abs(t - p.t_start), Math.abs(t - p.t_end));
    if (gap < bestGap) {
      bestGap = gap;
      best = p;
    }
  }
  return best.pass_idx;
}

export function normalizeEditorTrack(rawTrack, anomalies = []) {
  const source = rawTrack || [];
  const turnarounds = findTurnaroundIndices(source, anomalies);
  return source.map((pt, index) => {
    const isEndpoint = index === 0 || index === source.length - 1;
    const explicitBool = typeof pt.locked === 'boolean';
    const autoLock = isEndpoint || hasDwellTime(pt) || turnarounds.has(index);
    const locked = isEndpoint ? true : (explicitBool ? pt.locked : autoLock);
    const cloned = cloneTrackPoint({ ...pt, locked });
    if (!isEndpoint && explicitBool && pt.locked === false && autoLock) {
      cloned._explicitUnlock = true;
    }
    return cloned;
  });
}

export function findLeftTimeBoundary(track, index) {
  let i = clamp(index, 0, track.length - 1);
  while (i > 0) {
    if (track[i].locked || track[i].break_before) return i;
    i -= 1;
  }
  return 0;
}

export function findRightTimeBoundary(track, index) {
  const last = track.length - 1;
  let i = clamp(index, 0, last);
  while (i < last) {
    if (track[i].locked || track[i + 1]?.break_before) return i;
    i += 1;
  }
  return last;
}

export function interpolateSpan(track, leftIdx, rightIdx) {
  if (!Array.isArray(track) || rightIdx - leftIdx <= 1) return track;
  const L = Math.max(0, leftIdx);
  const R = Math.min(track.length - 1, rightIdx);
  if (R - L <= 1) return track;

  // Never interpolate across an explicit break_before edge inside [L..R].
  for (let k = L + 1; k <= R; k++) {
    if (track[k].break_before) {
      interpolateSpan(track, L, k - 1);
      interpolateSpan(track, k, R);
      return track;
    }
  }

  // Respect any intermediate locked anchors if a wider range was passed.
  for (let k = L + 1; k < R; k++) {
    if (track[k].locked) {
      interpolateSpan(track, L, k);
      interpolateSpan(track, k, R);
      return track;
    }
  }

  const tStart = getDepartTime(track[L]);
  const tEnd = track[R].t_sec;
  const cum = [0];
  for (let k = L + 1; k <= R; k++) {
    const prev = track[k - 1].xy;
    const curr = track[k].xy;
    cum.push(cum[cum.length - 1] + Math.hypot(curr[0] - prev[0], curr[1] - prev[1]));
  }
  const totalArc = cum[cum.length - 1];
  const availSpan = Math.max(0, tEnd - tStart);

  let sumUnlockedDwell = 0;
  for (let k = L + 1; k < R; k++) {
    if (hasDwellTime(track[k])) {
      sumUnlockedDwell += Math.max(0, track[k].t_end_sec - track[k].t_sec);
    }
  }
  const dwellScale = sumUnlockedDwell > availSpan && sumUnlockedDwell > 0
    ? availSpan / sumUnlockedDwell
    : 1;
  const travelSpan = Math.max(0, availSpan - sumUnlockedDwell * dwellScale);

  let priorDwell = 0;
  let prevDepart = tStart;
  for (let k = L + 1; k < R; k++) {
    const pt = track[k];
    const hadDwell = hasDwellTime(pt);
    const rawDwell = hadDwell ? Math.max(0, pt.t_end_sec - pt.t_sec) * dwellScale : 0;
    const frac = totalArc > EPS ? cum[k - L] / totalArc : (k - L) / (R - L);
    const targetStart = round3(tStart + frac * travelSpan + priorDwell);
    const newStart = clamp(targetStart, prevDepart, tEnd);
    pt.t_sec = newStart;
    if (hadDwell) {
      const newEnd = clamp(round3(newStart + rawDwell), newStart, tEnd);
      pt.t_end_sec = newEnd;
      prevDepart = newEnd;
      priorDwell += newEnd - newStart;
    } else {
      prevDepart = newStart;
    }
  }
  return track;
}

export function moveTrackPoint(track, index, newXy) {
  if (!Array.isArray(track) || index < 0 || index >= track.length) return false;
  const pt = track[index];
  pt.xy = [round1(newXy[0]), round1(newXy[1])];

  const isLeftStop = pt.locked || pt.break_before || index === 0;
  const isRightStop = pt.locked || track[index + 1]?.break_before || index === track.length - 1;

  if (!isLeftStop && !isRightStop) {
    const L = findLeftTimeBoundary(track, index);
    const R = findRightTimeBoundary(track, index);
    interpolateSpan(track, L, R);
  } else {
    if (index > 0 && !pt.break_before) {
      const L = findLeftTimeBoundary(track, index - 1);
      interpolateSpan(track, L, index);
    }
    if (index < track.length - 1 && !track[index + 1]?.break_before) {
      const R = findRightTimeBoundary(track, index + 1);
      interpolateSpan(track, index, R);
    }
  }
  return true;
}

export function insertTrackPoint(track, edgeEndIndex, newXy, brokenEdges = null) {
  if (!Array.isArray(track) || edgeEndIndex < 1 || edgeEndIndex >= track.length) {
    return { ok: false, reason: 'invalid_edge' };
  }
  const target = track[edgeEndIndex];
  const prev = track[edgeEndIndex - 1];
  const validExplicitBreak = Boolean(
    target.break_before && (Number(target.t_sec) - getDepartTime(prev)) > 1e-9
  );
  const isBroken = Boolean(
    validExplicitBreak ||
    (brokenEdges instanceof Set && brokenEdges.has(edgeEndIndex))
  );
  if (isBroken) {
    return { ok: false, reason: 'broken_edge' };
  }
  const inserted = {
    t_sec: getDepartTime(prev),
    xy: [round1(newXy[0]), round1(newXy[1])],
    locked: false,
  };
  track.splice(edgeEndIndex, 0, inserted);
  const L = findLeftTimeBoundary(track, edgeEndIndex);
  const R = findRightTimeBoundary(track, edgeEndIndex);
  interpolateSpan(track, L, R);
  return { ok: true, index: edgeEndIndex, point: inserted };
}

export function deleteTrackPoint(track, index) {
  if (!Array.isArray(track) || track.length <= 2) {
    return { ok: false, reason: 'min_points' };
  }
  if (index < 0 || index >= track.length) {
    return { ok: false, reason: 'out_of_range' };
  }
  const removed = track[index];
  const nextWasBreak = Boolean(track[index + 1]?.break_before);
  track.splice(index, 1);

  track[0].locked = true;
  delete track[0].break_before;
  track[track.length - 1].locked = true;

  if (index > 0 && index < track.length) {
    if (removed.break_before || nextWasBreak) {
      track[index].break_before = true;
    } else {
      const L = findLeftTimeBoundary(track, index - 1);
      const R = findRightTimeBoundary(track, index);
      interpolateSpan(track, L, R);
    }
  }
  return { ok: true, removed, nextSelected: Math.min(index, track.length - 1) };
}

export function togglePointLock(track, index, forceLocked = undefined) {
  if (!Array.isArray(track) || index < 0 || index >= track.length) {
    return { ok: false, reason: 'out_of_range' };
  }
  if (index === 0 || index === track.length - 1) {
    track[index].locked = true;
    return { ok: false, reason: 'endpoint_locked', locked: true };
  }
  const pt = track[index];
  const nextLocked = typeof forceLocked === 'boolean' ? forceLocked : !pt.locked;
  pt.locked = nextLocked;
  if (!nextLocked) {
    pt._explicitUnlock = true;
    if (!pt.break_before && !track[index + 1]?.break_before) {
      const L = findLeftTimeBoundary(track, index);
      const R = findRightTimeBoundary(track, index);
      interpolateSpan(track, L, R);
    }
  } else {
    delete pt._explicitUnlock;
  }
  return { ok: true, locked: pt.locked };
}

export function clearBreakBefore(track, index) {
  if (!Array.isArray(track) || index < 1 || index >= track.length) {
    return { ok: false, reason: 'out_of_range' };
  }
  if (!track[index].break_before) {
    return { ok: false, reason: 'not_broken' };
  }
  delete track[index].break_before;
  if (!track[index].locked) {
    const L = findLeftTimeBoundary(track, index);
    const R = findRightTimeBoundary(track, index);
    interpolateSpan(track, L, R);
  } else if (!track[index - 1].locked) {
    const L = findLeftTimeBoundary(track, index - 1);
    interpolateSpan(track, L, index);
  }
  return { ok: true };
}

const roadBBoxCache = new WeakMap();

function getRoadBBox(road) {
  if (roadBBoxCache.has(road)) return roadBBoxCache.get(road);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of road?.xy || []) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  const box = [minX, minY, maxX, maxY];
  roadBBoxCache.set(road, box);
  return box;
}

export function snapPointToRoads(worldPt, snapRoads, zoom = 1, snapPx = DEFAULT_SNAP_PX) {
  const [wx, wy] = worldPt;
  const z = Math.max(0.01, Number(zoom) || 1);
  const maxDistWorld = snapPx / z;
  let bestDistSq = maxDistWorld * maxDistWorld;
  let bestPt = null;
  let bestRoad = null;

  for (const road of snapRoads || []) {
    const xy = road?.xy;
    if (!Array.isArray(xy) || xy.length < 2) continue;
    const [minX, minY, maxX, maxY] = getRoadBBox(road);
    if (wx < minX - maxDistWorld || wx > maxX + maxDistWorld ||
        wy < minY - maxDistWorld || wy > maxY + maxDistWorld) {
      continue;
    }
    for (let i = 1; i < xy.length; i++) {
      const [ax, ay] = xy[i - 1];
      const [bx, by] = xy[i];
      const dx = bx - ax;
      const dy = by - ay;
      const lenSq = dx * dx + dy * dy;
      const t = lenSq > 1e-12 ? clamp(((wx - ax) * dx + (wy - ay) * dy) / lenSq, 0, 1) : 0;
      const qx = ax + t * dx;
      const qy = ay + t * dy;
      const dSq = (wx - qx) ** 2 + (wy - qy) ** 2;
      if (dSq <= bestDistSq) {
        bestDistSq = dSq;
        bestPt = [round1(qx), round1(qy)];
        bestRoad = road;
      }
    }
  }

  if (bestPt) {
    const distWorld = Math.sqrt(bestDistSq);
    return {
      xy: bestPt,
      snapped: true,
      road: bestRoad,
      distWorld,
      distPx: distWorld * z,
    };
  }
  return {
    xy: [round1(wx), round1(wy)],
    snapped: false,
    road: null,
    distWorld: Infinity,
    distPx: Infinity,
  };
}

function inferSegmentTod(seg) {
  if (seg?.time_of_day === 'day' || seg?.time_of_day === 'night') return seg.time_of_day;
  return seg?.quality === 'night' ? 'night' : 'day';
}

function inferSegmentRating(seg) {
  if (['excellent', 'good', 'fair', 'poor'].includes(seg?.rating)) return seg.rating;
  return seg?.quality === 'day_clear' ? 'good' : 'fair';
}

export function buildSavePayload(route, editorTrack, {
  reviewStatus = 'unverified',
  confirmVerified = false,
  expectedEditVersion = 1,
} = {}) {
  const cleanVersion = Math.max(1, Math.trunc(Number(expectedEditVersion) || 1));
  const verified = reviewStatus === 'human_verified';
  const turnarounds = findTurnaroundIndices(editorTrack, analyzeTrackPhysics({ ...route, track: editorTrack }));

  const cleanTrack = editorTrack.map((pt, index) => {
    const out = {
      t_sec: round3(pt.t_sec),
      xy: [round1(pt.xy[0]), round1(pt.xy[1])],
    };
    if (hasDwellTime(pt)) {
      out.t_end_sec = round3(Math.max(out.t_sec, pt.t_end_sec));
    }
    for (const key of POINT_PRESERVED_TEXT_KEYS) {
      if (typeof pt[key] === 'string' && pt[key].trim()) {
        out[key] = pt[key];
      }
    }
    const isAutoLock = index === 0 || index === editorTrack.length - 1 ||
      hasDwellTime(pt) || turnarounds.has(index);
    if (pt.locked) {
      out.locked = true;
    } else if (pt._explicitUnlock || isAutoLock) {
      out.locked = false;
    }
    if (pt.break_before === true) {
      out.break_before = true;
    }
    return out;
  });

  const cleanSegments = (route.segments || []).map((seg, idx) => {
    const out = {};
    for (const key of Object.keys(seg)) {
      if (SEGMENT_V2_ALLOWED.has(key)) {
        out[key] = structuredClone(seg[key]);
      }
    }
    out.seg_idx = typeof seg.seg_idx === 'number' ? seg.seg_idx : idx;
    if (!out.time_of_day) out.time_of_day = inferSegmentTod(seg);
    if (!out.rating) out.rating = inferSegmentRating(seg);
    if (verified) out.review_status = 'human_verified';
    return out;
  });

  const payload = {};
  for (const key of Object.keys(route)) {
    if (ROOT_V2_ALLOWED.has(key) && key !== 'track' && key !== 'segments') {
      payload[key] = structuredClone(route[key]);
    }
  }
  payload.schema_version = 2;
  payload.edit_version = cleanVersion;
  payload.track_source = 'human_edit';
  payload.review_status = verified ? 'human_verified' : 'unverified';
  payload.track = cleanTrack;
  payload.segments = cleanSegments;
  payload.expected_edit_version = cleanVersion;
  payload.confirm_verified = Boolean(confirmVerified);
  return payload;
}

const EDITOR_CSS = `
#wushan-editor-panel {
  position: absolute;
  top: 12px;
  left: 12px;
  z-index: 22;
  width: min(362px, calc(100% - 24px));
  max-height: calc(100% - 24px);
  display: flex;
  flex-direction: column;
  background: var(--float-bg, rgba(255, 255, 251, 0.96));
  color: var(--text, #243837);
  border: 1px solid var(--accent-border, #87b7a5);
  border-radius: 13px;
  box-shadow: 0 10px 30px var(--shadow, rgba(20, 40, 34, 0.22));
  font-size: 12.5px;
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  overflow: hidden;
}
#wushan-editor-panel[hidden] { display: none !important; }
.wed-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 8px 10px;
  background: var(--surface-2, #f3f6f1);
  border-bottom: 1px solid var(--line, #dfe7e1);
  cursor: move;
  user-select: none;
}
.wed-title-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex: 1 1 auto;
}
.wed-title {
  font-weight: 700;
  font-size: 13px;
  color: var(--ink, #203b39);
  white-space: nowrap;
}
.wed-pill {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  border: 1px solid var(--ctrl-border, #d8e3dc);
  background: var(--ctrl-bg, #fff);
}
.wed-pill.ok {
  color: #047857;
  background: #ecfdf5;
  border-color: #6ee7b7;
}
.wed-pill.warn {
  color: #b45309;
  background: #fffbeb;
  border-color: #fcd34d;
}
.wed-pill.soft-warn {
  color: #c2410c;
  background: #fff7ed;
  border-color: #fdba74;
}
.wed-pill.danger {
  color: #b91c1c;
  background: #fef2f2;
  border-color: #fca5a5;
}
:root[data-theme="night"] .wed-pill.ok {
  color: #6ee7b7;
  background: rgba(6, 95, 70, 0.38);
  border-color: #059669;
}
:root[data-theme="night"] .wed-pill.warn {
  color: #fcd34d;
  background: rgba(146, 64, 14, 0.38);
  border-color: #d97706;
}
:root[data-theme="night"] .wed-pill.soft-warn {
  color: #fdba74;
  background: rgba(154, 52, 18, 0.42);
  border-color: #ea580c;
}
:root[data-theme="night"] .wed-pill.danger {
  color: #fca5a5;
  background: rgba(153, 27, 27, 0.42);
  border-color: #dc2626;
}
.wed-head-btns {
  display: flex;
  gap: 4px;
  flex: none;
}
.wed-icon-btn {
  width: 26px;
  height: 26px;
  padding: 0;
  display: grid;
  place-items: center;
  border-radius: 7px;
  font-size: 13px;
  font-weight: 700;
}
.wed-body {
  padding: 9px 11px 11px;
  overflow-y: auto;
  display: grid;
  gap: 8px;
}
.wed-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.wed-row.wrap { flex-wrap: wrap; }
.wed-col {
  display: grid;
  gap: 4px;
}
.wed-label {
  font-size: 11px;
  font-weight: 650;
  color: var(--muted, #687b78);
}
.wed-body select,
.wed-body input[type="number"] {
  height: 30px;
  padding: 0 7px;
  border: 1px solid var(--ctrl-border, #d8e3dc);
  border-radius: 8px;
  background: var(--ctrl-bg, #fff);
  color: var(--text, #243837);
  font-size: 12px;
  min-width: 0;
}
.wed-body select { width: 100%; }
.wed-btn {
  height: 29px;
  padding: 0 9px;
  border-radius: 8px;
  font-size: 12px;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
}
.wed-btn.sm {
  height: 26px;
  padding: 0 7px;
  font-size: 11.5px;
}
.wed-btn.grow { flex: 1 1 0; }
.wed-btn.danger-outline {
  color: #b91c1c;
  border-color: #f87171;
  background: rgba(254, 226, 226, 0.55);
  font-weight: 600;
}
.wed-btn.warn-outline {
  color: #c2410c;
  border-color: #fb923c;
  background: rgba(255, 237, 213, 0.65);
  font-weight: 600;
}
:root[data-theme="night"] .wed-btn.danger-outline {
  color: #fca5a5;
  border-color: #dc2626;
  background: rgba(127, 29, 29, 0.35);
}
:root[data-theme="night"] .wed-btn.warn-outline {
  color: #fdba74;
  border-color: #ea580c;
  background: rgba(154, 52, 18, 0.35);
}
.wed-btn.draft-btn {
  flex: 1 1 0;
  height: 34px;
  font-weight: 650;
  background: var(--surface-2, #f3f6f1);
  color: var(--ink, #203b39);
  border-color: var(--accent-border, #87b7a5);
}
.wed-btn.verify-btn {
  flex: 1.15 1 0;
  height: 34px;
  font-weight: 700;
  background: #059669;
  border-color: #047857;
  color: #ffffff;
}
.wed-btn.verify-btn:hover:not(:disabled) {
  background: #047857;
  color: #ffffff;
}
.wed-legend-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 5px 8px;
  border-radius: 8px;
  background: var(--surface-2, #f3f6f1);
  font-size: 11px;
  color: var(--muted, #687b78);
}
.wed-sym-diamond {
  display: inline-block;
  width: 8px;
  height: 8px;
  background: #d97706;
  border: 1.5px solid #fff;
  transform: rotate(45deg);
  box-shadow: 0 0 0 1px #b45309;
  margin-right: 3px;
}
.wed-sym-circle {
  display: inline-block;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #fff;
  border: 2.2px solid #0284c7;
  margin-right: 3px;
}
.wed-sym-break {
  display: inline-block;
  width: 14px;
  border-top: 2.5px dashed #dc2626;
  margin-right: 3px;
}
.wed-sym-warn {
  display: inline-block;
  width: 14px;
  border-top: 2.5px dashed #f59e0b;
  margin-right: 3px;
}
.wed-issue-tag {
  display: inline-block;
  padding: 0 4px;
  margin-right: 4px;
  border-radius: 4px;
  font-size: 10.5px;
  font-weight: 700;
}
.wed-issue-tag.hard {
  color: #b91c1c;
  background: #fee2e2;
}
.wed-issue-tag.soft {
  color: #c2410c;
  background: #ffedd5;
}
:root[data-theme="night"] .wed-issue-tag.hard {
  color: #fecaca;
  background: rgba(153, 27, 27, 0.55);
}
:root[data-theme="night"] .wed-issue-tag.soft {
  color: #fed7aa;
  background: rgba(154, 52, 18, 0.55);
}
.wed-card {
  padding: 8px 9px;
  border-radius: 9px;
  border: 1px solid var(--line, #dfe7e1);
  background: var(--card-bg, #ffffff);
  display: grid;
  gap: 6px;
}
.wed-node-meta {
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--muted, #687b78);
  padding: 4px 6px;
  border-radius: 6px;
  background: var(--surface-2, #f3f6f1);
  word-break: break-word;
}
.wed-node-meta b {
  color: var(--ink, #203b39);
}
.wed-time-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}
.wed-time-grid input {
  width: 100%;
  font-variant-numeric: tabular-nums;
}
.wed-alert {
  padding: 8px 9px;
  border-radius: 9px;
  font-size: 12px;
  line-height: 1.48;
  display: grid;
  gap: 6px;
  max-height: 175px;
  overflow-y: auto;
}
.wed-alert.info {
  background: var(--accent-bg, #e5f2ec);
  border: 1px solid var(--accent-border, #87b7a5);
  color: var(--ink, #203b39);
}
.wed-alert.warn {
  background: #fffbeb;
  border: 1px solid #f59e0b;
  color: #92400e;
}
.wed-alert.error {
  background: #fef2f2;
  border: 1px solid #ef4444;
  color: #991b1b;
}
:root[data-theme="night"] .wed-alert.warn {
  background: rgba(120, 53, 15, 0.36);
  border-color: #d97706;
  color: #fde68a;
}
:root[data-theme="night"] .wed-alert.error {
  background: rgba(127, 29, 29, 0.42);
  border-color: #ef4444;
  color: #fecaca;
}
.wed-issue-list {
  margin: 0;
  padding-left: 16px;
  display: grid;
  gap: 3px;
  font-size: 11.5px;
}
.wed-issue-jump {
  padding: 0 5px;
  height: 20px;
  font-size: 11px;
  margin-left: 4px;
  border-radius: 5px;
}
.wed-help {
  font-size: 11px;
  color: var(--muted, #687b78);
  line-height: 1.4;
}
`;

function injectEditorStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('wushan-route-editor-style')) return;
  const style = document.createElement('style');
  style.id = 'wushan-route-editor-style';
  style.textContent = EDITOR_CSS;
  document.head.append(style);
}

function el(tag, cls = '', ...children) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  for (const child of children) {
    if (child != null && child !== false) node.append(child);
  }
  return node;
}

export function mountEditor(options = {}, hostArg = null) {
  const host = hostArg || options?.editorHost || options;
  const map = options?.map;
  const toolbarButton = options?.toolbarButton ||
    (typeof document !== 'undefined' ? document.getElementById('edit-route-toolbar') : null);

  if (!map || typeof document === 'undefined') {
    return {
      editRoute() {},
      open() {},
      close() {},
    };
  }

  injectEditorStyles();

  const state = {
    active: false,
    collapsed: false,
    videoId: null,
    routeMeta: null,
    track: [],
    baselineTrack: [],
    passes: [],
    activePass: 'all',
    anomalies: [],
    hardBreaks: [],
    softWarns: [],
    brokenSet: new Set(),
    warnSet: new Set(),
    warnByEdge: new Map(),
    selectedIdx: null,
    hoverNodeIdx: null,
    hoverEdge: null,
    hoverSnap: null,
    snapEnabled: true,
    snapPx: DEFAULT_SNAP_PX,
    altBypass: false,
    undoStack: [],
    redoStack: [],
    dirty: false,
    saving: false,
    editVersion: 1,
    reviewStatus: 'unverified',
    anomalyCursor: -1,
    confirmingVerify: false,
    conflictVersion: null,
    banner: null, // { tone: 'info'|'warn'|'error', title, items?: [], actions?: [] }
    drag: null,
  };

  function getCampusData() {
    return host?.getData?.() || null;
  }

  function getRoutes() {
    return map?.bundle?.routes || [];
  }

  function findRoute(videoId) {
    return getRoutes().find(r => r.video_id === videoId) || null;
  }

  function getExpectedVersion(videoId, route) {
    const cfg = host?.getEditorConfig?.();
    const v = cfg?.edit_versions?.[videoId] ?? route?.edit_version ?? 1;
    return Math.max(1, Math.trunc(Number(v) || 1));
  }

  function setExpectedVersion(videoId, newVersion) {
    const clean = Math.max(1, Math.trunc(Number(newVersion) || 1));
    state.editVersion = clean;
    const cfg = host?.getEditorConfig?.();
    if (cfg && typeof cfg === 'object') {
      cfg.edit_versions ||= {};
      cfg.edit_versions[videoId] = clean;
    }
  }

  function activePassObj() {
    if (state.activePass === 'all') return null;
    return state.passes.find(p => p.pass_idx === state.activePass) || null;
  }

  function isNodeEditable(index) {
    if (index < 0 || index >= state.track.length) return false;
    const pass = activePassObj();
    if (!pass) return true;
    if (index >= pass.start_idx && index <= pass.end_idx) return true;
    // Allow adjusting the immediate bridge endpoint of an adjacent break so both
    // sides of a disconnected intersection can be aligned without unlocking other passes.
    if (index === pass.start_idx - 1 && state.brokenSet.has(pass.start_idx)) return true;
    if (index === pass.end_idx + 1 && state.brokenSet.has(pass.end_idx + 1)) return true;
    return false;
  }

  function isEdgeInActivePass(endIndex) {
    if (endIndex < 1 || endIndex >= state.track.length) return false;
    const pass = activePassObj();
    if (!pass) return true;
    if (endIndex > pass.start_idx && endIndex <= pass.end_idx) return true;
    if (endIndex === pass.start_idx && state.brokenSet.has(endIndex)) return true;
    if (endIndex === pass.end_idx + 1 && state.brokenSet.has(endIndex)) return true;
    return false;
  }

  function passIndexForVertex(vertexIdx) {
    for (const p of state.passes) {
      if (vertexIdx >= p.start_idx && vertexIdx <= p.end_idx) return p.pass_idx;
    }
    return 0;
  }

  function snapshot() {
    return {
      track: cloneTrack(state.track),
      selectedIdx: state.selectedIdx,
    };
  }

  function pushUndo(snap = snapshot()) {
    state.undoStack.push(snap);
    if (state.undoStack.length > MAX_HISTORY) state.undoStack.shift();
    state.redoStack.length = 0;
    state.dirty = true;
    state.confirmingVerify = false;
  }

  function recomputeDerived({ preservePassBySelected = false } = {}) {
    if (!state.routeMeta) return;
    const prevSelected = state.selectedIdx;
    state.anomalies = analyzeTrackPhysics(
      { ...state.routeMeta, track: state.track },
      getCampusData()?.meta || null
    );
    state.hardBreaks = [];
    state.softWarns = [];
    state.brokenSet = new Set();
    state.warnSet = new Set();
    state.warnByEdge = new Map();

    for (let i = 1; i < state.track.length; i++) {
      if (state.track[i].break_before) {
        const dt = (Number(state.track[i].t_sec) || 0) - getDepartTime(state.track[i - 1]);
        if (dt > 1e-9) state.brokenSet.add(i);
      }
    }
    for (const item of state.anomalies) {
      if (isHardBreakAnomaly(item)) {
        state.hardBreaks.push(item);
        if (item.index > 0) state.brokenSet.add(item.index);
        if (item.kind === 'OUT_OF_BOUNDS' && item.index + 1 < state.track.length) {
          state.brokenSet.add(item.index + 1);
        }
      } else {
        state.softWarns.push(item);
        if (item.index > 0 && !state.brokenSet.has(item.index)) {
          state.warnSet.add(item.index);
          if (!state.warnByEdge.has(item.index)) state.warnByEdge.set(item.index, item);
        }
      }
    }
    state.passes = computeEditorPasses(state.track, state.anomalies);
    if (state.activePass !== 'all') {
      if (state.passes.length <= 1) {
        state.activePass = 'all';
      } else if (preservePassBySelected && prevSelected != null && prevSelected < state.track.length) {
        state.activePass = passIndexForVertex(prevSelected);
      } else if (!state.passes.some(p => p.pass_idx === state.activePass)) {
        state.activePass = state.passes[state.passes.length - 1].pass_idx;
      }
    }
  }

  // Build floating editor DOM inside #viewport
  const viewport = document.getElementById('viewport') || document.body;
  const panel = el('section', '', '');
  panel.id = 'wushan-editor-panel';
  panel.hidden = true;
  panel.setAttribute('aria-label', '实拍路线点图拉线纠偏工具');

  const versionPill = el('span', 'wed-pill', 'v1');
  const statusPill = el('span', 'wed-pill warn', '未核验');
  const collapseBtn = el('button', 'wed-icon-btn', '−');
  collapseBtn.type = 'button';
  collapseBtn.title = '折叠或展开面板';
  const closeBtn = el('button', 'wed-icon-btn', '✕');
  closeBtn.type = 'button';
  closeBtn.title = '退出拉线纠偏模式';

  const head = el(
    'div',
    'wed-head',
    el('div', 'wed-title-wrap', el('span', 'wed-title', '✏️ 拉线纠偏'), versionPill, statusPill),
    el('div', 'wed-head-btns', collapseBtn, closeBtn)
  );

  const body = el('div', 'wed-body');

  // 1. Route & Pass selectors
  const routeSelect = el('select');
  routeSelect.setAttribute('aria-label', '选择要纠偏的视频路书');

  const passSelect = el('select');
  passSelect.setAttribute('aria-label', '选择当前编辑趟次（防往返误拖）');

  const syncPassBtn = el('button', 'wed-btn sm', '🎯 当前秒选趟');
  syncPassBtn.type = 'button';
  syncPassBtn.title = '根据播放器当前秒数自动切到对应趟次，防止拖错对向路线';

  const routeSection = el(
    'div',
    'wed-col',
    el('span', 'wed-label', '当前编辑视频与趟次隔离（防往返重叠误拖）'),
    routeSelect,
    el('div', 'wed-row', passSelect, syncPassBtn)
  );

  // 2. Undo / Redo / Reset / Snap controls
  const undoBtn = el('button', 'wed-btn sm grow', '↩ 撤销');
  undoBtn.type = 'button';
  undoBtn.title = '撤销上一步 (Ctrl+Z)';

  const redoBtn = el('button', 'wed-btn sm grow', '↪ 重做');
  redoBtn.type = 'button';
  redoBtn.title = '重做 (Ctrl+Y)';

  const resetBtn = el('button', 'wed-btn sm grow', '↺ 还原修改');
  resetBtn.type = 'button';
  resetBtn.title = '还原到本轮未保存前的轨迹';

  const snapBtn = el('button', 'wed-btn sm', '🧲 道路吸附: 开 (10px)');
  snapBtn.type = 'button';
  snapBtn.setAttribute('aria-pressed', 'true');
  snapBtn.title = '自动吸附校内道路与 500m 校外衔接路（按住 Alt 键临时自由放点）';

  const anomalyPill = el('span', 'wed-pill ok', '✅ 硬断轨 0 / 软提醒 0');
  const nextBreakBtn = el('button', 'wed-btn sm danger-outline', '📍 定位下一个异常点');
  nextBreakBtn.type = 'button';

  const toolsSection = el(
    'div',
    'wed-col',
    el('div', 'wed-row', undoBtn, redoBtn, resetBtn),
    el('div', 'wed-row wrap', snapBtn, anomalyPill),
    nextBreakBtn
  );

  // 3. Visual Legend & Gesture Hint
  const legendStrip = el(
    'div',
    'wed-legend-strip',
    el('span', '', el('i', 'wed-sym-diamond'), '🔒锁定时间锚点'),
    el('span', '', el('i', 'wed-sym-circle'), '⚪纯几何拐点'),
    el('span', '', el('i', 'wed-sym-break'), '硬断轨(禁插)'),
    el('span', '', el('i', 'wed-sym-warn'), '软提醒(可插点)')
  );

  // 4. Selected Node Inspector Card
  const nodeCard = el('div', 'wed-card');

  // 5. Alert / Confirmation Box
  const alertBox = el('div', 'wed-alert', '');
  alertBox.hidden = true;

  // 6. Save Footer
  const saveDraftBtn = el('button', 'wed-btn draft-btn', '💾 保存草稿（保持未核验）');
  saveDraftBtn.type = 'button';
  const saveVerifyBtn = el('button', 'wed-btn verify-btn', '✅ 保存并锁定已人工核验');
  saveVerifyBtn.type = 'button';
  const footerRow = el('div', 'wed-row', saveDraftBtn, saveVerifyBtn);

  const helpLine = el(
    'div',
    'wed-help',
    '左键拖点移位（仅重插值相邻🔒锚点间弧长秒数）· 点正常线段插点 · 右键或 Del 删点 · 按住 Alt 自由放点 · 空白处拖拽平移地图'
  );

  body.append(routeSection, toolsSection, legendStrip, nodeCard, alertBox, footerRow, helpLine);
  panel.append(head, body);
  viewport.append(panel);

  // Make panel draggable by header inside viewport
  let panelDrag = null;
  head.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    const rect = panel.getBoundingClientRect();
    const parentRect = viewport.getBoundingClientRect();
    panelDrag = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origLeft: rect.left - parentRect.left,
      origTop: rect.top - parentRect.top,
    };
    head.setPointerCapture(e.pointerId);
  });
  head.addEventListener('pointermove', e => {
    if (!panelDrag || e.pointerId !== panelDrag.id) return;
    const parentRect = viewport.getBoundingClientRect();
    const maxL = Math.max(8, parentRect.width - panel.offsetWidth - 8);
    const maxT = Math.max(8, parentRect.height - 44);
    const nextL = clamp(panelDrag.origLeft + (e.clientX - panelDrag.startX), 8, maxL);
    const nextT = clamp(panelDrag.origTop + (e.clientY - panelDrag.startY), 8, maxT);
    panel.style.left = `${nextL}px`;
    panel.style.top = `${nextT}px`;
  });
  head.addEventListener('pointerup', () => { panelDrag = null; });
  head.addEventListener('pointercancel', () => { panelDrag = null; });

  collapseBtn.onclick = () => {
    state.collapsed = !state.collapsed;
    body.hidden = state.collapsed;
    collapseBtn.textContent = state.collapsed ? '+' : '−';
  };

  closeBtn.onclick = () => {
    if (state.dirty && !state.confirmingClose) {
      state.confirmingClose = true;
      state.banner = {
        tone: 'warn',
        title: '当前有未保存的轨迹修改，确定放弃修改并关闭纠偏面板吗？',
        confirmClose: true,
      };
      renderPanel();
      return;
    }
    close();
  };

  function focusNodeOnMap(index, pan = true) {
    if (index < 0 || index >= state.track.length) return;
    state.selectedIdx = index;
    if (!isNodeEditable(index) && state.activePass !== 'all') {
      state.activePass = passIndexForVertex(index);
    }
    const pt = state.track[index];
    map.setVideoCursor?.(state.videoId, pt.t_sec);
    if (pan && typeof map.followPoint === 'function') {
      map.followPoint(pt.xy);
    }
    map.redraw();
    renderPanel();
  }

  function jumpToNextAnomaly() {
    const ordered = [...state.hardBreaks, ...state.softWarns];
    if (!ordered.length) {
      state.banner = { tone: 'info', title: '当前路线无任何硬断轨或软提醒（硬断轨 0 / 软提醒 0）。' };
      renderPanel();
      return;
    }
    state.anomalyCursor = (state.anomalyCursor + 1) % ordered.length;
    const issue = ordered[state.anomalyCursor];
    const idx = clamp(issue.index, 0, state.track.length - 1);
    state.selectedIdx = idx;
    if (state.activePass !== 'all' && !isNodeEditable(idx)) {
      state.activePass = passIndexForVertex(idx);
    }
    const prev = idx > 0 ? state.track[idx - 1] : state.track[idx];
    const curr = state.track[idx];
    const mid = [(prev.xy[0] + curr.xy[0]) * 0.5, (prev.xy[1] + curr.xy[1]) * 0.5];
    if (typeof map.fitBBox === 'function') {
      const spanX = Math.max(45, Math.abs(curr.xy[0] - prev.xy[0]) * 0.9);
      const spanY = Math.max(45, Math.abs(curr.xy[1] - prev.xy[1]) * 0.9);
      map.fitBBox([mid[0] - spanX, mid[1] - spanY, mid[0] + spanX, mid[1] + spanY], true);
    } else {
      map.followPoint?.(curr.xy);
    }
    map.setVideoCursor?.(state.videoId, curr.t_sec);
    const isHard = isHardBreakAnomaly(issue);
    state.banner = {
      tone: isHard ? 'error' : 'warn',
      title: `${isHard ? '硬断轨' : '软提醒'} ${state.anomalyCursor + 1}/${ordered.length} · 节点 #${idx + 1} (${formatClock(issue.t0)}–${formatClock(issue.t1)})：${issue.message}`,
    };
    map.redraw();
    renderPanel();
  }

  function doUndo() {
    if (!state.undoStack.length) return;
    state.redoStack.push(snapshot());
    const prev = state.undoStack.pop();
    state.track = prev.track;
    state.selectedIdx = prev.selectedIdx;
    state.dirty = state.undoStack.length > 0;
    state.confirmingVerify = false;
    state.banner = null;
    recomputeDerived();
    map.redraw();
    renderPanel();
  }

  function doRedo() {
    if (!state.redoStack.length) return;
    state.undoStack.push(snapshot());
    const next = state.redoStack.pop();
    state.track = next.track;
    state.selectedIdx = next.selectedIdx;
    state.dirty = true;
    state.confirmingVerify = false;
    state.banner = null;
    recomputeDerived();
    map.redraw();
    renderPanel();
  }

  function doReset() {
    if (!state.baselineTrack.length) return;
    pushUndo();
    state.track = cloneTrack(state.baselineTrack);
    state.dirty = false;
    state.confirmingVerify = false;
    state.banner = { tone: 'info', title: '已还原到本轮未保存前的轨迹（可按 Ctrl+Z 撤回还原）。' };
    if (state.selectedIdx != null && state.selectedIdx >= state.track.length) {
      state.selectedIdx = state.track.length - 1;
    }
    recomputeDerived();
    map.redraw();
    renderPanel();
  }

  undoBtn.onclick = doUndo;
  redoBtn.onclick = doRedo;
  resetBtn.onclick = doReset;

  snapBtn.onclick = () => {
    state.snapEnabled = !state.snapEnabled;
    snapBtn.setAttribute('aria-pressed', String(state.snapEnabled));
    snapBtn.textContent = state.snapEnabled ? `🧲 道路吸附: 开 (${state.snapPx}px)` : '🧲 道路吸附: 关';
    map.redraw();
  };

  nextBreakBtn.onclick = jumpToNextAnomaly;

  routeSelect.onchange = () => {
    const nextId = routeSelect.value;
    if (!nextId || nextId === state.videoId) return;
    loadRouteForEdit(nextId, { fitView: true });
  };

  passSelect.onchange = () => {
    const val = passSelect.value;
    state.activePass = val === 'all' ? 'all' : Number(val);
    if (state.selectedIdx != null && !isNodeEditable(state.selectedIdx)) {
      const pass = activePassObj();
      state.selectedIdx = pass ? pass.start_idx : 0;
    }
    map.redraw();
    renderPanel();
  };

  syncPassBtn.onclick = () => {
    const tNow = Number(host?.getCurrentTime?.() || 0);
    state.activePass = selectPassForTime(state.passes, tNow);
    state.banner = {
      tone: 'info',
      title: state.activePass === 'all'
        ? `当前时间 ${formatClock(tNow)}：单趟全程可编辑`
        : `已按播放秒数 ${formatClock(tNow)} 锁定编辑「第 ${state.activePass + 1} 趟」，其余趟次已防误拖保护`,
    };
    map.redraw();
    renderPanel();
  };

  function handleClearBreak(targetIdx) {
    if (targetIdx < 1 || targetIdx >= state.track.length || !state.track[targetIdx].break_before) return;
    pushUndo();
    clearBreakBefore(state.track, targetIdx);
    recomputeDerived({ preservePassBySelected: true });
    const remaining = state.anomalies.filter(a => a.index === targetIdx);
    state.banner = remaining.length
      ? {
          tone: 'warn',
          title: `已移除节点 #${targetIdx + 1} 的显式断轨标记，但该边仍存在物理异常：${remaining.map(r => r.message).join('；')}（请拖准节点或解锁重插时标）`,
        }
      : {
          tone: 'info',
          title: `🔗 已消除节点 #${targetIdx + 1} 的断轨标记，局部弧长时标已平滑衔接。`,
        };
    map.redraw();
    renderPanel();
  }

  function handleDeleteSelected() {
    const idx = state.selectedIdx;
    if (idx == null || !isNodeEditable(idx)) return;
    if (state.track.length <= 2) {
      state.banner = { tone: 'warn', title: '路线至少需保留 2 个起止锚点，无法继续删除。' };
      renderPanel();
      return;
    }
    pushUndo();
    const res = deleteTrackPoint(state.track, idx);
    if (res.ok) {
      state.selectedIdx = res.nextSelected;
      recomputeDerived({ preservePassBySelected: true });
      map.redraw();
      renderPanel();
    }
  }

  function applyManualTimestamps(idx, rawStartText, rawEndText) {
    const pt = state.track[idx];
    if (!pt) return;
    const duration = Number(state.routeMeta?.duration_sec) || Infinity;
    const minT = idx > 0 ? getDepartTime(state.track[idx - 1]) : 0;
    const maxNext = idx < state.track.length - 1 ? state.track[idx + 1].t_sec : duration;

    const nextStart = Number(rawStartText);
    if (!Number.isFinite(nextStart) || nextStart < 0 || nextStart > duration + 1e-9) {
      state.banner = { tone: 'error', title: `到达秒数须在 [0, ${duration}] 范围内。` };
      renderPanel();
      return;
    }
    if (nextStart < minT - 1e-9) {
      state.banner = {
        tone: 'error',
        title: `节点 #${idx + 1} 的到达秒数 (${nextStart}s) 不得早于上一点离开时间 (${minT}s)。`,
      };
      renderPanel();
      return;
    }

    const trimmedEnd = String(rawEndText ?? '').trim();
    let nextEnd = null;
    if (trimmedEnd !== '') {
      nextEnd = Number(trimmedEnd);
      if (!Number.isFinite(nextEnd) || nextEnd < nextStart - 1e-9 || nextEnd > duration + 1e-9) {
        state.banner = {
          tone: 'error',
          title: `离开秒数 t_end_sec 须不早于到达秒数 (${nextStart}s) 且不超过视频总长 (${duration}s)。`,
        };
        renderPanel();
        return;
      }
    }

    const effectiveDepart = nextEnd != null ? nextEnd : nextStart;
    if (idx < state.track.length - 1) {
      const rightBoundIdx = findRightTimeBoundary(state.track, idx + 1);
      const hardCeil = state.track[idx + 1]?.locked || state.track[idx + 1]?.break_before
        ? maxNext
        : state.track[rightBoundIdx].t_sec;
      if (effectiveDepart > hardCeil + 1e-9) {
        state.banner = {
          tone: 'error',
          title: `时标 (${effectiveDepart}s) 超出后续锁定时间锚点上限 (${hardCeil}s)。`,
        };
        renderPanel();
        return;
      }
    }

    pushUndo();
    pt.t_sec = round3(nextStart);
    if (nextEnd != null) {
      pt.t_end_sec = round3(Math.max(pt.t_sec, nextEnd));
    } else {
      delete pt.t_end_sec;
    }
    pt.locked = true;
    delete pt._explicitUnlock;

    if (idx > 0 && !pt.break_before) {
      interpolateSpan(state.track, findLeftTimeBoundary(state.track, idx - 1), idx);
    }
    if (idx < state.track.length - 1 && !state.track[idx + 1]?.break_before) {
      interpolateSpan(state.track, idx, findRightTimeBoundary(state.track, idx + 1));
    }
    recomputeDerived({ preservePassBySelected: true });
    map.setVideoCursor?.(state.videoId, pt.t_sec);
    state.banner = { tone: 'info', title: `🔒 已更新并锁定节点 #${idx + 1} 时标。` };
    map.redraw();
    renderPanel();
  }

  async function reloadLatestFromServer() {
    try {
      const cfgResp = await fetch('./api/editor-config');
      if (cfgResp.ok) {
        const freshCfg = await cfgResp.json();
        const localCfg = host?.getEditorConfig?.();
        if (localCfg && freshCfg?.edit_versions) {
          localCfg.edit_versions = freshCfg.edit_versions;
        }
      }
      await host?.reloadRoutesBundle?.();
      if (state.videoId) {
        loadRouteForEdit(state.videoId, { fitView: false });
        state.conflictVersion = null;
        state.banner = { tone: 'info', title: '🔄 已同步最新路书版本。' };
        renderPanel();
      }
    } catch (err) {
      state.banner = { tone: 'error', title: `重新载入失败：${err?.message || '网络异常'}` };
      renderPanel();
    }
  }

  async function performSave({ verified }) {
    if (!state.routeMeta || state.saving) return;
    const cfg = host?.getEditorConfig?.();
    const token = cfg?.token;
    if (!token) {
      state.banner = { tone: 'error', title: '缺少本地编辑令牌 (X-Fieldwork-Token)，请用 build.py --serve 启动。' };
      renderPanel();
      return;
    }

    const payload = buildSavePayload(state.routeMeta, state.track, {
      reviewStatus: verified ? 'human_verified' : 'unverified',
      confirmVerified: Boolean(verified),
      expectedEditVersion: state.editVersion,
    });

    state.saving = true;
    state.confirmingVerify = false;
    state.conflictVersion = null;
    renderPanel();

    try {
      const resp = await fetch('./api/save-route', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Fieldwork-Token': token,
        },
        body: JSON.stringify(payload),
      });
      let data = null;
      try {
        data = await resp.json();
      } catch {
        data = null;
      }

      if (resp.ok && data?.ok) {
        setExpectedVersion(state.videoId, data.edit_version);
        state.reviewStatus = data.review_status || payload.review_status;
        state.baselineTrack = cloneTrack(state.track);
        state.dirty = false;
        state.confirmingClose = false;
        await host?.reloadRoutesBundle?.();
        const refreshed = findRoute(state.videoId);
        if (refreshed) state.routeMeta = refreshed;
        recomputeDerived({ preservePassBySelected: true });
        state.banner = {
          tone: 'info',
          title: verified
            ? `✅ 已保存并锁定为「已人工核验」(v${data.edit_version})，全校覆盖统计已无刷新同步！`
            : `💾 已保存草稿 (v${data.edit_version} · 保持未核验)，地图路线与统计已实时更新。`,
        };
        map.redraw();
        renderPanel();
        return;
      }

      if (resp.status === 409) {
        const serverVer = data?.current_edit_version;
        state.conflictVersion = serverVer ?? '?';
        state.banner = {
          tone: 'error',
          title: `⚠️ 版本冲突 (409)：当前编辑基于 v${state.editVersion}，但服务端已是 v${state.conflictVersion}。请刷新重载最新路书后再修改。`,
          conflict: true,
        };
        renderPanel();
        return;
      }

      if (resp.status === 422) {
        const errItems = [...(data?.errors || []), ...(data?.warnings || []).map(w => `[提示] ${w}`)];
        state.banner = {
          tone: 'error',
          title: verified
            ? '⛔ 无法锁定为「已人工核验」(服务端 422 校验拒绝)：'
            : '⛔ 保存失败 (服务端 422 路书校验未通过)：',
          items: errItems.length ? errItems : [data?.error || '未知校验错误'],
        };
        renderPanel();
        return;
      }

      state.banner = {
        tone: 'error',
        title: `保存失败 (HTTP ${resp.status})：${data?.message || data?.error || '请求未成功'}`,
      };
    } catch (err) {
      state.banner = {
        tone: 'error',
        title: `保存请求异常：${err?.message || '无法连接本地服务'}`,
      };
    } finally {
      state.saving = false;
      renderPanel();
    }
  }

  saveDraftBtn.onclick = () => {
    state.confirmingClose = false;
    state.confirmingVerify = false;
    performSave({ verified: false });
  };

  saveVerifyBtn.onclick = () => {
    state.confirmingClose = false;
    recomputeDerived({ preservePassBySelected: true });
    const blockingAnomalies = [
      ...state.hardBreaks,
      ...state.softWarns.filter(isVerifyBlockingAnomaly),
    ];
    if (blockingAnomalies.length > 0) {
      const blockingSoftCount = blockingAnomalies.length - state.hardBreaks.length;
      const sparseCount = state.softWarns.length - blockingSoftCount;
      state.confirmingVerify = false;
      state.banner = {
        tone: 'error',
        title: `⛔ 拒绝锁定「已人工核验」：本地预检发现 ${blockingAnomalies.length} 项阻断异常（硬断轨 ${state.hardBreaks.length} / 速度或标记异常 ${blockingSoftCount}${sparseCount ? `，另含稀疏提醒 ${sparseCount}` : ''}），请先修完上述异常再锁定，或仅保存草稿：`,
        anomalies: blockingAnomalies.map(a => ({ ...a })),
      };
      renderPanel();
      return;
    }
    state.confirmingVerify = true;
    state.banner = null;
    renderPanel();
  };

  function renderNodeInspector() {
    nodeCard.replaceChildren();
    const idx = state.selectedIdx;
    if (idx == null || idx < 0 || idx >= state.track.length) {
      nodeCard.append(
        el('span', 'wed-label', '选中节点详情'),
        el('div', 'wed-help', '点击地图上当前趟次的任意节点（🔒菱形 / ⚪圆点），可切换时间锁、编辑停留双时标或消除断轨标记。')
      );
      return;
    }

    const pt = state.track[idx];
    const isEndpoint = idx === 0 || idx === state.track.length - 1;
    const editable = isNodeEditable(idx);
    const prevBtn = el('button', 'wed-btn sm', '◀');
    prevBtn.type = 'button';
    prevBtn.title = '上一点';
    prevBtn.disabled = idx <= 0;
    prevBtn.onclick = () => focusNodeOnMap(idx - 1, true);

    const nextBtn = el('button', 'wed-btn sm', '▶');
    nextBtn.type = 'button';
    nextBtn.title = '下一点';
    nextBtn.disabled = idx >= state.track.length - 1;
    nextBtn.onclick = () => focusNodeOnMap(idx + 1, true);

    const seekBtn = el('button', 'wed-btn sm', `⏱ ${formatClock(pt.t_sec)}`);
    seekBtn.type = 'button';
    seekBtn.title = '同步视频游标到此节点时间';
    seekBtn.onclick = () => {
      host?.selectVideo?.(state.videoId, pt.t_sec);
      map.setVideoCursor?.(state.videoId, pt.t_sec);
    };

    nodeCard.append(
      el(
        'div',
        'wed-row',
        el('strong', '', `节点 #${idx + 1}/${state.track.length}`),
        el('span', 'wed-pill', `${pt.xy[0].toFixed(1)}, ${pt.xy[1].toFixed(1)} m`),
        seekBtn,
        prevBtn,
        nextBtn
      )
    );

    // Preserved semantic metadata (lossless display)
    const metaParts = [];
    if (pt.label) metaParts.push(pt.label);
    if (pt.rating) metaParts.push(`画质:${RATING_TEXT[pt.rating] || pt.rating}`);
    if (pt.certainty) metaParts.push(CERTAINTY_TEXT[pt.certainty] || pt.certainty);
    if (metaParts.length || pt.scenery_note) {
      const metaBox = el('div', 'wed-node-meta');
      if (metaParts.length) metaBox.append(el('b', '', metaParts.join(' · ')));
      if (pt.scenery_note) {
        if (metaParts.length) metaBox.append(document.createElement('br'));
        metaBox.append(`🌿 ${pt.scenery_note}`);
      }
      nodeCard.append(metaBox);
    }

    // Lock toggle & Delete row
    const lockBtn = el(
      'button',
      'wed-btn sm grow',
      isEndpoint
        ? '🔒 首尾锚点常驻锁定'
        : (pt.locked ? '🔒 已锁时标（点此改几何点）' : '⚪ 纯几何拐点（点此锁时标）')
    );
    lockBtn.type = 'button';
    lockBtn.setAttribute('aria-pressed', String(Boolean(pt.locked)));
    lockBtn.disabled = isEndpoint || !editable;
    lockBtn.onclick = () => {
      pushUndo();
      togglePointLock(state.track, idx);
      recomputeDerived({ preservePassBySelected: true });
      map.redraw();
      renderPanel();
    };

    const delBtn = el('button', 'wed-btn sm danger-outline', '🗑️ 删点');
    delBtn.type = 'button';
    delBtn.disabled = state.track.length <= 2 || !editable;
    delBtn.onclick = handleDeleteSelected;

    nodeCard.append(el('div', 'wed-row', lockBtn, delBtn));

    // Break_before quick clearance button (on current node or immediate next edge)
    const nodeIssues = state.anomalies.filter(a => a.index === idx);
    if (nodeIssues.length) {
      const issueBox = el('div', 'wed-node-meta');
      nodeIssues.forEach((a, issuePos) => {
        if (issuePos > 0) issueBox.append(document.createElement('br'));
        const isHard = isHardBreakAnomaly(a);
        issueBox.append(
          el('span', `wed-issue-tag ${isHard ? 'hard' : 'soft'}`, isHard ? '硬断轨' : '软提醒'),
          a.message
        );
      });
      nodeCard.append(issueBox);
    }
    const breakIdx = pt.break_before ? idx : (state.track[idx + 1]?.break_before ? idx + 1 : null);
    if (breakIdx != null) {
      const clearBreakBtn = el(
        'button',
        'wed-btn sm danger-outline',
        breakIdx === idx
          ? `🔗 消除此断轨标记 (#${idx} → #${idx + 1})`
          : `🔗 消除下一边断轨标记 (#${idx + 1} → #${idx + 2})`
      );
      clearBreakBtn.type = 'button';
      clearBreakBtn.onclick = () => handleClearBreak(breakIdx);
      nodeCard.append(clearBreakBtn);
    }

    // t_sec and t_end_sec dual-timestamp editor
    const startInput = el('input');
    startInput.type = 'number';
    startInput.step = '0.1';
    startInput.min = '0';
    startInput.value = String(pt.t_sec);
    startInput.disabled = !editable;
    startInput.setAttribute('aria-label', '节点到达秒数 t_sec');

    const endInput = el('input');
    endInput.type = 'number';
    endInput.step = '0.1';
    endInput.min = '0';
    endInput.placeholder = '无停留';
    endInput.value = hasDwellTime(pt) ? String(pt.t_end_sec) : '';
    endInput.disabled = !editable;
    endInput.setAttribute('aria-label', '节点离开秒数 t_end_sec');

    const applyTimeBtn = el('button', 'wed-btn sm', '应用时标');
    applyTimeBtn.type = 'button';
    applyTimeBtn.disabled = !editable;
    applyTimeBtn.onclick = () => applyManualTimestamps(idx, startInput.value, endInput.value);

    const timeRow = el(
      'div',
      'wed-time-grid',
      el('label', 'wed-col', el('span', 'wed-label', '到达 t_sec (s)'), startInput),
      el('label', 'wed-col', el('span', 'wed-label', '停留离开 t_end_sec (s)'), endInput)
    );
    const timeActions = el('div', 'wed-row', applyTimeBtn);
    if (hasDwellTime(pt)) {
      const clearDwellBtn = el('button', 'wed-btn sm', '× 清除停留');
      clearDwellBtn.type = 'button';
      clearDwellBtn.disabled = !editable;
      clearDwellBtn.onclick = () => applyManualTimestamps(idx, startInput.value, '');
      timeActions.append(clearDwellBtn);
    }
    nodeCard.append(timeRow, timeActions);
  }

  function renderAlertBox() {
    alertBox.replaceChildren();
    if (state.confirmingVerify) {
      alertBox.hidden = false;
      const sparseWarns = state.softWarns.filter(a => a.kind === 'SPARSE_GAP');
      const hasSparse = sparseWarns.length > 0;
      alertBox.className = hasSparse ? 'wed-alert warn' : 'wed-alert info';
      const yesBtn = el('button', 'wed-btn sm verify-btn', '✅ 确认锁定已核验并保存');
      yesBtn.type = 'button';
      yesBtn.disabled = state.saving;
      yesBtn.onclick = () => performSave({ verified: true });

      const cancelBtn = el('button', 'wed-btn sm', '取消');
      cancelBtn.type = 'button';
      cancelBtn.onclick = () => {
        state.confirmingVerify = false;
        renderPanel();
      };

      alertBox.append(
        el(
          'strong',
          '',
          hasSparse
            ? `二次确认：共 ${state.track.length} 个轨迹点（无阻断异常，仅剩 ${sparseWarns.length} 处稀疏点距提醒 SPARSE_GAP）。稀疏提醒不中断轨迹且允许核验通过，确认已核对实拍画面并锁定为「已人工核验」？`
            : `二次确认：当前共 ${state.track.length} 个轨迹点（硬断轨 0 / 软提醒 0）。确认已逐段核对实拍画面并锁定为「已人工核验」？`
        )
      );
      if (hasSparse) {
        const ul = el('ul', 'wed-issue-list');
        for (const issue of sparseWarns) {
          const jumpBtn = el('button', 'wed-issue-jump', `定位 #${issue.index + 1}`);
          jumpBtn.type = 'button';
          jumpBtn.onclick = () => focusNodeOnMap(issue.index, true);
          ul.append(
            el(
              'li',
              '',
              el('span', 'wed-issue-tag soft', '稀疏提醒'),
              `${formatClock(issue.t0)}–${formatClock(issue.t1)} [${issue.kind}] ${issue.message}`,
              jumpBtn
            )
          );
        }
        alertBox.append(ul);
      }
      alertBox.append(el('div', 'wed-row', yesBtn, cancelBtn));
      return;
    }

    if (!state.banner) {
      alertBox.hidden = true;
      return;
    }

    alertBox.hidden = false;
    alertBox.className = `wed-alert ${state.banner.tone || 'info'}`;
    alertBox.append(el('div', '', state.banner.title));

    if (Array.isArray(state.banner.anomalies) && state.banner.anomalies.length) {
      const ul = el('ul', 'wed-issue-list');
      for (const issue of state.banner.anomalies) {
        const isHard = isHardBreakAnomaly(issue);
        const jumpBtn = el('button', 'wed-issue-jump', `定位 #${issue.index + 1}`);
        jumpBtn.type = 'button';
        jumpBtn.onclick = () => focusNodeOnMap(issue.index, true);
        ul.append(
          el(
            'li',
            '',
            el('span', `wed-issue-tag ${isHard ? 'hard' : 'soft'}`, isHard ? '硬断轨' : '软提醒'),
            `${formatClock(issue.t0)}–${formatClock(issue.t1)} (${issue.t0}–${issue.t1}s) [${issue.kind}] ${issue.message}`,
            jumpBtn
          )
        );
      }
      alertBox.append(ul);
    }

    if (Array.isArray(state.banner.items) && state.banner.items.length) {
      const ul = el('ul', 'wed-issue-list');
      for (const msg of state.banner.items) {
        const li = el('li', '', String(msg));
        const match = String(msg).match(/track\[(\d+)\]/);
        if (match) {
          const idx = Number(match[1]);
          const jumpBtn = el('button', 'wed-issue-jump', `定位 #${idx + 1}`);
          jumpBtn.type = 'button';
          jumpBtn.onclick = () => focusNodeOnMap(idx, true);
          li.append(jumpBtn);
        }
        ul.append(li);
      }
      alertBox.append(ul);
    }

    if (state.banner.conflict) {
      const reloadBtn = el('button', 'wed-btn sm danger-outline', '🔄 刷新重载最新路书');
      reloadBtn.type = 'button';
      reloadBtn.onclick = reloadLatestFromServer;
      alertBox.append(el('div', 'wed-row', reloadBtn));
    }

    if (state.banner.confirmClose) {
      const discardBtn = el('button', 'wed-btn sm danger-outline', '放弃修改并关闭');
      discardBtn.type = 'button';
      discardBtn.onclick = () => {
        state.dirty = false;
        state.confirmingClose = false;
        close();
      };
      const stayBtn = el('button', 'wed-btn sm', '继续编辑');
      stayBtn.type = 'button';
      stayBtn.onclick = () => {
        state.confirmingClose = false;
        state.banner = null;
        renderPanel();
      };
      alertBox.append(el('div', 'wed-row', discardBtn, stayBtn));
    }
  }

  function renderPanel() {
    if (!state.active) return;

    // Header badges
    versionPill.textContent = `v${state.editVersion}${state.dirty ? ' ●' : ''}`;
    versionPill.title = state.dirty ? '存在未保存修改' : '与磁盘版本一致';
    const isVerified = state.reviewStatus === 'human_verified';
    statusPill.textContent = isVerified ? '已核验' : '未核验';
    statusPill.className = `wed-pill ${isVerified ? 'ok' : 'warn'}`;

    // Route options
    const routes = getRoutes();
    routeSelect.replaceChildren();
    for (const r of routes) {
      const list = r.physics_anomalies || [];
      let hardC = 0, softC = 0;
      for (const item of list) {
        if (isHardBreakAnomaly(item)) hardC++;
        else softC++;
      }
      let prefix = '📝 ';
      if (r.review_status === 'human_verified') prefix = '✅ ';
      else if (hardC > 0) prefix = `⛔(硬${hardC}${softC ? `/软${softC}` : ''}) `;
      else if (softC > 0) prefix = `⚠(软${softC}) `;
      const opt = new Option(`${prefix}${r.title}`, r.video_id);
      opt.selected = r.video_id === state.videoId;
      routeSelect.add(opt);
    }

    // Pass options
    passSelect.replaceChildren();
    const allOpt = new Option(
      `全部趟次（共 ${state.passes.length} 趟 · ${state.track.length} 点）`,
      'all'
    );
    allOpt.selected = state.activePass === 'all';
    passSelect.add(allOpt);
    for (const p of state.passes) {
      const label = `第 ${p.pass_idx + 1} 趟（${formatClock(p.t_start, false)}–${formatClock(p.t_end, false)} · #${p.start_idx + 1}–#${p.end_idx + 1}）`;
      const opt = new Option(label, String(p.pass_idx));
      opt.selected = state.activePass === p.pass_idx;
      passSelect.add(opt);
    }

    // Undo / Redo / Reset / Anomalies
    undoBtn.disabled = state.undoStack.length === 0 || state.saving;
    redoBtn.disabled = state.redoStack.length === 0 || state.saving;
    resetBtn.disabled = !state.dirty || state.saving;
    saveDraftBtn.disabled = state.saving || !state.routeMeta;
    saveVerifyBtn.disabled = state.saving || !state.routeMeta;

    const hardCount = state.hardBreaks.length;
    const softCount = state.softWarns.length;
    if (hardCount > 0 || softCount > 0) {
      anomalyPill.className = hardCount > 0 ? 'wed-pill danger' : 'wed-pill soft-warn';
      anomalyPill.textContent = `硬断轨 ${hardCount} / 软提醒 ${softCount}`;
      nextBreakBtn.hidden = false;
      nextBreakBtn.className = hardCount > 0 ? 'wed-btn sm danger-outline' : 'wed-btn sm warn-outline';
      nextBreakBtn.textContent = hardCount > 0
        ? `📍 定位下一个异常（硬 ${hardCount} / 软 ${softCount}）`
        : `📍 定位下一个软提醒（${softCount}）`;
    } else {
      anomalyPill.className = 'wed-pill ok';
      anomalyPill.textContent = '✅ 硬断轨 0 / 软提醒 0';
      nextBreakBtn.hidden = true;
    }

    renderNodeInspector();
    renderAlertBox();
  }

  // Hit-testing helpers in screen pixels
  function pickEditableNode(screenPt) {
    const [sx, sy] = screenPt;
    const candidates = [];
    for (let i = 0; i < state.track.length; i++) {
      if (!isNodeEditable(i)) continue;
      const [nx, ny] = map.worldToScreen(state.track[i].xy);
      const d = Math.hypot(sx - nx, sy - ny);
      if (d <= NODE_HIT_PX) {
        candidates.push({ index: i, dist: d });
      }
    }
    if (!candidates.length) return null;
    candidates.sort((a, b) => a.dist - b.dist || a.index - b.index);
    // If multiple nodes overlap within 3 px and one is already selected, keep it for drag,
    // while pure click without movement will cycle to the next overlapping node.
    const overlapping = candidates.filter(c => c.dist <= candidates[0].dist + 3);
    const current = overlapping.find(c => c.index === state.selectedIdx);
    return {
      index: current ? current.index : candidates[0].index,
      overlapping: overlapping.map(c => c.index),
    };
  }

  function pickEditableEdge(screenPt) {
    const [sx, sy] = screenPt;
    let best = null;
    let bestDist = EDGE_HIT_PX;

    for (let i = 1; i < state.track.length; i++) {
      if (!isEdgeInActivePass(i)) continue;
      const aScreen = map.worldToScreen(state.track[i - 1].xy);
      const bScreen = map.worldToScreen(state.track[i].xy);
      const dx = bScreen[0] - aScreen[0];
      const dy = bScreen[1] - aScreen[1];
      const lenSq = dx * dx + dy * dy;
      const f = lenSq > 1e-6 ? clamp(((sx - aScreen[0]) * dx + (sy - aScreen[1]) * dy) / lenSq, 0, 1) : 0.5;
      const qx = aScreen[0] + f * dx;
      const qy = aScreen[1] + f * dy;
      const d = Math.hypot(sx - qx, sy - qy);
      if (d <= bestDist) {
        bestDist = d;
        const aWorld = state.track[i - 1].xy;
        const bWorld = state.track[i].xy;
        best = {
          endIndex: i,
          fraction: f,
          broken: state.brokenSet.has(i),
          softWarn: state.warnSet.has(i),
          screenPt: [qx, qy],
          worldPt: [aWorld[0] + f * (bWorld[0] - aWorld[0]), aWorld[1] + f * (bWorld[1] - aWorld[1])],
        };
      }
    }
    return best;
  }

  function pickInactivePassAt(screenPt) {
    if (state.activePass === 'all') return null;
    const [sx, sy] = screenPt;
    for (let i = 0; i < state.track.length; i++) {
      if (isNodeEditable(i)) continue;
      const [nx, ny] = map.worldToScreen(state.track[i].xy);
      if (Math.hypot(sx - nx, sy - ny) <= NODE_HIT_PX) {
        return passIndexForVertex(i);
      }
    }
    return null;
  }

  function resolveSnappedWorld(rawWorldPt, altKey) {
    const view = map.getViewState?.() || { z: 1 };
    if (!state.snapEnabled || altKey) {
      return { xy: [round1(rawWorldPt[0]), round1(rawWorldPt[1])], snapped: false, road: null };
    }
    return snapPointToRoads(rawWorldPt, map.getSnapRoads?.() || [], view.z, state.snapPx);
  }

  function drawChevronsScreen(ctx, pts, color) {
    let carry = 22;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.7;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1];
      const dx = pts[i][0] - ax;
      const dy = pts[i][1] - ay;
      const len = Math.hypot(dx, dy);
      if (len < 1) continue;
      const ux = dx / len;
      const uy = dy / len;
      for (; carry < len; carry += 56) {
        const px = ax + ux * carry;
        const py = ay + uy * carry;
        ctx.beginPath();
        ctx.moveTo(px - ux * 5 - uy * 3.6, py - uy * 5 + ux * 3.6);
        ctx.lineTo(px, py);
        ctx.lineTo(px - ux * 5 + uy * 3.6, py - uy * 5 - ux * 3.6);
        ctx.stroke();
      }
      carry -= len;
    }
    ctx.restore();
  }

  // Canvas overlay object passed to map.setEditOverlay(...)
  const overlayController = {
    render(ctx, helpers) {
      if (!state.active || !state.track.length) return;
      const view = map.getViewState?.() || { dpr: 1, width: 800, height: 600 };
      const dpr = view.dpr || map.dpr || 1;
      const toScreen = helpers?.screen || (xy => map.worldToScreen(xy));

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      const screenPts = state.track.map(pt => toScreen(pt.xy));

      // 1. Draw inactive passes dimmed so overlapping return trips are calm & distinct
      for (let i = 1; i < screenPts.length; i++) {
        if (isEdgeInActivePass(i)) continue;
        const a = screenPts[i - 1];
        const b = screenPts[i];
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        if (state.brokenSet.has(i)) {
          ctx.setLineDash([5, 5]);
          ctx.strokeStyle = 'rgba(220, 38, 38, 0.32)';
          ctx.lineWidth = 2.2;
          ctx.stroke();
        } else {
          ctx.setLineDash([]);
          ctx.strokeStyle = 'rgba(100, 116, 139, 0.34)';
          ctx.lineWidth = 2.4;
          ctx.stroke();
          if (state.warnSet.has(i)) {
            ctx.setLineDash([5, 5]);
            ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
            ctx.lineWidth = 2.0;
            ctx.stroke();
          }
        }
      }
      ctx.setLineDash([]);

      for (let i = 0; i < screenPts.length; i++) {
        if (isNodeEditable(i)) continue;
        const [sx, sy] = screenPts[i];
        ctx.beginPath();
        ctx.arc(sx, sy, 2.6, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(100, 116, 139, 0.42)';
        ctx.fill();
      }

      // 2. Draw active pass continuous runs + red dashed hard breaks + amber dashed soft warnings
      let currentRun = [];
      const softWarnEdges = [];
      const flushRun = () => {
        if (currentRun.length < 2) {
          currentRun = [];
          return;
        }
        ctx.beginPath();
        ctx.moveTo(currentRun[0][0], currentRun[0][1]);
        for (let k = 1; k < currentRun.length; k++) ctx.lineTo(currentRun[k][0], currentRun[k][1]);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
        ctx.lineWidth = 7.0;
        ctx.stroke();

        ctx.strokeStyle = '#0284c7';
        ctx.lineWidth = 3.8;
        ctx.stroke();

        drawChevronsScreen(ctx, currentRun, '#ffffff');
        currentRun = [];
      };

      for (let i = 1; i < screenPts.length; i++) {
        if (!isEdgeInActivePass(i)) {
          flushRun();
          continue;
        }
        if (state.brokenSet.has(i)) {
          flushRun();
          const a = screenPts[i - 1];
          const b = screenPts[i];
          ctx.beginPath();
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(b[0], b[1]);
          ctx.setLineDash([9, 6]);
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
          ctx.lineWidth = 7.2;
          ctx.stroke();
          ctx.strokeStyle = '#dc2626';
          ctx.lineWidth = 4.2;
          ctx.stroke();
          ctx.setLineDash([]);

          // Hard-break badge at midpoint
          const mx = (a[0] + b[0]) * 0.5;
          const my = (a[1] + b[1]) * 0.5;
          ctx.beginPath();
          ctx.arc(mx, my, 7.5, 0, Math.PI * 2);
          ctx.fillStyle = '#dc2626';
          ctx.fill();
          ctx.lineWidth = 1.6;
          ctx.strokeStyle = '#ffffff';
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 10px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('!', mx, my + 0.5);
        } else {
          if (!currentRun.length) currentRun.push(screenPts[i - 1]);
          currentRun.push(screenPts[i]);
          if (state.warnSet.has(i)) {
            softWarnEdges.push({ idx: i, a: screenPts[i - 1], b: screenPts[i] });
          }
        }
      }
      flushRun();

      // Overlay soft warnings on top of the continuous blue run without breaking it.
      for (const sw of softWarnEdges) {
        const { a, b } = sw;
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.setLineDash([7, 5]);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.lineWidth = 5.4;
        ctx.stroke();
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 3.0;
        ctx.stroke();
        ctx.setLineDash([]);

        const mx = (a[0] + b[0]) * 0.5;
        const my = (a[1] + b[1]) * 0.5;
        ctx.beginPath();
        ctx.arc(mx, my, 6.5, 0, Math.PI * 2);
        ctx.fillStyle = '#ea580c';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 9.5px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('!', mx, my + 0.5);
      }

      // 3. Draw segment hover preview (+ insertion ghost or forbidden break badge)
      if (!state.drag && state.hoverNodeIdx == null && state.hoverEdge) {
        const edge = state.hoverEdge;
        if (edge.broken) {
          const [hx, hy] = edge.screenPt;
          ctx.beginPath();
          ctx.arc(hx, hy, 8, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(220, 38, 38, 0.9)';
          ctx.fill();
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.fillStyle = '#fff';
          ctx.font = 'bold 11px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('×', hx, hy);
        } else {
          const snapInfo = state.hoverSnap || { xy: edge.worldPt, snapped: false };
          const [gx, gy] = toScreen(snapInfo.xy);
          ctx.beginPath();
          ctx.arc(gx, gy, 6.5, 0, Math.PI * 2);
          ctx.fillStyle = edge.softWarn ? 'rgba(245, 158, 11, 0.28)' : 'rgba(16, 185, 129, 0.24)';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = edge.softWarn ? '#ea580c' : '#059669';
          ctx.stroke();

          ctx.fillStyle = edge.softWarn ? '#9a3412' : '#065f46';
          ctx.font = '600 11px "Segoe UI", "Microsoft YaHei", sans-serif';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          const hint = snapInfo.snapped && snapInfo.road?.name && snapInfo.road.name !== '未命名'
            ? `+ 插点 · 🧲 ${snapInfo.road.name}`
            : (edge.softWarn ? '+ 点击插点纠偏（软提醒边）' : '+ 点击插点');
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
          ctx.lineWidth = 3.2;
          ctx.strokeText(hint, gx + 10, gy - 8);
          ctx.fillText(hint, gx + 10, gy - 8);
        }
      }

      // 4. Draw road snap target ring during active node drag
      if (state.drag?.mode === 'node' && state.hoverSnap?.snapped) {
        const [rx, ry] = toScreen(state.hoverSnap.xy);
        ctx.beginPath();
        ctx.arc(rx, ry, 12, 0, Math.PI * 2);
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
        const rName = state.hoverSnap.road?.name;
        if (rName && rName !== '未命名') {
          ctx.font = '600 11px "Segoe UI", "Microsoft YaHei", sans-serif';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
          ctx.lineWidth = 3.2;
          ctx.strokeText(`🧲 ${rName}`, rx + 14, ry - 10);
          ctx.fillStyle = '#047857';
          ctx.fillText(`🧲 ${rName}`, rx + 14, ry - 10);
        }
      }

      // 5. Draw editable nodes: 🔒 solid diamond/square for locked, ⚪ hollow circle for unlocked
      for (let i = 0; i < state.track.length; i++) {
        if (!isNodeEditable(i)) continue;
        const pt = state.track[i];
        const [sx, sy] = screenPts[i];
        const isSel = i === state.selectedIdx;
        const isHov = i === state.hoverNodeIdx;
        const isBreakNode = Boolean(state.brokenSet.has(i));
        const isWarnNode = !isBreakNode && state.warnSet.has(i);
        const hasDwell = hasDwellTime(pt) && pt.t_end_sec > pt.t_sec;

        if (isSel || isHov) {
          ctx.beginPath();
          ctx.arc(sx, sy, isSel ? 12 : 10, 0, Math.PI * 2);
          ctx.fillStyle = isSel ? 'rgba(37, 99, 235, 0.24)' : 'rgba(2, 132, 199, 0.18)';
          ctx.fill();
          if (isSel) {
            ctx.strokeStyle = '#1d4ed8';
            ctx.lineWidth = 2;
            ctx.stroke();
          }
        }

        if (pt.locked) {
          // 🔒 Solid diamond badge (or rounded square when dual-timestamp dwell)
          const r = isSel ? 7.6 : 6.4;
          ctx.beginPath();
          if (hasDwell) {
            const s = r * 0.85;
            ctx.rect(sx - s, sy - s, s * 2, s * 2);
          } else {
            ctx.moveTo(sx, sy - r);
            ctx.lineTo(sx + r, sy);
            ctx.lineTo(sx, sy + r);
            ctx.lineTo(sx - r, sy);
            ctx.closePath();
          }
          ctx.fillStyle = isBreakNode ? '#dc2626' : (isWarnNode ? '#ea580c' : (hasDwell ? '#7c3aed' : '#d97706'));
          ctx.fill();
          ctx.lineWidth = 2.0;
          ctx.strokeStyle = '#ffffff';
          ctx.stroke();
        } else {
          // ⚪ Hollow circle for pure geometry vertex
          const r = isSel ? 6.2 : 5.2;
          ctx.beginPath();
          ctx.arc(sx, sy, r, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = isBreakNode ? '#dc2626' : (isWarnNode ? '#ea580c' : (isSel ? '#1d4ed8' : '#0284c7'));
          ctx.stroke();
        }

        if (isSel || isHov) {
          const tag = hasDwell
            ? `#${i + 1} 🔒${formatClock(pt.t_sec)}–${formatClock(pt.t_end_sec)}`
            : `#${i + 1} ${pt.locked ? '🔒' : '⚪'}${formatClock(pt.t_sec)}`;
          ctx.font = '600 11px "Segoe UI", "Microsoft YaHei", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
          ctx.lineWidth = 3.4;
          ctx.strokeText(tag, sx, sy - 11);
          ctx.fillStyle = '#0f172a';
          ctx.fillText(tag, sx, sy - 11);
        }
      }

      ctx.restore();
    },

    onPointerDown(e, screenPt) {
      if (!state.active || e.button === 2) return;
      state.altBypass = Boolean(e.altKey);
      const nodeHit = pickEditableNode(screenPt);
      if (nodeHit && e.button === 0) {
        if (e.shiftKey && nodeHit.index > 0 && nodeHit.index < state.track.length - 1) {
          pushUndo();
          togglePointLock(state.track, nodeHit.index);
          state.selectedIdx = nodeHit.index;
          recomputeDerived({ preservePassBySelected: true });
          renderPanel();
          return;
        }
        state.selectedIdx = nodeHit.index;
        state.drag = {
          mode: 'node',
          pointerId: e.pointerId,
          index: nodeHit.index,
          overlapping: nodeHit.overlapping,
          startScreen: screenPt,
          moved: false,
          beforeSnap: snapshot(),
        };
        map.overlayCanvas.style.cursor = 'grabbing';
        renderPanel();
        return;
      }

      state.drag = {
        mode: 'canvas',
        pointerId: e.pointerId,
        startScreen: screenPt,
        lastScreen: screenPt,
        moved: false,
        edgeHit: e.button === 0 ? pickEditableEdge(screenPt) : null,
      };
    },

    onPointerMove(e, screenPt, worldPt) {
      if (!state.active) return;
      state.altBypass = Boolean(e.altKey);

      if (state.drag) {
        const distPx = Math.hypot(
          screenPt[0] - state.drag.startScreen[0],
          screenPt[1] - state.drag.startScreen[1]
        );
        if (state.drag.mode === 'node') {
          if (distPx >= 2) state.drag.moved = true;
          if (state.drag.moved) {
            const snapInfo = resolveSnappedWorld(worldPt, e.altKey);
            state.hoverSnap = snapInfo;
            moveTrackPoint(state.track, state.drag.index, snapInfo.xy);
            recomputeDerived({ preservePassBySelected: true });
            map.setVideoCursor?.(state.videoId, state.track[state.drag.index].t_sec);
            renderPanel();
          }
          return;
        }

        if (state.drag.mode === 'canvas') {
          if (distPx >= 4) state.drag.moved = true;
          if (state.drag.moved) {
            map.overlayCanvas.style.cursor = 'grabbing';
            map.zoom(1, state.drag.lastScreen, screenPt);
            state.drag.lastScreen = screenPt;
          }
          return;
        }
      }

      // Hover feedback when not dragging
      const nodeHit = pickEditableNode(screenPt);
      state.hoverNodeIdx = nodeHit ? nodeHit.index : null;
      if (nodeHit) {
        state.hoverEdge = null;
        state.hoverSnap = null;
        map.overlayCanvas.style.cursor = 'grab';
        return;
      }
      const edgeHit = pickEditableEdge(screenPt);
      state.hoverEdge = edgeHit;
      if (edgeHit) {
        if (edgeHit.broken) {
          state.hoverSnap = null;
          map.overlayCanvas.style.cursor = 'not-allowed';
        } else {
          state.hoverSnap = resolveSnappedWorld(edgeHit.worldPt, e.altKey);
          map.overlayCanvas.style.cursor = 'copy';
        }
      } else {
        state.hoverSnap = null;
        map.overlayCanvas.style.cursor = 'default';
      }
    },

    onPointerUp(e, screenPt) {
      if (!state.active || !state.drag) return;
      const drag = state.drag;
      state.drag = null;
      state.hoverSnap = null;

      if (drag.mode === 'node') {
        if (drag.moved) {
          pushUndo(drag.beforeSnap);
          recomputeDerived({ preservePassBySelected: true });
          renderPanel();
        } else if (drag.overlapping?.length > 1) {
          // Clicking overlapping stationary/break nodes without dragging cycles selection
          const pos = drag.overlapping.indexOf(drag.index);
          const nextIdx = drag.overlapping[(pos + 1) % drag.overlapping.length];
          state.selectedIdx = nextIdx;
          map.setVideoCursor?.(state.videoId, state.track[nextIdx].t_sec);
          renderPanel();
        } else {
          map.setVideoCursor?.(state.videoId, state.track[drag.index].t_sec);
        }
        map.overlayCanvas.style.cursor = 'grab';
        return;
      }

      if (drag.mode === 'canvas' && !drag.moved) {
        const edge = drag.edgeHit || pickEditableEdge(screenPt);
        if (edge) {
          if (edge.broken) {
            state.selectedIdx = edge.endIndex;
            state.banner = {
              tone: 'warn',
              title: `⛔ 断跳段（#${edge.endIndex} → #${edge.endIndex + 1}）禁止盲目插点！请先拖动两端点就位，或点击「🔗 消除此断轨标记」。`,
            };
            renderPanel();
            return;
          }
          const snapInfo = resolveSnappedWorld(edge.worldPt, e.altKey);
          pushUndo();
          const res = insertTrackPoint(state.track, edge.endIndex, snapInfo.xy, state.brokenSet);
          if (res.ok) {
            state.selectedIdx = res.index;
            recomputeDerived({ preservePassBySelected: true });
            map.setVideoCursor?.(state.videoId, state.track[res.index].t_sec);
            state.banner = null;
            renderPanel();
          }
          return;
        }

        const otherPass = pickInactivePassAt(screenPt);
        if (otherPass != null) {
          state.banner = {
            tone: 'info',
            title: `已保护对向/其他趟次（此处属于第 ${otherPass + 1} 趟）。如需编辑该趟，请在上方下拉切换趟次。`,
          };
          renderPanel();
        }
      }
      map.overlayCanvas.style.cursor = 'default';
    },

    onContextMenu(e, screenPt) {
      if (!state.active) return;
      const hit = pickEditableNode(screenPt);
      if (!hit) return;
      if (state.track.length <= 2) {
        state.banner = { tone: 'warn', title: '路线至少需保留 2 个起止锚点，无法继续删除。' };
        renderPanel();
        return;
      }
      pushUndo();
      const res = deleteTrackPoint(state.track, hit.index);
      if (res.ok) {
        state.selectedIdx = res.nextSelected;
        recomputeDerived({ preservePassBySelected: true });
        renderPanel();
      }
    },
  };

  // Forward wheel zoom while overlayCanvas has pointerEvents: auto
  map.overlayCanvas?.addEventListener('wheel', e => {
    if (!state.active) return;
    e.preventDefault();
    const rect = map.overlayCanvas.getBoundingClientRect();
    const at = [e.clientX - rect.left, e.clientY - rect.top];
    const delta = e.deltaY * (e.deltaMode ? 16 : 1);
    map.zoom(Math.exp(clamp(-delta * 0.002, -1, 1)), at);
  }, { passive: false });

  // Global keyboard shortcuts (Ctrl+Z, Ctrl+Y, Delete, Escape) while editor is open
  window.addEventListener('keydown', e => {
    if (!state.active) return;
    const tag = e.target?.tagName;
    const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable;
    if (e.key === 'Alt') {
      state.altBypass = true;
      map.redraw();
    }
    if (inField) return;

    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      e.preventDefault();
      doUndo();
      return;
    }
    if ((mod && e.key.toLowerCase() === 'y') || (mod && e.shiftKey && e.key.toLowerCase() === 'z')) {
      e.preventDefault();
      doRedo();
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && state.selectedIdx != null) {
      e.preventDefault();
      handleDeleteSelected();
      return;
    }
    if (e.key === 'Escape') {
      if (state.confirmingVerify || state.confirmingClose) {
        state.confirmingVerify = false;
        state.confirmingClose = false;
        state.banner = null;
        renderPanel();
      } else if (state.selectedIdx != null) {
        state.selectedIdx = null;
        map.redraw();
        renderPanel();
      }
    }
  });

  window.addEventListener('keyup', e => {
    if (!state.active) return;
    if (e.key === 'Alt') {
      state.altBypass = false;
      map.redraw();
    }
  });

  function fitActiveTrack() {
    const pass = activePassObj();
    const slice = pass
      ? state.track.slice(pass.start_idx, pass.end_idx + 1)
      : state.track;
    if (!slice.length || typeof map.fitBBox !== 'function') return;
    let l = Infinity, b = Infinity, r = -Infinity, t = -Infinity;
    for (const pt of slice) {
      l = Math.min(l, pt.xy[0]);
      b = Math.min(b, pt.xy[1]);
      r = Math.max(r, pt.xy[0]);
      t = Math.max(t, pt.xy[1]);
    }
    const padX = Math.max(35, (r - l) * 0.16);
    const padY = Math.max(35, (t - b) * 0.16);
    map.fitBBox([l - padX, b - padY, r + padX, t + padY], true);
  }

  function loadRouteForEdit(videoId, { fitView = true } = {}) {
    const route = findRoute(videoId);
    if (!route) return false;

    const alreadySelected = host?.getSelectedVideoId?.() === videoId;
    const currentPlaybackTime = alreadySelected ? Number(host?.getCurrentTime?.() || 0) : 0;
    if (!alreadySelected) {
      host?.selectVideo?.(videoId, currentPlaybackTime);
    }

    // If Streetview is in fullscreen mode covering the map canvas, restore split view
    const svFull = document.getElementById('sv-fullscreen');
    if (svFull?.getAttribute('aria-pressed') === 'true') svFull.click();

    const rawTrack = extractRawTrack(route);
    const initialAnomalies = analyzeTrackPhysics(route, getCampusData()?.meta || null);
    state.videoId = route.video_id;
    state.routeMeta = route;
    state.track = normalizeEditorTrack(rawTrack, initialAnomalies);
    state.baselineTrack = cloneTrack(state.track);
    state.undoStack = [];
    state.redoStack = [];
    state.dirty = false;
    state.saving = false;
    state.confirmingVerify = false;
    state.confirmingClose = false;
    state.conflictVersion = null;
    state.anomalyCursor = -1;
    state.editVersion = getExpectedVersion(route.video_id, route);
    state.reviewStatus = route.review_status || 'unverified';
    state.hoverNodeIdx = null;
    state.hoverEdge = null;
    state.hoverSnap = null;

    recomputeDerived();
    state.activePass = selectPassForTime(state.passes, currentPlaybackTime);

    const activeP = activePassObj();
    if (activeP) {
      // Pick the node in the active pass closest to current playback time
      let bestIdx = activeP.start_idx;
      let bestDiff = Infinity;
      for (let i = activeP.start_idx; i <= activeP.end_idx; i++) {
        const diff = Math.abs(state.track[i].t_sec - currentPlaybackTime);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestIdx = i;
        }
      }
      state.selectedIdx = bestIdx;
      state.banner = {
        tone: 'info',
        title: `已按当前时间 ${formatClock(currentPlaybackTime)} 自动聚焦「第 ${activeP.pass_idx + 1} 趟」，防止重叠路线误拖。`,
      };
    } else {
      state.selectedIdx = state.track.length ? 0 : null;
      state.banner = null;
    }

    map.setVideoCursor?.(route.video_id, currentPlaybackTime);
    if (fitView) fitActiveTrack();
    map.redraw();
    renderPanel();
    return true;
  }

  function open(videoOrId) {
    const resolvedId = (typeof videoOrId === 'string' ? videoOrId : videoOrId?.video_id) ||
      host?.getSelectedVideoId?.() ||
      getRoutes()[0]?.video_id ||
      null;

    if (!resolvedId) return false;
    const switchingRoute = resolvedId !== state.videoId || !state.track.length;

    state.active = true;
    panel.hidden = false;
    toolbarButton?.setAttribute('aria-pressed', 'true');
    map.setInteractionLocked?.(true);
    map.setEditOverlay?.(overlayController);

    if (switchingRoute) {
      loadRouteForEdit(resolvedId, { fitView: true });
    } else {
      // Re-sync active pass with current playback time on re-open
      const tNow = Number(host?.getCurrentTime?.() || 0);
      state.activePass = selectPassForTime(state.passes, tNow);
      map.redraw();
      renderPanel();
    }
    return true;
  }

  function editRoute(videoOrId) {
    return open(videoOrId);
  }

  function close() {
    if (!state.active) return;
    state.active = false;
    state.drag = null;
    state.hoverNodeIdx = null;
    state.hoverEdge = null;
    state.hoverSnap = null;
    state.confirmingVerify = false;
    state.confirmingClose = false;
    panel.hidden = true;
    toolbarButton?.setAttribute('aria-pressed', 'false');
    if (map.overlayCanvas) map.overlayCanvas.style.cursor = '';
    map.setEditOverlay?.(null);
    map.setInteractionLocked?.(false);
    map.redraw();
  }

  return {
    editRoute,
    open,
    close,
    isOpen: () => state.active,
  };
}

export default mountEditor;
