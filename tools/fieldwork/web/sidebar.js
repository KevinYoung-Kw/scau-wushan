/* SPDX-License-Identifier: MIT */
import {
  RATING_RANK, RATING_LABEL, RATING_DESC, ROAD_TIER_LABEL,
  inferRoadTier, segTimeOfDay, segRating, anchorRating, routeTimeOfDay,
  clock, DIRECTION_LABEL as direction, MAX_LANES, passesForTime, getCoverageForTime, mergeSpans,
} from './map.js';

const capture = { walk: '步行', bike: '骑行', fixed_pan: '定点环拍', mixed: '混合' };
const side = { left: '左侧', right: '右侧', front: '前方', back: '后方', inside: '内部' };
const certainty = { observed: '实拍确认', estimated: '估算/地图', unreadable: '看不清待核' };
const basis = { video_frame: '实拍帧', map: '地图', visual_estimate: '目测', occluded_or_dark: '遮挡或昏暗' };
const timeText = { day: '☀️ 白天', night: '🌙 夜晚', mixed: '🌗 日夜混合', all: '🌗 全部' };
const modeTitle = { day: '白天', night: '夜晚', all: '全部时段' };

const SCENERY_GROUPS = [
  { key: 'surface', label: '🛣️ 路面与路缘', categories: new Set(['road_surface', 'elevation']) },
  { key: 'greenery', label: '🌳 绿化与行道树', categories: new Set(['greenery', 'tree_species']) },
  { key: 'lighting', label: '💡 路灯与照明', categories: new Set(['lighting']) },
  { key: 'facility', label: '🚧 路侧设施与入口', categories: new Set(['roadside_facility', 'railing_count', 'entrance']) },
  { key: 'facade', label: '🏢 沿街立面与细部', categories: new Set(['building_mass', 'material', 'signage']) },
];

function el(tag, cls = '', ...content) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  for (const item of content) {
    if (item != null && item !== false) node.append(item);
  }
  return node;
}

function button(cls, click, ...content) {
  const node = el('button', cls, ...content);
  node.type = 'button';
  node.onclick = click;
  return node;
}

const title = text => el('h2', '', text);
const hint = text => el('p', 'sub', text);
const badge = (label, tone = '') => el('span', tone ? `badge ${tone}` : 'badge', label);

function ratingBadge(rating, prefix = '') {
  const key = RATING_LABEL[rating] ? rating : 'uncovered';
  const node = badge(`${prefix}${RATING_LABEL[key]}`, `rating-${key}`);
  node.title = `${RATING_LABEL[key]}：${RATING_DESC[key]}`;
  return node;
}

const tierBadge = tier => badge(ROAD_TIER_LABEL[tier] || '道路', `tier-${tier}`);
const todBadge = tod => badge(timeText[tod] || timeText.day, `tod-${tod}`);
const review = value => value === 'human_verified' ? badge('已核验', 'good') : badge('未核验', 'warm');
const interval = seg => `${clock(seg.t_start, true)}–${clock(seg.t_end, true)}`;
const certaintyTag = key => el('span', `tag cert-${key}`, certainty[key] || key);
const permanenceTag = key => el('span', `tag perm-${key === 'temp' ? 'temp' : 'perm'}`, key === 'temp' ? '临时' : '永久');

function groupForCategory(cat) {
  for (const g of SCENERY_GROUPS) {
    if (g.categories.has(cat)) return g.key;
  }
  return 'facade';
}

export class Inspector {
  constructor(data, bundle, state, actions, local) {
    Object.assign(this, { data, bundle, state, actions, local });
    this.panel = document.getElementById('panel');
    this.drawer = document.getElementById('drawer');
    this.aside = document.getElementById('inspector');
    this.tabs = document.querySelectorAll('[data-tab]');
    this.districts = new Map(data.districts.map(d => [d.id, d.name]));
    this.routes = new Map(bundle.routes.map(r => [r.video_id, r]));
    this.segments = new Map();
    this.editorEnabled = false;
    this.drawer.onclick = () => this.expand(!this.aside.classList.contains('open'));
    for (const tab of this.tabs) tab.onclick = () => this.show(tab.dataset.tab);
    document.getElementById('unmapped-count').textContent = data.unmapped_buildings.all.length;
    this.tab = 'detail';
  }

