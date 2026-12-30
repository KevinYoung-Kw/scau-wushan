/* SPDX-License-Identifier: MIT */
// All paths stay in campus metres. Only the view transform flips north to screen up.

export const RATING_ORDER = ['excellent', 'good', 'fair', 'poor', 'uncovered'];
export const RATING_RANK = { excellent: 0, good: 1, fair: 2, poor: 3, uncovered: 4 };
export const DIRECTION_LABEL = { forward: '顺向', reverse: '逆向', stationary: '原地环拍' };
export const MAX_LANES = 4;
export const RATING_LABEL = {
  excellent: '很好',
  good: '好',
  fair: '中',
  poor: '差',
  uncovered: '未拍',
};
export const RATING_DESC = {
  excellent: '可直接建模',
  good: '结构清可主参考',
  fair: '细部待补',
  poor: '糊/暗/遮挡须重拍',
  uncovered: '尚未覆盖',
};
export const RATING_COLORS = {
  day: {
    excellent: '#057a55',
    good: '#22a56a',
    fair: '#d98a16',
    poor: '#d6453a',
    uncovered: '#b4c1c0',
  },
  night: {
    excellent: '#10e898',
    good: '#4ade80',
    fair: '#f6bd41',
    poor: '#f87171',
    uncovered: '#3b4b61',
  },
};

