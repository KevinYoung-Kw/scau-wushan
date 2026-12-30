# SPDX-License-Identifier: MIT
"""五山 L2 开工精抽：按站点时间窗截取原分辨率高清帧并生成建档模板。"""

from __future__ import annotations

import argparse
import math
import re
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import common


MAX_FRAMES = 40


def _number_text(value: float) -> str:
    return f"{value:.6g}"


def _find_ffmpeg(explicit) -> Path:
    if explicit:
        path = Path(explicit)
        if not path.is_file():
            raise FileNotFoundError(f"ffmpeg 不存在：{path}")
        return path
    found = shutil.which("ffmpeg")
    if found:
        return Path(found)
    for candidate in (
        "C:/ffmpeg/bin/ffmpeg.exe",
        "C:/Program Files/ffmpeg/bin/ffmpeg.exe",
        "C:/Program Files (x86)/ffmpeg/bin/ffmpeg.exe",
    ):
        path = Path(candidate)
        if path.is_file():
            return path
    raise FileNotFoundError("未找到 ffmpeg，请安装或用 --ffmpeg 指定")


def _safe_id(value: str, label: str) -> str:
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", value) or ".." in value:
        raise ValueError(f"{label} 只能包含字母、数字、点、下划线与短横线")
    return value


def _clean_sequence(directory: Path, prefix: str) -> None:
    if not directory.is_dir():
        return
    for path in directory.glob(f"{prefix}*.jpg"):
        path.unlink()


def _normalize_sequence(directory: Path, prefix: str) -> list[Path]:
    files = sorted(directory.glob(f"{prefix}*.jpg"), key=lambda path: path.name)
    staged = []
    for index, path in enumerate(files):
        temporary = directory / f"{prefix}__stage_{index:04d}.jpg"
        path.rename(temporary)
        staged.append(temporary)
    final = []
    for index, temporary in enumerate(staged):
        target = directory / f"{prefix}{index:04d}.jpg"
        temporary.rename(target)
        final.append(target)
    return final


def clamp_fps(start: float, end: float, requested: float,
              max_frames: int = MAX_FRAMES) -> tuple[float, int]:
    duration = end - start
    if duration <= 0:
        raise ValueError("结束时间必须大于开始时间")
    count = max(1, int(math.ceil(duration * requested)))
    if count <= max_frames:
        return requested, count
    effective = max_frames / duration
    if effective <= 0:
        effective = requested
    return effective, max_frames


def _load_manifest(local_dir: Path) -> dict:
    path = local_dir / "manifest.local.json"
    if not path.is_file():
        raise FileNotFoundError(f"找不到 {path}")
    data = common.load_json_strict(path)
    if not isinstance(data, dict) or not isinstance(data.get("videos"), dict):
        raise RuntimeError("manifest.local.json 结构无效")
    return data


def _resolve_input(local_dir: Path, video_id: str, override) -> Path:
    if override:
        path = Path(override).resolve()
        if not path.is_file():
            raise FileNotFoundError(f"视频不存在：{override}")
        return path
    manifest = _load_manifest(local_dir)
    entry = manifest["videos"].get(video_id)
    if not isinstance(entry, dict):
        raise KeyError(f"manifest 中没有视频 {video_id}")
    relpath = entry.get("media_relpath")
    if not relpath:
        raise ValueError(
            f"manifest 中 {video_id} 无 media_relpath，请用 --input 指定原片")
    path = (local_dir / relpath).resolve()
    try:
        path.relative_to(local_dir.resolve())
    except ValueError as exc:
        raise ValueError("manifest 的 media_relpath 必须位于本机素材目录内") from exc
    if not path.is_file():
        raise FileNotFoundError(f"manifest 指向的视频不存在：{relpath}")
    return path


def _relative(path, root) -> str | None:
    try:
        return Path(path).resolve().relative_to(Path(root).resolve()).as_posix()
    except ValueError:
        return None


