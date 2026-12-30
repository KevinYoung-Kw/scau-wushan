/* SPDX-License-Identifier: MIT */
const STATUS_URL = '/_local/baseline/status.json';
const COMPARE_HINT = '只对比已做过 3D 同机位渲染的路段。浏览全校实拍路线请点 × 回到全屏地图。';
const MANIFEST_NAME = 'baseline_manifest.json';
const ALLOWED_EXT_RE = /\.(json|jpe?g|png|webp|mp4)$/i;
const MAX_BLOB_CACHE = 200;

const isRecord = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const isValidRelpath = p => typeof p === 'string' && p.length > 0 && !/[:\\\0]/.test(p) &&
  !p.startsWith('/') && !p.endsWith('/') &&
  p.split('/').every(part => part && part !== '.' && part !== '..') &&
  ALLOWED_EXT_RE.test(p);
const encodeRelpath = p => p.split('/').map(encodeURIComponent).join('/');
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const SIDE_LABEL = { left: '左侧', right: '右侧', both: '两侧', center: '中央', front: '前方', back: '后方' };
const CAT_LABEL = {
  missing_structure: '缺失构筑',
  geometry_error: '体量/几何偏差',
  material_mismatch: '材质/色差',
  placement_error: '位置偏移',
  vegetation: '绿化差异',
  road_surface: '路面/标线',
  lighting: '照明/灯杆',
  elevation: '高程/坡度',
  signage: '牌匾/标识',
};
const MODE_ITEMS = [
  { id: 'wipe', label: '卷帘叠图' },
  { id: 'side', label: '左右并排' },
  { id: 'blend', label: '差值叠图' },
  { id: 'video', label: '同步视频' },
];

function formatClock(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function el(tag, cls = '', ...children) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  for (const child of children) {
    if (child != null && child !== false) node.append(child);
  }
  return node;
}

function btn(cls, label, onClick, title = '') {
  const b = el('button', cls, label);
  b.type = 'button';
  if (title) b.title = title;
  if (onClick) b.onclick = onClick;
  return b;
}

function priorityKey(raw) {
  const s = String(raw || '').toUpperCase();
  if (s === 'P0' || s === 'P1' || s === 'P2') return s;
  return 'P2';
}

function parseManifest(raw) {
  const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!isRecord(obj) || obj.schema_version !== 1 || !Array.isArray(obj.frames)) {
    throw new Error('bad manifest');
  }
  const frames = obj.frames.map(f => {
    if (!isRecord(f) || !Number.isFinite(f.t_sec) || f.t_sec < 0) throw new Error('bad frame');
    const real = f.real_relpath && isValidRelpath(f.real_relpath) ? f.real_relpath : null;
    const render = f.render_relpath && isValidRelpath(f.render_relpath) ? f.render_relpath : null;
    const pair = f.pair_relpath && isValidRelpath(f.pair_relpath) ? f.pair_relpath : null;
    const xy = Array.isArray(f.xy) && f.xy.length === 2 && Number.isFinite(f.xy[0]) && Number.isFinite(f.xy[1])
      ? [f.xy[0], f.xy[1]] : null;
    return {
      t_sec: f.t_sec,
      real_relpath: real,
      render_relpath: render,
      pair_relpath: pair,
      xy,
      z: Number.isFinite(f.z) ? f.z : null,
      yaw_deg: Number.isFinite(f.yaw_deg) ? f.yaw_deg : null,
      pitch_deg: Number.isFinite(f.pitch_deg) ? f.pitch_deg : null,
      pose_source: typeof f.pose_source === 'string' ? f.pose_source : '',
      pose_confidence: typeof f.pose_confidence === 'string' ? f.pose_confidence : '',
      label: typeof f.label === 'string' ? f.label : '',
    };
  });
  frames.sort((a, b) => a.t_sec - b.t_sec);
  const cam = isRecord(obj.camera_model) ? obj.camera_model : {};
  const focal = Number(cam.focal_mm) > 0 ? Number(cam.focal_mm) : 26;
  const sensorW = Number(cam.sensor_width_mm) > 0 ? Number(cam.sensor_width_mm) : 36;
  const hfovDeg = (2 * Math.atan(sensorW / (2 * focal))) * 180 / Math.PI;
  const videoRel = obj.video_compare_relpath && isValidRelpath(obj.video_compare_relpath)
    ? obj.video_compare_relpath : null;
  const gapsRel = obj.gaps_relpath && isValidRelpath(obj.gaps_relpath)
    ? obj.gaps_relpath : null;
  return {
    schema_version: 1,
    baseline_id: typeof obj.baseline_id === 'string' && obj.baseline_id ? obj.baseline_id : 'local-pack',
    video_id: typeof obj.video_id === 'string' ? obj.video_id : '',
    title: typeof obj.title === 'string' && obj.title ? obj.title : '3D 同机位对比包',
    t_start: Number.isFinite(obj.t_start) ? obj.t_start : (frames[0]?.t_sec ?? 0),
    t_end: Number.isFinite(obj.t_end) ? obj.t_end : (frames.at(-1)?.t_sec ?? 0),
    fps: Number.isFinite(obj.fps) && obj.fps > 0 ? obj.fps : 1,
    camera_model: { focal_mm: focal, sensor_width_mm: sensorW, height_m: Number(cam.height_m) || 1.3, hfov_deg: hfovDeg },
    video_compare_relpath: videoRel,
    gaps_relpath: gapsRel,
    frames,
  };
}

function parseGaps(raw) {
  const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!isRecord(obj)) return null;
  const modules = Array.isArray(obj.modules) ? obj.modules.filter(isRecord) : [];
  const bySecond = isRecord(obj.by_second) ? obj.by_second : {};
  return {
    summary: typeof obj.summary === 'string' ? obj.summary : '',
    modules,
    by_second: bySecond,
  };
}