export const ROAD_TIER_LABEL = {
  primary: '主要道路',
  secondary: '次要通道',
  foot: '步行小径',
};
export function corridorKindText(corridor) {
  return corridor?.kind === 'main' ? '主干' : '支路';
}
export function formatCorridorLen(meters) {
  const m = Number(meters);
  if (!Number.isFinite(m) || m <= 0) return '0 m';
  return m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`;
}
const ROAD_TIER_RANK = { foot: 0, secondary: 1, primary: 2 };
const PRIMARY_HW = new Set([
  'motorway', 'motorway_link', 'secondary', 'tertiary',
  'tertiary_link', 'unclassified', 'residential',
]);
const SECONDARY_HW = new Set(['living_street', 'service']);
const FOOT_HW = new Set(['footway', 'path', 'steps', 'cycleway']);

export function inferRoadTier(road) {
  if (road?.road_tier && ROAD_TIER_LABEL[road.road_tier]) return road.road_tier;
  const width = Number(road?.width_m) || 0;
  const named = Boolean(road?.name) && road.name !== '未命名';
  if (PRIMARY_HW.has(road?.highway) || (named && !FOOT_HW.has(road?.highway)) || width >= 6.0) {
    return 'primary';
  }
  return SECONDARY_HW.has(road?.highway) ? 'secondary' : 'foot';
}

export function segTimeOfDay(seg) {
  if (seg?.time_of_day === 'day' || seg?.time_of_day === 'night') return seg.time_of_day;
  return seg?.quality === 'night' ? 'night' : 'day';
}

export function segRating(seg) {
  if (seg?.rating && RATING_RANK[seg.rating] < 4) return seg.rating;
  return seg?.quality === 'day_clear' ? 'good' : 'fair';
}

export function anchorRating(anchor, seg) {
  if (anchor?.rating && RATING_RANK[anchor.rating] < 4) return anchor.rating;
  return segRating(seg);
}

export function routeTimeOfDay(route) {
  if (['day', 'night', 'mixed'].includes(route?.time_of_day)) return route.time_of_day;
  const segs = route?.segments || [];
  if (!segs.length) return route?.overall_quality === 'night' ? 'night' : 'day';
  let hasDay = false, hasNight = false;
  for (const s of segs) {
    const tod = segTimeOfDay(s);
    if (tod === 'night') hasNight = true;
    else hasDay = true;
  }
  if (hasDay && hasNight) return 'mixed';
  return hasNight ? 'night' : 'day';
}

export function routeMatchesTime(route, timeMode) {
  if (timeMode === 'all') return true;
  const segs = route?.segments || [];
  if (segs.length) return segs.some(s => segTimeOfDay(s) === timeMode);
  const tod = routeTimeOfDay(route);
  return tod === timeMode || tod === 'mixed';
}

export function clock(seconds, exact = false) {
  const ms = Math.round(Math.max(0, Number(seconds) || 0) * 1000);
  const pad = x => String(x).padStart(2, '0');
  const suffix = exact && ms % 1000 ? String((ms % 1000) / 1000).slice(1) : '';
  return `${pad(Math.floor(ms / 60000))}:${pad(Math.floor(ms / 1000) % 60)}${suffix}`;
}

export function passesForTime(entry, mode) {
  if (!entry) return [];
  if (mode !== 'all') return entry[mode] || [];
  // Match the compiler's ASCII video_id order, independent of browser locale.
  return [...(entry.day || []), ...(entry.night || [])].sort((a, b) =>
    RATING_RANK[a.rating] - RATING_RANK[b.rating] ||
    (a.video_id < b.video_id ? -1 : a.video_id > b.video_id ? 1 : a.seg_idx - b.seg_idx)
  );
}

function normalizeRef(ref) {
  const tod = ref.time_of_day === 'day' || ref.time_of_day === 'night'
    ? ref.time_of_day
    : (ref.quality === 'night' ? 'night' : 'day');
  const rating = ref.rating && RATING_RANK[ref.rating] < 4
    ? ref.rating
    : (ref.quality === 'day_clear' ? 'good' : 'fair');
  return { ...ref, time_of_day: tod, rating };
}

export function getCoverageForTime(cov, timeMode) {
  if (!cov) return { best_rating: 'uncovered', route_refs: [] };
  if (timeMode === 'day' || timeMode === 'night') {
    const bucket = cov.by_time?.[timeMode];
    if (bucket) {
      return {
        best_rating: RATING_RANK[bucket.best_rating] != null ? bucket.best_rating : 'uncovered',
        route_refs: (bucket.route_refs || []).map(normalizeRef),
      };
    }
    const refs = (cov.route_refs || []).map(normalizeRef).filter(r => r.time_of_day === timeMode);
    refs.sort((a, b) => RATING_RANK[a.rating] - RATING_RANK[b.rating]);
    return { best_rating: refs[0]?.rating || 'uncovered', route_refs: refs };
  }
  const refs = (cov.route_refs || []).map(normalizeRef);
  refs.sort((a, b) => RATING_RANK[a.rating] - RATING_RANK[b.rating]);
  const best = cov.best_rating && RATING_RANK[cov.best_rating] != null
    ? cov.best_rating
    : (refs[0]?.rating || 'uncovered');
  return { best_rating: best, route_refs: refs };
}

export function mergeSpans(daySpans = [], nightSpans = []) {
  const tagged = [
    ...daySpans.map(s => ({ ...s, time_of_day: s.time_of_day || 'day' })),
    ...nightSpans.map(s => ({ ...s, time_of_day: s.time_of_day || 'night' })),
  ];
  if (!tagged.length) return [];
  const points = [...new Set(tagged.flatMap(s => [s.u0, s.u1]))].sort((a, b) => a - b);
  const merged = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1];
    if (b - a < 1e-4) continue;
    const mid = 0.5 * (a + b);
    const covering = tagged.filter(s => s.u0 - 1e-7 <= mid && mid <= s.u1 + 1e-7);
    if (!covering.length) continue;
    covering.sort((x, y) =>
      (RATING_RANK[x.rating] - RATING_RANK[y.rating]) ||
      ((x.time_of_day === 'night') - (y.time_of_day === 'night')) ||
      String(x.video_id).localeCompare(String(y.video_id)) ||
      (x.seg_idx - y.seg_idx)
    );
    const best = covering[0];
    const prev = merged.at(-1);
    if (prev && Math.abs(a - prev.u1) < 1e-4 &&
        prev.rating === best.rating &&
        prev.video_id === best.video_id &&
        prev.seg_idx === best.seg_idx &&
        prev.time_of_day === best.time_of_day) {
      prev.u1 = Math.round(b * 10000) / 10000;
    } else {
      merged.push({
        ...best,
        u0: Math.round(a * 10000) / 10000,
        u1: Math.round(b * 10000) / 10000,
      });
    }
  }
  return merged;
}

const THEMES = {
  day: {
    canvasBg: '#edf1eb',
    casing: '#ffffff',
    priorityVeil: 'rgba(37, 59, 64, 0.20)',
    backdrop: {
      extension: ['#e6eee5', '#c1d3c5'],
      boundary: ['#f5f7ec', '#a3bfa9'],
      water: ['#b8deed', '#87c4d5'],
      sport: ['#d5e9c9', '#abc7a3'],
      plazas: ['#ece6db', '#d7cebd'],
    },
    buildings: {
      '独立外模': ['#5eaea9', '#217871'],
      '通用楼体': ['#f2dfb6', '#be9b60'],
      '待对号': ['#fff0c9', '#bf7608'],
      '未匹配': ['#ffe3df', '#ca746a'],
    },
    unregistered: ['#dee3df', '#c6d1ce'],
    contextRoad: '#c5cfcc',
    labelHalo: 'rgba(255, 255, 255, 0.92)',
    labelDistrict: '#335952',
    labelRoad: '#4f6268',
    labelBuilding: '#354442',
    labelWater: '#24768b',
    selectHalo: '#ffffff',
    selectStroke: '#284fc4',
  },
  night: {
    canvasBg: '#08101d',
    casing: '#070e19',
    priorityVeil: 'rgba(4, 10, 20, 0.42)',
    backdrop: {
      extension: ['#0c1625', '#182940'],
      boundary: ['#101c2e', '#243e5c'],
      water: ['#0a2339', '#184b70'],
      sport: ['#102625', '#1d4640'],
      plazas: ['#162133', '#273850'],
    },
    buildings: {
      '独立外模': ['#174852', '#2f8e9a'],
      '通用楼体': ['#292924', '#6d5c3c'],
      '待对号': ['#362b19', '#a6721a'],
      '未匹配': ['#381f25', '#9e4c55'],
    },
    unregistered: ['#152133', '#22334a'],
    contextRoad: '#223146',
    labelHalo: 'rgba(8, 16, 29, 0.94)',
    labelDistrict: '#7dd3fc',
    labelRoad: '#9db4d0',
    labelBuilding: '#cfdced',
    labelWater: '#56b6e6',
    selectHalo: '#08101d',
    selectStroke: '#60a5fa',
  },
};

const clamp = (x, min, max) => Math.max(min, Math.min(x, max));
const mix = (a, b, f) => a + (b - a) * f;
const midpoint = ([l, b, r, t]) => [(l + r) / 2, (b + t) / 2];
const inside = ([x, y], [l, b, r, t], pad = 0) => x >= l - pad && x <= r + pad && y >= b - pad && y <= t + pad;

function bounds(points) {
  let l = Infinity, b = Infinity, r = -Infinity, t = -Infinity;
  for (const [x, y] of points) {
    l = Math.min(l, x); b = Math.min(b, y);
    r = Math.max(r, x); t = Math.max(t, y);
  }
  return [l, b, r, t];
}

function pathOf({ xy, holes = [] }, closed = true) {
  const path = new Path2D();
  for (const ring of [xy, ...holes]) {
    if (!ring.length) continue;
    path.moveTo(...ring[0]);
    for (let i = 1; i < ring.length; i++) path.lineTo(...ring[i]);
    if (closed) path.closePath();
  }
  return path;
}

export function polylineArcs(xy) {
  const cum = [0];
  for (let i = 1; i < xy.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]));
  }
  return { cum, totalLen: cum[cum.length - 1] || 0 };
}

function locate(xy, cum, s) {
  let lo = 0, hi = cum.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cum[mid] <= s) lo = mid;
    else hi = mid - 1;
  }
  const segLen = cum[lo + 1] - cum[lo];
  const t = segLen > 1e-9 ? clamp((s - cum[lo]) / segLen, 0, 1) : 0;
  return {
    idx: lo,
    fraction: t,
    pt: [mix(xy[lo][0], xy[lo + 1][0], t), mix(xy[lo][1], xy[lo + 1][1], t)],
  };
}

// Sample the unshifted road, even when the click was on an offset lane.
export function samplePolyline(xy, u, { cum, totalLen } = polylineArcs(xy)) {
  if (xy.length < 2 || totalLen <= 1e-9) return null;
  const { pt: [x, y], idx, fraction } = locate(xy, cum, clamp(u, 0, 1) * totalLen);
  // A repeated last vertex has no tangent. Use the last non-empty edge.
  let i = idx;
  while (i > 0 && cum[i + 1] === cum[i]) i--;
  const len = cum[i + 1] - cum[i];
  return { x, y, tx: (xy[i + 1][0] - xy[i][0]) / len, ty: (xy[i + 1][1] - xy[i][1]) / len, idx, fraction };
}

export function slicePolyline(xy, u0, u1, cumArg, totalArg) {
  if (!xy || xy.length < 2) return [];
  const { cum, totalLen } = cumArg ? { cum: cumArg, totalLen: totalArg } : polylineArcs(xy);
  const a = clamp(u0, 0, 1), b = clamp(u1, 0, 1);
  if (b <= a || totalLen <= 1e-9) return [];
  if (a <= 1e-5 && b >= 1 - 1e-5) return xy;

  const s0 = a * totalLen, s1 = b * totalLen;
  const start = locate(xy, cum, s0), end = locate(xy, cum, s1);
  const pts = [start.pt];
  for (let k = start.idx + 1; k <= end.idx; k++) {
    if (cum[k] > s0 + 1e-7 && cum[k] < s1 - 1e-7) pts.push(xy[k]);
  }
  const last = pts[pts.length - 1];
  if (pts.length === 1 || Math.hypot(end.pt[0] - last[0], end.pt[1] - last[1]) > 1e-7) {
    pts.push(end.pt);
  }
  return pts;
}

export function projectToPolyline([px, py], xy, cumArg, totalArg) {
  if (!xy || xy.length < 2) return 0;
  const { cum, totalLen } = cumArg ? { cum: cumArg, totalLen: totalArg } : polylineArcs(xy);
  if (totalLen <= 1e-9) return 0;
  let bestDistSq = Infinity, bestArc = 0;
  for (let i = 0; i < xy.length - 1; i++) {
    const [ax, ay] = xy[i], [bx, by] = xy[i + 1];
    const dx = bx - ax, dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 1e-18 ? clamp(((px - ax) * dx + (py - ay) * dy) / lenSq, 0, 1) : 0;
    const qx = ax + t * dx, qy = ay + t * dy;
    const distSq = (px - qx) ** 2 + (py - qy) ** 2;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestArc = cum[i] + t * (cum[i + 1] - cum[i]);
    }
  }
  return clamp(bestArc / totalLen, 0, 1);
}

function distance([x, y], line) {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = line[i - 1], dx = line[i][0] - a, dy = line[i][1] - b;
    const f = clamp(((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    best = Math.min(best, Math.hypot(x - a - f * dx, y - b - f * dy));
  }
  return best;
}

function extractTrackLabel(route, segment) {
  const title = String(route?.title || '');
  const summary = String(segment?.permanent_summary || '');
  const firstAnchor = String(segment?.anchors?.[0]?.label || '');
  const roadMatch = `${title} ${summary} ${firstAnchor}`.match(/([^\s·—\-（()），,。：:]+路)/);
  if (roadMatch) {
    const name = roadMatch[1].replace(/^(?:经|沿|从|至|向|往|过|入|转|到)+/, '');
    if (name.length >= 2 && name.length <= 8) return name;
  }
  const parts = title.split('·').map(s => s.trim()).filter(Boolean);
  if (parts.length >= 2) return parts.slice(1).join(' · ').slice(0, 14);
  return title.slice(0, 14) || '实拍轨迹';
}

function buildOffroadTracks(bundle) {
  const tracks = [];
  for (const route of bundle?.routes || []) {
    const segs = route.segments || [];
    for (let i = 0; i < segs.length; i++) {
      const segment = segs[i];
      if (segment.road != null) continue;
      const anchors = (segment.anchors || []).filter(a => Array.isArray(a.xy) && a.xy.length === 2);
      if (anchors.length < 2) continue;
      const rawPts = anchors.map(a => a.xy);
      const rawLength = polylineArcs(rawPts).totalLen;
      if (rawLength < 15) continue;

      const pts = [...rawPts];
      const times = anchors.map(a => a.t_sec);
      const prevEnd = segs[i - 1]?.anchors?.at(-1)?.xy;
      if (Array.isArray(prevEnd) && prevEnd.length === 2) {
        const dPrev = Math.hypot(pts[0][0] - prevEnd[0], pts[0][1] - prevEnd[1]);
        if (dPrev > 0.5 && dPrev < 35) {
          pts.unshift(prevEnd);
          times.unshift(segment.t_start);
        }
      }
      const nextStart = segs[i + 1]?.anchors?.[0]?.xy;
      if (Array.isArray(nextStart) && nextStart.length === 2) {
        const last = pts[pts.length - 1];
        const dNext = Math.hypot(last[0] - nextStart[0], last[1] - nextStart[1]);
        if (dNext > 0.5 && dNext < 35) {
          pts.push(nextStart);
          times.push(segment.t_end);
        }
      }

      const { cum, totalLen } = polylineArcs(pts);
      tracks.push({
        kind: 'route_track',
        route,
        segment,
        times,
        points: pts,
        cum,
        totalLen,
        rawLength,
        path: pathOf({ xy: pts }, false),
        box: bounds(pts),
        time_of_day: segTimeOfDay(segment),
        rating: segRating(segment),
        districts: route.districts || [],
        shortLabel: extractTrackLabel(route, segment),
      });
    }
  }
  return tracks;
}

// A single anchor is a fixed position. Never interpolate through an unrecorded gap.
export function positionAt(segment, t) {
  const anchors = segment?.anchors;
  if (!anchors?.length) return null;
  const i = anchors.findIndex(a => a.t_sec >= t);
  if (i < 1) return anchors.at(i).xy;
  const a = anchors[i - 1], b = anchors[i];
  const f = (t - a.t_sec) / (b.t_sec - a.t_sec);
  return a.xy.map((x, j) => mix(x, b.xy[j], f));
}

// Carry the remaining arrow spacing around corners, including very short edges.
function arrowPath(points, z, width = 6) {
  const path = new Path2D();
  const lengthPx = polylineArcs(points).totalLen * z;
  if (lengthPx < 8) return path;
  const size = clamp(width / 6, 0.45, 1) / z;
  let next = Math.min(14, lengthPx * 0.65) / z;
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1], dx = points[i][0] - x, dy = points[i][1] - y;
    const length = Math.hypot(dx, dy);
    if (!length) continue;
    const u = dx / length, v = dy / length;
    for (; next < length; next += 50 / z) {
      const a = x + next * u, b = y + next * v;
      path.moveTo(a - (4 * u + 3 * v) * size, b + (3 * u - 4 * v) * size);
      path.lineTo(a, b);
      path.lineTo(a - (4 * u - 3 * v) * size, b - (3 * u + 4 * v) * size);
    }
    next -= length;
  }
  return path;
}

function drawArrows(ctx, path, z, width) {
  if (!path) return;
  const line = clamp(width * 0.32, 1, 1.8);
  ctx.strokeStyle = 'rgba(11, 30, 40, .62)';
  ctx.lineWidth = (line + 1.2) / z;
  ctx.stroke(path);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = line / z;
  ctx.stroke(path);
}

function trackArrows(track, zoom, width) {
  if (track.arrowZoom !== zoom) {
    track.arrowZoom = zoom;
    track.arrows = arrowPath(track.points, zoom, width);
  }
  return track.arrows;
}

// Unit offset in campus metres. The right normal is (ty, -tx) before the Y flip.
function rightMiters(xy) {
  const result = [];
  let incoming;
  for (let i = 0; i < xy.length; i++) {
    const [x, y] = xy[i];
    let j = i + 1;
    while (j < xy.length && xy[j][0] === x && xy[j][1] === y) j++;
    const dx = j < xy.length ? xy[j][0] - x : 0;
    const dy = j < xy.length ? xy[j][1] - y : 0;
    const len = Math.hypot(dx, dy);
    const outgoing = len ? [dy / len, -dx / len] : incoming || [0, 0];
    incoming ||= outgoing;
    const nx = incoming[0] + outgoing[0], ny = incoming[1] + outgoing[1];
    const norm = Math.hypot(nx, ny);
    const scale = norm > 1e-6 ? Math.min(2.2, 2 / norm) / norm : 0;
    const miter = scale ? [nx * scale, ny * scale] : outgoing;
    // Keep the original vertex indices, even where quantisation repeats a point.
    while (result.length < j) result.push(miter);
    incoming = outgoing;
    i = j - 1;
  }
  return result;
}

function laneGeometry(road, meta, record, z) {
  // One bucket per road and time filter. Panning only changes the canvas transform.
  if (record.geometry?.z === z) return record.geometry;
  const { cum, totalLen } = meta;
  const { passes } = record;
  const lanes = [], badges = [];
  const gap = clamp(1.1 + 5 * z, 1.8, 7.5);
  const width = Math.max(1.4, gap * 0.7);
  const first = passes.some(p => p.direction === 'stationary') ? 1 : 0.63;
  meta.miters ||= rightMiters(road.xy);
  for (const [direction, sign] of [['forward', 1], ['reverse', -1], ['stationary', 0]]) {
    const side = passes.filter(p => p.direction === direction);
    for (const [index, pass] of side.slice(0, MAX_LANES).entries()) {
      const offset = sign * (index + first) * gap / z;
      const axis = offset ? road.xy.map(([x, y], i) =>
        [x + meta.miters[i][0] * offset, y + meta.miters[i][1] * offset]
      ) : road.xy;
      // Slice the shifted vertices using the original road's arc coordinates.
      const slice = s => slicePolyline(axis, s.u0, s.u1, cum, totalLen);
      const points = slice(pass);
      if (points.length < 2) continue;
      const parts = pass.spans.map(span => {
        const xy = slice(span);
        return { span, xy, path: pathOf({ xy }, false) };
      }).sort((a, b) => RATING_RANK[b.span.rating] - RATING_RANK[a.span.rating]);
      const moving = sign < 0 ? [...points].reverse() : points;
      lanes.push({
        road, pass, axis, parts, width, box: bounds(points), path: pathOf({ xy: points }, false),
        arrows: sign ? arrowPath(moving, z, width) : null,
      });
      if (index === MAX_LANES - 1 && side.length > MAX_LANES) {
        const arc = (pass.u0 + pass.u1) * 0.5 * totalLen;
        const [x, y] = locate(axis, cum, arc).pt;
        const [cx, cy] = locate(road.xy, cum, arc).pt;
        const d = Math.hypot(x - cx, y - cy);
        const nx = d ? (x - cx) / d : 0, ny = d ? (y - cy) / d : 1;
        badges.push({
          road, direction, count: side.length - MAX_LANES,
          point: [x + nx * 16 / z, y + ny * 16 / z],
        });
      }
    }
  }
  record.geometry = { z, lanes, badges };
  return record.geometry;
}

function drawLane(ctx, lane, z, theme, colors) {
  if (!lane.arrows) ctx.setLineDash([5 / z, (lane.width + 3) / z]);
  ctx.strokeStyle = theme.casing;
  ctx.lineWidth = (lane.width + 1.2) / z;
  ctx.stroke(lane.path);
  ctx.lineWidth = lane.width / z;
  for (const part of lane.parts) {
    ctx.strokeStyle = colors[part.span.rating];
    ctx.stroke(part.path);
  }
  if (!lane.arrows) ctx.setLineDash([]);
  drawArrows(ctx, lane.arrows, z, lane.width);
}

const VIDEO_MAX_LANES = 5;
const VIDEO_GRID_M = 14;
const VIDEO_SAMPLE_STEP_M = 7;

function pointDepartTime(point) {
  if (!point) return 0;
  return typeof point.t_end_sec === 'number' && Number.isFinite(point.t_end_sec)
    ? point.t_end_sec
    : Number(point.t_sec) || 0;
}

function anomalySeverity(item) {
  if (item?.severity === 'hard_break' || item?.severity === 'soft_warn') return item.severity;
  if (item?.kind === 'OUT_OF_BOUNDS') return 'hard_break';
  if (item?.kind === 'EXPLICIT_BREAK') {
    const dt = Number(item.dt_sec);
    return (!Number.isFinite(dt) || dt > 1e-9) ? 'hard_break' : 'soft_warn';
  }
  return 'soft_warn';
}

function softWarnLabel(kind) {
  switch (kind) {
    case 'SPARSE_GAP': return '稀疏采样提醒';
    case 'OVERSPEED': return '超速提醒';
    case 'TELEPORT_JUMP': return '大跨度速度提醒';
    case 'SAME_TIME_JUMP': return '同秒异位提醒';
    case 'FALSE_EXPLICIT_BREAK': return '同秒误标断轨提醒';
    default: return '速度/稀疏提醒';
  }
}

function isValidXy(xy) {
  return Array.isArray(xy) && xy.length === 2 && Number.isFinite(xy[0]) && Number.isFinite(xy[1]);
}

function closestEdge([x, y], line) {
  let best = Infinity, edgeIdx = 0;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = line[i - 1], dx = line[i][0] - a, dy = line[i][1] - b;
    const f = clamp(((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    const d = Math.hypot(x - a - f * dx, y - b - f * dy);
    if (d < best) { best = d; edgeIdx = i - 1; }
  }
  return { distance: best, edgeIdx };
}

function segmentAt(route, tSec) {
  const segs = route?.segments;
  if (!segs?.length) return null;
  for (let i = segs.length - 1; i >= 0; i--) {
    const s = segs[i];
    if (tSec >= s.t_start - 1e-6 && tSec <= s.t_end + 1e-6) return s;
  }
  let nearest = segs[0], best = Infinity;
  for (const s of segs) {
    const d = tSec < s.t_start ? s.t_start - tSec : Math.max(0, tSec - s.t_end);
    if (d < best) { best = d; nearest = s; }
  }
  return nearest;
}

function edgeMetaAt(route, a, b) {
  const tA = Number(a?.t_sec) || 0;
  const tB = Number(b?.t_sec);
  const midT = Number.isFinite(tB) ? 0.5 * (tA + tB) : tA;
  const seg = segmentAt(route, midT);
  const tod = seg ? segTimeOfDay(seg) : (routeTimeOfDay(route) === 'night' ? 'night' : 'day');
  const rating = anchorRating(a, seg || { quality: route?.overall_quality });
  return { tod, rating };
}

function dominantRating(edgeRatings, rawXy) {
  const weights = new Map();
  for (let i = 0; i < edgeRatings.length; i++) {
    const r = edgeRatings[i];
    const len = Math.hypot(rawXy[i + 1][0] - rawXy[i][0], rawXy[i + 1][1] - rawXy[i][1]);
    weights.set(r, (weights.get(r) || 0) + Math.max(len, 0.1));
  }
  let best = edgeRatings[0] || 'fair', bestWeight = -1;
  for (const [rating, weight] of weights) {
    if (weight > bestWeight || (weight === bestWeight && RATING_RANK[rating] < RATING_RANK[best])) {
      best = rating;
      bestWeight = weight;
    }
  }
  return best;
}

function buildVideoLayout(videoRecords, timeMode) {
  const trips = [];
  const breaks = [];
  const records = [...videoRecords.values()].sort((a, b) =>
    a.route.video_id < b.route.video_id ? -1 : a.route.video_id > b.route.video_id ? 1 : 0
  );

  for (const record of records) {
    const { route, points, broken, warnings, runs } = record;
    if (!routeMatchesTime(route, timeMode)) continue;
    if (!points.length) continue;

    let rawRanges = route.passes?.length
      ? route.passes.map(p => ({
          passIdx: p.pass_idx ?? 0,
          startIdx: clamp(p.start_idx ?? 0, 0, points.length - 1),
          endIdx: clamp(p.end_idx ?? (points.length - 1), 0, points.length - 1),
        }))
      : runs
          .filter(run => run.length >= 2)
          .map((run, idx) => ({
            passIdx: idx,
            startIdx: run[0].index,
            endIdx: run[run.length - 1].index,
          }));

    // Backwards compatibility with legacy bundles whose passes were split on soft_warn edges:
    // stitch adjacent ranges separated only by non-hard-break indices while preserving U-turns.
    if (route.passes?.length && rawRanges.length) {
      const hasHardBreakBetween = (fromIdx, toIdx) => {
        for (let k = fromIdx + 1; k <= toIdx; k++) {
          if (broken.has(k)) return true;
        }
        return false;
      };
      const mergedRanges = [];
      for (const range of rawRanges) {
        const prev = mergedRanges.at(-1);
        if (prev && range.startIdx > prev.endIdx && !hasHardBreakBetween(prev.endIdx, range.startIdx)) {
          prev.endIdx = Math.max(prev.endIdx, range.endIdx);
        } else {
          mergedRanges.push({ ...range });
        }
      }
      if (mergedRanges[0].startIdx > 0 && !hasHardBreakBetween(0, mergedRanges[0].startIdx)) {
        mergedRanges[0].startIdx = 0;
      }
      const lastRange = mergedRanges.at(-1);
      if (lastRange.endIdx < points.length - 1 && !hasHardBreakBetween(lastRange.endIdx, points.length - 1)) {
        lastRange.endIdx = points.length - 1;
      }
      rawRanges = mergedRanges.map((r, idx) => ({ ...r, passIdx: idx }));
    }

    const passCount = Math.max(1, rawRanges.length);
    const hardBreakCount = record.breaks.length;
    const softWarnCount = warnings.size;
    const anomalyCount = hardBreakCount + softWarnCount;
    const routeTrips = [];

    for (const range of rawRanges) {
      let curPts = [];
      let curPointIndices = [];
      let curRatings = [];
      let curTods = [];
      let curWarningEdges = [];
      let curWarningByEdge = new Map();
      let subIdx = 0;

      const flush = () => {
        if (curPts.length >= 2) {
          const rawXy = curPts.map(pt => pt.xy);
          const totalLen = polylineArcs(rawXy).totalLen;
          const moving = route.capture_mode !== 'fixed_pan' && rawXy.length >= 2 && totalLen >= 1.5;
          const hasDay = curTods.includes('day');
          const hasNight = curTods.includes('night');
          const trip = {
            id: `${route.video_id}#${range.passIdx}:${subIdx++}`,
            record,
            route,
            passIdx: range.passIdx,
            passCount,
            points: curPts,
            pointIndices: curPointIndices,
            startPointIdx: curPointIndices[0],
            endPointIdx: curPointIndices.at(-1),
            rawXy,
            edgeRatings: curRatings,
            edgeTods: curTods,
            warningEdges: curWarningEdges,
            warningByEdge: curWarningByEdge,
            miters: rightMiters(rawXy),
            totalLen,
            moving,
            tStart: Number(curPts[0].t_sec) || 0,
            tEnd: Number(curPts.at(-1).t_end_sec ?? curPts.at(-1).t_sec) || 0,
            rating: dominantRating(curRatings, rawXy),
            timeOfDay: hasDay && hasNight ? 'mixed' : hasNight ? 'night' : 'day',
            hardBreakCount,
            softWarnCount,
            anomalyCount,
            slot: 0,
          };
          trips.push(trip);
          routeTrips.push(trip);
        }
        curPts = [];
        curPointIndices = [];
        curRatings = [];
        curTods = [];
        curWarningEdges = [];
        curWarningByEdge = new Map();
      };

      for (let i = range.startIdx + 1; i <= range.endIdx; i++) {
        const a = points[i - 1], b = points[i];
        if (broken.has(i) || !isValidXy(a?.xy) || !isValidXy(b?.xy)) {
          flush();
          continue;
        }
        const { tod, rating } = edgeMetaAt(route, a, b);
        if (timeMode !== 'all' && tod !== timeMode) {
          flush();
          continue;
        }
        if (!curPts.length) {
          curPts.push(a);
          curPointIndices.push(i - 1);
        }
        const edgeIdx = curRatings.length;
        curPts.push(b);
        curPointIndices.push(i);
        curRatings.push(rating);
        curTods.push(tod);
        const warn = warnings.get(i);
        if (warn) {
          curWarningEdges.push({ edgeIdx, pointIdx: i, anomaly: warn });
          curWarningByEdge.set(edgeIdx, warn);
        }
      }
      flush();
    }

    for (const brk of record.breaks) {
      if (!isValidXy(brk.a?.xy) || !isValidXy(brk.b?.xy)) continue;
      if (timeMode !== 'all') {
        const todA = edgeMetaAt(route, brk.a, brk.a).tod;
        const todB = edgeMetaAt(route, brk.b, brk.b).tod;
        if (todA !== timeMode && todB !== timeMode) continue;
      }
      const fromTrip = routeTrips.find(t => t.endPointIdx === brk.index - 1) || null;
      const toTrip = routeTrips.find(t => t.startPointIdx === brk.index) || null;
      const xy = [brk.a.xy, brk.b.xy];
      breaks.push({
        record,
        route,
        index: brk.index,
        a: brk.a,
        b: brk.b,
        anomaly: brk.anomaly || null,
        fromTrip,
        toTrip,
        box: bounds(xy),
        path: pathOf({ xy }, false),
      });
    }
  }

  trips.sort((a, b) =>
    (a.route.video_id < b.route.video_id ? -1 : a.route.video_id > b.route.video_id ? 1 : 0) ||
    a.passIdx - b.passIdx ||
    a.tStart - b.tStart
  );

  // Deterministic 14 m grid x 8 heading buckets lane assignment so overlapping
  // same-direction video trips stay cleanly parallel up to VIDEO_MAX_LANES.
  const occupied = new Map();
  for (const trip of trips) {
    if (!trip.moving) continue;
    const keys = new Set();
    const xy = trip.rawXy;
    for (let i = 1; i < xy.length; i++) {
      const [x0, y0] = xy[i - 1], [x1, y1] = xy[i];
      const dx = x1 - x0, dy = y1 - y0;
      const dist = Math.hypot(dx, dy);
      if (dist < 1e-6) continue;
      const bucket = ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8;
      const steps = Math.max(1, Math.ceil(dist / VIDEO_SAMPLE_STEP_M));
      for (let s = 0; s <= steps; s++) {
        const f = s / steps;
        const gx = Math.floor((x0 + dx * f) / VIDEO_GRID_M);
        const gy = Math.floor((y0 + dy * f) / VIDEO_GRID_M);
        keys.add(`${gx},${gy},${bucket}`);
      }
    }
    const counts = new Int32Array(VIDEO_MAX_LANES);
    for (const key of keys) {
      const mask = occupied.get(key) || 0;
      if (!mask) continue;
      for (let sl = 0; sl < VIDEO_MAX_LANES; sl++) {
        if (mask & (1 << sl)) counts[sl]++;
      }
    }
    let slot = counts.findIndex(c => c === 0);
    if (slot < 0) {
      slot = 0;
      for (let sl = 1; sl < VIDEO_MAX_LANES; sl++) {
        if (counts[sl] < counts[slot]) slot = sl;
      }
    }
    trip.slot = slot;
    const bit = 1 << slot;
    for (const key of keys) occupied.set(key, (occupied.get(key) || 0) | bit);
  }

  return { timeMode, trips, breaks, geomCache: null };
}