def _extract_frames(ffmpeg, input_path: Path, out_dir: Path, start: float,
                    end: float, fps: float) -> list[Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    _clean_sequence(out_dir, "frame_")
    command = [
        ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
        "-ss", _number_text(start),
        "-i", input_path,
        "-t", _number_text(end - start),
        "-vf", f"fps={_number_text(fps)}",
        "-frames:v", str(MAX_FRAMES),
        "-map_metadata", "-1",
        "-q:v", "2",
        str(out_dir / "frame_%04d.jpg"),
    ]
    result = subprocess.run(
        [str(item) for item in command],
        capture_output=True, text=True, encoding="utf-8", errors="replace")
    if result.returncode != 0:
        raise RuntimeError(f"高清抽帧失败：{result.stderr.strip()}")
    frames = _normalize_sequence(out_dir, "frame_")
    if not frames:
        raise RuntimeError("指定时间窗内没有抽到任何画面")
    return frames


def _write_frame_list(out_dir: Path, local_dir: Path, video_id: str, site_id: str,
                      start: float, end: float, requested: float, effective: float,
                      frames: list[Path]) -> dict:
    payload = {
        "schema_version": 1,
        "video_id": video_id,
        "site_id": site_id,
        "start_sec": start,
        "end_sec": end,
        "duration_sec": round(end - start, 3),
        "requested_fps": requested,
        "effective_fps": round(effective, 6),
        "frame_count": len(frames),
        "frames_dir": _relative(out_dir, local_dir),
        "frames": [
            {
                "index": index,
                "t_sec": round(min(end, start + index / effective), 3),
                "filename": frame.name,
                "relpath": frame.name,
                "local_relpath": _relative(frame, local_dir),
            }
            for index, frame in enumerate(frames)
        ],
    }
    common.write_json_lf(out_dir / "frames.json", payload)
    return payload


def _write_dossier(local_dir: Path, site_id: str, video_id: str, start: float,
                   end: float, effective: float, out_dir: Path,
                   frame_count: int) -> Path:
    path = local_dir / "l2_dossiers" / f"{site_id}.md"
    frames_rel = _relative(out_dir, local_dir) or out_dir.name
    lines = [
        f"# L2 建档模板 · {site_id}",
        "",
        f"- 视频：`{video_id}`",
        f"- 时间窗：`{common.format_timestamp(start)}`–`{common.format_timestamp(end)}`"
        f"（{start:.3f}s–{end:.3f}s）",
        f"- 精抽帧：{frame_count} 张，约 {effective:.3f} fps",
        f"- 本机帧目录：`{frames_rel}/`",
        f"- 帧清单：`{frames_rel}/frames.json`",
        "",
        "## 逐帧构件记录",
        "",
        "| t_sec | 帧文件 | 构件分类 | 永久/临时 | 三态 | 说明 |",
        "| ---: | --- | --- | --- | --- | --- |",
        "|  |  | 墙体/门窗/屋檐/台阶/坡道/栏杆/铺装/灯杆/乔木/指示牌/店招 | permanent 或 temp | observed/estimated/unreadable |  |",
        "",
        "## 建档提醒",
        "",
        "- 永久构造（建筑本体、台阶、护栏、固定排水沟、乔木主干）与临时物体（店招、横幅、摊点、停放单车）必须分开。",
        "- `observed` 必须绑定精确 `t_sec`；看不清一律 `unreadable`，不猜店名、楼层数、栏杆根数或树种。",
        "- 本模板与帧目录仅存本机，不写入原始经纬度、设备信息或本机绝对路径。",
        "",
    ]
    common.write_text_lf(path, "\n".join(lines))
    return path


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="五山 L2 开工按需精抽")
    parser.add_argument("--local-dir", required=True)
    parser.add_argument("--video-id", required=True)
    parser.add_argument("--site-id", required=True)
    parser.add_argument("--start", required=True, help="秒或 MM:SS")
    parser.add_argument("--end", required=True, help="秒或 MM:SS")
    parser.add_argument("--fps", type=float, default=1.0)
    parser.add_argument("--input", default=None, help="覆盖 manifest 中的原片路径")
    parser.add_argument("--out", default=None)
    parser.add_argument("--dossier", action="store_true",
                        help="生成空白 L2 建档 Markdown 模板")
    parser.add_argument("--ffmpeg", default=None)
    args = parser.parse_args(argv)
    try:
        local_dir = Path(args.local_dir)
        video_id = _safe_id(args.video_id, "--video-id")
        if not common.VIDEO_ID_RE.match(video_id):
            raise ValueError("--video-id 必须匹配 vid-YYMMDD-小写短横线标识")
        site_id = _safe_id(args.site_id, "--site-id")
        start = common.parse_timestamp(args.start)
        end = common.parse_timestamp(args.end)
        if not end > start:
            raise ValueError("--end 必须大于 --start")
        if not math.isfinite(args.fps) or args.fps <= 0:
            raise ValueError("--fps 必须为正数")
        ffmpeg = _find_ffmpeg(args.ffmpeg)
        input_path = _resolve_input(local_dir, video_id, args.input)
        out_dir = Path(args.out) if args.out else local_dir / "l2_frames" / site_id
        effective, expected = clamp_fps(start, end, args.fps)
        frames = _extract_frames(ffmpeg, input_path, out_dir, start, end, effective)
        payload = _write_frame_list(
            out_dir, local_dir, video_id, site_id, start, end,
            args.fps, effective, frames)
        print(f"站点：{site_id}；帧数：{payload['frame_count']}（预期 {expected}）")
        print(f"输出：{out_dir}")
        if args.dossier:
            dossier = _write_dossier(
                local_dir, site_id, video_id, start, end, effective, out_dir,
                payload["frame_count"])
            print(f"建档模板：{dossier}")
        return 0
    except Exception as exc:
        print(f"错误：{exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
