# SPDX-License-Identifier: MIT
"""实拍地图本机街景服务。仅在预热或缓存未命中时启动一个后台 Blender。"""

from __future__ import annotations

import atexit
from concurrent.futures import Future
import hashlib
import json
import math
import os
from pathlib import Path
import queue
import re
import shutil
import subprocess
import sys
import threading
import time

if __package__:
    from .common import is_campus_xy
    from . import engine_overlay
else:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from common import is_campus_xy
    import engine_overlay


WORKER = Path(__file__).resolve().with_name("blender_streetview_worker.py")
PREFIX = b"SVJSON:"
CACHE_NAME = re.compile(r"[0-9a-f]{24}\.jpg")
_SAMPLE_RE = re.compile(r"Sample\s+(\d+)\s*/\s*(\d+)", re.IGNORECASE)
_RENDERING_SAMPLES_RE = re.compile(r"Rendering\s+(\d+)\s*/\s*(\d+)\s*samples", re.IGNORECASE)
_DENOISING_RE = re.compile(r"\bDenoising\b", re.IGNORECASE)
_PREPARING_RE = re.compile(r"\b(?:Updating|Synchronizing|Loading|Building)\b", re.IGNORECASE)

DEFAULT_EST_LOAD_SEC = 55.0
DEFAULT_EST_FIRST_RENDER_SEC = 34.0
DEFAULT_EST_WARM_RENDER_SEC = 7.5


def _clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def parse_cycles_progress(line: str) -> dict | None:
    """解析 Blender / Cycles 标准输出中的单行实时进度。"""
    if not line:
        return None
    for pattern in (_SAMPLE_RE, _RENDERING_SAMPLES_RE):
        match = pattern.search(line)
        if match:
            sample = int(match.group(1))
            total = int(match.group(2))
            if total > 0:
                return {"stage": "rendering", "sample": sample, "total_samples": total}
    if _DENOISING_RE.search(line):
        return {"stage": "denoising"}
    if _PREPARING_RE.search(line):
        return {"stage": "preparing"}
    return None


def find_blender(explicit=None) -> str | None:
    """显式路径优先。只有没指定时才在 PATH 或标准安装目录寻找。"""
    if explicit is not None:
        return shutil.which(os.fspath(explicit))
    exe = shutil.which("blender")
    if not exe and os.name == "nt" and os.environ.get("ProgramFiles"):
        root = Path(os.environ["ProgramFiles"]) / "Blender Foundation"
        for path in sorted(root.glob("Blender */blender.exe"), reverse=True):
            if path.is_file():
                return str(path)
    return exe


def validate_render_params(raw: dict) -> dict:
    """只接收有限的地图参数。进程命令、请求 ID 与写入路径由服务端生成。"""
    if not isinstance(raw, dict):
        raise ValueError("渲染参数须为 JSON 对象")

    def number(name, default=None):
        value = raw.get(name, default)
        if type(value) not in (int, float) or not -sys.float_info.max <= value <= sys.float_info.max:
            raise ValueError(f"{name} 须为有限数值")
        return float(value)

    x, y = number("x"), number("y")
    if not is_campus_xy((x, y)):
        raise ValueError("x、y 须为校内平面米制坐标")
    params = {"x": x, "y": y, "yaw_deg": (number("yaw_deg") + 180) % 360 - 180}
    for name, default, low, high in (
        ("pitch_deg", -4.0, -90, 90),
        ("fov_deg", 68.0, 20, 120),
        ("eye_height", 1.6, 0.1, 10),
    ):
        value = number(name, default)
        if not low <= value <= high:
            raise ValueError(f"{name} 须在 {low} 到 {high} 之间")
        params[name] = value
    for name, default, low, high in (
        ("width", 960, 320, 1920), ("height", 540, 180, 1080), ("samples", 24, 8, 128),
    ):
        value = raw.get(name, default)
        if type(value) is not int or not low <= value <= high:
            raise ValueError(f"{name} 须为 {low} 到 {high} 之间的整数")
        params[name] = value
    tod = raw.get("time_of_day", "day")
    if tod not in ("day", "night"):
        raise ValueError("time_of_day 须为 day 或 night")
    params["time_of_day"] = tod
    if type(raw.get("force", False)) is not bool:
        raise ValueError("force 须为布尔值")
    params["force"] = raw.get("force", False)
    return params