function nearestFrameIndex(frames, tSec) {
  if (!frames.length) return 0;
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < frames.length; i++) {
    const d = Math.abs(frames[i].t_sec - tSec);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

async function readHandleFile(root, relpath) {
  const parts = relpath.split('/');
  const name = parts.pop();
  let dir = root;
  for (const part of parts) dir = await dir.getDirectoryHandle(part);
  return (await dir.getFileHandle(name)).getFile();
}

export class CompareWorkbench {
  constructor({ map, notify, onBeforeOpen }) {
    this.map = map;
    this.notify = notify;
    this.onBeforeOpen = onBeforeOpen;

    this.toggleBtn = document.getElementById('compare-toggle');
    this.dock = document.getElementById('compare-dock');
    this.gapsPane = document.getElementById('compare-gaps');
    this.mainEl = document.querySelector('main');
    this.workspaceEl = document.getElementById('workspace');
    this.dirInput = document.getElementById('baseline-directory');

    this.serverPacks = [];
    this.mode = 'wipe';
    this.open = false;
    this.fullscreen = false;
    this.follow = true;
    this.wipePct = 50;
    this.blendPct = 50;
    this.diffBlend = false;
    this.playFps = 1;
    this.playTimer = 0;
    this.frameIdx = 0;
    this.source = null; // 'server' | 'manual' | null
    this.manifest = null;
    this.gaps = null;
    this.gapsState = 'missing'; // 'loaded' | 'missing'
    this.activePackId = null;
    this.manualReader = null;
    this.manualHasFile = null;
    this.blobCache = new Map();
    this.inflight = new Map();
    this.cacheSession = 0;
    this.renderSession = 0;
    this.videoSession = 0;
    this.videoBlobUrl = null;
    this.videoSyncGuard = 0;
    this.videoEl = null;
    this.stageRatio = 16 / 9;

    this.built = false;
    this.bindExternalEvents();
  }

  bindExternalEvents() {
    if (this.toggleBtn) this.toggleBtn.onclick = () => this.toggle();
    if (this.dirInput) {
      this.dirInput.onchange = () => {
        const files = new Map();
        for (const f of this.dirInput.files || []) {
          const parts = f.webkitRelativePath.split('/');
          const rel = parts.length > 1 ? parts.slice(1).join('/') : f.name;
          files.set(rel, f);
        }
        this.dirInput.value = '';
        if (files.size) {
          this.mountManual(rel => files.get(rel) || null, rel => files.has(rel));
        }
      };
    }
    window.addEventListener('pagehide', () => this.dispose());
    window.addEventListener('resize', () => { if (this.open) this.layoutOverlayFrame(); });
    document.addEventListener('keydown', e => this.handleKeydown(e));
  }

  init() {
    return this.statusPromise ??= this.loadServerStatus();
  }

  async loadServerStatus() {
    if (!['localhost', '127.0.0.1'].includes(window.location.hostname)) return;
    try {
      const resp = await fetch(STATUS_URL, { cache: 'no-store' });
      if (!resp.ok) return;
      const data = await resp.json();
      if (data?.schema_version !== 1 || !Array.isArray(data.packs)) return;
      this.serverPacks = data.packs.filter(p => p && typeof p.baseline_id === 'string' && typeof p.manifest_url === 'string');
      this.updateToggleButton();
    } catch {
      // 未启用 --baseline-dir 或非本地服务时静默跳过
    }
  }

  updateToggleButton() {
    if (!this.toggleBtn) return;
    const ready = this.serverPacks.length > 0 || this.source === 'manual';
    this.toggleBtn.classList.toggle('connected', ready);
    this.toggleBtn.setAttribute('aria-pressed', String(this.open));
    this.toggleBtn.title = this.serverPacks.length > 0
      ? `${COMPARE_HINT} 已挂载 ${this.serverPacks.length} 个对比包。`
      : COMPARE_HINT;
  }

  ensureUi() {
    if (this.built || !this.dock || !this.gapsPane) return;
    this.built = true;

    const bar = el('div', 'cmp-bar');
    this.packSelect = el('select', 'cmp-pack-select');
    this.packSelect.setAttribute('aria-label', '选择 3D 同机位对比包');
    this.packSelect.onchange = () => this.loadServerPack(this.packSelect.value);

    this.modeGroup = el('div', 'seg-group cmp-modes');
    this.modeGroup.setAttribute('role', 'group');
    this.modeGroup.setAttribute('aria-label', '对照模式');
    this.modeBtns = new Map();
    for (const { id, label } of MODE_ITEMS) {
      const b = btn('', label, () => this.setMode(id));
      b.dataset.mode = id;
      this.modeBtns.set(id, b);
      this.modeGroup.append(b);
    }

    this.followBtn = btn('cmp-chip', '🧭 跟随镜头', () => {
      this.follow = !this.follow;
      this.followBtn.setAttribute('aria-pressed', String(this.follow));
      if (this.follow) this.syncMapPose(true);
    }, '切换秒数时地图自动居中到相机位置');
    this.followBtn.setAttribute('aria-pressed', String(this.follow));

    this.mountBtn = btn('cmp-chip', '📂 挂载目录', () => this.chooseDirectory(), '在本机只读选择含 baseline_manifest.json 的目录');
    this.fsBtn = btn('cmp-chip', '⛶ 全屏', () => this.setFullscreen(!this.fullscreen), '展开或退出全屏对照');
    this.closeBtn = btn('cmp-close', '×', () => this.setOpen(false), '返回全屏地图');
    this.closeBtn.setAttribute('aria-label', '关闭 3D 同机位对比，返回全屏地图');

    bar.append(this.packSelect, this.modeGroup, this.followBtn, this.mountBtn, this.fsBtn, this.closeBtn);

    // Stage
    this.stage = el('div', 'cmp-stage');

    this.emptyBox = el('div', 'cmp-empty',
      el('strong', '', '还没有可看的 3D 同机位对比'),
      el('p', 'sub', COMPARE_HINT),
      btn('primary', '📂 选择本机对比包目录', () => this.chooseDirectory())
    );

    // Side-by-side container
    this.sideBox = el('div', 'cmp-side',
      el('figure', 'cmp-pane',
        this.sideRealImg = el('img', ''),
        el('figcaption', 'cmp-corner left', '实拍原图')
      ),
      el('figure', 'cmp-pane',
        this.sideRenderImg = el('img', ''),
        el('figcaption', 'cmp-corner right', '同机位 3D 渲染')
      )
    );
    this.sideRealImg.alt = '实拍原图';
    this.sideRenderImg.alt = '同机位 3D 渲染';

    // Overlay container (used by both wipe and blend modes)
    this.overlayBox = el('div', 'cmp-overlay-wrap');
    this.overlayFrame = el('div', 'cmp-frame');
    this.ovRenderImg = el('img', 'cmp-layer-base');
    this.ovRenderImg.alt = '同机位 3D 渲染';
    this.ovRealClip = el('div', 'cmp-clip');
    this.ovRealImg = el('img', 'cmp-layer-top');
    this.ovRealImg.alt = '实拍原图';
    this.ovRealClip.append(this.ovRealImg);

    this.wipeHandle = el('div', 'cmp-handle', el('span', 'cmp-grip', '⇄'));
    this.wipeHandle.setAttribute('role', 'slider');
    this.wipeHandle.setAttribute('aria-label', '卷帘对比分割线');
    this.wipeHandle.setAttribute('aria-valuemin', '0');
    this.wipeHandle.setAttribute('aria-valuemax', '100');
    this.wipeHandle.tabIndex = 0;
    this.tagLeft = el('span', 'cmp-corner left', '实拍');
    this.tagRight = el('span', 'cmp-corner right', '3D 渲染');

    this.overlayFrame.append(this.ovRenderImg, this.ovRealClip, this.wipeHandle, this.tagLeft, this.tagRight);
    this.overlayBox.append(this.overlayFrame);

    // Pair fallback image when individual real/render missing
    this.pairBox = el('div', 'cmp-pair-wrap',
      this.pairImg = el('img', ''),
      el('span', 'cmp-corner left', '并排对照图（pair）')
    );
    this.pairImg.alt = '实拍与渲染拼图';

    // Video mode container
    this.videoBox = el('div', 'cmp-video-wrap');
    this.videoStatus = el('p', 'sub cmp-video-msg', '');
    this.videoBox.append(this.videoStatus);

    this.missingTip = el('div', 'cmp-missing', '当前秒暂缺图像文件');

    this.stage.append(this.emptyBox, this.sideBox, this.overlayBox, this.pairBox, this.videoBox, this.missingTip);

    // Blend sub-controls
    this.blendBar = el('div', 'cmp-blend-bar',
      el('label', 'cmp-blend-label', '3D 透明度'),
      this.blendSlider = el('input', 'cmp-blend-range'),
      this.blendPctText = el('output', 'cmp-num', '50%'),
      this.diffBtn = btn('cmp-chip', '轮廓差值高亮', () => {
        this.diffBlend = !this.diffBlend;
        this.diffBtn.setAttribute('aria-pressed', String(this.diffBlend));
        this.applyOverlayVisuals();
      }, '开启 mix-blend-mode: difference 检查几何轮廓偏移')
    );
    this.blendSlider.type = 'range';
    this.blendSlider.min = '0';
    this.blendSlider.max = '100';
    this.blendSlider.value = String(this.blendPct);
    this.blendSlider.oninput = () => {
      this.blendPct = Number(this.blendSlider.value);
      this.blendPctText.textContent = `${this.blendPct}%`;
      this.applyOverlayVisuals();
    };
    this.diffBtn.setAttribute('aria-pressed', String(this.diffBlend));

    // Timeline + Camera HUD
    const footer = el('div', 'cmp-controls');
    const rowTop = el('div', 'cmp-scrub-row',
      this.prevBtn = btn('', '‹ 上一秒', () => this.stepFrame(-1), '上一秒 (←)'),
      this.playBtn = btn('cmp-play-btn', '▶ 播放', () => this.togglePlay(), '播放/暂停 (Space)'),
      this.nextBtn = btn('', '下一秒 ›', () => this.stepFrame(1), '下一秒 (→)'),
      this.fpsSelect = el('select', 'cmp-fps'),
      this.scrub = el('input', 'cmp-scrub'),
      this.clockOut = el('output', 'cmp-clock', '00:00 / 00:00')
    );
    this.fpsSelect.setAttribute('aria-label', '轮播速度');
    this.fpsSelect.append(new Option('1 fps', '1'), new Option('2 fps', '2'));
    this.fpsSelect.onchange = () => {
      this.playFps = Number(this.fpsSelect.value) || 1;
      if (this.playTimer) { this.stopPlay(); this.startPlay(); }
    };
    this.scrub.type = 'range';
    this.scrub.min = '0';
    this.scrub.max = '0';
    this.scrub.step = '1';
    this.scrub.value = '0';
    this.scrub.setAttribute('aria-label', '对照时间轴（秒）');
    this.scrub.oninput = () => {
      this.stopPlay();
      this.goToIndex(Number(this.scrub.value), true);
    };

    this.hud = el('div', 'cmp-hud', '等待载入相机位姿…');
    footer.append(rowTop, this.hud);

    this.dock.append(bar, this.stage, this.blendBar, footer);

    // Build right-side gaps & modules panel
    const gHead = el('div', 'cmp-gaps-head',
      el('h2', '', '3D 同机位对比'),
      el('p', 'sub', COMPARE_HINT),
      this.gapsSummary = el('p', 'sub', '还没有载入对比包。')
    );
    this.gapsBody = el('div', 'cmp-gaps-body');
    this.gapsPane.append(gHead, this.gapsBody);

    this.bindWipeDrag();
    this.ovRealImg.addEventListener('load', () => {
      if (this.ovRealImg.naturalWidth > 0 && this.ovRealImg.naturalHeight > 0) {
        this.stageRatio = this.ovRealImg.naturalWidth / this.ovRealImg.naturalHeight;
        this.layoutOverlayFrame();
      }
    });
    this.ovRenderImg.addEventListener('load', () => {
      if (!this.ovRealImg.naturalWidth && this.ovRenderImg.naturalWidth > 0 && this.ovRenderImg.naturalHeight > 0) {
        this.stageRatio = this.ovRenderImg.naturalWidth / this.ovRenderImg.naturalHeight;
        this.layoutOverlayFrame();
      }
    });
    new ResizeObserver(() => { if (this.open) this.layoutOverlayFrame(); }).observe(this.stage);
  }

  bindWipeDrag() {
    let dragging = false;
    const updateFromEvent = e => {
      if (this.mode !== 'wipe') return;
      const rect = this.overlayFrame.getBoundingClientRect();
      if (rect.width <= 0) return;
      this.wipePct = clamp(((e.clientX - rect.left) / rect.width) * 100, 0, 100);
      this.applyOverlayVisuals();
    };
    this.overlayFrame.addEventListener('pointerdown', e => {
      if (this.mode !== 'wipe') return;
      dragging = true;
      this.overlayFrame.setPointerCapture?.(e.pointerId);
      updateFromEvent(e);
    });
    this.overlayFrame.addEventListener('pointermove', e => {
      if (!dragging) return;
      updateFromEvent(e);
    });
    const endDrag = () => { dragging = false; };
    this.overlayFrame.addEventListener('pointerup', endDrag);
    this.overlayFrame.addEventListener('pointercancel', endDrag);
    this.overlayFrame.addEventListener('lostpointercapture', endDrag);
    this.wipeHandle.addEventListener('keydown', e => {
      if (e.key === 'ArrowLeft') { this.wipePct = clamp(this.wipePct - 2, 0, 100); this.applyOverlayVisuals(); e.preventDefault(); e.stopPropagation(); }
      if (e.key === 'ArrowRight') { this.wipePct = clamp(this.wipePct + 2, 0, 100); this.applyOverlayVisuals(); e.preventDefault(); e.stopPropagation(); }
    });
  }

  layoutOverlayFrame() {
    if (!this.overlayBox || !this.overlayFrame) return;
    const rect = this.stage.getBoundingClientRect();
    const availW = Math.max(120, rect.width - 12);
    const availH = Math.max(100, rect.height - 12);
    const ar = this.stageRatio || (16 / 9);
    let w = availW;
    let h = w / ar;
    if (h > availH) {
      h = availH;
      w = h * ar;
    }
    this.overlayFrame.style.width = `${Math.floor(w)}px`;
    this.overlayFrame.style.height = `${Math.floor(h)}px`;
  }

  toggle() {
    this.setOpen(!this.open);
  }

  async setOpen(open) {
    this.open = Boolean(open);
    if (this.open) {
      this.onBeforeOpen?.();
      this.ensureUi();
      this.dock.hidden = false;
      this.gapsPane.hidden = false;
      this.mainEl.classList.add('compare-active');
      this.workspaceEl.classList.add('compare-active');
      await this.init();
      if (!this.open) return;
      this.refreshPackSelect();
      const firstPack = this.serverPacks[0];
      if (this.source !== 'manual' && firstPack && this.activePackId !== firstPack.baseline_id) {
        this.packSelect.value = firstPack.baseline_id;
        await this.loadServerPack(firstPack.baseline_id);
      } else {
        this.renderView();
      }
      this.layoutOverlayFrame();
    } else {
      this.stopPlay();
      this.pauseVideo();
      this.setFullscreen(false);
      if (this.dock) this.dock.hidden = true;
      if (this.gapsPane) this.gapsPane.hidden = true;
      this.mainEl.classList.remove('compare-active');
      this.workspaceEl.classList.remove('compare-active');
      this.map.setCameraPose(null);
    }
    this.updateToggleButton();
  }

  setFullscreen(fs) {
    this.fullscreen = Boolean(fs);
    document.body.classList.toggle('compare-fullscreen', this.fullscreen && this.open);
    if (this.fsBtn) {
      this.fsBtn.textContent = this.fullscreen ? '↙ 分屏看图' : '⛶ 全屏';
      this.fsBtn.setAttribute('aria-pressed', String(this.fullscreen));
    }
    requestAnimationFrame(() => this.layoutOverlayFrame());
  }

  refreshPackSelect() {
    if (!this.packSelect) return;
    this.packSelect.replaceChildren();
    if (this.source === 'manual' && this.manifest) {
      this.packSelect.append(new Option(`[手动] ${this.manifest.title}`, '__manual__'));
    }
    for (const p of this.serverPacks) {
      this.packSelect.append(new Option(p.title || p.baseline_id, p.baseline_id));
    }
    if (!this.packSelect.options.length) {
      this.packSelect.append(new Option('暂无对比包（可选择本机目录）', ''));
      this.packSelect.disabled = true;
    } else {
      this.packSelect.disabled = false;
      this.packSelect.value = this.source === 'manual' ? '__manual__' : (this.activePackId || this.serverPacks[0].baseline_id);
    }
  }

  async loadServerPack(packId) {
    if (packId === '__manual__' || !packId) return;
    const summary = this.serverPacks.find(p => p.baseline_id === packId);
    if (!summary) return;
    this.stopPlay();
    this.releaseVideo();
    this.releaseBlobs();
    try {
      const resp = await fetch(summary.manifest_url, { cache: 'no-store' });
      if (!resp.ok) throw new Error('manifest fetch failed');
      const manifest = parseManifest(await resp.text());
      this.source = 'server';
      this.activePackId = packId;
      this.manifest = manifest;
      this.manualReader = null;
      this.manualHasFile = null;
      this.gaps = null;
      this.gapsState = 'missing';
      this.frameIdx = 0;

      if (summary.has_gaps && manifest.gaps_relpath) {
        try {
          const gUrl = `/_local/baseline/${encodeURIComponent(packId)}/${encodeRelpath(manifest.gaps_relpath)}`;
          const gResp = await fetch(gUrl, { cache: 'no-store' });
          if (gResp.ok) {
            const parsed = parseGaps(await gResp.text());
            if (parsed) {
              this.gaps = parsed;
              this.gapsState = 'loaded';
            }
          }
        } catch {
          this.gaps = null;
          this.gapsState = 'missing';
        }
      }
      this.refreshPackSelect();
      this.updateToggleButton();
      this.onPackReady();
    } catch {
      this.notify?.('读取对比包失败，请检查启动时指定的目录。');
    }
  }

  async chooseDirectory() {
    if (typeof window.showDirectoryPicker !== 'function') {
      this.dirInput?.click();
      return;
    }
    try {
      const root = await window.showDirectoryPicker({ mode: 'read' });
      await this.mountManual(
        rel => readHandleFile(root, rel),
        async rel => {
          try { await readHandleFile(root, rel); return true; } catch { return false; }
        }
      );
    } catch (err) {
      if (err?.name === 'SecurityError' || err?.name === 'NotSupportedError') {
        this.dirInput?.click();
      } else if (err?.name !== 'AbortError') {
        this.notify?.('未能打开对照包目录，请检查本机只读权限。');
      }
    }
  }

  async mountManual(reader, hasFileFn) {
    let manifest;
    try {
      const file = await reader(MANIFEST_NAME);
      if (!file) throw new Error('missing manifest');
      manifest = parseManifest(await file.text());
    } catch {
      this.notify?.('所选目录缺少有效的 baseline_manifest.json。');
      return;
    }
    this.stopPlay();
    this.releaseVideo();
    this.releaseBlobs();
    this.source = 'manual';
    this.activePackId = manifest.baseline_id;
    this.manifest = manifest;
    this.manualReader = reader;
    this.manualHasFile = hasFileFn;
    this.gaps = null;
    this.gapsState = 'missing';
    this.frameIdx = 0;

    const gapsRel = manifest.gaps_relpath || 'gaps.json';
    try {
      const exists = await hasFileFn(gapsRel);
      if (exists) {
        const gFile = await reader(gapsRel);
        if (gFile) {
          const parsed = parseGaps(await gFile.text());
          if (parsed) {
            this.gaps = parsed;
            this.gapsState = 'loaded';
          }
        }
      }
    } catch {
      this.gaps = null;
      this.gapsState = 'missing';
    }
    if (!this.open) await this.setOpen(true);
    this.refreshPackSelect();
    this.updateToggleButton();
    this.onPackReady();
    this.notify?.(`已在本机只读挂载对照包「${manifest.title}」（${manifest.frames.length} 帧）。`);
  }

  onPackReady() {
    if (!this.manifest) return;
    if (this.mode === 'video' && !this.manifest.video_compare_relpath) this.mode = 'wipe';
    this.scrub.max = String(Math.max(0, this.manifest.frames.length - 1));
    this.scrub.value = '0';
    this.renderGapsSummary();
    this.renderView();
    if (this.follow) this.syncMapPose(true);
  }

  setMode(mode) {
    if (mode === 'video' && !this.manifest?.video_compare_relpath) {
      this.notify?.('当前对照包未提供分屏对比视频（video_compare_relpath）。');
      return;
    }
    if (this.mode === mode) return;
    this.stopPlay();
    if (this.mode === 'video') this.pauseVideo();
    this.mode = mode;
    this.renderView();
  }

  async resolveAssetUrl(relpath) {
    if (!relpath || !isValidRelpath(relpath) || !this.manifest) return null;
    if (this.source === 'server' && this.activePackId) {
      return `/_local/baseline/${encodeURIComponent(this.activePackId)}/${encodeRelpath(relpath)}`;
    }
    if (this.source === 'manual' && this.manualReader) {
      if (this.blobCache.has(relpath)) {
        const hit = this.blobCache.get(relpath);
        this.blobCache.delete(relpath);
        this.blobCache.set(relpath, hit);
        return hit;
      }
      if (this.inflight.has(relpath)) return this.inflight.get(relpath);
      const session = this.cacheSession;
      const job = Promise.resolve().then(() => this.manualReader(relpath)).then(file => {
        this.inflight.delete(relpath);
        if (session !== this.cacheSession || !file) return null;
        if (this.blobCache.size >= MAX_BLOB_CACHE) {
          const oldest = this.blobCache.keys().next().value;
          URL.revokeObjectURL(this.blobCache.get(oldest));
          this.blobCache.delete(oldest);
        }
        const url = URL.createObjectURL(file);
        this.blobCache.set(relpath, url);
        return url;
      }).catch(() => {
        this.inflight.delete(relpath);
        return null;
      });
      this.inflight.set(relpath, job);
      return job;
    }
    return null;
  }

  preloadAdjacent(idx) {
    if (!this.manifest) return;
    for (const targetIdx of [idx - 1, idx + 1]) {
      const f = this.manifest.frames[targetIdx];
      if (!f) continue;
      for (const rel of [f.real_relpath, f.render_relpath]) {
        if (!rel) continue;
        this.resolveAssetUrl(rel).then(url => {
          if (url && typeof Image === 'function') {
            const img = new Image();
            img.src = url;
          }
        });
      }
    }
  }

  applyOverlayVisuals() {
    if (!this.ovRealClip) return;
    if (this.mode === 'wipe') {
      this.ovRealClip.style.clipPath = `inset(0 ${100 - this.wipePct}% 0 0)`;
      this.ovRealClip.style.opacity = '1';
      this.ovRenderImg.style.opacity = '1';
      this.ovRenderImg.style.mixBlendMode = 'normal';
      this.ovRealImg.style.mixBlendMode = 'normal';
      this.wipeHandle.hidden = false;
      this.wipeHandle.style.left = `${this.wipePct}%`;
      this.wipeHandle.setAttribute('aria-valuenow', String(Math.round(this.wipePct)));
      this.tagLeft.textContent = '实拍';
      this.tagRight.textContent = '3D 渲染';
    } else if (this.mode === 'blend') {
      this.ovRealClip.style.clipPath = 'inset(0 0 0 0)';
      this.ovRealClip.style.opacity = '1';
      this.ovRenderImg.style.opacity = String(this.blendPct / 100);
      this.ovRenderImg.style.mixBlendMode = this.diffBlend ? 'difference' : 'normal';
      this.ovRealImg.style.mixBlendMode = 'normal';
      this.wipeHandle.hidden = true;
      this.tagLeft.textContent = this.diffBlend ? `差值高亮（3D ${this.blendPct}%）` : `叠图（3D ${this.blendPct}%）`;
      this.tagRight.textContent = '实拍底图';
    }
  }

  renderView() {
    if (!this.built) return;
    const hasPack = Boolean(this.manifest && this.manifest.frames.length);
    for (const [id, b] of this.modeBtns) {
      b.setAttribute('aria-pressed', String(id === this.mode));
      b.disabled = id === 'video' ? !this.manifest?.video_compare_relpath : !hasPack;
    }
    this.emptyBox.hidden = hasPack;
    this.sideBox.hidden = true;
    this.overlayBox.hidden = true;
    this.pairBox.hidden = true;
    this.videoBox.hidden = true;
    this.missingTip.hidden = true;
    this.blendBar.hidden = !hasPack || this.mode !== 'blend';
    this.prevBtn.disabled = !hasPack;
    this.nextBtn.disabled = !hasPack;
    this.playBtn.disabled = !hasPack;
    this.scrub.disabled = !hasPack;

    if (!hasPack) {
      this.clockOut.textContent = '00:00 / 00:00';
      this.hud.textContent = '等待载入对比包…';
      this.renderGapsSummary();
      this.renderGapsForCurrentSecond();
      return;
    }

    const frame = this.manifest.frames[this.frameIdx] || this.manifest.frames[0];
    this.scrub.value = String(this.frameIdx);
    this.clockOut.textContent = `${formatClock(frame.t_sec)} / ${formatClock(this.manifest.t_end)}`;
    this.renderHud(frame);
    this.syncMapPose(false);
    this.renderGapsForCurrentSecond();

    if (this.mode === 'video') {
      this.videoBox.hidden = false;
      this.ensureVideoLoaded(frame.t_sec);
      return;
    }

    const hasBoth = Boolean(frame.real_relpath && frame.render_relpath);
    const hasPair = Boolean(frame.pair_relpath);
    const session = ++this.renderSession;

    if (!hasBoth && hasPair) {
      this.pairBox.hidden = false;
      this.resolveAssetUrl(frame.pair_relpath).then(url => {
        if (session !== this.renderSession) return;
        if (url) this.pairImg.src = url;
        else { this.pairBox.hidden = true; this.missingTip.hidden = false; }
      });
      return;
    }
    if (!frame.real_relpath && !frame.render_relpath) {
      this.missingTip.hidden = false;
      return;
    }

    if (this.mode === 'side') {
      this.sideBox.hidden = false;
      Promise.all([
        this.resolveAssetUrl(frame.real_relpath),
        this.resolveAssetUrl(frame.render_relpath),
      ]).then(([realUrl, renderUrl]) => {
        if (session !== this.renderSession) return;
        if (realUrl) this.sideRealImg.src = realUrl;
        else this.sideRealImg.removeAttribute('src');
        if (renderUrl) this.sideRenderImg.src = renderUrl;
        else this.sideRenderImg.removeAttribute('src');
      });
    } else {
      this.overlayBox.hidden = false;
      // In blend mode render sits on top of real; in wipe mode real sits clipped on top of render.
      if (this.mode === 'blend') {
        this.overlayFrame.insertBefore(this.ovRealClip, this.ovRenderImg);
      } else {
        this.overlayFrame.insertBefore(this.ovRenderImg, this.ovRealClip);
      }
      this.applyOverlayVisuals();
      this.layoutOverlayFrame();
      Promise.all([
        this.resolveAssetUrl(frame.real_relpath),
        this.resolveAssetUrl(frame.render_relpath),
      ]).then(([realUrl, renderUrl]) => {
        if (session !== this.renderSession) return;
        if (realUrl) this.ovRealImg.src = realUrl;
        else this.ovRealImg.removeAttribute('src');
        if (renderUrl) this.ovRenderImg.src = renderUrl;
        else this.ovRenderImg.removeAttribute('src');
      });
    }
    this.preloadAdjacent(this.frameIdx);
  }

  renderHud(frame) {
    this.hud.replaceChildren();
    const parts = [
      el('strong', '', `t = ${frame.t_sec}s`),
      frame.label ? el('span', 'cmp-hud-label', frame.label) : null,
      frame.xy ? el('span', 'cmp-hud-num', `XY (${frame.xy[0].toFixed(1)}, ${frame.xy[1].toFixed(1)})`) : null,
      frame.z != null ? el('span', 'cmp-hud-num', `Z ${frame.z.toFixed(2)}m`) : null,
      frame.yaw_deg != null ? el('span', 'cmp-hud-num', `偏航 ${frame.yaw_deg.toFixed(1)}°`) : null,
      frame.pitch_deg != null ? el('span', 'cmp-hud-num', `俯仰 ${frame.pitch_deg.toFixed(1)}°`) : null,
      frame.pose_source ? el('span', 'badge', `定轨 ${frame.pose_source}`) : null,
      frame.pose_confidence ? el('span', `badge conf-${frame.pose_confidence}`, `置信 ${frame.pose_confidence}`) : null,
    ];
    for (const p of parts) {
      if (p) this.hud.append(p);
    }
  }

  syncMapPose(forceCenter) {
    if (!this.open || !this.manifest) return;
    const frame = this.manifest.frames[this.frameIdx];
    if (!frame?.xy) {
      this.map.setCameraPose(null);
      return;
    }
    this.map.setCameraPose({
      xy: frame.xy,
      yaw_deg: frame.yaw_deg ?? 0,
      pitch_deg: frame.pitch_deg ?? 0,
      fov_deg: this.manifest.camera_model?.hfov_deg ?? 68,
      label: frame.label || '',
    });
    if (forceCenter || this.follow) {
      this.map.followPoint(frame.xy);
    }
  }

  async ensureVideoLoaded(targetSec) {
    const rel = this.manifest?.video_compare_relpath;
    if (!rel) return;
    const tStart = this.manifest.t_start || 0;
    const relTarget = Math.max(0, targetSec - tStart);
    if (this.videoEl) {
      const maxDur = Number.isFinite(this.videoEl.duration) ? this.videoEl.duration : relTarget;
      const expectedRel = clamp(relTarget, 0, maxDur);
      if (this.videoEl.readyState >= 1 && Math.abs(this.videoEl.currentTime - expectedRel) > 0.35) {
        this.videoSyncGuard = performance.now() + 600;
        this.videoEl.currentTime = expectedRel;
      }
      return;
    }
    const vSession = ++this.videoSession;
    this.videoStatus.textContent = '正在加载分屏对比视频…';
    let url = null;
    if (this.source === 'server' && this.activePackId) {
      url = `/_local/baseline/${encodeURIComponent(this.activePackId)}/${encodeRelpath(rel)}`;
    } else if (this.source === 'manual' && this.manualReader) {
      try {
        const file = await this.manualReader(rel);
        if (vSession !== this.videoSession || !file) {
          this.videoStatus.textContent = '未找到对比视频文件。';
          return;
        }
        url = URL.createObjectURL(file);
        this.videoBlobUrl = url;
      } catch {
        this.videoStatus.textContent = '读取对比视频失败。';
        return;
      }
    }
    if (!url || vSession !== this.videoSession) return;
    const video = el('video', 'cmp-video');
    video.controls = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      if (vSession !== this.videoSession) return;
      this.videoStatus.textContent = '';
      const currentSec = this.manifest?.frames?.[this.frameIdx]?.t_sec ?? targetSec;
      const relWanted = Math.max(0, currentSec - (this.manifest.t_start || 0));
      const relTime = clamp(relWanted, 0, Number.isFinite(video.duration) ? video.duration : relWanted);
      if (relTime > 0.05) {
        this.videoSyncGuard = performance.now() + 600;
        video.currentTime = relTime;
      }
    };
    const onTimeSync = () => {
      if (vSession !== this.videoSession || !this.manifest) return;
      if (performance.now() < this.videoSyncGuard) return;
      const mappedSec = (this.manifest.t_start || 0) + video.currentTime;
      let idx = 0;
      for (let i = 0; i < this.manifest.frames.length; i++) {
        if (this.manifest.frames[i].t_sec <= mappedSec + 1e-4) idx = i;
        else break;
      }
      if (idx !== this.frameIdx) {
        this.frameIdx = idx;
        const frame = this.manifest.frames[idx];
        this.scrub.value = String(idx);
        this.clockOut.textContent = `${formatClock(frame.t_sec)} / ${formatClock(this.manifest.t_end)}`;
        this.renderHud(frame);
        this.syncMapPose(false);
        this.renderGapsForCurrentSecond();
      }
    };
    video.ontimeupdate = onTimeSync;
    video.onseeked = onTimeSync;
    video.onplay = () => { this.playBtn.textContent = '⏸ 暂停'; };
    video.onpause = () => { this.playBtn.textContent = '▶ 播放'; };
    video.onerror = () => {
      if (vSession !== this.videoSession) return;
      this.videoStatus.textContent = '浏览器无法解码该 MP4 视频，请切回逐秒图片对照。';
    };
    video.src = url;
    this.videoEl = video;
    this.videoBox.prepend(video);
  }

  pauseVideo() {
    if (this.videoEl && !this.videoEl.paused) this.videoEl.pause();
  }

  releaseVideo() {
    ++this.videoSession;
    if (this.videoEl) {
      this.videoEl.pause();
      this.videoEl.removeAttribute('src');
      this.videoEl.load();
      this.videoEl.remove();
      this.videoEl = null;
    }
    if (this.videoBlobUrl) {
      URL.revokeObjectURL(this.videoBlobUrl);
      this.videoBlobUrl = null;
    }
  }

  releaseBlobs() {
    ++this.cacheSession;
    this.inflight.clear();
    for (const url of this.blobCache.values()) URL.revokeObjectURL(url);
    this.blobCache.clear();
  }

  goToIndex(idx, syncVideo = true) {
    if (!this.manifest?.frames.length) return;
    const clamped = clamp(idx, 0, this.manifest.frames.length - 1);
    this.frameIdx = clamped;
    const frame = this.manifest.frames[clamped];
    if (this.mode === 'video' && syncVideo && this.videoEl && this.videoEl.readyState >= 1) {
      this.videoSyncGuard = performance.now() + 700;
      const relTarget = Math.max(0, frame.t_sec - (this.manifest.t_start || 0));
      this.videoEl.currentTime = clamp(relTarget, 0, Number.isFinite(this.videoEl.duration) ? this.videoEl.duration : relTarget);
    }
    this.renderView();
  }

  stepFrame(delta) {
    this.stopPlay();
    this.goToIndex(this.frameIdx + delta, true);
  }

  togglePlay() {
    if (this.mode === 'video' && this.videoEl) {
      if (this.videoEl.paused) this.videoEl.play().catch(() => {});
      else this.videoEl.pause();
      return;
    }
    if (this.playTimer) this.stopPlay();
    else this.startPlay();
  }

  startPlay() {
    if (!this.manifest?.frames.length) return;
    if (this.frameIdx >= this.manifest.frames.length - 1) this.goToIndex(0, true);
    this.playBtn.textContent = '⏸ 暂停';
    const intervalMs = Math.round(1000 / (this.playFps || 1));
    this.playTimer = window.setInterval(() => {
      if (!this.open || !this.manifest?.frames.length) {
        this.stopPlay();
        return;
      }
      if (this.frameIdx >= this.manifest.frames.length - 1) {
        this.stopPlay();
        return;
      }
      this.goToIndex(this.frameIdx + 1, false);
    }, intervalMs);
  }

  stopPlay() {
    if (this.playTimer) {
      clearInterval(this.playTimer);
      this.playTimer = 0;
    }
    if (this.playBtn) this.playBtn.textContent = '▶ 播放';
  }

  renderGapsSummary() {
    if (!this.gapsSummary) return;
    if (!this.manifest) {
      this.gapsSummary.textContent = '还没有载入对比包。';
      return;
    }
    if (this.gapsState !== 'loaded' || !this.gaps) {
      this.gapsSummary.textContent = '这个对比包还没有登记画面差异。';
      return;
    }
    this.gapsSummary.textContent = this.gaps.summary || `共 ${this.gaps.modules.length} 个汇总施工模块。`;
  }

  renderGapsForCurrentSecond() {
    if (!this.gapsBody) return;
    this.gapsBody.replaceChildren();
    if (!this.manifest) return;
    if (this.gapsState !== 'loaded' || !this.gaps) {
      return;
    }
    const frame = this.manifest.frames[this.frameIdx];
    const tSec = frame ? frame.t_sec : 0;
    const keyCandidates = [String(tSec), String(Math.round(tSec))];
    let items = [];
    for (const k of keyCandidates) {
      if (Array.isArray(this.gaps.by_second[k])) {
        items = this.gaps.by_second[k];
        break;
      }
    }

    const secSection = el('section', 'cmp-gap-sec', el('h3', '', `当前秒差异 · t = ${tSec}s（${items.length}）`));
    if (!items.length) {
      secSection.append(el('p', 'sub', '当前秒暂无登记差异。'));
    } else {
      for (const item of items) {
        const prio = priorityKey(item.severity);
        const perm = item.permanent === false;
        const badges = el('div', 'badges',
          el('span', `badge prio-${prio.toLowerCase()}`, prio),
          el('span', `tag ${perm ? 'perm-temp' : 'perm-perm'}`, perm ? '临时物' : '永久设施'),
          item.category ? el('span', 'badge', CAT_LABEL[item.category] || item.category) : null,
          item.side ? el('span', 'badge', SIDE_LABEL[item.side] || item.side) : null
        );
        const card = el('article', `cmp-gap-card prio-border-${prio.toLowerCase()}`,
          badges,
          el('strong', 'cmp-gap-title', item.title || '未命名差异'),
          item.detail ? el('p', 'cmp-gap-detail', item.detail) : null
        );
        if (item.module_id) {
          const mod = this.gaps.modules.find(m => m.module_id === item.module_id);
          if (mod && Array.isArray(mod.t_range)) {
            card.classList.add('clickable');
            card.onclick = () => this.goToIndex(nearestFrameIndex(this.manifest.frames, Number(mod.t_range[0]) || 0), true);
          }
        }
        secSection.append(card);
      }
    }

    const modSection = el('section', 'cmp-gap-sec', el('h3', '', `汇总施工模块（${this.gaps.modules.length}）`));
    if (!this.gaps.modules.length) {
      modSection.append(el('p', 'sub', '暂无施工模块汇总。'));
    } else {
      for (const mod of this.gaps.modules) {
        const prio = priorityKey(mod.priority);
        const perm = mod.permanent === false;
        const t0 = Array.isArray(mod.t_range) ? Number(mod.t_range[0]) : 0;
        const t1 = Array.isArray(mod.t_range) ? Number(mod.t_range[1]) : t0;
        const active = tSec >= t0 - 1e-6 && tSec <= t1 + 1e-6;
        const rangeText = Array.isArray(mod.t_range) ? `${t0}–${t1}s` : '';
        const xText = Array.isArray(mod.x_range) ? `x ${mod.x_range[0]}–${mod.x_range[1]}m` : '';
        const modBtn = btn(
          `cmp-mod-card${active ? ' active' : ''}`,
          '',
          () => this.goToIndex(nearestFrameIndex(this.manifest.frames, t0), true),
          `跳至 ${t0}s 查看该施工模块`
        );
        modBtn.append(
          el('div', 'badges',
            el('span', `badge prio-${prio.toLowerCase()}`, prio),
            el('span', `tag ${perm ? 'perm-temp' : 'perm-perm'}`, perm ? '临时物' : '永久设施'),
            rangeText ? el('span', 'badge', rangeText) : null,
            xText ? el('span', 'badge', xText) : null
          ),
          el('strong', 'cmp-gap-title', mod.name || mod.module_id || '施工模块'),
          mod.description ? el('p', 'cmp-gap-detail', mod.description) : null
        );
        modSection.append(modBtn);
      }
    }

    this.gapsBody.append(secSection, modSection);
  }

  handleKeydown(e) {
    if (!this.open || e.defaultPrevented) return;
    const lb = document.getElementById('lightbox');
    if (lb && !lb.hidden) return;
    const el = e.target;
    const tag = el?.tagName;
    if (e.key === 'Escape') {
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) return;
      e.preventDefault();
      if (this.fullscreen) this.setFullscreen(false);
      else this.setOpen(false);
      return;
    }
    if (el?.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
        || tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY' || tag === 'VIDEO' || tag === 'AUDIO'
        || el?.getAttribute?.('role') === 'slider') return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      this.stepFrame(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      this.stepFrame(1);
    } else if (e.key === ' ') {
      e.preventDefault();
      this.togglePlay();
    }
  }

  dispose() {
    this.stopPlay();
    this.releaseVideo();
    this.releaseBlobs();
  }
}