function videoGeometry(layout, zb) {
  if (layout.geomCache?.zb === zb) return layout.geomCache;
  const gap = clamp(1.1 + 5 * zb, 1.8, 7.5);
  const width = Math.max(2.0, gap * 0.72);
  const arrowWidth = Math.max(width, 3.4);
  const geoms = [];
  const geomByTrip = new Map();
  for (const trip of layout.trips) {
    const offset = trip.moving ? (0.65 + trip.slot) * gap / zb : 0;
    const shiftedXy = offset
      ? trip.rawXy.map(([x, y], i) => [x + trip.miters[i][0] * offset, y + trip.miters[i][1] * offset])
      : trip.rawXy;
    const parts = [];
    let curRating = null;
    let curPts = null;
    for (let i = 0; i < trip.edgeRatings.length; i++) {
      const rating = trip.edgeRatings[i];
      if (rating === curRating) {
        curPts.push(shiftedXy[i + 1]);
      } else {
        if (curPts && curPts.length >= 2) {
          parts.push({ rating: curRating, path: pathOf({ xy: curPts }, false) });
        }
        curRating = rating;
        curPts = [shiftedXy[i], shiftedXy[i + 1]];
      }
    }
    if (curPts && curPts.length >= 2) {
      parts.push({ rating: curRating, path: pathOf({ xy: curPts }, false) });
    }
    parts.sort((a, b) => RATING_RANK[b.rating] - RATING_RANK[a.rating]);
    const warningParts = [];
    for (const w of trip.warningEdges || []) {
      const p0 = shiftedXy[w.edgeIdx];
      const p1 = shiftedXy[w.edgeIdx + 1];
      if (!p0 || !p1) continue;
      const xy = [p0, p1];
      warningParts.push({
        edgeIdx: w.edgeIdx,
        pointIdx: w.pointIdx,
        anomaly: w.anomaly,
        xy,
        mid: [(p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5],
        box: bounds(xy),
        path: pathOf({ xy }, false),
      });
    }
    const geom = {
      trip,
      shiftedXy,
      box: bounds(shiftedXy),
      path: pathOf({ xy: shiftedXy }, false),
      parts,
      warningParts,
      arrows: trip.moving ? arrowPath(shiftedXy, zb, arrowWidth) : null,
      width,
      offset,
    };
    geoms.push(geom);
    geomByTrip.set(trip, geom);
  }

  const breakGeoms = [];
  for (const brk of layout.breaks) {
    const fromGeom = brk.fromTrip ? geomByTrip.get(brk.fromTrip) : null;
    const toGeom = brk.toTrip ? geomByTrip.get(brk.toTrip) : null;
    const startXy = fromGeom?.shiftedXy?.at(-1) || brk.a.xy;
    const endXy = toGeom?.shiftedXy?.[0] || brk.b.xy;
    const xy = [startXy, endXy];
    breakGeoms.push({
      ...brk,
      startXy,
      endXy,
      xy,
      box: bounds(xy),
      path: pathOf({ xy }, false),
    });
  }

  layout.geomCache = { zb, gap, width, geoms, breakGeoms };
  return layout.geomCache;
}

export class CampusMap {
  constructor(data, bundle, onPick) {
    this.canvas = document.getElementById('map');
    this.base = this.canvas.getContext('2d');
    this.overlayCanvas = document.getElementById('overlay');
    this.overlay = this.overlayCanvas.getContext('2d');
    this.scale = document.getElementById('scale');
    this.tooltip = document.getElementById('tooltip');
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)');
    this.bundle = bundle;
    this.index = data.buildings_index;
    this.timeMode = 'day';
    this.viewMode = 'passes';
    this.mapView = 'video';
    this.activeVideoId = null;
    this.activeVideoTime = 0;
    this.soloActiveVideo = false;
    this.videoCursor = null;
    this.editOverlay = null;
    this.interactionLocked = false;
    this.primaryOnly = false;
    this.district = '';
    this.priority = false;
    this.paths = new Map();
    this.visibleLanes = new Map();
    this.pickNearest = false;
    this.passBadges = [];
    this.videoPaths = new Map();
    this.videoLayouts = new Map();
    this.hoverVideoTrip = null;

    const layerOrder = ['extension', 'boundary', 'water', 'sport', 'plazas'];
    this.layers = layerOrder.map(key => ({
      key,
      shapes: (data.backdrop[key] || []).map(item => ({
        path: pathOf(item),
        name: item.name,
        box: bounds(item.xy),
      })),
    }));
    this.contextRoads = (data.context_roads_nearby || data.backdrop.context_roads || []).map(item => ({
      ...item,
      path: pathOf(item, false),
      box: bounds(item.xy),
    }));
    this.offroadTracks = buildOffroadTracks(bundle);
    this.snapRoads = [...(data.roads || []), ...(data.context_roads_nearby || [])];
    this.videoRecords = this.buildVideoRecords(bundle);

    this.blocks = [...data.buildings_geo].sort((a, b) => Number(a.registered) - Number(b.registered));
    for (const item of this.blocks) {
      this.paths.set(item, { path: pathOf(item), box: bounds(item.xy) });
    }

    this.lines = [...data.roads];
    this.byKey = new Map();
    for (const road of this.lines) {
      this.byKey.set(road.segment_key, road);
      const { cum, totalLen } = polylineArcs(road.xy);
      const tier = inferRoadTier(road);
      this.paths.set(road, {
        path: pathOf(road, false),
        box: bounds(road.xy),
        cum,
        totalLen,
        tier,
        modes: new Map(),
      });
    }

    // Empty compatibility surface for the separately loaded streetview module.
    this.corridors = [];
    this.corridorsById = new Map();
    this.corridorMeta = new Map();
    this.corridorByKey = new Map();

    const [l, b, r, t] = data.meta.bbox;
    this.home = bounds([[l, b], [r, t], ...data.roads.flatMap(road => road.xy)]);
    this.districts = data.districts;
    this.track = [];
    this.cameraPose = null;
    this.spotlightCorridor = null;
    this.spotlightCorridorMeta = null;
    this.spotlightRoad = null;
    this.spotlightMeta = null;
    this.spotlightTrack = null;
    this.highlight = new Path2D();
    this.fit = this.home;
    this.sortRoads();
    this.resize();
    new ResizeObserver(() => this.resize()).observe(this.canvas);
    window.addEventListener('resize', () => this.resize());
    this.bind(onPick);
  }

  corridorForRoad() { return null; }

  isSpotlightRoad(road) {
    if (!road) return false;
    if (this.spotlightCorridorMeta?.memberKeys.has(road.segment_key)) return true;
    return road === this.spotlightRoad;
  }

  projectPointToCorridor(point) {
    return { s_m: 0, p: 0, x: point?.[0] || 0, y: point?.[1] || 0, tx: 1, ty: 0 };
  }

  sampleCorridor() { return null; }

  setMapView(mode) {
    if (!['video', 'coverage'].includes(mode) || mode === this.mapView) return;
    this.mapView = mode;
    this.hoverVideoTrip = null;
    this.invalidate();
  }

  setSoloVideo(enabled) {
    const next = Boolean(enabled);
    if (this.soloActiveVideo === next) return;
    this.soloActiveVideo = next;
    this.hoverVideoTrip = null;
    this.tooltip.hidden = true;
    this.invalidate();
  }

  setInteractionLocked(locked) { this.interactionLocked = Boolean(locked); }
  worldToScreen(xy) { return this.screen(xy); }
  screenToWorld(sx, sy) { return this.world([sx, sy]); }
  getViewState() { return { x: this.x, y: this.y, z: this.z, width: this.w, height: this.h, dpr: this.dpr, mapView: this.mapView, district: this.district }; }
  getSnapRoads() { return this.snapRoads; }
  redraw() { this.invalidate(); }

  setEditOverlay(overlay) {
    this.editOverlay = overlay || null;
    const handles = this.editOverlay && typeof this.editOverlay === 'object' &&
      ['onPointerDown', 'onPointerMove', 'onPointerUp', 'onContextMenu'].some(key => typeof this.editOverlay[key] === 'function');
    this.overlayCanvas.style.pointerEvents = handles ? 'auto' : 'none';
    this.overlayCanvas.style.touchAction = handles ? 'none' : 'auto';
    this.invalidate(false);
  }

  setVideoCursor(videoId, tSec = 0) {
    const record = videoId ? this.videoRecords.get(videoId) : null;
    const prevId = this.activeVideoId;
    const wasSolo = this.soloActiveVideo;
    this.activeVideoId = record?.route.video_id || null;
    if (!this.activeVideoId) this.soloActiveVideo = false;
    this.activeVideoTime = Number.isFinite(tSec) ? tSec : 0;
    this.videoCursor = record ? this.routePosition(record, this.activeVideoTime) : null;
    const baseDirty = (wasSolo !== this.soloActiveVideo) || (this.soloActiveVideo && prevId !== this.activeVideoId);
    this.invalidate(baseDirty);
  }

  buildVideoRecords(bundle) {
    const records = new Map();
    for (const route of bundle.routes || []) {
      const points = route.track || [];
      const broken = new Set();
      const hardByIndex = new Map();
      const warnings = new Map();

      for (const item of route.physics_anomalies || []) {
        const severity = anomalySeverity(item);
        const idx = item.index;
        if (severity === 'hard_break') {
          if (idx > 0) {
            broken.add(idx);
            if (!hardByIndex.has(idx)) hardByIndex.set(idx, { ...item, severity });
          }
          if (item.kind === 'OUT_OF_BOUNDS' && idx + 1 < points.length) {
            broken.add(idx + 1);
            if (!hardByIndex.has(idx + 1)) hardByIndex.set(idx + 1, { ...item, severity });
          }
        } else if (idx > 0) {
          if (!warnings.has(idx)) warnings.set(idx, { ...item, severity });
        }
      }

      for (let i = 1; i < points.length; i++) {
        if (!points[i].break_before) continue;
        const dt = (Number(points[i].t_sec) || 0) - pointDepartTime(points[i - 1]);
        if (dt > 1e-9) {
          broken.add(i);
          if (!hardByIndex.has(i)) {
            hardByIndex.set(i, {
              index: i,
              kind: 'EXPLICIT_BREAK',
              severity: 'hard_break',
              dt_sec: dt,
              message: '显式断轨，禁止插值',
            });
          }
        } else if (!warnings.has(i)) {
          warnings.set(i, {
            index: i,
            kind: 'FALSE_EXPLICIT_BREAK',
            severity: 'soft_warn',
            dt_sec: dt,
            message: '同秒误标断轨，轨迹保持连续',
          });
        }
      }

      // Hard breaks supersede soft warnings on the exact same edge.
      for (const idx of broken) warnings.delete(idx);

      const runs = [];
      const breaks = [];
      let run = [];
      for (let i = 0; i < points.length; i++) {
        if (i > 0 && broken.has(i)) {
          if (run.length) runs.push(run);
          run = [];
          breaks.push({ index: i, a: points[i - 1], b: points[i], anomaly: hardByIndex.get(i) || null });
        }
        run.push({ point: points[i], index: i });
      }
      if (run.length) runs.push(run);
      records.set(route.video_id, { route, points, broken, warnings, runs, breaks });
    }
    return records;
  }

  routePosition(record, tSec) {
    const points = record.points;
    if (!points.length) return null;
    if (tSec <= points[0].t_sec) return points[0].xy;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      const tA = pointDepartTime(a);
      if (tSec <= tA) return a.xy;
      if (tSec > b.t_sec) continue;
      if (record.broken.has(i) || b.t_sec <= tA) return tSec - tA < b.t_sec - tSec ? a.xy : b.xy;
      const f = clamp((tSec - tA) / (b.t_sec - tA), 0, 1);
      return a.xy.map((v, j) => mix(v, b.xy[j], f));
    }
    return points.at(-1).xy;
  }

  videosNear(point, maxDistance = 15) {
    const found = new Map();
    const distanceTo = (p, a, b) => {
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const f = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
      const xy = [a[0] + f * dx, a[1] + f * dy];
      return { distance: Math.hypot(p[0] - xy[0], p[1] - xy[1]), f, xy };
    };
    const soloId = this.soloActiveVideo && this.activeVideoId ? this.activeVideoId : null;
    for (const record of this.videoRecords.values()) {
      const { route, points, broken } = record;
      if (soloId && route.video_id !== soloId) continue;
      for (let i = 1; i < points.length; i++) {
        if (broken.has(i)) continue;
        const a = points[i - 1], b = points[i], hit = distanceTo(point, a.xy, b.xy);
        if (hit.distance > maxDistance) continue;
        const pass = (route.passes || []).find(p => i > p.start_idx && i <= p.end_idx) || route.passes?.[0];
        const passIdx = pass?.pass_idx ?? 0;
        const matched = (route.matched_roads || []).find(item => item.pass_idx === passIdx);
        const seg = (route.segments || []).find(item => item.seg_idx === matched?.seg_idx) || route.segments?.[0];
        const tA = pointDepartTime(a);
        const tB = Number(b.t_sec);
        const tSec = Number.isFinite(tB) ? mix(tA, tB, hit.f) : tA;
        const candidate = { videoId: route.video_id, title: route.title, passIdx, direction: matched?.direction || 'stationary', tSec, distance: hit.distance, worldPoint: hit.xy, rating: matched?.rating || seg?.rating || 'fair', reviewStatus: matched?.review_status || seg?.review_status || route.review_status, route };
        const key = route.video_id + '#' + passIdx;
        if (!found.has(key) || found.get(key).distance > hit.distance) found.set(key, candidate);
      }
    }
    return [...found.values()].sort((a, b) => a.distance - b.distance || a.videoId.localeCompare(b.videoId) || a.passIdx - b.passIdx);
  }

  replaceBundle(bundle) {
    this.bundle = bundle; this.videoPaths.clear(); this.videoLayouts.clear(); this.hoverVideoTrip = null;
    this.videoRecords = this.buildVideoRecords(bundle);
    this.offroadTracks = buildOffroadTracks(bundle);
    this.paths.forEach(meta => meta.modes?.clear()); this.sortRoads();
    this.setVideoCursor(this.activeVideoId, this.activeVideoTime); this.invalidate();
  }

  getVideoLayout(mode = this.timeMode) {
    let layout = this.videoLayouts.get(mode);
    if (!layout) {
      layout = buildVideoLayout(this.videoRecords, mode);
      this.videoLayouts.set(mode, layout);
    }
    return layout;
  }

  getVideoGeometry() {
    const zb = this.zoomBucket || 2 ** (Math.round(Math.log2(Math.max(0.02, this.z || 1)) * 16) / 16);
    return videoGeometry(this.getVideoLayout(this.timeMode), zb);
  }

  getRoadModeData(road, mode = this.timeMode) {
    const meta = this.paths.get(road);
    if (!meta) return { spans: [], drawSpans: [], bestRating: 'uncovered' };
    if (meta.modes.has(mode)) return meta.modes.get(mode);

    const entry = this.bundle.road_spans?.[road.segment_key];
    let spans = [];
    if (mode === 'day') spans = (entry?.day || []).map(s => ({ ...s, time_of_day: 'day' }));
    else if (mode === 'night') spans = (entry?.night || []).map(s => ({ ...s, time_of_day: 'night' }));
    else spans = mergeSpans(entry?.day || [], entry?.night || []);

    if (!spans.length) {
      const cov = getCoverageForTime(this.bundle.road_coverage?.[road.osm_id], mode);
      if (cov.best_rating !== 'uncovered') {
        const hasMatchRef = cov.route_refs.some(ref => ref.segment_key === road.segment_key);
        const legacyFallback = !this.bundle.road_spans &&
          (road.primary_in_csv || !cov.route_refs.some(ref => ref.segment_key));
        const unanchoredMatch = !entry && hasMatchRef;
        if (legacyFallback || unanchoredMatch) {
          const ref0 = cov.route_refs.find(ref => !ref.segment_key || ref.segment_key === road.segment_key) || cov.route_refs[0];
          spans = [{
            u0: 0,
            u1: 1,
            rating: cov.best_rating,
            video_id: ref0?.video_id || '',
            seg_idx: ref0?.seg_idx ?? 0,
            t_start: ref0?.t_start ?? 0,
            t_end: ref0?.t_end ?? 0,
            time_of_day: ref0?.time_of_day || (mode === 'night' ? 'night' : 'day'),
            label: '整段实拍记录',
          }];
        }
      }
    }

    const drawSpans = [];
    let bestRating = 'uncovered';
    for (const span of spans) {
      if (RATING_RANK[span.rating] < RATING_RANK[bestRating]) bestRating = span.rating;
      const pts = slicePolyline(road.xy, span.u0, span.u1, meta.cum, meta.totalLen);
      if (pts.length >= 2) {
        drawSpans.push({ ...span, path: pathOf({ xy: pts }, false) });
      }
    }
    // Worst-to-best stroke order so higher-rated spans cleanly cap shared boundaries.
    drawSpans.sort((a, b) => RATING_RANK[b.rating] - RATING_RANK[a.rating]);

    const passes = passesForTime(this.bundle.road_passes?.[road.segment_key], mode);
    const record = { spans, drawSpans, bestRating, passes };
    meta.modes.set(mode, record);
    return record;
  }

  sortRoads() {
    this.lines.sort((a, b) => {
      const ma = this.paths.get(a), mb = this.paths.get(b);
      const tierDiff = ROAD_TIER_RANK[ma.tier] - ROAD_TIER_RANK[mb.tier];
      if (tierDiff) return tierDiff;
      const ca = this.getRoadModeData(a, this.timeMode).bestRating !== 'uncovered';
      const cb = this.getRoadModeData(b, this.timeMode).bestRating !== 'uncovered';
      return Number(ca) - Number(cb);
    });
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const dpr = window.devicePixelRatio || 1;
    if (!w || !h || (this.w === w && this.h === h && this.dpr === dpr)) return;
    Object.assign(this, { w, h, dpr });
    for (const { canvas } of [this.base, this.overlay]) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    if (this.flight && this.fit) {
      const [l, b, r, t] = this.fit, [x, y] = midpoint(this.fit);
      const z = Math.min(this.w * 0.88 / Math.max(90, r - l), this.h * 0.8 / Math.max(90, t - b), 8);
      this.flight.to = [x, y, z];
      this.invalidate();
    } else if (this.fit) this.fitBBox(this.fit, false);
    else this.invalidate();
  }

  fitBBox(box = this.home, animate = true) {
    const [l, b, r, t] = box, [x, y] = midpoint(box);
    const hasSpot = Boolean(this.spotlightCorridor || this.spotlightRoad || this.spotlightTrack);
    const padX = hasSpot ? 0.84 : 0.9;
    const padY = hasSpot ? 0.74 : 0.86;
    const z = Math.min(this.w * padX / Math.max(70, r - l), this.h * padY / Math.max(70, t - b), 8);
    this.fit = box;
    if (animate && !this.reduced.matches && this.z) {
      this.flight = { from: [this.x, this.y, this.z], to: [x, y, z], start: performance.now() };
    } else {
      Object.assign(this, { x, y, z, flight: null });
    }
    this.invalidate();
  }

  setSpotlightCorridor() {
    this.spotlightCorridor = this.spotlightCorridorMeta = this.spotlightRoad = this.spotlightMeta = this.spotlightTrack = null;
    this.invalidate();
  }

  setSpotlightRoad(road) {
    if (!road) {
      this.setSpotlightCorridor(null);
      return;
    }
    const corridor = this.corridorForRoad(road);
    if (corridor) {
      this.setSpotlightCorridor(corridor, true);
      return;
    }
    const meta = this.paths.get(road);
    if (!meta) return;
    this.spotlightCorridor = null;
    this.spotlightCorridorMeta = null;
    this.spotlightRoad = road;
    this.spotlightMeta = meta;
    this.spotlightTrack = null;
    this.selected = meta;
    const [l, b, r, t] = meta.box;
    const mx = Math.max(18, (r - l) * 0.14);
    const my = Math.max(18, (t - b) * 0.14);
    this.fitBBox([l - mx, b - my, r + mx, t + my], true);
  }

  setSpotlightTrack(track) {
    if (!track?.box) {
      this.setSpotlightCorridor(null);
      return;
    }
    this.spotlightCorridor = null;
    this.spotlightCorridorMeta = null;
    this.spotlightRoad = null;
    this.spotlightMeta = null;
    this.spotlightTrack = track;
    this.selected = null;
    const [l, b, r, t] = track.box;
    const mx = Math.max(18, (r - l) * 0.14);
    const my = Math.max(18, (t - b) * 0.14);
    this.fitBBox([l - mx, b - my, r + mx, t + my], true);
  }

  focusPoint([x, y]) { this.fitBBox([x - 80, y - 80, x + 80, y + 80]); }

  world([px, py]) { return [this.x + (px - this.w / 2) / this.z, this.y - (py - this.h / 2) / this.z]; }
  screen([x, y]) { return [this.w / 2 + this.z * (x - this.x), this.h / 2 - this.z * (y - this.y)]; }

  zoom(factor, at = [this.w / 2, this.h / 2], to = at) {
    this.fit = this.flight = null;
    const [x, y] = this.world(at);
    this.z = clamp(this.z * factor, 0.02, 14);
    this.x = x - (to[0] - this.w / 2) / this.z;
    this.y = y + (to[1] - this.h / 2) / this.z;
    this.invalidate();
  }

  select(item, focus = false, hitPoint = null, hitInfo = null) {
    this.selected = this.paths.get(item);
    this.selectedPass = hitInfo?.pass;
    this.selectedU = hitInfo?.u;
    this.hitMarker = hitPoint;
    if (focus && this.selected) {
      if (item.center) this.focusPoint(item.center);
      else this.fitBBox(this.selected.box);
    }
    this.flash = performance.now() + 1200;
    this.invalidate(false);
  }

  filter(district, priority, gaps, timeMode = this.timeMode, primaryOnly = this.primaryOnly,
         viewMode = this.viewMode) {
    const modeChanged = this.timeMode !== timeMode || this.primaryOnly !== primaryOnly;
    this.district = district;
    this.priority = priority;
    this.timeMode = timeMode;
    this.viewMode = viewMode;
    this.primaryOnly = primaryOnly;
    if (modeChanged) this.sortRoads();

    const blocks = this.blocks.filter(p => p.building_ids.some(id => gaps.has(id)));
    this.highlight = new Path2D();
    if (priority) {
      for (const block of blocks) this.highlight.addPath(this.paths.get(block).path);
      for (const road of this.lines) {
        const meta = this.paths.get(road);
        if (!this.active(road)) continue;
        if (this.primaryOnly && meta.tier !== 'primary') continue;
        const { bestRating, spans } = this.getRoadModeData(road, this.timeMode);
        const hasWeakSpan = spans.some(s => s.rating === 'poor' || s.rating === 'fair');
        if ((bestRating === 'excellent' || bestRating === 'good') && !hasWeakSpan) continue;
        const needsReshoot = bestRating === 'poor' || bestRating === 'fair' || hasWeakSpan;
        if ((this.primaryOnly && meta.tier === 'primary' && needsReshoot) ||
            blocks.some(p => inside(p.center, meta.box, 50) && distance(p.center, road.xy) <= 50)) {
          this.highlight.addPath(meta.path);
        }
      }
    }
    this.invalidate();
  }

  active(item) {
    return !this.district || item.district_id === this.district ||
      item.building_ids?.some(id => this.index[id].district_id === this.district);
  }

  videoPathsFor(videoId) {
    if (this.videoPaths.has(videoId)) return this.videoPaths.get(videoId);
    const record = this.videoRecords.get(videoId);
    const route = record?.route || this.bundle.routes?.find(r => r.video_id === videoId);
    let paths = [];
    if (record?.runs?.length) {
      for (const run of record.runs) {
        const xy = run.map(entry => entry.point?.xy).filter(isValidXy);
        if (xy.length >= 2) paths.push({ path: pathOf({ xy }, false) });
      }
    } else if (Array.isArray(route?.track) && route.track.length) {
      const xy = route.track.map(pt => pt?.xy).filter(isValidXy);
      if (xy.length >= 2) paths.push({ path: pathOf({ xy }, false) });
    }
    if (!paths.length) {
      paths = (route?.segments || []).flatMap(segment => {
        const key = segment.road?.segment_key;
        const road = this.byKey.get(key);
        const pass = this.bundle.road_passes?.[key]?.[segTimeOfDay(segment)]
          ?.find(p => p.video_id === videoId && p.seg_idx === segment.seg_idx);
        if (pass && road) {
          const { cum, totalLen } = this.paths.get(road);
          const xy = slicePolyline(road.xy, pass.u0, pass.u1, cum, totalLen);
          return xy.length >= 2 ? [{ passId: pass.pass_id, path: pathOf({ xy }, false) }] : [];
        }
        const track = this.offroadTracks.find(t => t.segment === segment);
        if (track?.path) return [{ path: track.path }];
        const xy = (segment.anchors || []).map(a => a?.xy).filter(isValidXy);
        return xy.length >= 2 ? [{ path: pathOf({ xy }, false) }] : [];
      });
    }
    this.videoPaths.set(videoId, paths);
    return paths;
  }

  routeBBox(route) {
    if (!route) return null;
    const oob = new Set(
      (route.physics_anomalies || [])
        .filter(a => a?.kind === 'OUT_OF_BOUNDS' && Number.isInteger(a.index))
        .map(a => a.index)
    );
    let pts = (route.track || [])
      .filter((p, idx) => !oob.has(idx) && isValidXy(p?.xy))
      .map(p => p.xy);
    if (!pts.length) {
      pts = (route.track || []).filter(p => isValidXy(p?.xy)).map(p => p.xy);
    }
    if (!pts.length) {
      pts = (route.segments || [])
        .flatMap(s => (s.anchors || []).map(a => a?.xy))
        .filter(isValidXy);
    }
    if (!pts.length) return null;
    const [l, b, r, t] = bounds(pts);
    const mx = Math.max(18, (r - l) * 0.12);
    const my = Math.max(18, (t - b) * 0.12);
    return [l - mx, b - my, r + mx, t + my];
  }

  showRoute(route, { fit = true } = {}) {
    this.track = [];
    this.setVideoCursor(route?.video_id || null, 0);
    if (fit && route) {
      const box = this.routeBBox(route);
      if (box) this.fitBBox(box, true);
    }
  }

  setCursor(xy) {
    this.cursor = xy;
    this.invalidate(false);
  }

  setCameraPose(pose) {
    this.cameraPose = pose && Array.isArray(pose.xy) && pose.xy.length === 2 ? pose : null;
    this.invalidate(false);
  }

  followPoint([x, y]) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    this.fit = this.flight = null;
    this.x = x;
    this.y = y;
    if (!this.spotlightCorridor && !this.spotlightRoad && !this.spotlightTrack && (!this.z || this.z < 1.8)) this.z = 2.4;
    this.invalidate(true);
  }

  invalidate(base = true) {
    if (base) {
      this.dirty = this.tooltip.hidden = true;
      this.hoverPass = null;
      this.hoverVideoTrip = null;
    }
    if (!this.frame) this.frame = requestAnimationFrame(time => this.draw(time));
  }

  draw(time) {
    this.frame = null;
    if (this.flight) {
      const { from, to, start } = this.flight;
      const f = clamp((time - start) / 340, 0, 1);
      [this.x, this.y, this.z] = from.map((v, i) => mix(v, to[i], 1 - (1 - f) ** 3));
      if (f === 1) this.flight = null;
      this.dirty = true;
    }
    if (this.dirty) this.drawBase();
    this.dirty = false;
    this.drawOverlay(this.reduced.matches ? 0 : time);
    if (this.flight || (!this.reduced.matches && (this.priority || this.track.length || this.cameraPose ||
        (this.mapView === 'video' && this.videoRecords.size) || time < this.flash))) {
      this.invalidate(false);
    }
  }

  prepare(ctx) {
    ctx.resetTransform();
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.scale(this.dpr, this.dpr);
    ctx.translate(...this.screen([0, 0]));
    ctx.scale(this.z, -this.z);
    ctx.lineCap = ctx.lineJoin = 'round';
  }

  roadWidth(tier) {
    const z = this.z;
    if (tier === 'primary') return clamp((this.primaryOnly ? 5.8 : 5.2) * z, 2.1, 9.0);
    if (tier === 'secondary') return clamp(3.7 * z, 1.45, 6.2);
    return clamp(2.5 * z, 1.05, 4.3);
  }

  drawBase() {
    const ctx = this.base, z = this.z;
    const isNight = this.timeMode === 'night';
    const theme = isNight ? THEMES.night : THEMES.day;
    const rColors = this.mapView === 'coverage'
      ? { excellent: '#10b981', good: '#10b981', fair: '#f59e0b', poor: '#f59e0b', uncovered: isNight ? '#64748b' : '#cbd5d1' }
      : RATING_COLORS[isNight ? 'night' : 'day'];
    this.zoomBucket = 2 ** (Math.round(Math.log2(z) * 16) / 16);
    this.visibleLanes.clear();
    this.passBadges.length = 0;
    const dx = (this.w / 2 + 96) / z, dy = (this.h / 2 + 96) / z;
    const inView = ([l, b, r, t]) => r >= this.x - dx && l <= this.x + dx &&
      t >= this.y - dy && b <= this.y + dy;

    ctx.resetTransform();
    ctx.fillStyle = theme.canvasBg;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);

    ctx.scale(this.dpr, this.dpr);
    ctx.translate(...this.screen([0, 0]));
    ctx.scale(this.z, -this.z);
    ctx.lineCap = ctx.lineJoin = 'round';

    const fill = (path, [color, edge], width) => {
      ctx.fillStyle = color;
      ctx.fill(path, 'evenodd');
      ctx.strokeStyle = edge;
      ctx.lineWidth = width / z;
      ctx.stroke(path);
    };

    for (const layer of this.layers) {
      const colors = theme.backdrop[layer.key];
      for (const shape of layer.shapes) {
        if (inView(shape.box)) fill(shape.path, colors, 1);
      }
    }

    const spotlight = Boolean(this.spotlightCorridor || this.spotlightRoad || this.spotlightTrack);
    const dimAlpha = spotlight ? 0.16 : 1;

    for (const block of this.blocks) {
      if (!inView(this.paths.get(block).box)) continue;
      ctx.globalAlpha = (this.active(block) || !block.registered ? 1 : 0.25) * dimAlpha;
      const pending = block.worst_status === '待对号';
      if (pending) ctx.setLineDash([4 / z, 3 / z]);
      fill(
        this.paths.get(block).path,
        theme.buildings[block.worst_status] || theme.unregistered,
        pending ? 1.6 : 1
      );
      if (pending) ctx.setLineDash([]);
    }

    // 0. Subtle surrounding connector roads (backdrop.context_roads) beneath official roads
    if (this.contextRoads.length) {
      ctx.globalAlpha = (isNight ? 0.55 : 0.72) * dimAlpha;
      ctx.strokeStyle = theme.contextRoad;
      ctx.lineWidth = clamp(2.0 * z, 0.9, 3.0) / z;
      for (const road of this.contextRoads) {
        if (inView(road.box)) ctx.stroke(road.path);
      }
    }

    // 1. Faded minor roads when "只看主要道路" is enabled
    const roads = this.lines.filter(road => inView(this.paths.get(road).box));
    if (this.primaryOnly) {
      for (const road of roads) {
        if (this.isSpotlightRoad(road)) continue;
        const meta = this.paths.get(road);
        if (meta.tier === 'primary') continue;
        ctx.globalAlpha = (this.active(road) ? (isNight ? 0.17 : 0.21) : 0.07) * dimAlpha;
        ctx.strokeStyle = rColors.uncovered;
        ctx.lineWidth = clamp(1.35 * z, 0.75, 2.0) / z;
        ctx.stroke(meta.path);
      }
    }

    const visibleRoads = this.primaryOnly
      ? roads.filter(r => this.paths.get(r).tier === 'primary' || this.isSpotlightRoad(r))
      : roads;

    // 2. Road casing + full-road uncovered gray baseline
    for (const casing of [true, false]) {
      for (const road of visibleRoads) {
        if (spotlight && this.isSpotlightRoad(road)) continue;
        const meta = this.paths.get(road);
        const extension = road.scope === 'context_extension' || !road.primary_in_csv;
        const w = this.roadWidth(meta.tier) * (extension ? 0.78 : 1);
        ctx.globalAlpha = (this.active(road) ? 1 : 0.23) * (extension ? 0.72 : 1) * dimAlpha;
        ctx.strokeStyle = casing ? theme.casing : rColors.uncovered;
        ctx.lineWidth = (w + (casing ? 1.9 : 0)) / z;
        ctx.stroke(meta.path);
      }
    }

    // 3. Per-span 5-tier rating sub-polylines (+ subtle luminous halo in night mode)
    const spotlightRoads = [];
    const spotlightLanes = [];
    const spotlightBadges = [];
    for (const road of visibleRoads) {
      const meta = this.paths.get(road);
      const record = this.getRoadModeData(road);
      const isSpot = spotlight && this.isSpotlightRoad(road);
      if (isSpot) spotlightRoads.push({ road, meta, record });
      if (this.mapView === 'video') continue;
      if (this.viewMode === 'passes' && record.passes.length) {
        const { lanes, badges } = laneGeometry(road, meta, record, this.zoomBucket);
        for (const lane of lanes) this.visibleLanes.set(lane.pass.pass_id, lane);
        if (isSpot) {
          spotlightLanes.push(...lanes);
          spotlightBadges.push(...badges);
        } else if (!spotlight) {
          this.passBadges.push(...badges);
        }
        continue;
      }
      if (isSpot) continue;
      const { drawSpans } = record;
      if (!drawSpans.length) continue;
      const extension = road.scope === 'context_extension' || !road.primary_in_csv;
      const spanW = (this.roadWidth(meta.tier) + 1.9) * (extension ? 0.76 : 1);
      const alpha = (this.active(road) ? 1 : 0.24) * (extension ? 0.72 : 1) * dimAlpha;

      if (isNight) {
        for (const span of drawSpans) {
          ctx.globalAlpha = alpha * 0.28;
          ctx.strokeStyle = rColors[span.rating] || rColors.uncovered;
          ctx.lineWidth = (spanW + 4.8) / z;
          ctx.stroke(span.path);
        }
      }
      for (const span of drawSpans) {
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = theme.casing;
        ctx.lineWidth = (spanW + 1.8) / z;
        ctx.stroke(span.path);
      }
      for (const span of drawSpans) {
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = rColors[span.rating] || rColors.uncovered;
        ctx.lineWidth = spanW / z;
        ctx.stroke(span.path);
      }
    }

    // 4. Non-registered recorded tracks (road: null, length >= 15 m)
    const soloId = this.soloActiveVideo && this.activeVideoId ? this.activeVideoId : null;
    const visibleTracks = this.offroadTracks.filter(
      track => inView(track.box) &&
        (this.timeMode === 'all' || track.time_of_day === this.timeMode) &&
        (!soloId || track.route?.video_id === soloId)
    );
    if (visibleTracks.length) {
      const trackW = clamp(3.6 * z, 1.8, 6.2);
      for (const track of visibleTracks) {
        if (spotlight && track === this.spotlightTrack) continue;
        const isActive = !this.district || track.districts.includes(this.district);
        const isCorridor = track.totalLen >= 120;
        const alpha = (isActive ? 1 : 0.24) * (this.primaryOnly && !isCorridor ? 0.28 : 1) * dimAlpha;
        const color = rColors[track.rating] || rColors.uncovered;
        if (isNight) {
          ctx.globalAlpha = alpha * 0.22;
          ctx.strokeStyle = color;
          ctx.lineWidth = (trackW + 4.4) / z;
          ctx.stroke(track.path);
        }
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = theme.casing;
        ctx.lineWidth = (trackW + 1.8) / z;
        ctx.stroke(track.path);
        ctx.setLineDash([10 / z, 5 / z]);
        ctx.strokeStyle = color;
        ctx.lineWidth = trackW / z;
        ctx.stroke(track.path);
        ctx.setLineDash([]);
        if (this.viewMode === 'passes') {
          drawArrows(ctx, trackArrows(track, this.zoomBucket, trackW), z, trackW);
        }
      }
    }

    for (const lane of this.visibleLanes.values()) {
      if (spotlight && this.isSpotlightRoad(lane.road)) continue;
      ctx.globalAlpha = (this.active(lane.road) ? 1 : 0.24) * dimAlpha;
      drawLane(ctx, lane, z, theme, rColors);
    }

    // Spotlight veil dims the rest of the campus so the focused corridor pops cleanly.
    if (spotlight) {
      ctx.save();
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.fillStyle = isNight ? 'rgba(3, 8, 16, 0.56)' : 'rgba(18, 28, 34, 0.36)';
      ctx.fillRect(0, 0, this.w, this.h);
      ctx.restore();
      ctx.globalAlpha = 1;

      if (this.spotlightCorridor && this.spotlightCorridorMeta) {
        const list = spotlightRoads.length
          ? spotlightRoads
          : this.spotlightCorridorMeta.memberRoads.map(road => ({
              road, meta: this.paths.get(road), record: this.getRoadModeData(road),
            }));
        const memberW = entry => Math.max(this.roadWidth(entry.meta.tier, entry.road), clamp(5.8 * z, 4.2, 10.5));
        // 1. Soft spotlight halo across all member segments together
        ctx.strokeStyle = isNight ? 'rgba(96, 165, 250, 0.34)' : 'rgba(255, 255, 255, 0.72)';
        for (const entry of list) {
          ctx.lineWidth = (memberW(entry) + 9) / z;
          ctx.stroke(entry.meta.path);
        }
        // 2. Crisp casing across all members
        ctx.strokeStyle = theme.casing;
        for (const entry of list) {
          ctx.lineWidth = (memberW(entry) + 2.4) / z;
          ctx.stroke(entry.meta.path);
        }
        // 3. Base stroke across all members
        for (const entry of list) {
          const hasRec = entry.record.passes.length || entry.record.drawSpans.length;
          ctx.strokeStyle = hasRec
            ? (isNight ? '#334155' : '#cbd5e1')
            : (isNight ? '#64748b' : '#94a3b8');
          ctx.lineWidth = memberW(entry) / z;
          ctx.stroke(entry.meta.path);
        }
        // 4. Recorded lanes or summary spans across all members
        if (this.viewMode === 'passes' && spotlightLanes.length) {
          for (const lane of spotlightLanes) drawLane(ctx, lane, z, theme, rColors);
        } else {
          for (const entry of list) {
            if (!entry.record.drawSpans.length) continue;
            const spanW = memberW(entry) + 1.4;
            for (const span of entry.record.drawSpans) {
              ctx.strokeStyle = theme.casing;
              ctx.lineWidth = (spanW + 2.0) / z;
              ctx.stroke(span.path);
            }
            for (const span of entry.record.drawSpans) {
              ctx.strokeStyle = rColors[span.rating] || rColors.uncovered;
              ctx.lineWidth = spanW / z;
              ctx.stroke(span.path);
            }
          }
        }
      } else if (this.spotlightRoad && this.spotlightMeta) {
        const road = this.spotlightRoad;
        const meta = this.spotlightMeta;
        const record = this.getRoadModeData(road);
        const w = Math.max(this.roadWidth(meta.tier, road), clamp(5.8 * z, 4.2, 10.5));
        ctx.strokeStyle = isNight ? 'rgba(96, 165, 250, 0.35)' : 'rgba(255, 255, 255, 0.72)';
        ctx.lineWidth = (w + 9) / z;
        ctx.stroke(meta.path);
        ctx.strokeStyle = theme.casing;
        ctx.lineWidth = (w + 2.4) / z;
        ctx.stroke(meta.path);
        ctx.strokeStyle = record.passes.length || record.drawSpans.length
          ? (isNight ? '#334155' : '#cbd5e1')
          : (isNight ? '#64748b' : '#94a3b8');
        ctx.lineWidth = w / z;
        ctx.stroke(meta.path);
        if (this.viewMode === 'passes' && spotlightLanes.length) {
          for (const lane of spotlightLanes) drawLane(ctx, lane, z, theme, rColors);
        } else if (record.drawSpans.length) {
          const spanW = w + 1.4;
          for (const span of record.drawSpans) {
            ctx.strokeStyle = theme.casing;
            ctx.lineWidth = (spanW + 2.0) / z;
            ctx.stroke(span.path);
          }
          for (const span of record.drawSpans) {
            ctx.strokeStyle = rColors[span.rating] || rColors.uncovered;
            ctx.lineWidth = spanW / z;
            ctx.stroke(span.path);
          }
        }
      } else if (this.spotlightTrack) {
        const track = this.spotlightTrack;
        const trackW = clamp(4.8 * z, 3.8, 7.6);
        const color = rColors[track.rating] || rColors.uncovered;
        ctx.strokeStyle = isNight ? 'rgba(96, 165, 250, 0.35)' : 'rgba(255, 255, 255, 0.75)';
        ctx.lineWidth = (trackW + 9) / z;
        ctx.stroke(track.path);
        ctx.strokeStyle = theme.casing;
        ctx.lineWidth = (trackW + 2.2) / z;
        ctx.stroke(track.path);
        ctx.setLineDash([12 / z, 5 / z]);
        ctx.strokeStyle = color;
        ctx.lineWidth = trackW / z;
        ctx.stroke(track.path);
        ctx.setLineDash([]);
        drawArrows(ctx, trackArrows(track, this.zoomBucket, trackW), z, trackW);
      }
    }

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 1;
    if (spotlight) {
      this.drawSpotlightLabel(ctx, theme, isNight);
      if (spotlightBadges.length) {
        const saved = this.passBadges;
        this.passBadges = spotlightBadges;
        this.drawPassBadges(ctx, theme);
        this.passBadges = saved;
      }
    } else {
      this.drawLabels(ctx, theme, visibleRoads, visibleTracks);
      this.drawPassBadges(ctx, theme);
    }
    if (this.priority && !spotlight) {
      ctx.fillStyle = theme.priorityVeil;
      ctx.fillRect(0, 0, this.w, this.h);
    }
    ctx.resetTransform();
    const metres = [2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1].find(n => n * z <= 94);
    this.scale.style.width = `${metres * z}px`;
    this.scale.textContent = `${metres} m`;
  }

  drawVideoRoutes(ctx, time) {
    const z = this.z;
    const isNight = this.timeMode === 'night';
    const theme = isNight ? THEMES.night : THEMES.day;
    const rColors = RATING_COLORS[isNight ? 'night' : 'day'];
    const active = this.activeVideoId;
    const solo = Boolean(this.soloActiveVideo && active);
    const hoverId = this.hoverVideoTrip?.id || null;
    const dx = (this.w / 2 + 96) / z, dy = (this.h / 2 + 96) / z;
    const inView = ([l, b, r, t]) => r >= this.x - dx && l <= this.x + dx &&
      t >= this.y - dy && b <= this.y + dy;

    const { geoms, breakGeoms } = this.getVideoGeometry();
    const background = [];
    const hovered = [];
    const selected = [];
    for (const geom of geoms) {
      if (!inView(geom.box)) continue;
      const isActive = Boolean(active && geom.trip.route.video_id === active);
      if (solo && !isActive) continue;
      if (isActive) selected.push(geom);
      else if (hoverId && geom.trip.id === hoverId) hovered.push(geom);
      else background.push(geom);
    }

    const strokeTrip = (geom, width, alpha, mode) => {
      const { trip, path, parts, warningParts, arrows } = geom;
      const stationary = !trip.moving;
      if (stationary) ctx.setLineDash([5 / z, (width + 3) / z]);
      if (mode === 'selected') {
        ctx.globalAlpha = isNight ? 0.48 : 0.38;
        ctx.strokeStyle = theme.selectStroke;
        ctx.lineWidth = (width + 7.2) / z;
        ctx.stroke(path);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = isNight ? '#dbeafe' : '#ffffff';
        ctx.lineWidth = (width + 2.8) / z;
        ctx.stroke(path);
      } else {
        if (mode === 'hovered') {
          ctx.globalAlpha = 0.42;
          ctx.strokeStyle = theme.selectStroke;
          ctx.lineWidth = (width + 5.2) / z;
          ctx.stroke(path);
        }
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = theme.casing;
        ctx.lineWidth = (width + 1.4) / z;
        ctx.stroke(path);
      }
      ctx.globalAlpha = alpha;
      ctx.lineWidth = width / z;
      for (const part of parts) {
        ctx.strokeStyle = rColors[part.rating] || rColors.fair;
        ctx.stroke(part.path);
      }
      if (stationary) ctx.setLineDash([]);
      if (arrows) drawArrows(ctx, arrows, z, width);

      // Soft warnings overlay directly on the parallel-shifted continuous track without breaking it.
      if (warningParts?.length) {
        ctx.globalAlpha = mode === 'normal' ? Math.max(alpha, active ? 0.32 : 0.96) : 1;
        ctx.setLineDash([8 / z, 6 / z]);
        ctx.strokeStyle = isNight ? 'rgba(255, 255, 255, 0.85)' : 'rgba(255, 255, 255, 0.94)';
        ctx.lineWidth = (width + 2.0) / z;
        for (const wp of warningParts) {
          if (inView(wp.box)) ctx.stroke(wp.path);
        }
        ctx.strokeStyle = isNight ? '#f59e0b' : '#ea580c';
        ctx.lineWidth = Math.max(width * 0.95, 2.5) / z;
        for (const wp of warningParts) {
          if (inView(wp.box)) ctx.stroke(wp.path);
        }
        ctx.setLineDash([]);

        const badgeR = (mode === 'selected' ? 5.2 : 4.2) / z;
        for (const wp of warningParts) {
          if (!inView(wp.box)) continue;
          const edgePx = Math.hypot(wp.xy[1][0] - wp.xy[0][0], wp.xy[1][1] - wp.xy[0][1]) * z;
          if (edgePx < 10 && mode === 'normal') continue;
          const [mx, my] = wp.mid;
          ctx.beginPath();
          ctx.arc(mx, my, badgeR, 0, Math.PI * 2);
          ctx.fillStyle = isNight ? '#f59e0b' : '#ea580c';
          ctx.fill();
          ctx.lineWidth = 1.4 / z;
          ctx.strokeStyle = '#ffffff';
          ctx.stroke();
          ctx.save();
          ctx.translate(mx, my);
          ctx.scale(1 / z, -1 / z);
          ctx.fillStyle = '#ffffff';
          ctx.font = `700 ${mode === 'selected' ? 8.5 : 7.5}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('!', 0, 0.4);
          ctx.restore();
        }
      }
    };

    for (const geom of background) {
      const districtMatch = !this.district || geom.trip.route.districts?.includes(this.district);
      const alpha = active ? (districtMatch ? 0.30 : 0.14) : (districtMatch ? 0.94 : 0.22);
      strokeTrip(geom, geom.width, alpha, 'normal');
    }
    for (const geom of hovered) {
      strokeTrip(geom, Math.max(geom.width + 0.6, 2.8), 1, 'hovered');
    }
    for (const geom of selected) {
      strokeTrip(geom, Math.max(geom.width + 1.4, 3.8), 1, 'selected');
    }

    const pulseRadius = (4 + (this.reduced.matches ? 0 : 2.5 * (1 + Math.sin(time / 180)) / 2)) / z;
    for (const brk of breakGeoms) {
      if (!inView(brk.box)) continue;
      const isSelected = Boolean(active && brk.route.video_id === active);
      if (solo && !isSelected) continue;
      const districtMatch = !this.district || brk.route.districts?.includes(this.district);
      ctx.globalAlpha = isSelected ? 1 : active ? (districtMatch ? 0.55 : 0.25) : (districtMatch ? 1 : 0.30);
      ctx.setLineDash([10 / z, 7 / z]);
      ctx.strokeStyle = 'rgba(255,255,255,.9)';
      ctx.lineWidth = (isSelected ? 6.5 : 5.2) / z;
      ctx.stroke(brk.path);
      ctx.strokeStyle = '#e02424';
      ctx.lineWidth = (isSelected ? 4.2 : 3.2) / z;
      ctx.stroke(brk.path);
      ctx.setLineDash([]);
      for (const point of [brk.startXy, brk.endXy]) {
        ctx.beginPath(); ctx.arc(point[0], point[1], pulseRadius, 0, Math.PI * 2);
        ctx.fillStyle = '#e02424'; ctx.fill();
        ctx.lineWidth = 1.4 / z; ctx.strokeStyle = '#fff'; ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    if (this.videoCursor) {
      const [x, y] = this.videoCursor;
      const pulse = this.reduced.matches ? 0 : (1 + Math.sin(time / 190)) / 2;
      for (const [size, color] of [[9 + pulse * 5, 'rgba(255,255,255,.62)'], [6, '#fff'], [3.8, '#3657e8']]) {
        ctx.beginPath(); ctx.arc(x, y, size / z, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
      }
    }
  }

  drawSpotlightLabel(ctx, theme, isNight) {
    let label = '', center = null;
    if (this.spotlightCorridor && this.spotlightCorridorMeta) {
      const c = this.spotlightCorridor;
      label = `${c.name} · ${corridorKindText(c)} ${formatCorridorLen(c.total_m)}`;
      const spine = this.spotlightCorridorMeta.spine;
      if (spine?.length) {
        const pt = samplePolyline(spine, 0.5, this.spotlightCorridorMeta.spineArcs);
        center = pt ? [pt.x, pt.y] : spine[Math.floor(spine.length / 2)];
      }
    } else if (this.spotlightRoad) {
      label = this.spotlightRoad.name || '未命名道路';
      const xy = this.spotlightRoad.xy;
      center = xy[Math.floor(xy.length / 2)];
    } else if (this.spotlightTrack) {
      label = this.spotlightTrack.shortLabel || this.spotlightTrack.route?.title || '实拍路段';
      const pts = this.spotlightTrack.points;
      center = pts[Math.floor(pts.length / 2)];
    }
    if (!label || !center) return;
    const [sx, sy] = this.screen(center);
    ctx.font = '600 13px "Aptos", "Segoe UI", "Microsoft YaHei", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    const w = Math.ceil(ctx.measureText(label).width) + 22;
    const h = 26;
    const halfW = w / 2;
    const x = clamp(sx, halfW + 10, Math.max(halfW + 10, this.w - halfW - 10));
    const y = clamp(sy - 26, 22, Math.max(22, this.h - 24));
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - h / 2, w, h, 13);
    ctx.fillStyle = isNight ? 'rgba(15, 23, 42, 0.94)' : 'rgba(255, 255, 255, 0.96)';
    ctx.fill();
    ctx.strokeStyle = isNight ? '#34eba0' : '#0f6b56';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = isNight ? '#e5effc' : '#163532';
    ctx.fillText(label, x, y);
  }

  drawPassBadges(ctx, theme) {
    ctx.font = 'bold 11px system-ui';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    for (const badge of this.passBadges) {
      const [x, y] = this.screen(badge.point);
      const text = `+${badge.count}`;
      const w = Math.max(24, Math.ceil(ctx.measureText(text).width) + 10);
      Object.assign(badge, { x, y, w });
      ctx.globalAlpha = !badge.road || this.active(badge.road) ? 1 : 0.24;
      ctx.beginPath();
      ctx.roundRect(x - w / 2, y - 9, w, 18, 9);
      ctx.fillStyle = theme.labelBuilding;
      ctx.fill();
      ctx.strokeStyle = theme.casing;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = theme.casing;
      ctx.fillText(text, x, y);
    }
    ctx.globalAlpha = 1;
  }

  drawLabels(ctx, theme, roads, tracks) {
    const slots = [], seen = new Set();
    ctx.font = this.z < 0.55 ? 'bold 13px system-ui' : '12px system-ui';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = theme.labelHalo;
    const text = (name, center, color) => {
      if (!name || seen.has(name)) return;
      const [x, y] = this.screen(center);
      if (x < 0 || x > this.w || y < 15 || y > this.h - 15) return;
      const w = ctx.measureText(name).width / 2 + 6;
      if (x < w || x > this.w - w) return;
      if (slots.some(s => Math.abs(x - s.x) < w + s.w && Math.abs(y - s.y) < 22)) return;
      slots.push({ x, y, w });
      seen.add(name);
      ctx.fillStyle = color;
      ctx.strokeText(name, x, y);
      ctx.fillText(name, x, y);
    };
    if (this.z < 0.55) {
      for (const district of this.districts) {
        if (district.bbox) text(district.name, midpoint(district.bbox), theme.labelDistrict);
      }
    } else {
      for (let i = roads.length - 1; i >= 0; i--) {
        const road = roads[i];
        if (this.active(road) && road.name !== '未命名') {
          text(road.name, road.xy[Math.floor(road.xy.length / 2)], theme.labelRoad);
        }
      }
      for (const track of tracks) {
        if (track.totalLen < 120) continue;
        if (this.district && !track.districts.includes(this.district)) continue;
        const midPt = track.points[Math.floor(track.points.length / 2)];
        text(track.shortLabel, midPt, theme.labelRoad);
      }
      for (const block of this.blocks) {
        if (!block.registered || !this.active(block)) continue;
        const name = this.z < 1.4 ? block.building_ids.join(' / ') : this.index[block.building_ids[0]].name;
        text(name, block.center, theme.labelBuilding);
      }
      for (const lake of this.layers[2].shapes) text(lake.name, midpoint(lake.box), theme.labelWater);
    }
  }

  drawOverlay(time) {
    const ctx = this.overlay, z = this.z;
    const isNight = this.timeMode === 'night';
    const theme = isNight ? THEMES.night : THEMES.day;
    const pulse = (1 + Math.sin(time / 290)) / 2;
    this.prepare(ctx);
    const stroke = (path, color, width) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width / z;
      ctx.stroke(path);
    };
    const spotlight = Boolean(this.spotlightCorridor || this.spotlightRoad || this.spotlightTrack);
    if (this.priority && !spotlight) {
      stroke(this.highlight, isNight ? 'rgba(248,113,113,.36)' : 'rgba(255,90,77,.3)', 4 + 4 * pulse);
      stroke(this.highlight, isNight ? '#f87171' : '#eb4238', 1.8 + pulse);
    }
    if (this.selected && !this.selectedPass && !spotlight) {
      stroke(this.selected.path, theme.selectHalo, 7.5);
      stroke(this.selected.path, theme.selectStroke, time < this.flash ? 2.2 + 3 * pulse : 3.2);
      if (this.hitMarker) {
        for (const [size, color] of [[8, theme.selectHalo], [5, theme.selectStroke]]) {
          ctx.beginPath();
          ctx.arc(...this.hitMarker, size / z, 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.fill();
        }
      }
    }
    for (const track of this.track) {
      const { path, moving } = track;
      stroke(path, isNight ? '#07111f' : '#fff', 10);
      stroke(path, isNight ? '#2563eb' : '#394dc1', 7);
      if (!moving) continue;
      ctx.setLineDash([18 / z, 36 / z]);
      ctx.lineDashOffset = -((time / 23) % 54) / z;
      stroke(path, isNight ? '#60a5fa' : '#548eff', 6);
      ctx.setLineDash([]);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.8 / z;
      ctx.stroke(trackArrows(track, this.zoomBucket, 6));
    }
    if (this.mapView === 'video') this.drawVideoRoutes(ctx, time);
    const focus = spotlight ? this.selectedPass : (this.hoverPass || this.selectedPass);
    if (focus && spotlight) {
      const lane = this.visibleLanes.get(focus.pass_id);
      if (lane && this.isSpotlightRoad(lane.road)) {
        const colors = RATING_COLORS[isNight ? 'night' : 'day'];
        stroke(lane.path, isNight ? '#fbbf24' : '#ea580c', lane.width + 5);
        drawLane(ctx, lane, z, theme, colors);
      }
    } else if (focus) {
      const colors = RATING_COLORS[isNight ? 'night' : 'day'];
      // Follow the exact lanes on screen. For folded or filtered legs use the
      // recorded portion of the road so the whole video remains traceable.
      for (const part of this.videoPathsFor(focus.video_id)) {
        const lane = this.visibleLanes.get(part.passId);
        const path = lane?.path || part.path;
        const active = part.passId === focus.pass_id;
        const width = lane?.width || 3;
        ctx.globalAlpha = active ? 0.55 : 0.28;
        stroke(path, theme.selectStroke, width + (active ? 8 : 5));
        ctx.globalAlpha = active ? 1 : 0.8;
        stroke(path, theme.selectStroke, width + (active ? 5 : 2.5));
        if (lane) drawLane(ctx, lane, z, theme, colors);
        ctx.globalAlpha = 1;
      }
    }
    const selectedLane = this.visibleLanes.get(this.selectedPass?.pass_id);
    if (selectedLane && !this.cameraPose && Number.isFinite(this.selectedU) && this.selected?.cum) {
      const { cum, totalLen } = this.selected;
      const { pt } = locate(selectedLane.axis, cum, this.selectedU * totalLen);
      ctx.beginPath();
      ctx.arc(...pt, 4.5 / z, 0, Math.PI * 2);
      ctx.fillStyle = theme.selectStroke;
      ctx.fill();
      ctx.strokeStyle = theme.selectHalo;
      ctx.lineWidth = 2 / z;
      ctx.stroke();
    }
    if (this.cursor) {
      for (const [size, color] of [[13 + 7 * pulse, '#4569ff55'], [9, '#fff'], [6, '#214ce3']]) {
        ctx.beginPath();
        ctx.arc(...this.cursor, size / z, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      }
    }
    if (this.cameraPose) {
      const [cx, cy] = this.cameraPose.xy;
      const yawDeg = Number.isFinite(this.cameraPose.yaw_deg) ? this.cameraPose.yaw_deg : 0;
      const fovDeg = Number.isFinite(this.cameraPose.fov_deg) ? clamp(this.cameraPose.fov_deg, 20, 120) : 68;
      const rad = yawDeg * Math.PI / 180;
      const half = (fovDeg * 0.5) * Math.PI / 180;
      const coneLen = Math.min(72, Math.max(24, 28 * z)) / z;
      const coneFill = isNight ? 'rgba(251, 191, 36, 0.27)' : 'rgba(234, 88, 12, 0.23)';
      const coneEdge = isNight ? 'rgba(251, 191, 36, 0.90)' : 'rgba(217, 70, 12, 0.85)';
      const dotCore = isNight ? '#fbbf24' : '#ea580c';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, coneLen, rad - half, rad + half);
      ctx.closePath();
      ctx.fillStyle = coneFill;
      ctx.fill();
      ctx.strokeStyle = coneEdge;
      ctx.lineWidth = 1.6 / z;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(rad) * coneLen * 0.92, cy + Math.sin(rad) * coneLen * 0.92);
      ctx.strokeStyle = coneEdge;
      ctx.setLineDash([4 / z, 4 / z]);
      ctx.lineWidth = 1.2 / z;
      ctx.stroke();
      ctx.setLineDash([]);

      for (const [size, color] of [
        [14 + 6 * pulse, isNight ? 'rgba(251, 191, 36, 0.28)' : 'rgba(234, 88, 12, 0.25)'],
        [8.5, '#ffffff'],
        [5.5, dotCore],
      ]) {
        ctx.beginPath();
        ctx.arc(cx, cy, size / z, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      }
    }
    const renderEditor = typeof this.editOverlay === 'function' ? this.editOverlay : this.editOverlay?.render;
    renderEditor?.call(this.editOverlay, ctx, { map: this, time, screen: xy => this.screen(xy), world: (sx, sy) => this.world([sx, sy]) });
  }

  pickPass([x, y], point, touch) {
    for (let i = this.passBadges.length - 1; i >= 0; i--) {
      const { road, x: bx, y: by, w, direction, count } = this.passBadges[i];
      if (Math.abs(x - bx) > w / 2 || Math.abs(y - by) > 9) continue;
      const { passes } = this.getRoadModeData(road);
      return {
        item: road,
        hitInfo: { overflow: count, direction, passes, timeMode: this.timeMode },
        worldPoint: null,
      };
    }
    let best = (touch ? 12 : (this.spotlightCorridor || this.spotlightRoad ? 6.5 : 4)) / this.z, hit = null;
    for (const lane of this.visibleLanes.values()) {
      if (!inside(point, lane.box, best)) continue;
      for (const part of lane.parts) {
        const d = distance(point, part.xy);
        if (d <= best) {
          best = d;
          hit = { lane, span: part.span };
        }
      }
    }
    if (!hit) return null;
    const { lane: { road, pass, axis }, span } = hit;
    const { cum, totalLen } = this.paths.get(road);
    const u = clamp(projectToPolyline(point, axis, cum, totalLen), span.u0, span.u1);
    const { passes } = this.getRoadModeData(road);
    return {
      item: road,
      hitInfo: { pass, passes, u, span, rating: span.rating, timeMode: this.timeMode },
      worldPoint: locate(axis, cum, u * totalLen).pt,
      distance: best,
    };
  }

  pickDetail(position, touch) {
    const point = this.world(position);
    const lane = this.viewMode === 'passes' && this.pickPass(position, point, touch);
    if (lane && (!this.pickNearest || lane.hitInfo.overflow || this.isSpotlightRoad(lane.item))) return lane;
    let building = null;
    for (let i = this.blocks.length - 1; i >= 0; i--) {
      const block = this.blocks[i], { path, box } = this.paths.get(block);
      if (block.registered && inside(point, box) && this.base.isPointInPath(path, ...point, 'evenodd')) {
        building = block;
        break;
      }
    }
    if (building && !this.pickNearest) return { item: building, hitInfo: null, worldPoint: null };
    const radius = (touch ? 13 : 6.5) / this.z;
    const findRoad = filterFn => {
      let best = radius, hit = null;
      for (const road of this.lines) {
        const meta = this.paths.get(road);
        if (filterFn && !filterFn(meta)) continue;
        if (!inside(point, meta.box, best)) continue;
        const d = distance(point, road.xy);
        if (d <= best) { best = d; hit = road; }
      }
      return hit;
    };
    const hit = this.primaryOnly && !this.pickNearest
      ? (findRoad(m => m.tier === 'primary') || findRoad(m => m.tier !== 'primary'))
      : findRoad(null);
    // In the comparison map the wide touch radius of a neighbouring road or
    // lane must not swallow a tap directly on a dashed, unregistered track.
    if (!hit || this.pickNearest) {
      let best = hit ? distance(point, hit.xy) : radius, bestTrack = null;
      const soloId = this.soloActiveVideo && this.activeVideoId ? this.activeVideoId : null;
      for (const track of this.offroadTracks) {
        if (this.timeMode !== 'all' && track.time_of_day !== this.timeMode) continue;
        if (soloId && track.route?.video_id !== soloId) continue;
        if (!inside(point, track.box, best)) continue;
        const d = distance(point, track.points);
        if (d <= best) { best = d; bestTrack = track; }
      }
      if (lane && lane.distance <= best) return lane;
      if (bestTrack) {
        const { points, times, cum, totalLen, route, segment, shortLabel, rating } = bestTrack;
        const u = projectToPolyline(point, points, cum, totalLen);
        const { x, y, tx, ty, idx, fraction } = samplePolyline(points, u, bestTrack);
        const t = mix(times[idx], times[idx + 1], fraction);
        return {
          item: { kind: 'route_track', route, segment, t, shortLabel },
          hitInfo: { u, rating, timeMode: this.timeMode, isTrack: true, yaw_deg: Math.atan2(ty, tx) * 180 / Math.PI },
          worldPoint: [x, y],
        };
      }
      if (!hit) return { item: building, hitInfo: null, worldPoint: null };
    }

    const meta = this.paths.get(hit);
    const u = projectToPolyline(point, hit.xy, meta.cum, meta.totalLen);
    const { spans } = this.getRoadModeData(hit, this.timeMode);
    const span = spans.find(s => u >= s.u0 - 1e-3 && u <= s.u1 + 1e-3) || null;
    return {
      item: hit,
      hitInfo: { u, span, rating: span ? span.rating : 'uncovered', timeMode: this.timeMode },
      worldPoint: locate(hit.xy, meta.cum, u * meta.totalLen).pt,
    };
  }

  setHoverPass(pass) {
    if (this.hoverPass === pass) return;
    this.hoverPass = pass;
    this.invalidate(false);
  }

  setHoverVideoTrip(trip) {
    if ((this.hoverVideoTrip?.id || null) === (trip?.id || null)) return;
    this.hoverVideoTrip = trip || null;
    this.invalidate(false);
  }

  pickVideoTrip(screenPos, touch = false) {
    const point = this.world(screenPos);
    const hitRadius = (touch ? 12 : 6.5) / this.z;
    const { geoms } = this.getVideoGeometry();
    const soloId = this.soloActiveVideo && this.activeVideoId ? this.activeVideoId : null;
    let bestScore = Infinity, bestHit = null;
    for (const geom of geoms) {
      if (soloId && geom.trip.route.video_id !== soloId) continue;
      if (!inside(point, geom.box, hitRadius)) continue;
      const { distance: d, edgeIdx } = closestEdge(point, geom.shiftedXy);
      if (d > hitRadius) continue;
      const isSelected = Boolean(this.activeVideoId && geom.trip.route.video_id === this.activeVideoId);
      const districtMatch = !this.district || geom.trip.route.districts?.includes(this.district);
      const score = d - (isSelected ? 1.8 / this.z : 0) - (districtMatch ? 0.6 / this.z : 0);
      if (score < bestScore) {
        bestScore = score;
        bestHit = { geom, trip: geom.trip, edgeIdx, distance: d };
      }
    }
    return bestHit;
  }

  pickVideoBreak(screenPos, touch = false) {
    const point = this.world(screenPos);
    const hitRadius = (touch ? 12 : 7.5) / this.z;
    const { breakGeoms } = this.getVideoGeometry();
    const soloId = this.soloActiveVideo && this.activeVideoId ? this.activeVideoId : null;
    let bestDist = hitRadius, best = null;
    for (const brk of breakGeoms) {
      if (soloId && brk.route.video_id !== soloId) continue;
      if (!inside(point, brk.box, hitRadius)) continue;
      const d = distance(point, brk.xy);
      if (d <= bestDist) {
        bestDist = d;
        best = { brk, distance: d };
      }
    }
    return best;
  }

  hover(point) {
    const spotlight = Boolean(this.spotlightCorridor || this.spotlightRoad || this.spotlightTrack);
    const tip = this.tooltip;
    if (this.mapView === 'video' && !this.editOverlay) {
      const videoHit = this.pickVideoTrip(point);
      const breakHit = this.pickVideoBreak(point);
      if (breakHit && (!videoHit || breakHit.distance <= videoHit.distance)) {
        const { brk } = breakHit;
        this.setHoverPass(null);
        this.setHoverVideoTrip(brk.fromTrip || brk.toTrip || null);
        const kindLabel = brk.anomaly?.kind === 'OUT_OF_BOUNDS' ? '越界断轨（轨迹中断）' : '显式断轨（轨迹中断，不插值）';
        const detail = brk.anomaly?.message ? `：${brk.anomaly.message}` : '';
        const lines = [
          brk.route.title || brk.route.video_id,
          `⛔ ${kindLabel}${detail}`,
          `断点区间 ${clock(brk.a.t_sec)}–${clock(brk.b.t_sec)}`,
        ];
        tip.textContent = lines.join('\n');
        tip.hidden = false;
        this.canvas.style.cursor = 'pointer';
        tip.style.left = `${Math.max(4, Math.min(point[0] + 14, this.w - tip.offsetWidth - 6))}px`;
        const above = point[1] - tip.offsetHeight - 12;
        tip.style.top = `${above >= 4 ? above : Math.min(point[1] + 14, this.h - tip.offsetHeight - 4)}px`;
        return;
      }
      if (videoHit) {
        this.setHoverPass(null);
        this.setHoverVideoTrip(videoHit.trip);
        const { trip, edgeIdx } = videoHit;
        const edgeTod = trip.edgeTods[edgeIdx] || trip.timeOfDay;
        const edgeRating = trip.edgeRatings[edgeIdx] || trip.rating;
        const todText = edgeTod === 'night' ? '夜晚' : '白天';
        const lines = [
          trip.route.title || trip.route.video_id,
          `第 ${trip.passIdx + 1}/${trip.passCount} 趟 · ${clock(trip.tStart)}–${clock(trip.tEnd)} · ${todText} · 画质${RATING_LABEL[edgeRating] || RATING_LABEL.fair}`,
        ];
        const edgeWarn = trip.warningByEdge?.get(edgeIdx) || null;
        if (edgeWarn) {
          lines.push(`⚠️ ${softWarnLabel(edgeWarn.kind)}（轨迹保持连续）：${edgeWarn.message || edgeWarn.kind}`);
        } else if (trip.hardBreakCount > 0 || trip.softWarnCount > 0) {
          const summary = [];
          if (trip.hardBreakCount > 0) summary.push(`${trip.hardBreakCount} 处显式断轨`);
          if (trip.softWarnCount > 0) summary.push(`${trip.softWarnCount} 处速度/稀疏提醒`);
          lines.push(`⚠️ 本路线含 ${summary.join('、')}`);
        }
        tip.textContent = lines.join('\n');
        tip.hidden = false;
        this.canvas.style.cursor = 'pointer';
        tip.style.left = `${Math.max(4, Math.min(point[0] + 14, this.w - tip.offsetWidth - 6))}px`;
        const above = point[1] - tip.offsetHeight - 12;
        tip.style.top = `${above >= 4 ? above : Math.min(point[1] + 14, this.h - tip.offsetHeight - 4)}px`;
        return;
      }
    }
    this.setHoverVideoTrip(null);
    const { item: hit, hitInfo, worldPoint } = this.pickDetail(point, false);
    this.setHoverPass(spotlight ? null : hitInfo?.pass);
    tip.hidden = !hit;
    this.canvas.style.cursor = hit ? 'pointer' : 'grab';
    if (!hit) return;
    if (spotlight) {
      if (hit.kind === 'route_track') {
        tip.textContent = `${hit.shortLabel || '实拍路段'} · 点击跳转`;
      } else if (hit.segment_key) {
        const corr = this.corridorForRoad(hit);
        const sameCorr = this.isSpotlightRoad(hit);
        if (sameCorr) {
          const dirText = hitInfo?.pass ? (hitInfo.pass.direction === 'reverse' ? '反向' : hitInfo.pass.direction === 'forward' ? '正向' : '原地') : '';
          const corrLabel = corr ? corr.name : (hit.name || '当前道路');
          let distText = '';
          if (corr && worldPoint) {
            const proj = this.projectPointToCorridor(worldPoint, corr);
            distText = ` · 第 ${Math.round(proj.s_m)} m`;
          }
          tip.textContent = `${corrLabel}${dirText ? ` · ${dirText}` : ''}${distText} · 点击跳转`;
        } else {
          const label = corr
            ? `${corr.name} · ${corridorKindText(corr)} ${formatCorridorLen(corr.total_m)}`
            : (hit.name || '未命名道路');
          tip.textContent = `${label} · 点击切换到此路`;
        }
      } else {
        tip.hidden = true;
        return;
      }
    } else if (hitInfo?.pass || hitInfo?.overflow) {
      const { pass, passes, span, overflow, direction } = hitInfo;
      const corr = this.corridorForRoad(hit);
      const corrHead = corr
        ? `${corr.name} · ${corridorKindText(corr)} ${formatCorridorLen(corr.total_m)}`
        : (hit.name || '道路');
      const describe = p => `${DIRECTION_LABEL[p.direction]} · ${clock(p.t_start)}–${clock(p.t_end)} · 画质${RATING_LABEL[p.rating]}`;
      const passTitle = p => p.route_title ||
        this.videoRecords.get(p.video_id)?.route?.title ||
        this.bundle.routes?.find(r => r.video_id === p.video_id)?.title ||
        p.video_id ||
        '未命名路线';
      const total = `本段共 ${passes.length} 趟`;
      if (pass) {
        const detail = pass.spans.length > 1 || span.rating !== pass.rating
          ? `\n此处${RATING_LABEL[span.rating]} · ${clock(span.t_start)}–${clock(span.t_end)}${span.label ? ` · ${span.label}` : ''}` : '';
        tip.textContent = `${corrHead}\n${passTitle(pass)}\n${describe(pass)} · ${total}${detail}`;
      } else {
        const rows = passes.map(p => `${describe(p)} · ${passTitle(p)}`);
        tip.textContent = [`${corrHead} · ${DIRECTION_LABEL[direction]} +${overflow} · ${total}，点开查看全部`, ...rows].join('\n');
      }
    } else if (hit.kind === 'route_track') {
      const rateText = RATING_LABEL[hitInfo?.rating || 'uncovered'];
      tip.textContent = `${hit.shortLabel || hit.route.title} · 非登记实拍轨迹 · 此处：${rateText}`;
    } else if (hit.segment_key) {
      const corr = this.corridorForRoad(hit);
      const rateText = RATING_LABEL[hitInfo?.rating || 'uncovered'];
      if (corr) {
        tip.textContent = `${corr.name} · ${corridorKindText(corr)} ${formatCorridorLen(corr.total_m)} · 此处：${rateText}`;
      } else {
        const tierText = ROAD_TIER_LABEL[inferRoadTier(hit)];
        tip.textContent = `${hit.name} · ${tierText} · 此处：${rateText}`;
      }
    } else {
      tip.textContent = hit.building_ids.map(id => {
        const r = getCoverageForTime(this.bundle.building_coverage?.[id], this.timeMode).best_rating;
        return `${id} ${this.index[id].name}（${RATING_LABEL[r]}）`;
      }).join(' / ');
    }
    tip.style.left = `${Math.max(4, Math.min(point[0] + 14, this.w - tip.offsetWidth - 6))}px`;
    const above = point[1] - tip.offsetHeight - 12;
    tip.style.top = `${above >= 4 ? above : Math.min(point[1] + 14, this.h - tip.offsetHeight - 4)}px`;
  }

  bind(onPick) {
    const canvas = this.canvas, fingers = new Map();
    const pos = e => {
      const rect = canvas.getBoundingClientRect();
      return [e.clientX - rect.left, e.clientY - rect.top];
    };
    const span = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const editPosition = e => { const r = this.overlayCanvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const editEvent = (name, e) => {
      const handler = this.editOverlay?.[name];
      if (typeof handler !== 'function') return;
      e.preventDefault(); e.stopPropagation();
      const screenPoint = editPosition(e);
      handler.call(this.editOverlay, e, screenPoint, this.world(screenPoint), this);
      this.invalidate(false);
    };
    this.overlayCanvas.addEventListener('pointerdown', e => { editEvent('onPointerDown', e); if (this.editOverlay?.onPointerDown) this.overlayCanvas.setPointerCapture(e.pointerId); });
    this.overlayCanvas.addEventListener('pointermove', e => editEvent('onPointerMove', e));
    this.overlayCanvas.addEventListener('pointerup', e => editEvent('onPointerUp', e));
    this.overlayCanvas.addEventListener('pointercancel', e => editEvent('onPointerUp', e));
    this.overlayCanvas.addEventListener('contextmenu', e => editEvent('onContextMenu', e));
    let tap;
    canvas.addEventListener('wheel', e => {
      if (this.interactionLocked) return;
      e.preventDefault();
      const delta = e.deltaY * (e.deltaMode ? 16 : 1);
      this.zoom(Math.exp(clamp(-delta * 0.002, -1, 1)), pos(e));
    }, { passive: false });
    canvas.onpointerdown = e => {
      if (this.interactionLocked || e.button !== 0 || fingers.size >= 2) return;
      this.tooltip.hidden = true;
      this.setHoverPass(null);
      this.setHoverVideoTrip(null);
      canvas.setPointerCapture(e.pointerId);
      fingers.set(e.pointerId, pos(e));
      tap = fingers.size === 1 ? pos(e) : null;
      canvas.style.cursor = 'grabbing';
    };
    canvas.onpointermove = e => {
      if (this.interactionLocked) return;
      const a = fingers.get(e.pointerId), b = pos(e);
      if (!a) {
        if (!fingers.size && e.pointerType === 'mouse') this.hover(b);
        return;
      }
      if (tap && span(tap, b) < 5) return;
      tap = null;
      fingers.set(e.pointerId, b);
      const other = [...fingers.values()].find(p => p !== b);
      if (other) {
        this.zoom(span(b, other) / Math.max(1, span(a, other)), midpoint([...a, ...other]), midpoint([...b, ...other]));
      } else this.zoom(1, a, b);
    };
    canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = e => {
      if (!fingers.delete(e.pointerId)) return;
      if (tap && e.type === 'pointerup' && !this.interactionLocked) {
        const screenPoint = pos(e);
        const worldPoint = this.world(screenPoint);
        const touch = e.pointerType !== 'mouse';
        const nearbyVideos = this.videosNear(worldPoint, 15);
        const streetviewOpen = Boolean(
          this.spotlightTrack ||
          document.getElementById('workspace')?.classList.contains('streetview-active')
        );
        if (this.mapView === 'video' || streetviewOpen) {
          const videoHit = this.pickVideoTrip(screenPoint, touch);
          if (videoHit) {
            const { trip, geom, edgeIdx } = videoHit;
            const [ax, ay] = geom.shiftedXy[edgeIdx];
            const [bx, by] = geom.shiftedXy[edgeIdx + 1];
            const dx = bx - ax, dy = by - ay;
            const lenSq = dx * dx + dy * dy;
            const f = lenSq > 1e-12
              ? clamp(((worldPoint[0] - ax) * dx + (worldPoint[1] - ay) * dy) / lenSq, 0, 1)
              : 0;
            const tA = pointDepartTime(trip.points[edgeIdx]);
            const tB = Number(trip.points[edgeIdx + 1]?.t_sec);
            const tSec = Number.isFinite(tB) ? mix(tA, tB, f) : tA;
            const rawA = trip.rawXy[edgeIdx];
            const rawB = trip.rawXy[edgeIdx + 1];
            const trackPoint = [mix(rawA[0], rawB[0], f), mix(rawA[1], rawB[1], f)];
            onPick(
              { kind: 'video_trip', video_id: trip.route.video_id, route: trip.route, tSec, passIdx: trip.passIdx },
              false,
              false,
              { tSec, passIdx: trip.passIdx, timeMode: this.timeMode },
              trackPoint,
              nearbyVideos,
              worldPoint
            );
            tap = null;
            canvas.style.cursor = 'grab';
            return;
          }
        }
        const picked = this.pickDetail(screenPoint, touch);
        onPick(picked.item, false, false, picked.hitInfo, picked.worldPoint, nearbyVideos, worldPoint);
      }
      tap = null;
      canvas.style.cursor = 'grab';
    };
    canvas.onpointerleave = () => {
      this.tooltip.hidden = true;
      this.setHoverPass(null);
      this.setHoverVideoTrip(null);
    };
    canvas.onkeydown = e => {
      const moves = { ArrowUp: [0, 60], ArrowDown: [0, -60], ArrowLeft: [60, 0], ArrowRight: [-60, 0] };
      if (moves[e.key]) this.zoom(1, [0, 0], moves[e.key]);
      else if (['+', '=', '-'].includes(e.key)) this.zoom(e.key === '-' ? 0.7 : 1.4);
      else return;
      e.preventDefault();
    };
  }
}