  setLocal(local) {
    this.local = local;
  }

  replaceBundle(bundle) {
    this.bundle = bundle;
    this.routes = new Map(bundle.routes.map(route => [route.video_id, route]));
    this.refresh();
  }

  setEditorEnabled(enabled) {
    this.editorEnabled = Boolean(enabled);
    this.refresh();
  }

  expand(open) {
    this.aside.classList.toggle('open', open);
    this.drawer.setAttribute('aria-expanded', String(open));
  }

  refresh() {
    const scroll = this.panel.scrollTop;
    this.show(this.tab, false);
    this.panel.scrollTop = scroll;
  }

  show(tab, expand = true) {
    this.tab = tab;
    if (expand) this.expand(true);
    for (const item of this.tabs) item.setAttribute('aria-pressed', String(tab === item.dataset.tab));
    this.panel.replaceChildren();
    this.panel.scrollTop = 0;
    this.current = null;
    if (tab === 'detail') this.detail();
    if (tab === 'routes') this.routeList();
    if (tab === 'unmapped') this.unmapped();
    if (tab === 'gaps') this.gaps();
  }

  renderGallery(videoId, tStart, tEnd, jump, titleText) {
    if (!this.local?.isReady()) return null;
    const frames = this.local.getFrames(videoId, tStart, tEnd, 8);
    if (!frames.length) return null;
    const strip = el('div', 'gallery');
    frames.forEach((frame, idx) => {
      const card = el('div', 'thumb-card');
      const img = document.createElement('img');
      img.loading = 'lazy';
      img.alt = `${titleText} ${clock(frame.t_sec)} 关键帧`;
      this.local.applyImage(img, frame.relpath, () => card.remove());

      const openBtn = button(
        'thumb-open',
        () => this.local.openLightbox(frames, idx, videoId, titleText),
        img,
        el('span', 'thumb-time', clock(frame.t_sec))
      );
      openBtn.title = `点击查看 ${clock(frame.t_sec)} 高清大图`;

      const playBtn = button(
        'thumb-play',
        e => {
          e.stopPropagation();
          jump(frame.t_sec);
        },
        '▶'
      );
      playBtn.title = `从 ${clock(frame.t_sec)} 播放原视频`;
      playBtn.setAttribute('aria-label', `从 ${clock(frame.t_sec)} 播放原视频`);

      card.append(openBtn, playBtn);
      strip.append(card);
    });
    return strip;
  }

  renderAnchors(segment, jump) {
    const anchors = segment.anchors || [];
    if (!anchors.length) return null;
    const box = el('div', 'anchors-list');
    for (const a of anchors) {
      const item = el('div', 'anchor-card');
      const row = button(
        'anchor',
        () => jump(a.t_sec),
        el('b', '', clock(a.t_sec, true)),
        el('span', 'anchor-title', a.label),
        ratingBadge(anchorRating(a, segment)),
        certaintyTag(a.certainty)
      );
      item.append(row);
      if (a.scenery_note) {
        item.append(el('p', 'scenery-note', `🌿 ${a.scenery_note}`));
      }
      box.append(item);
    }
    return box;
  }

