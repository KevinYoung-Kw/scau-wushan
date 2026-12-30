/* SPDX-License-Identifier: MIT */
const manifestName = 'manifest.local.json';
const serverManifestUrl = '/__local__/manifest.json';
const maxBlobCache = 160;

const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const validPath = path => typeof path === 'string' && !/[:\\\0]/.test(path) &&
  !path.startsWith('/') && !path.endsWith('/') &&
  path.split('/').every(part => part && part !== '.' && part !== '..');
const encodeRelpath = path => path.split('/').map(encodeURIComponent).join('/');

function formatClock(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const mm = String(Math.floor(total / 60)).padStart(2, '0');
  const ss = String(total % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function parseManifest(text) {
  const manifest = typeof text === 'string' ? JSON.parse(text) : text;
  if (manifest?.schema_version !== 1 || !isRecord(manifest.videos)) throw new Error();
  const normalized = {};
  for (const [vid, rawVideo] of Object.entries(manifest.videos)) {
    if (!vid || !isRecord(rawVideo)) throw new Error();
    if (rawVideo.media_relpath != null && !validPath(rawVideo.media_relpath)) throw new Error();
    const rawFrames = rawVideo.thumb_files ?? [];
    if (!Array.isArray(rawFrames)) throw new Error();
    const frames = [];
    for (const frame of rawFrames) {
      if (!isRecord(frame) || !Number.isFinite(frame.t_sec) || frame.t_sec < 0 || !validPath(frame.relpath)) {
        throw new Error();
      }
      frames.push({ t_sec: frame.t_sec, relpath: frame.relpath });
    }
    frames.sort((a, b) => a.t_sec - b.t_sec);
    normalized[vid] = {
      media_relpath: rawVideo.media_relpath ?? null,
      thumb_interval_sec: Number.isFinite(rawVideo.thumb_interval_sec) ? rawVideo.thumb_interval_sec : null,
      duration_sec: Number.isFinite(rawVideo.duration_sec) ? rawVideo.duration_sec : null,
      thumb_files: frames,
    };
  }
  return normalized;
}

async function fromHandle(root, path) {
  const parts = path.split('/');
  const name = parts.pop();
  let dir = root;
  for (const part of parts) dir = await dir.getDirectoryHandle(part);
  return (await dir.getFileHandle(name)).getFile();
}

function nearest(frames, t) {
  let lo = 0, hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t_sec < t) lo = mid + 1;
    else hi = mid;
  }
  return lo && t - frames[lo - 1].t_sec < frames[lo].t_sec - t ? frames[lo - 1] : frames[lo];
}

function setButtonLabel(btn, prefix, suffix) {
  if (!btn) return;
  btn.replaceChildren(prefix);
  if (suffix) {
    const span = document.createElement('span');
    span.textContent = suffix;
    btn.append(span);
  }
}

export class LocalMount {
  constructor({ notify, onPlay, onSeek, onChange, onJumpVideo }) {
    this.notify = notify;
    this.onPlay = onPlay;
    this.onSeek = onSeek;
    this.onChange = onChange;
    this.onJumpVideo = onJumpVideo;
    this.host = document.getElementById('local');
    this.mount = document.getElementById('mount');
    this.unmount = document.getElementById('unmount');
    this.input = document.getElementById('directory');

    this.mode = null;
    this.entries = null;
    this.serverEntries = null;
    this.read = null;
    this.cache = new Map();
    this.inflight = new Map();
    this.programSeeks = [];
    this.cacheSession = 0;
    this.playerSession = 0;
    this.lightboxSession = 0;
    this.request = 0;
    this.rate = 1;
    this.id = null;
    this.t = 0;
    this.pendingPlay = null;
    this.lightboxState = null;

    this.mount.onclick = () => this.choose();
    this.unmount.onclick = () => this.detach(true);
    window.addEventListener('pagehide', () => this.disposeAll());
    this.input.onchange = () => {
      const files = new Map();
      for (const file of this.input.files) {
        const parts = file.webkitRelativePath.split('/');
        if (parts.length > 1) files.set(parts.slice(1).join('/'), file);
      }
      this.input.value = '';
      if (files.size) this.attach(path => files.get(path), this.request);
    };

    this.bindLightbox();
    this.updateButtons();
  }

