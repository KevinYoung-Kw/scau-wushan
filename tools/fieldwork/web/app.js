/* SPDX-License-Identifier: MIT */
import {
  CampusMap, clock, positionAt, RATING_LABEL, RATING_RANK, RATING_COLORS, ROAD_TIER_LABEL,
  inferRoadTier, segRating, routeTimeOfDay, routeMatchesTime, getCoverageForTime,
} from './map.js';
import { Inspector } from './sidebar.js';
import { LocalMount } from './local_mount.js';
import { CompareWorkbench } from './compare.js';
import { StreetviewWorkbench } from './streetview.js';

const $ = id => document.getElementById(id);
const modePrefix = { day: '白天', night: '夜晚', all: '全部' };

let toastTimer;
function notify(text) {
  clearTimeout(toastTimer);
  $('toast').textContent = text;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4500);
}

function createApp(data, bundle) {
  const state = {
    district: '',
    timeMode: 'day',
    viewMode: 'passes',
    mapView: 'video',
    nearbyVideos: [],
    primaryOnly: false,
    priority: false,
    inspectorOpen: false,
    guideDismissed: false,
    route: null,
    segment: null,
    feature: null,
    hitInfo: null,
    t: 0,
    filtered: null,
  };

  const mainEl = document.querySelector('main');
  const moreToggle = $('more-toggle');
  const morePanel = $('more-panel');
  const moreDot = $('more-dot');
  const inspectorToggle = $('inspector-toggle');
  const mapGuide = $('map-guide');
  const videoPicker = $('video-picker');
  const videoSolo = $('video-solo');
  const openStreetviewRouteBtn = $('open-streetview-route');
  let editorConfig = null;
  let editorInstance = null;

  const polygons = new Map(data.buildings_geo.map(p => [p.poly_id, p]));
  const districts = new Map(data.districts.map(d => [d.id, d]));
  const routesById = new Map(bundle.routes.map(r => [r.video_id, r]));
  const map = new CampusMap(data, bundle, (item, focus, search, hitInfo, worldPoint, nearbyVideos, clickWorldPoint) => {
    select(item, focus, search, hitInfo, worldPoint, nearbyVideos, clickWorldPoint);
  });

  function hideGuide() {
    if (state.guideDismissed) return;
    state.guideDismissed = true;
    mapGuide.hidden = true;
  }

  function setMoreOpen(open) {
    morePanel.hidden = !open;
    moreToggle.setAttribute('aria-expanded', String(open));
  }

  function updateMoreDot() {
    const active = Boolean(state.district || state.primaryOnly || state.priority || local.isReady());
    moreDot.hidden = !active;
  }

  function setInspectorOpen(open) {
    state.inspectorOpen = Boolean(open);
    mainEl.classList.toggle('inspector-open', state.inspectorOpen);
    inspectorToggle.setAttribute('aria-expanded', String(state.inspectorOpen));
    inspectorToggle.textContent = state.inspectorOpen ? '📋 收起详细档案栏' : '📋 展开详细档案栏';
    if (!state.inspectorOpen) inspector.expand(false);
  }

  const local = new LocalMount({
    notify,
    onPlay: pauseAnimation,
    onSeek: t => seek(t, false),
    onChange: () => {
      updateMoreDot();
      inspector.refresh();
      streetview.refreshMedia();
    },
    onJumpVideo: (videoId, t) => {
      const route = routesById.get(videoId);
      if (!route) return;
      if (!routeMatchesTime(route, state.timeMode)) {
        setTimeMode('all', false);
      }
      openRoute(route, t, true);
    },
  });

  const compare = new CompareWorkbench({
    map,
    notify,
    onBeforeOpen: () => {
      hideGuide();
      setMoreOpen(false);
      setInspectorOpen(false);
      streetview.close();
      pause();
    },
  });

  const streetview = new StreetviewWorkbench({
    map, routesById, local, compare, notify,
    onBeforeOpen: () => {
      hideGuide();
      setMoreOpen(false);
      if (editorInstance?.isOpen?.()) editorInstance.close?.();
      if (compare.open) compare.setOpen(false);
      if (state.route) closeRoute(false);
      setInspectorOpen(false);
    },
    onTimeChange: (videoId, tSec) => {
      const route = routesById.get(videoId);
      if (!route) return;
      state.route = route;
      state.t = tSec;
      map.setVideoCursor(videoId, tSec);
      syncEditToolbar();
      syncVideoSwitcher();
    },
    onClose: () => {
      state.route = null;
      state.segment = null;
      state.feature = null;
      state.hitInfo = null;
      map.setSoloVideo(false);
      map.setVideoCursor(null);
      syncEditToolbar();
      syncVideoSwitcher();
      if (inspector.tab === 'routes') inspector.refresh();
    },
  });

  function showStreetview(item, hitInfo, worldPoint) {
    hideGuide();
    setMoreOpen(false);
    setInspectorOpen(false);
    return streetview.openAt(item, hitInfo, worldPoint);
  }

  const inspector = new Inspector(data, bundle, state, {
    select, route: openRoute, notify, streetview: showStreetview, openVideo, editRoute,
    activeRoute: () => streetview.open ? streetview.target?.route : state.route,
  }, local);

  moreToggle.onclick = () => setMoreOpen(morePanel.hidden);
  inspectorToggle.onclick = () => {
    const next = !state.inspectorOpen;
    setInspectorOpen(next);
    if (next) {
      inspector.show(inspector.tab || 'detail', true);
      setMoreOpen(false);
    }
  };
  $('inspector-close').onclick = () => setInspectorOpen(false);

  $('streetview-toggle').onclick = () => {
    setMoreOpen(false);
    if (streetview.open) streetview.close();
    else if (state.feature?.segment_key) showStreetview(state.feature, state.hitInfo);
    else if (state.route) {
      hideGuide();
      setInspectorOpen(false);
      streetview.openRoute(state.route, state.t);
    } else showStreetview();
  };

  const input = $('search'), results = $('results'), scrub = $('scrub');
  const timeButtons = document.querySelectorAll('#time-mode [data-time]');
  const viewButtons = document.querySelectorAll('#view-mode [data-view]');
  const mapViewButtons = document.querySelectorAll('#map-view-mode [data-map-view]');
  const rail = new Map();
  let animation = 0, lastFrame = 0, lastMediaSeek = 0;

  function computeScope(id) {
    const matches = item => !id || item.district_id === id;
    const allLogicalRoads = data.roads.filter(r => r.primary_in_csv && matches(r));
    const roads = state.primaryOnly
      ? allLogicalRoads.filter(r => inferRoadTier(r) === 'primary')
      : allLogicalRoads;
    const buildings = Object.values(data.buildings_index).filter(matches);
    const byRating = { excellent: 0, good: 0, fair: 0, poor: 0, uncovered: 0 };
    let coveredM = 0, totalM = 0;

    for (const r of roads) {
      totalM += r.length_m;
      const rating = getCoverageForTime(bundle.road_coverage[r.osm_id], state.timeMode).best_rating;
      byRating[rating] = (byRating[rating] || 0) + 1;
      if (rating !== 'uncovered') coveredM += r.length_m;
    }

    const gapBuildings = buildings.filter(b => {
      if (b.exterior_status === '独立外模') return false;
      const br = getCoverageForTime(bundle.building_coverage[b.id], state.timeMode).best_rating;
      return br !== 'excellent' && br !== 'good';
    });

    const districtRoutes = bundle.routes.filter(r => !id || r.districts.includes(id));
    const routes = districtRoutes.filter(r => routeMatchesTime(r, state.timeMode));
    const routeCounts = {
      day: districtRoutes.filter(r => routeMatchesTime(r, 'day')).length,
      night: districtRoutes.filter(r => routeMatchesTime(r, 'night')).length,
      all: districtRoutes.length,
    };

    return {
      label: districts.get(id)?.name || '五山全校',
      allLogicalRoads,
      roads,
      buildings,
      byRating,
      coveredCount: roads.length - byRating.uncovered,
      coveredM,
      totalM,
      gapBuildings,
      routes,
      allRoutes: districtRoutes,
      routeCounts,
    };
  }

  for (const { id, name } of [{ id: '', name: '全校十区' }, ...data.districts]) {
    if (id) $('district').add(new Option(name, id));
    const btn = document.createElement('button');
    btn.type = 'button';
    const count = document.createElement('small');
    btn.append(name, count);
    btn.onclick = () => setDistrict(id);
    $('districts').append(btn);
    rail.set(id, { button: btn, count });
  }

  function updateTimelineBand(route) {
    if (!route || !route.duration_sec) return;
    const palette = RATING_COLORS[state.timeMode === 'night' ? 'night' : 'day'];
    const colors = [];
    const percent = time => `${100 * time / route.duration_sec}%`;
    for (const seg of route.segments) {
      const color = palette[segRating(seg)] || palette.uncovered;
      colors.push(`${color} ${percent(seg.t_start)}`, `${color} ${percent(seg.t_end)}`);
    }
    if (colors.length) {
      scrub.style.setProperty('--band', `linear-gradient(to right, ${colors.join(', ')})`);
    }
  }

  function applyState({ fitDistrict = false, preserveScroll = false } = {}) {
    document.documentElement.dataset.theme = state.timeMode === 'night' ? 'night' : 'day';
    const current = computeScope(state.district);
    state.filtered = current;

    $('count-day').textContent = String(current.routeCounts.day);
    $('count-night').textContent = String(current.routeCounts.night);
    $('count-all').textContent = String(current.routeCounts.all);
    for (const btn of timeButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.time === state.timeMode));
    }
    for (const btn of viewButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.view === state.viewMode));
    }
    $('pass-legend').hidden = state.viewMode !== 'passes' || state.mapView !== 'coverage';
    $('video-legend').hidden = state.mapView !== 'video';
    $('coverage-legend').hidden = state.mapView !== 'coverage';
    for (const btn of mapViewButtons) btn.setAttribute('aria-pressed', String(btn.dataset.mapView === state.mapView));
    $('primary-roads').setAttribute('aria-pressed', String(state.primaryOnly));
    $('priority').setAttribute('aria-pressed', String(state.priority));
    updateMoreDot();

    const prefix = modePrefix[state.timeMode];
    const kind = state.primaryOnly ? '主路' : '道路';
    const { coveredCount, roads, byRating, coveredM, totalM } = current;
    $('stats').textContent = `${prefix}${kind} ${coveredCount}/${roads.length} · 很好 ${byRating.excellent} · 好 ${byRating.good} · 中 ${byRating.fair} · 差 ${byRating.poor}`;
    $('stats').title = `已覆盖 ${(coveredM / 1000).toFixed(1)} / ${(totalM / 1000).toFixed(1)} km`;

    const denom = roads.length || 1;
    $('bar-excellent').style.width = `${100 * byRating.excellent / denom}%`;
    $('bar-good').style.width = `${100 * byRating.good / denom}%`;
    $('bar-fair').style.width = `${100 * byRating.fair / denom}%`;
    $('bar-poor').style.width = `${100 * byRating.poor / denom}%`;

    $('districts-sub').textContent = `${state.timeMode === 'all' ? '综合' : prefix}已拍 / ${state.primaryOnly ? '主要道路' : '登记道路'}`;
    for (const [key, { button, count }] of rail) {
      const s = key === state.district ? current : computeScope(key);
      count.textContent = `${s.coveredCount}/${s.roads.length}`;
      button.setAttribute('aria-pressed', String(key === state.district));
    }

    if (state.route && !streetview.open) {
      if (!routeMatchesTime(state.route, state.timeMode)) {
        closeRoute(false);
      } else {
        updateTimelineBand(state.route);
      }
    }

    if ((state.hitInfo?.pass || state.hitInfo?.overflow) &&
        (state.viewMode !== 'passes' || state.hitInfo.timeMode !== state.timeMode ||
         (state.primaryOnly && inferRoadTier(state.feature) !== 'primary'))) {
      const u = state.hitInfo.u;
      state.hitInfo = Number.isFinite(u) ? { u, timeMode: state.timeMode } : null;
      if (!streetview.open) map.select(state.feature);
    } else if (state.hitInfo) {
      state.hitInfo = { ...state.hitInfo, timeMode: state.timeMode };
    }

    map.setMapView(state.mapView);
    map.filter(
      state.district,
      state.priority,
      new Set(current.gapBuildings.map(b => b.id)),
      state.timeMode,
      state.primaryOnly,
      state.viewMode
    );
    if (fitDistrict && !streetview.open) map.fitBBox(districts.get(state.district)?.bbox);

    renderVideoPickerOptions();

    if (preserveScroll) inspector.refresh();
    else inspector.show(inspector.tab, false);
  }

  function setTimeMode(mode, refresh = true) {
    if (!['day', 'night', 'all'].includes(mode) || state.timeMode === mode) return;
    state.timeMode = mode;
    if (refresh) {
      applyState({ fitDistrict: false, preserveScroll: true });
      streetview.changeTime();
    }
  }

  function setDistrict(id) {
    if (state.route) closeRoute(false);
    if (streetview.open) streetview.close();
    state.feature = null;
    state.hitInfo = null;
    map.select(null);
    state.district = $('district').value = id;
    input.value = '';
    results.hidden = true;
    applyState({ fitDistrict: true, preserveScroll: false });
  }

  function select(item, focus = false, search = false, hitInfo = null, worldPoint = null, nearbyVideos = [], clickWorldPoint = null) {
    state.nearbyVideos = nearbyVideos || [];
    if (item?.kind === 'video_trip') {
      openVideo(item.video_id, item.tSec, { passIdx: item.passIdx, worldPoint });
      return;
    }
    if (item?.kind === 'route_track') { showStreetview(item, hitInfo, worldPoint); return; }
    const building = item?.exterior_status;
    const unmapped = building && item.poly_id == null;
    const feature = building && !unmapped ? polygons.get(item.poly_id) : item;
    if (!feature) {
      state.feature = null; state.hitInfo = null; map.select(null);
      if (state.nearbyVideos.length) { setInspectorOpen(true); inspector.show('detail', false); }
      else if (state.inspectorOpen) inspector.show('detail', false);
      return;
    }
    const isCoveredRoadClick = state.mapView === 'coverage' && Boolean(
      hitInfo?.pass ||
      (state.viewMode === 'summary' && hitInfo?.span && hitInfo.span.rating !== 'uncovered')
    );
    if (feature.segment_key && !search && (streetview.open || isCoveredRoadClick)) {
      state.feature = feature;
      state.hitInfo = hitInfo;
      if (showStreetview(feature, hitInfo, worldPoint || clickWorldPoint) !== false) return;
    }
    state.feature = feature;
    state.hitInfo = feature.segment_key ? hitInfo : null;
    map.select(feature, focus, worldPoint || clickWorldPoint, hitInfo);
    setInspectorOpen(true);
    inspector.show(unmapped && search ? 'unmapped' : 'detail', true);
  }

  function suggest() {
    const query = input.value.trim().toLowerCase();
    results.replaceChildren(); results.hidden = !query;
    if (!query) return;
    const todText = { day: '白天', night: '夜晚', mixed: '日夜混合' };
    let totalShown = 0;
    const routeMatches = bundle.routes.filter(route => route.title?.toLowerCase().includes(query) || route.video_id?.toLowerCase().includes(query));
    for (const route of routeMatches.slice(0, 12)) {
      const row = document.createElement('button'); row.type = 'button';
      const description = document.createElement('small');
      description.textContent = '视频 · ' + clock(route.duration_sec) + ' · ' + (todText[routeTimeOfDay(route)] || '白天') + ' · ' + (route.review_status === 'human_verified' ? '已核验' : '未核验');
      row.append(route.title, description);
      row.onclick = () => { results.hidden = true; input.value = route.title; hideGuide(); selectVideo(route.video_id, 0); };
      results.append(row); totalShown++;
    }
    const allBuildings = Object.values(data.buildings_index).filter(item => !state.district || item.district_id === state.district);
    const allRoads = [...data.roads, ...(data.context_roads_nearby || [])].filter(item => !state.district || !item.district_id || item.district_id === state.district);
    const matches = [...allBuildings, ...allRoads].filter(item => [item.name, item.id, item.osm_id, item.segment_key, item.poly_id].some(value => value != null && String(value).toLowerCase().includes(query)));
    for (const item of matches.slice(0, Math.max(0, 50 - totalShown))) {
      const row = document.createElement('button'); row.type = 'button';
      const description = document.createElement('small');
      let info;
      if (item.segment_key) {
        const rating = getCoverageForTime(bundle.road_coverage[String(item.osm_id)], state.timeMode).best_rating;
        info = '道路 · OSM ' + item.osm_id + ' · ' + RATING_LABEL[rating];
      } else {
        const cov = getCoverageForTime(bundle.building_coverage[item.id], state.timeMode);
        info = item.id + ' · ' + (item.poly_id == null ? '未定位' : item.exterior_status) + ' · ' + RATING_LABEL[cov.best_rating];
      }
      description.textContent = (districts.get(item.district_id)?.name || '校外衔接路') + ' · ' + info;
      row.append(item.name || String(item.osm_id), description);
      row.onclick = () => { results.hidden = true; input.value = item.name || String(item.osm_id); select(item, true, true); };
      results.append(row); totalShown++;
    }
    if (!totalShown) results.textContent = '当前范围内没有匹配结果';
  }

  for (const btn of timeButtons) {
    btn.onclick = () => setTimeMode(btn.dataset.time, true);
  }
  for (const btn of mapViewButtons) {
    btn.onclick = () => { state.mapView = btn.dataset.mapView; applyState({ preserveScroll: true }); };
  }

  for (const btn of viewButtons) {
    btn.onclick = () => {
      if (state.viewMode === btn.dataset.view) return;
      state.viewMode = btn.dataset.view;
      applyState({ preserveScroll: true });
      if (streetview.open) map.invalidate();
    };
  }

  $('primary-roads').onclick = () => {
    state.primaryOnly = !state.primaryOnly;
    applyState({ fitDistrict: false, preserveScroll: true });
  };

  $('priority').onclick = () => {
    state.priority = !state.priority;
    $('priority').setAttribute('aria-pressed', String(state.priority));
    updateMoreDot();
    map.filter(
      state.district,
      state.priority,
      new Set(state.filtered.gapBuildings.map(b => b.id)),
      state.timeMode,
      state.primaryOnly
    );
    if (state.priority && !streetview.open) {
      setInspectorOpen(true);
      inspector.show('gaps', true);
    }
  };

  input.onfocus = input.oninput = suggest;
  $('search-box').onkeydown = e => {
    if (e.isComposing || results.hidden) return;
    if (e.key === 'Escape') { input.focus(); results.hidden = true; }
    if (e.key === 'Enter' && e.target === input) results.querySelector('button')?.click();
    if (e.key === 'Enter' && e.target !== input) {
      e.target.click();
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const item = e.key === 'ArrowDown'
        ? (e.target === input ? results.querySelector('button') : e.target.nextElementSibling)
        : e.target.previousElementSibling;
      (item?.tagName === 'BUTTON' ? item : input).focus();
    }
  };

  const dismiss = e => {
    if (!$('search-box').contains(e.target)) results.hidden = true;
    if (!$('more-menu').contains(e.target)) setMoreOpen(false);
  };
  document.addEventListener('pointerdown', dismiss);
  document.addEventListener('focusin', dismiss);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !morePanel.hidden) {
      e.preventDefault();
      setMoreOpen(false);
      moreToggle.focus();
    }
  });

  $('district').onchange = e => setDistrict(e.target.value);
  $('plus').onclick = () => map.zoom(1.45);
  $('minus').onclick = () => map.zoom(1 / 1.45);
  $('reset').onclick = () => setDistrict('');
  // Start with legend collapsed so the full-screen map feels crisp and uncluttered.
  $('legend').open = false;

  function activeRoute() {
    return (streetview.open ? streetview.target?.route : null) || state.route || null;
  }

  function videoOptionLabel(route) {
    const tod = routeTimeOfDay(route);
    const icon = tod === 'night' ? '🌙' : tod === 'mixed' ? '🌗' : '☀️';
    return `${icon} ${route.title || route.video_id} · ${clock(route.duration_sec)}`;
  }

  function syncVideoSwitcher() {
    const current = activeRoute();
    const activeId = current?.video_id || '';
    if (videoPicker) {
      if (videoPicker.value !== activeId) videoPicker.value = activeId;
      videoPicker.title = current
        ? `当前视频：${videoOptionLabel(current)}`
        : `快速切换实拍视频（共 ${bundle.routes.length} 条）`;
    }
    if (videoSolo) {
      const hasActive = Boolean(activeId);
      videoSolo.hidden = !hasActive;
      const soloOn = hasActive && Boolean(map.soloActiveVideo);
      videoSolo.setAttribute('aria-pressed', String(soloOn));
      videoSolo.title = soloOn
        ? '当前仅显示选中视频，点击恢复显示全部路线'
        : '隐藏其他路线，仅在地图显示当前选中视频';
    }
  }

  function renderVideoPickerOptions() {
    if (!videoPicker) return;
    const allRoutes = bundle.routes || [];
    const matchedIds = new Set((state.filtered?.routes || []).map(r => r.video_id));
    const matched = [];
    const others = [];
    for (const route of allRoutes) {
      if (matchedIds.has(route.video_id)) matched.push(route);
      else others.push(route);
    }
    const frag = document.createDocumentFragment();
    frag.append(new Option(`🎬 全部视频 (${allRoutes.length})`, ''));
    if (matched.length) {
      const group = document.createElement('optgroup');
      group.label = `当前筛选 (${matched.length})`;
      for (const route of matched) {
        group.append(new Option(videoOptionLabel(route), route.video_id));
      }
      frag.append(group);
    }
    if (others.length) {
      const group = document.createElement('optgroup');
      group.label = `其他时段/片区 (${others.length})`;
      for (const route of others) {
        group.append(new Option(videoOptionLabel(route), route.video_id));
      }
      frag.append(group);
    }
    videoPicker.replaceChildren(frag);
    syncVideoSwitcher();
  }

  if (videoPicker) {
    videoPicker.onchange = () => {
      const videoId = videoPicker.value;
      if (!videoId) {
        if (streetview.open) streetview.close();
        else closeRoute(true);
        return;
      }
      const route = routesById.get(videoId);
      if (!route) return;
      hideGuide();
      setMoreOpen(false);
      state.nearbyVideos = [];
      if (streetview.open) {
        if (!routeMatchesTime(route, state.timeMode)) state.timeMode = 'all';
        if (state.district && !route.districts.includes(state.district)) {
          state.district = $('district').value = '';
        }
        if (map.timeMode !== state.timeMode || map.district !== state.district) {
          applyState({ fitDistrict: false, preserveScroll: true });
        }
        openVideo(route.video_id, 0);
        return;
      }
      if (state.mapView === 'coverage') state.mapView = 'video';
      openRoute(route, 0, false, { openInspector: false, fitRoute: true });
    };
  }

  if (videoSolo) {
    videoSolo.onclick = () => {
      if (!activeRoute()) return;
      const next = !map.soloActiveVideo;
      if (next && state.mapView !== 'video') {
        state.mapView = 'video';
        applyState({ preserveScroll: true });
      }
      map.setSoloVideo(next);
      syncVideoSwitcher();
    };
  }

  if (openStreetviewRouteBtn) {
    openStreetviewRouteBtn.onclick = () => {
      if (!state.route) return;
      hideGuide();
      setMoreOpen(false);
      setInspectorOpen(false);
      if (streetview.openRoute(state.route, state.t) === false) {
        notify('当前路线暂无可用轨迹点，无法打开街景');
      }
    };
  }

  function syncEditToolbar() {
    const btn = $('edit-route-toolbar');
    if (!btn || !editorInstance) return;
    btn.hidden = false;
    btn.disabled = false;
    const current = activeRoute();
    btn.title = current ? `拉线纠偏：${current.title || current.video_id}` : '打开轨迹拉线纠偏编辑器';
  }

  function openVideo(videoId, tSec = 0, options = {}) {
    const route = routesById.get(videoId);
    if (!route) return false;
    hideGuide(); setMoreOpen(false); setInspectorOpen(false);
    state.nearbyVideos = [];
    const opened = typeof streetview.openVideo === 'function'
      ? streetview.openVideo(videoId, tSec, { passIdx: options.passIdx, worldPoint: options.worldPoint })
      : streetview.openRoute(route, tSec, true);
    if (opened !== false) {
      const actualT = Number.isFinite(streetview.target?.tSec)
        ? streetview.target.tSec
        : (Number.isFinite(tSec) ? tSec : 0);
      state.route = route;
      state.t = actualT;
      map.setVideoCursor(videoId, actualT);
      syncEditToolbar();
      syncVideoSwitcher();
    }
    return Boolean(opened);
  }

  function selectVideo(videoId, tSec = 0) {
    const route = routesById.get(videoId);
    if (!route) return false;
    state.nearbyVideos = [];
    openRoute(route, tSec, false);
    return true;
  }

  function editRoute(route) {
    if (!editorInstance) return;
    const svState = streetview.open && typeof streetview.getCurrentState === 'function'
      ? streetview.getCurrentState()
      : null;
    const explicitId = typeof route === 'string' ? route : route?.video_id || null;
    const targetVideoId = explicitId || svState?.videoId || state.route?.video_id || null;
    let targetTime = null;
    if (svState?.open && svState.videoId && (!explicitId || explicitId === svState.videoId) && Number.isFinite(svState.tSec)) {
      targetTime = svState.tSec;
    } else if (targetVideoId && state.route?.video_id === targetVideoId && Number.isFinite(state.t)) {
      targetTime = state.t;
    }
    if (streetview.open) streetview.close();
    if (targetVideoId) {
      const resolvedRoute = routesById.get(targetVideoId);
      if (resolvedRoute) {
        const tSec = Number.isFinite(targetTime) ? targetTime : 0;
        if (state.route !== resolvedRoute || Math.abs(state.t - tSec) > 1e-3 || $('timeline').hidden) {
          selectVideo(targetVideoId, tSec);
        }
      }
      if (typeof editorInstance.editRoute === 'function') editorInstance.editRoute(targetVideoId);
      else if (typeof editorInstance.open === 'function') editorInstance.open(targetVideoId);
    } else if (typeof editorInstance.open === 'function') {
      editorInstance.open();
    }
  }

  const editorHost = {
    getData: () => data,
    getEditorConfig: () => editorConfig,
    getSelectedVideoId: () => (streetview.open ? streetview.getCurrentState?.().videoId : null) || state.route?.video_id || null,
    getCurrentTime: () => {
      const sv = streetview.open ? streetview.getCurrentState?.() : null;
      return sv?.open && Number.isFinite(sv.tSec) ? sv.tSec : state.t;
    },
    selectVideo,
    reloadRoutesBundle: async () => {
      const fresh = await fetch('./data/routes.bundle.json').then(readJSON);
      for (const key of Object.keys(bundle)) delete bundle[key];
      Object.assign(bundle, fresh);
      routesById.clear();
      for (const route of bundle.routes) routesById.set(route.video_id, route);
      map.replaceBundle(bundle);
      inspector.replaceBundle(bundle);
      state.route = state.route ? routesById.get(state.route.video_id) || null : null;
      if (state.route) map.setVideoCursor(state.route.video_id, state.t);
      else map.setSoloVideo(false);
      syncEditToolbar();
      applyState({ preserveScroll: true });
      return bundle;
    },
  };

  async function mountEditorWhenAvailable() {
    try {
      editorConfig = await fetch('./api/editor-config').then(readJSON);
      if (!editorConfig.editable) return;
      const mod = await import('./editor.js');
      const mount = mod.mountEditor || mod.default?.mountEditor || mod.default;
      if (typeof mount !== 'function') return;
      const options = Object.assign({}, editorHost, { map, editorHost, toolbarButton: $('edit-route-toolbar') });
      editorInstance = await mount(options, editorHost) || mod;
      $('editor-toolbar').hidden = false;
      $('edit-route-toolbar').hidden = false;
      inspector.setEditorEnabled(true);
      $('edit-route-toolbar').onclick = () => editRoute();
      syncEditToolbar();
    } catch { /* editor.js remains optional until Wave 3 is present */ }
  }

  function openRoute(route, t, play, options = {}) {
    const { openInspector = true, fitRoute = true } = options;
    if (!routeMatchesTime(route, state.timeMode)) {
      state.timeMode = 'all';
    }
    if (state.district && !route.districts.includes(state.district)) {
      state.district = $('district').value = '';
    }
    if (streetview.open) {
      state.feature = state.hitInfo = null;
      if (map.timeMode !== state.timeMode || map.district !== state.district || map.mapView !== state.mapView) {
        applyState({ fitDistrict: false, preserveScroll: true });
      }
      streetview.openRoute(route, t, play);
      syncVideoSwitcher();
      return;
    }
    const changed = state.route !== route || $('timeline').hidden;
    pause();
    if (changed) {
      state.route = route;
      state.feature = null;
      state.hitInfo = null;
      map.select(null);
      $('timeline').hidden = false;
      $('now').textContent = route.title;
      scrub.max = route.duration_sec;
      applyState({ fitDistrict: false, preserveScroll: false });
      updateTimelineBand(route);
      map.showRoute(route, { fit: fitRoute });
      local.select(route.video_id, t);
    } else {
      if (map.timeMode !== state.timeMode || map.district !== state.district || map.mapView !== state.mapView) {
        applyState({ fitDistrict: false, preserveScroll: true });
      }
      if (options.fitRoute) {
        const box = map.routeBBox(route);
        if (box) map.fitBBox(box, true);
      }
    }
    seek(t);
    syncEditToolbar();
    syncVideoSwitcher();
    if (openInspector) {
      setInspectorOpen(true);
      if (changed || inspector.tab !== 'routes') inspector.show('routes');
      else inspector.expand(true);
    } else if (state.inspectorOpen) {
      inspector.refresh();
      inspector.sync(state.segment);
    }
    if (play) start();
  }

  function closeRoute(refreshInspector = true) {
    pause();
    state.route = state.segment = null;
    local.select(null);
    map.setSoloVideo(false);
    map.showRoute(null);
    $('timeline').hidden = true;
    syncEditToolbar();
    syncVideoSwitcher();
    if (refreshInspector && inspector.tab === 'routes') inspector.show('routes', false);
  }

  function seek(t, syncVideo = true) {
    const route = state.route;
    if (!route) return;
    state.t = Math.min(route.duration_sec, Math.max(0, t));
    const seg = route.segments.find(
      s => state.t >= s.t_start && (state.t < s.t_end || (state.t === route.duration_sec && s.t_end === state.t))
    );
    state.segment = seg;
    scrub.value = state.t;
    $('clock').textContent = `${clock(state.t)} / ${clock(route.duration_sec)}`;
    map.setCursor(positionAt(seg, state.t));
    map.setVideoCursor(route.video_id, state.t);
    inspector.sync(seg);
    local.sync(state.t, syncVideo);
  }

  function pauseAnimation() {
    cancelAnimationFrame(animation);
    animation = 0;
    $('play').textContent = local.player && !local.player.paused ? '暂停' : '播放';
  }

  function pause() {
    local.cancelPendingPlay();
    local.player?.pause();
    pauseAnimation();
  }

  function tick(now) {
    const next = state.t + Math.max(0, now - lastFrame) * Number($('speed').value) / 1000;
    lastFrame = now;
    const syncVideo = now - lastMediaSeek >= 250 || next >= state.route.duration_sec;
    if (syncVideo) lastMediaSeek = now;
    seek(next, syncVideo);
    if (state.t === state.route.duration_sec) pause();
    else animation = requestAnimationFrame(tick);
  }

  function start() {
    if (state.t >= state.route.duration_sec) seek(0);
    if (local.play(state.t, Number($('speed').value), startAnimation)) return;
    startAnimation();
  }

  function startAnimation() {
    lastFrame = performance.now();
    $('play').textContent = '暂停';
    animation = requestAnimationFrame(tick);
  }

  $('play').onclick = () => animation || (local.player && !local.player.paused) ? pause() : start();
  $('speed').onchange = e => local.setRate(Number(e.target.value));
  $('previous').onclick = () => {
    if (!state.route) return;
    const starts = state.route.segments.map(s => s.t_start);
    seek(starts.filter(t => t < (state.segment?.t_start ?? state.t)).at(-1) ?? 0);
  };
  $('next').onclick = () => {
    if (!state.route) return;
    seek(state.route.segments.find(s => s.t_start > state.t)?.t_start ?? state.route.duration_sec);
  };
  $('close-route').onclick = () => closeRoute(true);
  $('now').onclick = () => { setInspectorOpen(true); inspector.show('routes'); };
  scrub.oninput = () => {
    if (inspector.tab !== 'routes') inspector.show('routes');
    seek(Number(scrub.value));
  };
  window.addEventListener('pagehide', pause);

  setDistrict('');
  setInspectorOpen(false);
  $('map-message').hidden = true;
  local.init();
  compare.init();
  mountEditorWhenAvailable();
}

async function readJSON(response) {
  if (!response.ok) throw new Error();
  return response.json();
}

Promise.all([
  fetch('./data/campus_map.min.json').then(readJSON),
  fetch('./data/routes.bundle.json').then(readJSON),
]).then(([map, routes]) => createApp(map, routes)).catch(() => {
  $('stats').textContent = '数据暂不可用';
  $('map-message').textContent = '无法载入底图或路线。请使用 build.py 构建并启动本地预览，再刷新页面。';
  $('map-message').hidden = false;
});