  notes(segment, jump) {
    const result = el('div', 'notes');
    const tod = segTimeOfDay(segment);
    if (segment.night_degraded || tod === 'night' || segment.quality !== 'day_clear') {
      const text = tod === 'night' ? '夜景降级记录' : '逆光或晃动降级记录';
      result.append(el('p', 'warning', `⚠ ${text}：仅记路线、建筑体量与光源，细部待白天补拍`));
    }
    if (segment.permanent_summary) {
      result.append(el('p', 'summary-text', segment.permanent_summary));
    }

    if (segment.visible_buildings?.length) {
      const bSection = el('section', 'scenery-group', el('strong', '', '🏛️ 沿途可见楼栋'));
      for (const vb of segment.visible_buildings) {
        const bInfo = this.data.buildings_index[vb.building_id];
        const row = el('p', 'obs-row', certaintyTag(vb.certainty));
        if (bInfo) {
          row.append(button('link', () => this.actions.select(bInfo, true), `${side[vb.side] || ''} · ${vb.name}（${vb.building_id}）`));
        } else {
          row.append(`${side[vb.side] || ''} · ${vb.name}（${vb.building_id}）`);
        }
        bSection.append(row);
      }
      result.append(bSection);
    }

    const bucketed = new Map(SCENERY_GROUPS.map(g => [g.key, []]));
    for (const obs of segment.observations || []) {
      bucketed.get(groupForCategory(obs.category)).push(obs);
    }

    for (const g of SCENERY_GROUPS) {
      const items = bucketed.get(g.key);
      const group = el('section', 'scenery-group', el('strong', '', g.label));
      if (!items.length) {
        group.append(el('span', 'sub', ' 暂无记录'));
      } else {
        for (const item of items) {
          const entry = el('p', 'obs-row');
          if (item.t_sec != null) {
            entry.append(button('link', () => jump(item.t_sec), clock(item.t_sec, true)));
          }
          entry.append(
            certaintyTag(item.certainty),
            permanenceTag(item.permanence),
            el('span', 'obs-detail', item.detail),
            el('small', 'sub obs-basis', `（${basis[item.basis] || item.basis}）`)
          );
          group.append(entry);
        }
      }
      result.append(group);
    }
    return result;
  }