  async init() {
    if (!['localhost', '127.0.0.1'].includes(window.location.hostname)) return;
    try {
      const response = await fetch(serverManifestUrl, { cache: 'no-store' });
      if (!response.ok) return;
      const entries = parseManifest(await response.text());
      this.serverEntries = entries;
      if (this.mode === 'manual') {
        this.updateButtons();
        return;
      }
      this.mode = 'server';
      this.entries = entries;
      this.updateButtons();
      if (this.id) this.select(this.id, this.t);
      this.onChange?.();
    } catch {
      // 非本机直连或未启用 --local-dir 时静默跳过
    }
  }

  isReady() {
    return Boolean(this.mode && this.entries);
  }

  hasVideo(videoId) {
    return Boolean(this.entries?.[videoId]?.media_relpath);
  }

  getFrames(videoId, tStart = 0, tEnd = Infinity, maxCount = 8) {
    const frames = this.entries?.[videoId]?.thumb_files;
    if (!frames?.length) return [];
    const lo = Math.min(tStart, tEnd);
    const hi = Math.max(tStart, tEnd);
    const inWindow = frames.filter(f => f.t_sec >= lo - 1e-3 && f.t_sec <= hi + 1e-3);
    if (!inWindow.length) return [nearest(frames, (lo + hi) / 2)];
    if (maxCount <= 0 || inWindow.length <= maxCount) return [...inWindow];
    if (maxCount === 1) return [inWindow[Math.floor(inWindow.length / 2)]];
    const sampled = [];
    for (let i = 0; i < maxCount; i++) {
      sampled.push(inWindow[Math.round(i * (inWindow.length - 1) / (maxCount - 1))]);
    }
    return sampled;
  }

  resolveUrl(relpath) {
    if (!this.isReady() || !validPath(relpath)) return null;
    if (this.mode === 'server') return `/__local__/media/${encodeRelpath(relpath)}`;
    if (this.cache.has(relpath)) {
      const hit = this.cache.get(relpath);
      this.cache.delete(relpath);
      this.cache.set(relpath, hit);
      return hit;
    }
    if (this.inflight.has(relpath)) return this.inflight.get(relpath);
    const cSession = this.cacheSession;
    const reader = this.read;
    if (!reader) return null;
    const job = Promise.resolve().then(() => reader(relpath)).then(file => {
      this.inflight.delete(relpath);
      if (cSession !== this.cacheSession || !file) return null;
      if (this.cache.has(relpath)) return this.cache.get(relpath);
      if (this.cache.size >= maxBlobCache) {
        const oldest = this.cache.keys().next().value;
        URL.revokeObjectURL(this.cache.get(oldest));
        this.cache.delete(oldest);
      }
      const url = URL.createObjectURL(file);
      this.cache.set(relpath, url);
      return url;
    }).catch(() => {
      this.inflight.delete(relpath);
      return null;
    });
    this.inflight.set(relpath, job);
    return job;
  }

  applyImage(img, relpath, onBroken) {
    const resolved = this.resolveUrl(relpath);
    if (!resolved) {
      onBroken?.();
      return;
    }
    img.onerror = () => onBroken?.();
    if (typeof resolved === 'string') {
      img.src = resolved;
      return;
    }
    const cSession = this.cacheSession;
    resolved.then(url => {
      if (cSession !== this.cacheSession) return;
      if (!url) {
        onBroken?.();
        return;
      }
      img.src = url;
    });
  }

  updateButtons() {
    if (this.mode === 'server') {
      this.mount.hidden = false;
      this.mount.classList.add('connected');
      setButtonLabel(this.mount, '🟢 本机', '素材已直连');
      this.mount.title = '已直连本机预览素材库（HTTP 206 流式直读）；点击可改选其他本地目录';
      this.unmount.hidden = true;
      return;
    }
    if (this.mode === 'manual') {
      this.mount.hidden = false;
      this.mount.classList.add('connected');
      setButtonLabel(this.mount, '📂 换', '素材目录');
      this.mount.title = '重新选择其他本地素材目录';
      this.unmount.hidden = false;
      if (this.serverEntries) {
        setButtonLabel(this.unmount, '恢复', '直连');
        this.unmount.title = '切回本机预览服务直连素材库';
      } else {
        setButtonLabel(this.unmount, '卸载', '本地素材');
        this.unmount.title = '卸载当前挂载的本地素材目录';
      }
      return;
    }
    this.mount.hidden = false;
    this.mount.classList.remove('connected');
    setButtonLabel(this.mount, '📂 挂载', '本地素材');
    this.mount.title = '仅在本机读取你选择的素材目录';
    this.unmount.hidden = true;
  }