def compute_scene_fingerprint(
    blend_file: str | Path | None,
    overlay_fingerprint: str | None = None,
) -> str | None:
    """结合底本元数据（文件名、大小、mtime_ns）与增量清单指纹生成场景指纹。"""
    blend_meta = None
    if blend_file is not None:
        bp = Path(blend_file)
        if bp.is_file():
            st = bp.stat()
            blend_meta = {"name": bp.name, "size": st.st_size, "mtime_ns": st.st_mtime_ns}
    if blend_meta is None and not overlay_fingerprint:
        return None
    payload = json.dumps(
        {"blend": blend_meta, "overlay": overlay_fingerprint or None},
        sort_keys=True,
        ensure_ascii=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(payload.encode("ascii")).hexdigest()[:24]


def render_cache_key(params: dict, scene_fingerprint: str | None = None) -> str:
    """只量化缓存桶。渲染仍用第一次传入的精确机位，正西两侧共用同一桶。"""
    values = validate_render_params(params)
    values.pop("force")
    for name, step in (("x", 0.5), ("y", 0.5), ("yaw_deg", 2), ("pitch_deg", 2)):
        value = values[name] / step
        bucket = math.floor(abs(value) + 0.5)
        values[name] = -bucket if value < 0 else bucket
    values["yaw_deg"] %= 180
    if scene_fingerprint:
        values["_scene_fingerprint"] = str(scene_fingerprint)
    payload = json.dumps(values, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(payload.encode("ascii")).hexdigest()[:24]


def _read_messages(stream, messages, on_progress=None):
    """持续排空 Blender 的日志，避免输出管道写满阻塞渲染，并解析 Cycles 实时进度。"""
    try:
        for raw_line in stream:
            for part in raw_line.split(b"\r"):
                if not part:
                    continue
                if part.startswith(PREFIX):
                    try:
                        message = json.loads(part[len(PREFIX):])
                    except (UnicodeError, ValueError):
                        continue
                    if isinstance(message, dict):
                        messages.put(message)
                    continue
                if on_progress is not None:
                    text = part.decode("utf-8", errors="ignore").strip()
                    event = parse_cycles_progress(text)
                    if event is not None:
                        try:
                            on_progress(event)
                        except Exception:
                            pass
    finally:
        messages.put(None)


def _send(process, message):
    # 使用 ASCII 转义，兼容 Windows 的非 UTF-8 控制台和中文缓存目录。
    process.stdin.write((json.dumps(message, ensure_ascii=True) + "\n").encode("ascii"))
    process.stdin.flush()


class StreetviewRenderDaemon:
    """一个线程独占子进程。HTTP 线程可并发调用，队列只保留最后一个等待者。"""

    def __init__(
        self,
        blend_file,
        cache_dir,
        blender_exe=None,
        idle_timeout_sec=900,
        engine_overlay_dir=None,
        overlay_manifest=None,
        scene_fingerprint=None,
    ):
        self.blend_file = Path(blend_file).resolve() if blend_file else None
        self.cache_dir = Path(cache_dir).resolve()
        self.blender_exe = find_blender(blender_exe)
        self.idle_timeout_sec = float(idle_timeout_sec)
        if not math.isfinite(self.idle_timeout_sec) or self.idle_timeout_sec <= 0:
            raise ValueError("闲置超时须为正数")
        self.engine_overlay_dir = Path(engine_overlay_dir).resolve() if engine_overlay_dir else None
        self.overlay_manifest = Path(overlay_manifest).resolve() if overlay_manifest else None
        self.overlay_enabled = False
        self.overlay_count = 0
        self.overlay_fingerprint = None
        self.scene_fingerprint = scene_fingerprint
        self._condition = threading.Condition()
        self._thread = None
        self._process = None
        self._pending = None
        self._closed = False
        self._stopping = False
        self._stop_epoch = 0
        self._last_use = 0.0
        self.device = self.error = None
        self._est_load_sec = DEFAULT_EST_LOAD_SEC
        self._est_first_render_sec = DEFAULT_EST_FIRST_RENDER_SEC
        self._est_warm_render_sec = DEFAULT_EST_WARM_RENDER_SEC
        self._stage_started_at = None
        self._render_started_at = None
        self._render_phase_started_at = None
        self._render_phase_first_sample = None
        self._sample = None
        self._total_samples = None
        self._first_frame_done = False
        if not self.blender_exe:
            self.error = "未找到 Blender"
        elif not self.blend_file or not self.blend_file.is_file():
            self.error = "未找到校园 Blender 底本"
        self._init_overlay()
        self.state = "disabled" if self.error else "idle"
        self._stage = "disabled" if self.error else "idle"

    def _init_overlay(self):
        if self.overlay_manifest is not None and self.overlay_manifest.is_file():
            try:
                manifest = json.loads(self.overlay_manifest.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                manifest = None
            if isinstance(manifest, dict) and isinstance(manifest.get("entries"), list):
                self.overlay_enabled = True
                self.overlay_count = int(manifest.get("entry_count", len(manifest["entries"])))
                self.overlay_fingerprint = manifest.get("fingerprint")
        elif (
            self.blend_file is not None
            and self.blend_file.is_file()
            and engine_overlay.is_engine_overlay_dir_available(self.engine_overlay_dir)
        ):
            dest = self.cache_dir / "overlay_manifest.json"
            manifest = engine_overlay.build_overlay_manifest(
                self.engine_overlay_dir,
                blend_file=self.blend_file,
                out_path=dest,
            )
            self.overlay_manifest = dest
            self.overlay_enabled = True
            self.overlay_count = int(manifest["entry_count"])
            self.overlay_fingerprint = manifest["fingerprint"]
        if not self.scene_fingerprint and self.blend_file is not None and self.blend_file.is_file():
            if self.overlay_enabled:
                self.scene_fingerprint = compute_scene_fingerprint(
                    self.blend_file, self.overlay_fingerprint
                )

    def _reset_progress_locked(self, stage: str, started_at: float | None = None):
        self._stage = stage
        self._stage_started_at = started_at
        self._render_started_at = None
        self._render_phase_started_at = None
        self._render_phase_first_sample = None
        self._sample = None
        self._total_samples = None

    def _stage_label_locked(self) -> str:
        stage = self._stage
        if stage == "idle":
            return "待命（点击后自动启动 RTX 3080）"
        if stage == "loading":
            return "第 1 步：CPU 正在读入整校底本（此时 3080 暂待命）"
        if stage == "preparing":
            return "第 2 步：正在把场景传入 3080 显存"
        if stage == "rendering":
            if self._sample is not None and self._total_samples:
                return f"第 2 步：RTX 3080 光线追踪中（{self._sample} / {self._total_samples} 采样）"
            return "第 2 步：RTX 3080 光线追踪中"
        if stage == "denoising":
            return "第 2 步：3080 智能降噪收尾中"
        if stage == "ready":
            return "就绪（3080 已预热，随时秒出）"
        if stage == "error":
            return f"渲染出错：{self.error}" if self.error else "渲染出错"
        return self.error or "未启用本机渲染服务"

    def _progress_snapshot_locked(self, now: float | None = None) -> dict:
        if now is None:
            now = time.monotonic()
        stage = self._stage
        elapsed = (
            max(0.0, now - self._stage_started_at)
            if self._stage_started_at is not None and stage in ("loading", "preparing", "rendering", "denoising")
            else 0.0
        )
        eta = None
        if stage == "idle":
            progress = 0.0
        elif stage == "loading":
            est = max(1.0, self._est_load_sec)
            progress = _clamp((elapsed / est) * 0.95, 0.0, 0.95)
            rem = est - elapsed
            eta = round(rem, 1) if rem >= 0 else None
        elif stage == "preparing":
            total_est = self._est_warm_render_sec if self._first_frame_done else self._est_first_render_sec
            render_elapsed = (
                max(0.0, now - self._render_started_at)
                if self._render_started_at is not None else elapsed
            )
            prep_est = max(1.5, total_est * 0.25)
            progress = _clamp((render_elapsed / prep_est) * 0.15, 0.02, 0.15)
            rem = total_est - render_elapsed
            eta = round(rem, 1) if rem >= 0 else None
        elif stage == "rendering":
            total_est = self._est_warm_render_sec if self._first_frame_done else self._est_first_render_sec
            render_elapsed = (
                max(0.0, now - self._render_started_at)
                if self._render_started_at is not None else elapsed
            )
            sample, total = self._sample, self._total_samples
            if sample is not None and total and total > 0:
                ratio = _clamp(sample / total, 0.0, 1.0)
                progress = _clamp(0.15 + 0.80 * ratio, 0.15, 0.95)
                if sample >= total:
                    eta = 0.5
                elif (
                    self._render_phase_started_at is not None
                    and self._render_phase_first_sample is not None
                    and sample > self._render_phase_first_sample
                ):
                    phase_elapsed = max(0.0, now - self._render_phase_started_at)
                    rate = phase_elapsed / (sample - self._render_phase_first_sample)
                    rem = rate * (total - sample) + 0.5
                    eta = round(rem, 1) if rem >= 0 else None
                else:
                    rem = total_est - render_elapsed
                    eta = round(rem, 1) if rem >= 0 else None
            else:
                progress = _clamp(0.15 + 0.77 * (render_elapsed / max(1.0, total_est)), 0.15, 0.92)
                rem = total_est - render_elapsed
                eta = round(rem, 1) if rem >= 0 else None
        elif stage == "denoising":
            progress = 0.96
            rem = 2.0 - elapsed
            eta = round(rem, 1) if rem >= 0 else None
        elif stage == "ready":
            progress = 1.0
        else:
            progress = 0.0
        return {
            "stage": stage,
            "stage_label": self._stage_label_locked(),
            "progress": round(progress, 3),
            "elapsed_sec": round(elapsed, 1),
            "eta_sec": eta,
            "sample": self._sample,
            "total_samples": self._total_samples,
            "first_frame_done": self._first_frame_done,
        }

    def _on_progress(self, event: dict, epoch: int):
        now = time.monotonic()
        with self._condition:
            if self._closed or self._stop_epoch != epoch:
                return
            if self.state != "rendering":
                return
            ev_stage = event.get("stage")
            if ev_stage == "rendering":
                sample = event.get("sample")
                total = event.get("total_samples")
                if self._stage != "rendering":
                    self._stage = "rendering"
                    self._stage_started_at = now
                    if sample is not None and sample > 0:
                        self._render_phase_started_at = now
                        self._render_phase_first_sample = sample
                elif self._render_phase_started_at is None and sample is not None and sample > 0:
                    self._render_phase_started_at = now
                    self._render_phase_first_sample = sample
                if sample is not None:
                    self._sample = sample
                if total:
                    self._total_samples = total
            elif ev_stage == "denoising":
                if self._stage != "denoising":
                    self._stage = "denoising"
                    self._stage_started_at = now
            elif ev_stage == "preparing":
                if self._stage == "preparing" and self._stage_started_at is None:
                    self._stage_started_at = now

    def status(self) -> dict:
        count = sum(1 for p in self.cache_dir.glob("*.jpg")
                    if CACHE_NAME.fullmatch(p.name) and p.is_file())
        with self._condition:
            payload = {
                "available": self.state != "disabled",
                "state": self.state,
                "device": self.device,
                "error": self.error,
                "cache_count": count,
                "overlay_enabled": self.overlay_enabled,
                "overlay_count": self.overlay_count,
                "overlay_fingerprint": self.overlay_fingerprint,
            }
            payload.update(self._progress_snapshot_locked())
            return payload

    def _start_locked(self):
        now = time.monotonic()
        self._last_use = now
        if self.state in ("idle", "error"):
            self.state, self.error = "loading", None
            self._reset_progress_locked("loading", started_at=now)
        if self._stopping:
            return
        if self._thread is None:
            self._thread = threading.Thread(target=self._run, name="streetview", daemon=True)
            self._thread.start()
            atexit.register(self.close)
        self._condition.notify_all()

    def warmup(self) -> dict:
        """非阻塞预热，轮询 status() 查看进度。"""
        with self._condition:
            if self.state != "disabled":
                self._start_locked()
        return self.status()

    def render(self, params: dict, force: bool = False) -> dict:
        """同步等待当前请求，缓存和被替换的请求立即返回。"""
        params = validate_render_params(params)
        key = render_cache_key(params, scene_fingerprint=self.scene_fingerprint)
        path = self.cache_dir / (key + ".jpg")
        refresh = params.pop("force") or force
        with self._condition:
            if self._closed:
                return {"ok": False, "error": "渲染服务已关闭"}
            self._last_use = time.monotonic()
            if self._pending:
                self._pending[1].set_result({"ok": False, "superseded": True})
                self._pending = None
            if not refresh and path.is_file() and path.stat().st_size:
                return {"ok": True, "key": key, "path": str(path), "cached": True,
                        "elapsed_ms": 0, "device": self.device}
            if self.state == "disabled":
                return {"ok": False, "error": self.error}
            result = Future()
            self._pending = (dict(params, id=key, out_path=str(path)), result)
            self._start_locked()
        return result.result()

    def stop(self) -> dict:
        """主动停止后台 Blender 以释放内存与显存，但保留后续懒启动能力。"""
        with self._condition:
            if self._closed or self.state == "disabled":
                return self.status()
            self._stop_epoch += 1
            self._stopping = True
            self.state = "idle"
            self.device = None
            self.error = None
            self._first_frame_done = False
            self._reset_progress_locked("idle", started_at=None)
            if self._pending:
                self._pending[1].set_result({"ok": False, "error": "渲染服务已停止"})
                self._pending = None
            thread = self._thread
            self._condition.notify_all()
        try:
            if thread is not None and thread is not threading.current_thread():
                thread.join(timeout=15)
                if thread.is_alive():
                    with self._condition:
                        proc = self._process
                    if proc is not None:
                        try:
                            proc.kill()
                        except OSError:
                            pass
                        try:
                            proc.wait(timeout=5)
                        except (OSError, subprocess.TimeoutExpired):
                            pass
                    thread.join(timeout=5)
        finally:
            with self._condition:
                self._stopping = False
                if self._thread is thread:
                    if thread is None or not thread.is_alive():
                        self._thread = None
                        self._process = None
                        atexit.unregister(self.close)
                    else:
                        # 极端情况下旧线程仍卡住：脱钩避免阻塞后续请求，状态保持 idle 并在错误字段注明。
                        self._thread = None
                        self._process = None
                        self.error = "旧渲染线程未及时退出，已强制脱钩"
                elif thread is None:
                    self._process = None
                if not self._closed and self.state == "loading":
                    self._start_locked()
        return self.status()

    def close(self):
        """可重复调用，包括还在加载、渲染或长时间闲置时。"""
        with self._condition:
            self._closed = True
            self._stop_epoch += 1
            self.state = "disabled"
            self.device = None
            self._first_frame_done = False
            self._reset_progress_locked("disabled", started_at=None)
            if self._pending:
                self._pending[1].set_result({"ok": False, "error": "渲染服务已关闭"})
                self._pending = None
            thread = self._thread
            self._condition.notify_all()
        if thread is not None and thread is not threading.current_thread():
            thread.join()
            atexit.unregister(self.close)
        with self._condition:
            if self._thread is thread:
                self._thread = None

    def _receive(self, messages, expected, timeout, epoch=None):
        deadline = time.monotonic() + timeout
        while not self._closed and (epoch is None or self._stop_epoch == epoch):
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise RuntimeError("Blender 响应超时")
            try:
                message = messages.get(timeout=min(0.25, remaining))
            except queue.Empty:
                continue
            if message is None:
                if epoch is not None and self._stop_epoch != epoch:
                    raise RuntimeError("渲染服务已停止")
                raise RuntimeError("Blender 意外退出，请检查底本及可用内存")
            if message.get("event") == expected:
                return message
        if self._closed:
            raise RuntimeError("渲染服务已关闭")
        raise RuntimeError("渲染服务已停止")

    def _run(self):
        me = threading.current_thread()
        while True:
            with self._condition:
                self._condition.wait_for(
                    lambda: self._closed or self._stopping or self._thread is not me or self.state == "loading"
                )
                if self._closed or self._stopping or self._thread is not me:
                    return
                my_epoch = self._stop_epoch
            try:
                self._session(my_epoch)
            except (OSError, RuntimeError, ValueError) as exc:
                with self._condition:
                    if self._closed or self._stop_epoch != my_epoch:
                        continue
                    self.state = "error"
                    self.error = str(exc) if isinstance(exc, RuntimeError) else "Blender 进程通信失败"
                    self._reset_progress_locked("error", started_at=None)
                    self._first_frame_done = False
                    if self._pending:
                        self._pending[1].set_result({"ok": False, "error": self.error})
                        self._pending = None

    def _session(self, epoch: int):
        """独占进程直到闲置、停止、关闭或协议异常。回收完成前不会启动下一个进程。"""
        command = [self.blender_exe, "--factory-startup", "-b", "--disable-autoexec",
                   str(self.blend_file), "--python-exit-code", "1", "-P", str(WORKER), "--"]
        if self.overlay_enabled and self.overlay_manifest is not None:
            command.extend(["--engine-overlay", str(self.overlay_manifest)])
        load_started = time.monotonic()
        with self._condition:
            if self._closed or self._stop_epoch != epoch:
                return
            self._stage = "loading"
            self._stage_started_at = load_started
            self._sample = self._total_samples = None
        proc = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                stderr=subprocess.STDOUT,
                                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        with self._condition:
            self._process = proc
        messages = queue.Queue()
        reader = threading.Thread(
            target=_read_messages,
            args=(proc.stdout, messages, lambda ev: self._on_progress(ev, epoch)),
            daemon=True,
        )
        reader.start()
        try:
            ready = self._receive(messages, "ready", 600, epoch=epoch)
            now = time.monotonic()
            load_elapsed = max(0.0, now - load_started)
            with self._condition:
                if self._closed or self._stop_epoch != epoch:
                    return
                if load_elapsed > 0.0:
                    self._est_load_sec = round(
                        _clamp(0.7 * self._est_load_sec + 0.3 * load_elapsed, 1.0, 600.0), 2
                    )
                self.device, self.state = ready.get("device"), "ready"
                self._reset_progress_locked("ready", started_at=now)
                self._last_use = now
            while True:
                with self._condition:
                    while not self._closed and self._stop_epoch == epoch and not self._pending:
                        remaining = self.idle_timeout_sec - (time.monotonic() - self._last_use)
                        if remaining <= 0:
                            self.state = "idle"
                            self._first_frame_done = False
                            self._reset_progress_locked("idle", started_at=None)
                            return
                        if proc.poll() is not None:
                            raise RuntimeError("Blender 意外退出")
                        self._condition.wait(min(remaining, 0.5))
                    if self._closed or self._stop_epoch != epoch:
                        return
                    request, future = self._pending
                    self._pending = None
                    req_started = time.monotonic()
                    self.state, self.error = "rendering", None
                    self._reset_progress_locked("preparing", started_at=req_started)
                    self._render_started_at = req_started
                try:
                    _send(proc, request)
                    reply = self._receive(messages, "done", 900, epoch=epoch)
                    if reply.get("id") != request["id"]:
                        raise RuntimeError("街景请求 ID 不匹配")
                    if reply.get("ok") and not Path(request["out_path"]).is_file():
                        raise RuntimeError("Blender 未生成图片")
                except (OSError, RuntimeError, ValueError):
                    if not future.done():
                        with self._condition:
                            msg = "渲染服务已停止" if self._stop_epoch != epoch else "Blender 未完成渲染"
                        future.set_result({"ok": False, "error": msg})
                    raise
                done_now = time.monotonic()
                with self._condition:
                    self._last_use = done_now
                    self.device = reply.get("device", self.device)
                    self.error = reply.get("error")
                    if reply.get("ok") and self._render_started_at is not None:
                        render_elapsed = max(0.0, done_now - self._render_started_at)
                        if not self._first_frame_done:
                            self._est_first_render_sec = round(
                                _clamp(0.6 * self._est_first_render_sec + 0.4 * render_elapsed, 1.0, 600.0), 2
                            )
                            self._first_frame_done = True
                        else:
                            self._est_warm_render_sec = round(
                                _clamp(0.6 * self._est_warm_render_sec + 0.4 * render_elapsed, 0.5, 300.0), 2
                            )
                    if not self._closed and self._stop_epoch == epoch:
                        self.state = "ready"
                        next_stage = "ready" if reply.get("ok") else "error"
                        self._reset_progress_locked(next_stage, started_at=done_now)
                    reply.pop("event", None)
                    reply.pop("id", None)
                    if not future.done():
                        future.set_result(dict(reply, key=request["id"], cached=False,
                                               path=request["out_path"]))
        finally:
            with self._condition:
                quick_stop = self._closed or self._stop_epoch != epoch
            if quick_stop:
                try:
                    proc.kill()
                    proc.wait(timeout=5)
                except (OSError, subprocess.TimeoutExpired):
                    pass
            else:
                try:
                    _send(proc, {"cmd": "quit"})
                    proc.wait(timeout=12)
                except (OSError, subprocess.TimeoutExpired):
                    proc.kill()
                    proc.wait()
            try:
                proc.stdin.close()
            except OSError:
                pass
            reader.join(timeout=5)
            try:
                proc.stdout.close()
            except OSError:
                pass
            with self._condition:
                if self._process is proc:
                    self._process = None
                if self._stop_epoch == epoch:
                    self.device = None
                if self._stop_epoch == epoch and not self._closed and self.state != "error":
                    self._first_frame_done = False