  getRoadSpans(road, mode = this.state.timeMode) {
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
        if (legacyFallback || (!entry && hasMatchRef)) {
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
            label: '整段实拍覆盖',
          }];
        }
      }
    }
    return [...spans].sort((a, b) => a.u0 - b.u0);
  }

  renderRoadPasses(road) {
    const { timeMode, hitInfo } = this.state;
    const passes = passesForTime(this.bundle.road_passes?.[road.segment_key], timeMode);
    if (!passes.length) return null;
    const box = el('section', 'spans-card pass-card', el('h3', '', `本段共 ${passes.length} 趟 · ${modeTitle[timeMode]}`));
    if (hitInfo?.overflow) {
      box.append(hint(`${direction[hitInfo.direction]}另有 ${hitInfo.overflow} 趟折叠，以下列出全部记录。`));
    }
    const rows = [];
    for (const dir of Object.keys(direction)) {
      const group = passes.filter(p => p.direction === dir);
      for (const [idx, pass] of group.entries()) {
        const selected = pass.pass_id === hitInfo?.pass?.pass_id;
        const jump = t => this.actions.route(this.routes.get(pass.video_id), t, true);
        const row = button(
          selected ? 'clip selected' : 'clip',
          () => jump(pass.t_start),
          el('b', '', `${selected ? '选中 · ' : ''}${direction[dir]} ${idx + 1} · ▶ ${interval(pass)}`),
          pass.route_title,
          el('div', 'badges',
            ratingBadge(pass.rating), todBadge(pass.time_of_day),
            idx >= MAX_LANES && badge('地图已折叠')
          )
        );
        row.title = `${pass.label} · 从 ${clock(pass.t_start, true)} 播放`;
        if (selected) {
          box.append(row);
          const span = hitInfo.span;
          if (span && (pass.spans.length > 1 || span.rating !== pass.rating)) {
            box.append(el('div', 'hit-callout',
              ratingBadge(span.rating, '此处'),
              el('span', 'hit-label', span.label),
              button('mini-play', () => jump(span.t_start), `▶ ${interval(span)}`)
            ));
          }
        } else {
          rows.push(row);
        }
      }
    }
    box.append(...rows);
    return box;
  }

  renderRoadSpansSection(road) {
    const mode = this.state.timeMode;
    const spans = this.getRoadSpans(road, mode);
    const box = el('section', 'spans-card', el('h3', '', `单线总览 · 各处最优画质 · ${spans.length} 段`));

    const jumpSpan = s => {
      const route = this.routes.get(s.video_id);
      if (route) this.actions.route(route, s.t_start, true);
    };

    const hitInfo = this.state.hitInfo?.pass ? null : this.state.hitInfo;
    if (hitInfo && Number.isFinite(hitInfo.u)) {
      const pct = Math.round(hitInfo.u * 100);
      const distM = (hitInfo.u * road.length_m).toFixed(0);
      const matched = spans.find(s => hitInfo.u >= s.u0 - 1e-3 && hitInfo.u <= s.u1 + 1e-3) || null;
      const banner = el(
        'div',
        'hit-callout',
        el('strong', '', `📍 当前点击位置（${pct}% · 约 ${distM} m）：`),
        ratingBadge(matched ? matched.rating : 'uncovered')
      );
      if (matched) {
        banner.append(el('span', 'hit-label', matched.label || '实拍区间'));
        if (this.routes.get(matched.video_id)) {
          banner.append(button('mini-play', () => jumpSpan(matched), `▶ ${clock(matched.t_start)}`));
        }
      } else {
        banner.append(el('span', 'sub', '此处尚未覆盖'));
      }
      box.append(banner);
    }

    // Proportional 0% -> 100% visual strip
    const strip = el('div', 'span-strip');
    let cursor = 0;
    for (const s of spans) {
      if (s.u0 > cursor + 1e-3) {
        const gapPart = el('i', 'rating-uncovered');
        gapPart.style.width = `${(s.u0 - cursor) * 100}%`;
        gapPart.title = `${Math.round(cursor * 100)}%–${Math.round(s.u0 * 100)}%：未拍`;
        strip.append(gapPart);
      }
      const part = el('i', `rating-${s.rating}`);
      part.style.width = `${Math.max(0.5, (s.u1 - s.u0) * 100)}%`;
      part.title = `${Math.round(s.u0 * 100)}%–${Math.round(s.u1 * 100)}%（${RATING_LABEL[s.rating]}）：${s.label}`;
      if (this.routes.get(s.video_id)) {
        part.classList.add('clickable');
        part.onclick = () => jumpSpan(s);
      }
      strip.append(part);
      cursor = Math.max(cursor, s.u1);
    }
    if (cursor < 1 - 1e-3) {
      const tailPart = el('i', 'rating-uncovered');
      tailPart.style.width = `${(1 - cursor) * 100}%`;
      tailPart.title = `${Math.round(cursor * 100)}%–100%：未拍`;
      strip.append(tailPart);
    }
    box.append(strip);

    if (!spans.length) {
      box.append(hint(`当前${modeTitle[mode]}视图下，本路 0%–100% 均未覆盖。`));
      return box;
    }

    let coveredRatio = 0;
    for (const s of spans) {
      coveredRatio += Math.max(0, s.u1 - s.u0);
      const isHit = Boolean(hitInfo && hitInfo.u >= s.u0 - 1e-3 && hitInfo.u <= s.u1 + 1e-3);
      const pctRange = `${Math.round(s.u0 * 100)}%–${Math.round(s.u1 * 100)}%`;
      const mRange = `${(s.u0 * road.length_m).toFixed(0)}–${(s.u1 * road.length_m).toFixed(0)} m`;
      const head = el(
        'div',
        'span-head',
        ratingBadge(s.rating),
        mode === 'all' && s.time_of_day ? todBadge(s.time_of_day) : null,
        el('span', 'span-pos', `${pctRange}（${mRange}）`)
      );
      if (this.routes.get(s.video_id)) {
        head.append(button('mini-play', () => jumpSpan(s), `▶ ${clock(s.t_start)} 播放`));
      }
      const row = el(
        'div',
        isHit ? 'span-row active' : 'span-row',
        head,
        el('div', 'span-label', s.label || '实拍区间')
      );
      box.append(row);
    }
    if (coveredRatio < 0.98) {
      const remainPct = Math.max(1, Math.round((1 - Math.min(1, coveredRatio)) * 100));
      box.append(hint(`其余约 ${remainPct}% 路段在${modeTitle[mode]}模式下尚未覆盖。`));
    }
    return box;
  }

  coverage(rawCoverage, roadKey) {
    const cov = getCoverageForTime(rawCoverage, this.state.timeMode);
    const refs = [...cov.route_refs].sort((a, b) => {
      if (roadKey) {
        const am = a.segment_key === roadKey ? 0 : 1;
        const bm = b.segment_key === roadKey ? 0 : 1;
        if (am !== bm) return am - bm;
      }
      return RATING_RANK[a.rating] - RATING_RANK[b.rating];
    });
    const list = el('div', 'clips', el('h3', '', `${modeTitle[this.state.timeMode]}实拍片段 · ${refs.length}`));
    if (!refs.length) {
      list.append(hint(`当前${modeTitle[this.state.timeMode]}视图下暂无 L1 路书记录。`));
      return list;
    }
    for (const ref of refs) {
      const route = this.routes.get(ref.video_id);
      const seg = route?.segments?.[ref.seg_idx];
      if (!route || !seg) continue;
      const jump = t => this.actions.route(route, t, true);
      const clipCard = el('div', 'clip-block');
      const clip = button(
        'clip',
        () => jump(seg.t_start),
        el('b', '', `▶ ${interval(seg)}`),
        route.title,
        el(
          'div',
          'badges',
          ratingBadge(segRating(seg)),
          todBadge(segTimeOfDay(seg)),
          review(seg.review_status),
          badge(direction[seg.road?.direction] || '场地内')
        )
      );
      if (roadKey && seg.road?.segment_key && seg.road.segment_key !== roadKey) {
        clip.append(hint(`同一路编号的其他折线 · ${seg.road.segment_key}`));
      }
      clipCard.append(clip);
      const gallery = this.renderGallery(route.video_id, seg.t_start, seg.t_end, jump, route.title);
      if (gallery) clipCard.append(gallery);
      const anchors = this.renderAnchors(seg, jump);
      if (anchors) clipCard.append(anchors);
      clipCard.append(this.notes(seg, jump));
      list.append(clipCard);
    }
    return list;
  }

  nearbyVideosSection() {
    const items = this.state.nearbyVideos || [];
    const section = el('section', 'nearby-videos', title('15 m 内实拍视频'));
    section.append(hint(items.length + ' 条视频趟次 · 按距离排序，点一项跳到估算秒数'));
    for (const item of items) {
      const row = button('clip nearby-video', () => this.actions.openVideo(item.videoId, item.tSec, { passIdx: item.passIdx, worldPoint: item.worldPoint }));
      row.append(el('b', '', clock(item.tSec, true) + ' · ' + item.title));
      row.append(el('div', 'badges', badge('第 ' + (item.passIdx + 1) + ' 趟 · ' + (direction[item.direction] || '场地内')), ratingBadge(item.rating), review(item.reviewStatus), badge(item.distance.toFixed(1) + ' m')));
      section.append(row);
    }
    return section;
  }

  detail() {
    const { feature, filtered, timeMode, primaryOnly } = this.state;
    if (this.state.nearbyVideos?.length) this.panel.append(this.nearbyVideosSection());
    if (!feature) {
      const { label, roads, buildings, byRating, gapBuildings, routes } = filtered;
      const metrics = el('div', 'metrics five');
      for (const key of ['excellent', 'good', 'fair', 'poor', 'uncovered']) {
        metrics.append(el('div', `metric-${key}`, el('strong', '', String(byRating[key])), RATING_LABEL[key]));
      }
      const fixed = buildings.filter(b => b.exterior_status === '独立外模').length;
      const roadKind = primaryOnly ? '主要道路' : '登记道路';
      this.panel.append(
        title(`${label} · ${modeTitle[timeMode]}概览`),
        hint(`当前统计 ${roads.length} 条${roadKind}、${buildings.length} 栋建筑（其中 ${fixed} 栋有独立外模）。`),
        metrics,
        el('p', 'guide', this.state.viewMode === 'passes'
          ? '每条线代表一趟实拍。悬停可看整条视频路线，点线或 +N 查看本段全部趟次，点时间跳播。'
          : '点道路查看各处最优画质与周边景色，点楼栋查看实拍时间与关键帧。'),
        button('jump', () => this.show('routes'), `浏览 ${routes.length} 条${modeTitle[timeMode]}路线 ›`),
        button('jump', () => this.show('gaps'), `查看出拍清单（${gapBuildings.length} 栋优先楼）›`)
      );
      if (!this.bundle.routes.length) this.panel.append(hint('尚未收录 L1 路书，仍可查阅地图和规划出拍。'));
      return;
    }

    this.panel.append(button('link back-link', () => this.actions.select(null), '‹ 返回概览'));
    if (feature.segment_key) {
      const r = feature;
      const area = this.districts.get(r.district_id) || '校外衔接路';
      const coAreas = r.co_districts?.length
        ? `（协同：${r.co_districts.map(d => this.districts.get(d)).join('、')}）`
        : '';
      const tier = inferRoadTier(r);
      const spans = this.getRoadSpans(r, timeMode);
      let roadBest = 'uncovered';
      for (const s of spans) {
        if (RATING_RANK[s.rating] < RATING_RANK[roadBest]) roadBest = s.rating;
      }
      if (roadBest === 'uncovered') {
        const cov = getCoverageForTime(this.bundle.road_coverage[r.osm_id], timeMode);
        if (cov.route_refs.some(ref => !ref.segment_key || ref.segment_key === r.segment_key)) {
          roadBest = cov.best_rating;
        }
      }
      const widthText = Number.isFinite(r.width_m) && r.width_m > 0 ? `实宽 ${r.width_m.toFixed(1)} m` : '实宽待核';
      const lengthText = Number.isFinite(r.length_m) ? `线长 ${r.length_m.toFixed(1)} m` : '长度待核';

      this.panel.append(
        el('div', 'dossier-head',
          title(r.name),
          el('div', 'badges',
            tierBadge(tier),
            ratingBadge(roadBest, `${modeTitle[timeMode]}最优：`),
            badge(r.primary_in_csv ? '登记主段' : '跨界延伸')
          ),
          hint(`${area}${coAreas} · ${widthText} · ${lengthText}`),
          el('code', '', `OSM ${r.osm_id} · ${r.segment_key} · ${r.highway}`)
        ),
        button('primary streetview-open', () => this.actions.streetview(r, this.state.hitInfo), '🧭 查看此道路街景')
      );
      if (this.state.viewMode === 'passes') {
        const passCard = this.renderRoadPasses(r);
        if (passCard) this.panel.append(passCard);
      }
      this.panel.append(
        this.renderRoadSpansSection(r),
        el('p', 'guide', `建模待办 · ${r.todo || '暂无'}`),
        this.coverage(this.bundle.road_coverage_by_segment?.[r.segment_key] || this.bundle.road_coverage[r.osm_id], r.segment_key)
      );
      return;
    }

    const ids = feature.building_ids || [feature.id];
    if (feature.poly_id != null) {
      this.panel.append(hint(`${ids.length > 1 ? '共享轮廓' : '底图轮廓'} ${feature.poly_id} · ${ids.length} 栋`));
    }
    for (const id of ids) {
      const b = this.data.buildings_index[id];
      const bCov = getCoverageForTime(this.bundle.building_coverage[id], timeMode);
      const card = el(
        'article',
        'card',
        title(b.name),
        hint(`${id} · ${b.district_name}`),
        el('div', 'badges',
          badge(b.exterior_status),
          ratingBadge(bCov.best_rating, `${modeTitle[timeMode]}：`),
          b.version ? badge(b.version) : null
        )
      );
      if (b.trial_note) card.append(hint(`试装 · ${b.trial_note}`));
      if (b.audit_note) card.append(hint(`核对 · ${b.audit_note}`));
      if (b.next_step) card.append(el('p', 'guide', `证据与下一步 · ${b.next_step}`));
      this.panel.append(card, this.coverage(this.bundle.building_coverage[id]));
    }
  }

  routeList() {
    const { filtered, timeMode } = this.state;
    const route = this.actions.activeRoute();
    const list = filtered.allRoutes || filtered.routes;
    this.panel.append(title(filtered.label + ' · ' + list.length + ' 条视频'));
    if (!list.length) this.panel.append(hint(`当前${modeTitle[timeMode]}范围尚未收录 L1 路书。`));
    this.segments = new Map();

    for (const r of list) {
      const rTod = routeTimeOfDay(r);
      const visibleSegs = timeMode === 'all'
        ? r.segments
        : r.segments.filter(s => segTimeOfDay(s) === timeMode);
      let bestRouteRating = 'uncovered';
      for (const s of (visibleSegs.length ? visibleSegs : r.segments)) {
        const sr = segRating(s);
        if (RATING_RANK[sr] < RATING_RANK[bestRouteRating]) bestRouteRating = sr;
      }
      const startSec = visibleSegs[0]?.t_start ?? 0;
      const routeButton = button(
        'route-card',
        () => this.actions.route(r, startSec, false),
        el('strong', '', r.title),
        hint(`${r.districts.map(d => this.districts.get(d)).join('、')} · ${r.captured_month} · ${capture[r.capture_mode]} · ${clock(r.duration_sec)}`),
        el('div', 'badges',
          todBadge(rTod),
          ratingBadge(bestRouteRating, '最高：'),
          review(r.review_status),
          r.physics_anomalies?.length ? badge('⚠ ' + r.physics_anomalies.length + ' 断跳', 'warm') : null
        )
      );
      routeButton.setAttribute('aria-pressed', String(r === route));
      const actions = el('div', 'editor-route-actions');
      actions.append(button('primary', () => this.actions.openVideo(r.video_id, startSec, { passIdx: r.passes?.[0]?.pass_idx ?? 0 }), '▶ 进入一镜到底街景'));
      const edit = button('editor-route-button', () => this.actions.editRoute(r), '✏️ 拉线纠偏');
      edit.dataset.videoId = r.video_id;
      edit.hidden = !this.editorEnabled;
      actions.append(edit);
      this.panel.append(routeButton, actions);

      if (r !== route) continue;
      if (r.gps_anchor_note) this.panel.append(hint(r.gps_anchor_note));
      for (const seg of visibleSegs) {
        const jump = t => this.actions.route(r, t, true);
        const name = seg.road?.road_name || '场地内';
        const roadObj = seg.road ? this.data.roads.find(item => item.segment_key === seg.road.segment_key) : null;
        const card = el(
          'article',
          'segment',
          button(
            'clip',
            () => jump(seg.t_start),
            el('b', '', `▶ ${interval(seg)}`),
            `${name} ${direction[seg.road?.direction] || ''}`,
            el('div', 'badges',
              ratingBadge(segRating(seg)),
              todBadge(segTimeOfDay(seg)),
              roadObj ? tierBadge(inferRoadTier(roadObj)) : null,
              review(seg.review_status)
            )
          )
        );
        const gallery = this.renderGallery(r.video_id, seg.t_start, seg.t_end, jump, r.title);
        if (gallery) card.append(gallery);
        const anchors = this.renderAnchors(seg, jump);
        if (anchors) card.append(anchors);
        card.append(this.notes(seg, jump));
        this.segments.set(seg, card);
        this.panel.append(card);
      }
    }
    this.sync(this.state.segment);
  }

  sync(segment) {
    if (this.tab !== 'routes') return;
    const card = this.segments.get(segment);
    if (this.current === card) return;
    this.current?.classList.remove('current');
    this.current = card;
    if (card) {
      card.classList.add('current');
      card.scrollIntoView({ block: 'nearest' });
    }
  }

  unmapped() {
    const { filtered, feature, district, timeMode } = this.state;
    const { by_district: groups } = this.data.unmapped_buildings;
    const count = filtered.buildings.filter(b => b.poly_id == null).length;
    this.panel.append(
      title(`未定位楼栋 · ${count} 栋`),
      hint(`暂缺底图轮廓（当前按${modeTitle[timeMode]}筛选实拍记录）。点楼名看档案，点时间播实拍。`)
    );
    if (this.state.nearbyVideos?.length) this.panel.append(this.nearbyVideosSection());
    let target;
    for (const { id, name } of this.data.districts) {
      if (district && district !== id) continue;
      const ids = groups[id] || [];
      const group = el('details', 'group', el('summary', '', `${name} · ${ids.length} 栋`));
      group.open = Boolean(district) || ids.includes(feature?.id);
      if (!ids.length) group.append(hint('本区楼栋均已有轮廓。'));
      for (const bid of ids) {
        const b = this.data.buildings_index[bid];
        const cov = getCoverageForTime(this.bundle.building_coverage[bid], timeMode);
        const row = el(
          'div',
          'building-row',
          button('building', () => this.actions.select(b), `${bid} · ${b.name}`),
          el('div', 'badges', badge(b.exterior_status), ratingBadge(cov.best_rating))
        );
        for (const ref of cov.route_refs) {
          const route = this.routes.get(ref.video_id);
          if (!route) continue;
          row.append(
            button(
              'anchor',
              () => this.actions.route(route, ref.t_start, true),
              `▶ ${interval(ref)} · ${RATING_LABEL[ref.rating]} · ${route.title}`
            )
          );
        }
        if (feature === b) {
          target = row;
          row.classList.add('current');
        }
        group.append(row);
      }
      this.panel.append(group);
    }
    if (target) target.scrollIntoView({ block: 'nearest' });
  }

  roadGapRating(road, mode) {
    const spans = this.getRoadSpans(road, mode);
    if (spans.length) {
      if (spans.some(s => s.rating === 'poor')) return 'poor';
      if (spans.some(s => s.rating === 'fair')) return 'fair';
      return spans[0].rating;
    }
    return getCoverageForTime(this.bundle.road_coverage[road.osm_id], mode).best_rating;
  }

  gaps() {
    const { filtered, timeMode, primaryOnly } = this.state;
    const { label, allLogicalRoads, gapBuildings } = filtered;
    const primaryRoads = allLogicalRoads.filter(r => inferRoadTier(r) === 'primary');
    const minorRoads = allLogicalRoads.filter(r => inferRoadTier(r) !== 'primary');

    const priPoor = primaryRoads.filter(r => this.roadGapRating(r, timeMode) === 'poor');
    const priFair = primaryRoads.filter(r => this.roadGapRating(r, timeMode) === 'fair');
    const priUncovered = primaryRoads.filter(r => this.roadGapRating(r, timeMode) === 'uncovered');

    const sections = [
      ['主路 · 差（须重拍）', priPoor],
      ['主路 · 中（待补细节）', priFair],
      ['主路 · 未拍', priUncovered],
    ];
    if (!primaryOnly) {
      const minorReshoot = minorRoads.filter(r => ['poor', 'fair'].includes(this.roadGapRating(r, timeMode)));
      const minorUncovered = minorRoads.filter(r => this.roadGapRating(r, timeMode) === 'uncovered');
      sections.push(
        ['次要路与步道 · 差或中（待补拍）', minorReshoot],
        ['次要路与步道 · 未拍', minorUncovered]
      );
    }
    sections.push(['优先楼栋（无独立外模且缺优质实拍）', gapBuildings]);

    const headingText = `${label} · ${modeTitle[timeMode]}${primaryOnly ? '主路' : ''}出拍清单`;
    const markdown = [`# ${headingText}`];
    this.panel.append(
      title(headingText),
      hint(primaryOnly
        ? '已开启「只看主要道路」：优先补齐 208 条主路中的差评重拍、中评待补与未拍骨架，以及无独立外模楼栋。'
        : '按主路差评 → 主路中评 → 主路未拍 → 次要路 → 优先楼栋排序。点任意条目可在地图定位。'),
      button('primary', () => this.copy(markdown.join('\n')), '复制 Markdown 出拍清单')
    );

    let openedFirst = false;
    for (const [secName, items] of sections) {
      const heading = `${secName} · ${items.length}`;
      const group = el('details', 'group', el('summary', '', heading));
      if (!openedFirst && items.length > 0) {
        group.open = true;
        openedFirst = true;
      }
      markdown.push('', `## ${heading}`);
      if (!items.length) {
        group.append(hint('当前项已清零。'));
      }
      for (const item of items) {
        const district = this.districts.get(item.district_id);
        const info = item.segment_key
          ? `${ROAD_TIER_LABEL[inferRoadTier(item)]} · 宽 ${item.width_m}m · 长 ${item.length_m}m · OSM ${item.osm_id}`
          : `${item.id} · ${item.exterior_status}${item.poly_id == null ? ' · 未定位' : ''}`;
        const line = `${district} · ${item.name}（${info}）`;
        markdown.push(`- [ ] ${line}`);
        group.append(button('gap-item', () => this.actions.select(item, true), line));
      }
      this.panel.append(group);
    }
  }

  async copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      this.actions.notify('已复制出拍清单。');
    } catch {
      const area = this.panel.querySelector('textarea') || el('textarea', 'copy-fallback');
      area.value = text;
      area.readOnly = true;
      area.setAttribute('aria-label', '手动复制出拍清单');
      this.panel.querySelector('.primary').after(area);
      area.focus();
      area.select();
      this.actions.notify('浏览器没有开放剪贴板，请手动复制已选中的清单。');
    }
  }
}