  async choose() {
    const request = ++this.request;
    if (typeof window.showDirectoryPicker !== 'function') return this.input.click();
    try {
      const root = await window.showDirectoryPicker({ mode: 'read' });
      if (request === this.request) await this.attach(path => fromHandle(root, path), request);
    } catch (error) {
      if (error.name === 'SecurityError' || error.name === 'NotSupportedError') this.input.click();
      else if (error.name !== 'AbortError') this.notify('未能打开目录，请检查本机读取权限。');
    }
  }

  async attach(read, request) {
    let file, entries;
    try {
      file = await read(manifestName);
      entries = parseManifest(await file.text());
    } catch {
      this.notify(file ? '素材清单格式有误，请检查版本、时间和相对路径。' : '请选择含 manifest.local.json 的素材根目录。');
      return;
    }
    if (request !== this.request) return;
    this.closeLightbox();
    this.releasePlayer();
    this.releaseCache();
    this.mode = 'manual';
    this.entries = entries;
    this.read = read;
    this.updateButtons();
    this.notify('已在本机只读挂载素材目录，详情与路线已载入关键帧画廊。');
    if (this.id) this.select(this.id, this.t);
    this.onChange?.();
  }

  detach(restoreServer = false) {
    ++this.request;
    this.closeLightbox();
    this.releasePlayer();
    this.releaseCache();
    this.input.value = '';
    if (restoreServer && this.serverEntries) {
      this.mode = 'server';
      this.entries = this.serverEntries;
      this.read = null;
      this.updateButtons();
      this.notify('已恢复本机服务直连素材模式。');
      if (this.id) this.select(this.id, this.t);
      this.onChange?.();
      return;
    }
    this.mode = null;
    this.entries = null;
    this.read = null;
    this.updateButtons();
    this.onChange?.();
  }

  disposeAll() {
    this.closeLightbox();
    this.releasePlayer();
    this.releaseCache();
  }

  releaseCache() {
    ++this.cacheSession;
    this.inflight.clear();
    for (const url of this.cache.values()) URL.revokeObjectURL(url);
    this.cache.clear();
  }

  releasePlayer() {
    ++this.playerSession;
    this.pendingPlay = null;
    if (this.player) {
      this.player.pause();
      this.player.removeAttribute('src');
      this.player.load();
    }
    if (this.mediaURL && this.isBlobMedia) URL.revokeObjectURL(this.mediaURL);
    this.programSeeks = [];
    this.player = this.mediaURL = this.frame = this.entry = this.image = this.frameLabel = null;
    this.isBlobMedia = false;
    this.host.replaceChildren();
    this.host.hidden = true;
  }

  select(id, t = 0) {
    this.releasePlayer();
    this.id = id;
    this.t = t;
    if (!id || !this.isReady()) return;
    this.entry = this.entries?.[id];
    if (!this.entry) return;

    const head = document.createElement('div');
    head.className = 'local-head';
    this.frameLabel = document.createElement('span');
    this.frameLabel.className = 'sub';
    this.frameLabel.textContent = `关键帧 · ${formatClock(t)}`;
    const zoomBtn = document.createElement('button');
    zoomBtn.type = 'button';
    zoomBtn.className = 'local-zoom';
    zoomBtn.textContent = '🔍 看大图';
    zoomBtn.onclick = () => this.openCurrentFrameLightbox();
    head.append(this.frameLabel, zoomBtn);

    this.image = document.createElement('img');
    this.image.hidden = true;
    this.image.title = '点击查看高清关键帧大图';
    this.image.onclick = () => this.openCurrentFrameLightbox();
    this.image.onload = () => {
      this.host.hidden = false;
      this.image.hidden = false;
    };
    this.image.onerror = () => { this.image.hidden = true; };

    this.host.append(head, this.image);
    this.sync(t);
    if (this.entry.media_relpath) this.loadVideo(this.entry.media_relpath, this.playerSession);
  }

  openCurrentFrameLightbox() {
    const frames = this.entry?.thumb_files;
    if (!frames?.length) return;
    const current = this.frame || nearest(frames, this.t);
    const idx = Math.max(0, frames.indexOf(current));
    this.openLightbox(frames, idx, this.id);
  }

  async loadVideo(path, session) {
    try {
      let srcUrl = null;
      let isBlob = false;
      if (this.mode === 'server') {
        srcUrl = this.resolveUrl(path);
      } else if (this.read) {
        const file = await this.read(path);
        if (session !== this.playerSession || !file) return;
        srcUrl = URL.createObjectURL(file);
        isBlob = true;
      }
      if (!srcUrl || session !== this.playerSession) {
        if (isBlob && srcUrl) URL.revokeObjectURL(srcUrl);
        return;
      }
      this.mediaURL = srcUrl;
      this.isBlobMedia = isBlob;

      const player = this.player = document.createElement('video');
      player.controls = player.playsInline = true;
      player.preload = 'metadata';
      player.onloadedmetadata = () => {
        if (session !== this.playerSession) return;
        const targetTime = this.pendingPlay ? this.pendingPlay.t : this.t;
        this.seekPlayer(targetTime);
        player.playbackRate = this.rate;
        this.host.append(player);
        this.host.hidden = false;
        if (this.pendingPlay) {
          const { fallback } = this.pendingPlay;
          this.pendingPlay = null;
          player.play().catch(() => fallback?.());
        }
      };
      player.onplay = () => { if (session === this.playerSession) this.onPlay(); };
      player.onpause = () => {
        if (session === this.playerSession) document.getElementById('play').textContent = '播放';
      };
      player.onended = () => {
        if (session === this.playerSession) this.onSeek(player.duration);
      };
      player.ontimeupdate = () => {
        if (session === this.playerSession && !player.paused && !player.seeking) this.onSeek(player.currentTime);
      };
      player.onseeked = () => {
        if (session !== this.playerSession) return;
        const now = performance.now();
        this.programSeeks = this.programSeeks.filter(item => now - item.at < 3000);
        const idx = this.programSeeks.findIndex(item => Math.abs(player.currentTime - item.target) <= 0.25);
        if (idx !== -1) {
          this.programSeeks.splice(0, idx + 1);
          return;
        }
        if (Math.abs(player.currentTime - this.t) > 0.05) this.onSeek(player.currentTime);
      };
      player.onerror = () => {
        if (session !== this.playerSession) return;
        const fallback = this.pendingPlay?.fallback;
        this.pendingPlay = null;
        player.remove();
        this.player = null;
        this.host.hidden = !this.image || this.image.hidden;
        if (fallback) fallback();
        else this.notify('浏览器无法解码这段本地视频，仍可查看关键帧与路线笔记。');
      };
      player.src = srcUrl;
    } catch {
      if (session === this.playerSession) this.notify('暂时无法读取本地视频，仍可浏览路线。');
    }
  }

  async showFrame(frame, session) {
    const resolved = this.resolveUrl(frame.relpath);
    const url = typeof resolved === 'string' ? resolved : await resolved;
    if (session !== this.playerSession || this.frame !== frame) return;
    if (!url) {
      if (this.image) this.image.hidden = true;
      return;
    }
    if (this.image) {
      this.image.alt = `本地关键帧 · ${frame.t_sec} 秒`;
      this.image.src = url;
    }
    if (this.frameLabel) this.frameLabel.textContent = `关键帧 · ${formatClock(frame.t_sec)}`;
  }

  seekPlayer(t) {
    this.t = t;
    const player = this.player;
    if (!player || player.readyState < 1) return;
    const target = Number.isFinite(player.duration)
      ? Math.min(player.duration, Math.max(0, t))
      : Math.max(0, t);
    if (!player.seeking && Math.abs(player.currentTime - target) < 0.02) return;
    const now = performance.now();
    this.programSeeks = this.programSeeks.filter(item => now - item.at < 3000);
    this.programSeeks.push({ target, at: now });
    if (this.programSeeks.length > 12) this.programSeeks.shift();
    player.currentTime = target;
  }

  play(t, rate, fallback) {
    this.setRate(rate);
    if (!this.player) return false;
    if (this.player.readyState < 1) {
      this.pendingPlay = { t, fallback };
      return true;
    }
    this.pendingPlay = null;
    this.seekPlayer(t);
    this.player.play().catch(fallback);
    return true;
  }

  cancelPendingPlay() {
    this.pendingPlay = null;
  }

  sync(t, seek = true) {
    this.t = t;
    if (seek) this.seekPlayer(t);
    const frames = this.entry?.thumb_files;
    if (!frames?.length) return;
    const frame = nearest(frames, t);
    if (frame === this.frame) return;
    this.frame = frame;
    this.showFrame(frame, this.playerSession);
  }

  setRate(rate) {
    this.rate = rate;
    if (this.player) this.player.playbackRate = rate;
  }

  bindLightbox() {
    this.lb = document.getElementById('lightbox');
    if (!this.lb) return;
    this.lbImg = document.getElementById('lightbox-img');
    this.lbTitle = document.getElementById('lightbox-title');
    this.lbMeta = document.getElementById('lightbox-meta');
    this.lbPrev = document.getElementById('lightbox-prev');
    this.lbNext = document.getElementById('lightbox-next');
    this.lbPlay = document.getElementById('lightbox-play');
    this.lbClose = document.getElementById('lightbox-close');

    this.lbClose.onclick = () => this.closeLightbox();
    this.lbPrev.onclick = () => this.stepLightbox(-1);
    this.lbNext.onclick = () => this.stepLightbox(1);
    this.lbPlay.onclick = () => {
      if (!this.lightboxState) return;
      const { frames, index, videoId } = this.lightboxState;
      const frame = frames[index];
      this.closeLightbox();
      if (frame) this.onJumpVideo?.(videoId, frame.t_sec);
    };
    this.lb.onclick = e => {
      if (e.target === this.lb) this.closeLightbox();
    };

    let swipeX = null;
    this.lb.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'mouse') swipeX = e.clientX;
    });
    this.lb.addEventListener('pointerup', e => {
      if (swipeX == null) return;
      const dx = e.clientX - swipeX;
      swipeX = null;
      if (Math.abs(dx) > 45) this.stepLightbox(dx < 0 ? 1 : -1);
    });

    document.addEventListener('keydown', e => {
      if (!this.lightboxState || this.lb.hidden) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        this.closeLightbox();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        this.stepLightbox(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        this.stepLightbox(1);
      }
    });
  }

  openLightbox(frames, index = 0, videoId = '', titleText = '') {
    if (!this.lb || !this.isReady() || !frames?.length) return;
    const trigger = document.activeElement;
    this.lightboxState = {
      frames,
      index: Math.max(0, Math.min(frames.length - 1, index)),
      videoId,
      titleText: titleText || videoId,
      trigger,
    };
    this.lb.hidden = false;
    this.renderLightboxFrame();
    this.lbClose.focus();
  }

  stepLightbox(delta) {
    if (!this.lightboxState) return;
    const next = this.lightboxState.index + delta;
    if (next < 0 || next >= this.lightboxState.frames.length) return;
    this.lightboxState.index = next;
    this.renderLightboxFrame();
  }

  async renderLightboxFrame() {
    if (!this.lightboxState) return;
    const lbSession = ++this.lightboxSession;
    const { frames, index, videoId, titleText } = this.lightboxState;
    const frame = frames[index];
    this.lbTitle.textContent = titleText;
    this.lbMeta.textContent = `${formatClock(frame.t_sec)}（${frame.t_sec.toFixed(1)}s）· ${index + 1} / ${frames.length}`;
    this.lbPrev.disabled = index <= 0;
    this.lbNext.disabled = index >= frames.length - 1;
    this.lbPlay.textContent = this.hasVideo(videoId)
      ? `▶ 从 ${formatClock(frame.t_sec)} 播放原视频`
      : `▶ 定位路线至 ${formatClock(frame.t_sec)}`;

    this.lbImg.alt = `${titleText} · ${formatClock(frame.t_sec)} 关键帧大图`;
    const resolved = this.resolveUrl(frame.relpath);
    const url = typeof resolved === 'string' ? resolved : await resolved;
    if (lbSession !== this.lightboxSession || !this.lightboxState) return;
    if (url) this.lbImg.src = url;
  }

  closeLightbox() {
    if (!this.lb || this.lb.hidden) return;
    ++this.lightboxSession;
    const trigger = this.lightboxState?.trigger;
    this.lightboxState = null;
    this.lb.hidden = true;
    this.lbImg.removeAttribute('src');
    if (trigger && typeof trigger.focus === 'function') trigger.focus();
  }
}
