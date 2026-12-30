# SPDX-License-Identifier: GPL-3.0-only
"""启林南 01 段程序化标牌、贴花与做旧材质。仅写到包外缓存。

python -I textures.py --out <缓存目录> --contact-sheets
字体探测及延迟依赖加载改编自泰山 piaoxiang_north_gate（GPL-3.0-only）。
中文优先 Blender 随附 Noto Sans CJK，拉丁字母优先 Inter。仅需 Pillow、NumPy。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import random
import shutil
import site
import sys
from typing import Any

_HERE = Path(__file__).resolve().parent
DEFAULT_LAYOUT_PATH = _HERE / "layout.json"

np: Any = None
Image: Any = None
ImageDraw: Any = None
ImageFilter: Any = None
ImageFont: Any = None


def _ensure_imaging() -> None:
    """Lazily import numpy & Pillow, supporting `python -I` when packages live in user site-packages."""
    global np, Image, ImageDraw, ImageFilter, ImageFont
    if np is not None and Image is not None:
        return
    try:
        import numpy as _np
        from PIL import Image as _Image
        from PIL import ImageDraw as _ImageDraw
        from PIL import ImageFilter as _ImageFilter
        from PIL import ImageFont as _ImageFont
    except ModuleNotFoundError:
        user_site = site.getusersitepackages()
        if user_site and user_site not in sys.path and Path(user_site).is_dir():
            sys.path.append(user_site)
        import numpy as _np
        from PIL import Image as _Image
        from PIL import ImageDraw as _ImageDraw
        from PIL import ImageFilter as _ImageFilter
        from PIL import ImageFont as _ImageFont

    np = _np
    Image = _Image
    ImageDraw = _ImageDraw
    ImageFilter = _ImageFilter
    ImageFont = _ImageFont


def _is_inside_package(path: Path) -> bool:
    return Path(path).resolve().is_relative_to(_HERE)


def _safe_target(path: Path) -> Path:
    # 检查每个文件，防止包外缓存里的旧链接重定向到源码。
    if _is_inside_package(path) or path.is_symlink():
        raise ValueError(f"贴图缓存须独立于源码目录且不能使用输出文件链接：{path}")
    return path


def _font_dirs():
    """先找 Blender 本地字体，再找平台字体目录。"""
    try:
        import bpy
    except ImportError:
        pass
    else:
        for scope in ("LOCAL", "SYSTEM"):
            root = bpy.utils.resource_path(scope)
            if root:
                yield Path(root) / "datafiles/fonts"
    for key in ("BLENDER_SYSTEM_DATAFILES", "BLENDER_USER_DATAFILES"):
        if os.getenv(key):
            yield Path(os.environ[key]) / "fonts"
    for executable in (os.getenv("WUSHAN_BLENDER"), os.getenv("BLENDER_EXECUTABLE"),
                       shutil.which("blender"), sys.executable):
        if not executable:
            continue
        root = Path(executable).resolve().parent
        yield root / "datafiles/fonts"
        for parent in (root, root.parent):
            for pattern in ("*/datafiles/fonts", "Resources/*/datafiles/fonts",
                            "share/blender/*/datafiles/fonts"):
                yield from sorted(parent.glob(pattern), reverse=True)
    for key in ("WINDIR", "SystemRoot", "LOCALAPPDATA"):
        if os.getenv(key):
            folder = "Microsoft/Windows/Fonts" if key == "LOCALAPPDATA" else "Fonts"
            yield Path(os.environ[key]) / folder
    for relative in ("Library/Fonts", ".local/share/fonts", ".fonts"):
        yield Path.home() / relative
    yield Path("/Library/Fonts")
    for root in (Path("/usr/share/fonts"), Path("/usr/local/share/fonts")):
        yield root
        for sub in ("noto-cjk", "google-noto-cjk", "opentype/noto", "truetype/noto",
                    "truetype/inter", "truetype/dejavu", "opentype/source-han-sans"):
            yield root / sub


def _read_font(path, sample, families, cache_dir):
    def open_face(file):
        # Noto 的多地区 TTC 常含日文和简中面，优先取 SC。
        font = ImageFont.truetype(str(file), 40)
        if file.suffix.lower() == ".ttc":
            for index in range(1, 10):
                if font.getname()[0].endswith(" SC"):
                    break
                try:
                    candidate = ImageFont.truetype(str(file), 40, index=index)
                except OSError:
                    break
                if candidate.getname()[0].endswith(" SC"):
                    font = candidate
                    break
        return font

    source = path
    try:
        font = open_face(path)
    except OSError:
        if path.suffix.lower() != ".woff2" or cache_dir is None:
            return None
        try:
            from fontTools.ttLib import TTFont
        except ImportError:
            return None
        with TTFont(str(path)) as tt:
            suffix = ".otf" if "CFF " in tt or "CFF2" in tt else ".ttf"
            digest = hashlib.sha256(path.read_bytes()).hexdigest()[:16]
            path = _safe_target(cache_dir / (digest + suffix))
            tt.flavor = None
            tt.save(str(path))
        font = open_face(path)
    family, style = font.getname()
    if not family.startswith(families):
        return None
    missing = bytes(font.getmask("\uE999"))
    for char in set(sample):
        mask = font.getmask(char)
        if not mask.getbbox() or bytes(mask) == missing:
            return None
    return str(path.resolve()), str(source.resolve()), f"{family} {style}", font.index


def resolve_fonts(font_cjk=None, font_latin=None, *, cache_dir=None):
    """仅接受开源字体族，确认所需汉字可栅格化。找不到中文字体直接报错。"""
    _ensure_imaging()
    if cache_dir is not None:
        cache_dir = _safe_target(Path(cache_dir))
        cache_dir.mkdir(parents=True, exist_ok=True)
    dirs = list(dict.fromkeys(d for d in _font_dirs() if d.is_dir()))

    def find(explicit, names, sample, families):
        paths = [Path(explicit)] if explicit else (d / name for d in dirs for name in names)
        for path in paths:
            if path.is_file():
                face = _read_font(path, sample, families, cache_dir)
                if face:
                    return face
        if explicit:
            raise ValueError(f"指定字体不在开源字体族中或缺少所需字形：{explicit}")
        return None

    cjk = find(font_cjk, ("Noto Sans CJK Regular.woff2", "NotoSansCJK-Regular.ttc",
                          "NotoSansCJKsc-Regular.otf", "NotoSansSC-Regular.ttf",
                          "NotoSansSC-Regular.otf", "NotoSansCJK-Bold.ttc",
                          "SourceHanSansSC-Regular.otf"),
               "华南农业大学保卫处涵洞骑行驿站广州", ("Noto Sans CJK", "Noto Sans SC", "Source Han Sans"))
    if not cjk:
        raise RuntimeError("请安装 Noto Sans CJK 或通过 --font-cjk 指定开源中文字体。")
    latin = find(font_latin, ("Inter.woff2", "Inter-Bold.ttf", "Inter-Regular.ttf",
                              "Inter-Variable.ttf", "NotoSans-Bold.ttf", "DejaVuSans-Bold.ttf"),
                 "PARKINGSYSTEM093", ("Inter", "Noto Sans", "DejaVu Sans")) or cjk
    return dict(cjk_regular=cjk[0], cjk_bold=cjk[0], cjk_source=cjk[1], cjk_name=cjk[2],
                cjk_index=cjk[3], latin_bold=latin[0], latin_source=latin[1],
                latin_name=latin[2], latin_index=latin[3])


WHITE = "#f6f5ec"
INK = "#212326"
BLUE = "#225994"
SKY = "#1285c8"
GREEN = "#086052"
RED = "#bf283b"
GOLD = "#f4c93c"


def _seed(key):
    return int.from_bytes(hashlib.sha256(key.encode()).digest()[:8], "little")


def _u8(values):
    return np.clip(values, 0, 255).astype(np.uint8)


def _noise(rng, shape, nx, ny=None):
    """周期性双三次插值噪声，三格环绕边界保证拼缝采样连续。"""
    ny = nx if ny is None else ny
    values = rng.standard_normal((ny, nx), dtype=np.float32)
    grid = Image.fromarray(np.pad(values, 3, mode="wrap"))
    return np.asarray(grid.resize(shape[::-1], Image.Resampling.BICUBIC, box=(3, 3, nx + 3, ny + 3)))


def _weather(image, key, wear=1):
    rng = np.random.default_rng(_seed(key))
    data = np.array(image)
    shape = data.shape[:2]
    grain = rng.standard_normal(shape, dtype=np.float32)
    rain = _noise(rng, shape, 146, 5)
    fade = _noise(rng, shape, 11, 9)
    scrape = _noise(rng, shape, 146, 197) + grain * .43
    shade = (grain * 2.9 + fade * 3.6 - np.maximum(rain - .8, 0) * 5
             - 40 * np.maximum(scrape - 2.15, 0)) * wear
    data[:, :, :3] = _u8(data[:, :, :3] + shade[:, :, None])
    if image.mode == "RGBA" and wear > 1:
        data[:, :, 3] = _u8(data[:, :, 3] - np.maximum(0, scrape + .28 * fade - 1.15) * 118 * wear)
    return Image.fromarray(data)


class Board:
    """归一化图框。多个朝向各用独立 UV 图，透明贴花保留 alpha。"""

    def __init__(self, key, aspect, bg, fonts, *, edge=2048, border=None, radius=0):
        self.key = key
        self.fonts = fonts
        self.w = round(edge * min(1, aspect))
        self.h = round(edge / max(1, aspect))
        self.unit = min(self.w, self.h)
        self.image = Image.new("RGBA" if bg is None else "RGB", (self.w, self.h), bg or (0, 0, 0, 0))
        self.draw = ImageDraw.Draw(self.image)
        self.lines = []
        if border:
            p = round(self.unit * .028)
            self.draw.rounded_rectangle((p, p, self.w - p, self.h - p), radius=radius*self.unit,
                                        outline=border, width=max(2, round(self.unit * .014)))

    def box(self, bounds):
        return tuple(round(v * dim) for v, dim in zip(bounds, (self.w, self.h) * 2))

    def rect(self, box, color, radius=0):
        self.draw.rounded_rectangle(self.box(box), radius=round(radius*self.unit), fill=color)

    def disk(self, x, y, radius, color, outline=None, width=.025):
        cx, cy, r = x*self.w, y*self.h, radius*self.unit
        self.draw.ellipse((cx-r, cy-r, cx+r, cy+r), fill=color, outline=outline,
                          width=round(width*self.unit))

    def line(self, points, color, width=.015):
        self.draw.line([(x*self.w, y*self.h) for x, y in points], fill=color,
                       width=max(1, round(width*self.unit)), joint="curve")

    def poly(self, points, color):
        self.draw.polygon([(x*self.w, y*self.h) for x, y in points], fill=color)

    def text(self, value, box, color=WHITE, *, align="center", bold=4, rotate=False):
        """按实拍字区排版，保留行内标点、空格及字形间距。"""
        self.lines.append(value)
        face = self.fonts["latin" if value.isascii() else "cjk"]
        x0, y0, x1, y1 = face.getbbox(value, stroke_width=bold)
        mask = Image.new("L", (x1-x0, y1-y0))
        ImageDraw.Draw(mask).text((-x0, -y0), value, fill=255, font=face, stroke_width=bold)
        mask = mask.crop(mask.getbbox())
        if rotate:
            mask = mask.transpose(Image.Transpose.ROTATE_270)
        x0, y0, x1, y1 = self.box(box)
        w, h = x1-x0, y1-y0
        if align != "stretch":
            scale = min(w / mask.width, h / mask.height)
            w, h = max(1, round(mask.width*scale)), max(1, round(mask.height*scale))
            if align == "right":
                x0 = x1 - w
            elif align == "center":
                x0 += (x1-x0-w)//2
            y0 += (y1-y0-h)//2
        mask = mask.resize((w, h), Image.Resampling.LANCZOS)
        self.image.paste(color, (x0, y0, x0+w, y0+h), mask)

    def rows(self, words, box=(.08, .06, .92, .94), color=WHITE, fill=.76, **kw):
        x0, y0, x1, y1 = box
        step = (y1-y0)/len(words)
        for i, word in enumerate(words):
            top = y0 + (i + (1-fill)/2)*step
            self.text(word, (x0, top, x1, top+fill*step), color, **kw)

    def blur(self, box, color, count=1):
        """不可辨内容用无字色块。"""
        left, top, right, bottom = self.box(box)
        w, h = right-left, bottom-top
        layer = Image.new("L", (w, h))
        pen = ImageDraw.Draw(layer)
        for i in range(count):
            pen.rectangle((.04*w, (i+.22)*h/count, (.92-.12*(i % 3))*w, (i+.78)*h/count), fill=145)
        layer = layer.filter(ImageFilter.GaussianBlur(max(2, h/count*.22)))
        self.image.paste(color, (left, top, right, bottom), layer)


def _symbol_code(b, x, y, size, circular=False):
    """只画静态纹理，不编码网址、校方身份或支付数据。"""
    rng = random.Random(_seed(b.key))
    side = int(size*b.unit)
    a, c = int(b.w*x-side/2), int(b.h*y-side/2)
    pen = b.draw
    pen.rounded_rectangle((a, c, a+side, c+side), radius=side*.04, fill=WHITE)
    if circular:
        for circle in range(4, 17):
            count = circle*5
            r = side*circle/36
            for j in range(count):
                if rng.random() < .39:
                    continue
                pen.arc((b.w*x-r, b.h*y-r, b.w*x+r, b.h*y+r),
                        j*360/count, (j+1.04)*360/count, fill=GREEN, width=side//54)
    else:
        cell = side/41
        for i in range(2, 39):
            for j in range(2, 39):
                if rng.random() < .49:
                    pen.rectangle((a+i*cell, c+j*cell, a+(i+1)*cell, c+(j+1)*cell), fill=INK)
        for i, j in [(2, 2), (32, 2), (2, 32)]:
            for k, col in [(-1, WHITE), (0, INK), (1, WHITE), (2, INK)]:
                pen.rectangle((a+(i+k)*cell, c+(j+k)*cell, a+(i+7-k)*cell, c+(j+7-k)*cell), fill=col)
    _emblem(b, x, y, size*.116)


def _emblem(b, x, y, r):
    # 徽形轮廓，微字不复刻。
    b.disk(x, y, r, GREEN, WHITE, r*.12)
    b.disk(x, y, r*.74, None, WHITE, r*.055)
    for i in (-1, 0, 1):
        dx, dy = r*b.unit/b.w, r*b.unit/b.h
        b.line([(x, y+dy*.5), (x+i*dx*.38, y-dy*(.56-.19*abs(i)))], WHITE, r*.1)


def _landscape(b, birch):
    """粉墙相邻的山林壁画与公交灯箱，分层绘制山脊、林冠和水岸。"""
    rng = random.Random(_seed(b.key))
    colors = (["#91d5cd", "#53bcb5", "#208a87", "#005e61", "#143f47"] if birch else
              ["#7da68a", "#579672", "#32715e", "#25564d", "#18483f"])
    for i, col in enumerate(colors):
        ridge = []
        for j in range(181):
            x = j/180
            y = .26 + i*.12 + .12*math.sin(6*x + .72*i-2.2) + .027*math.sin(20*x+i)
            ridge.append((x, y))
            if j % 3 == 0 and i:
                b.line([(x-.004, y-.025), (x, y), (x+.005, y-.019)], col, .004)
        b.poly([(0, 1), *ridge, (1, 1)], col)
        for j in range(24):
            x, y = rng.choice(ridge)
            b.line([(x, y), (x-.018, y+.1), (x-.022, y+.15)], colors[max(i-1, 0)], .002)
    if birch:
        for x, h in [(.02, .07), (.09, .19), (.23, .29), (.32, .4), (.85, .27)]:
            b.poly([(x-.065, .98), (x, h), (x+.07, .98)], "#13283b")
            for i in range(30):
                b.disk(x+rng.uniform(-.025, .025), rng.uniform(h+.24, .95), rng.uniform(.002, .008), "#295460")
        for x, height in [(.18, .93), (.8, .82), (.94, .59)]:
            b.poly([(x-.033, 1), (x-.009, 1-height), (x+.021, 1)], "#e0e8f0")
            for i in range(1, 9):
                y = 1 - height*i/10
                sign = (-1)**i
                b.poly([(x+sign*.018, y), (x, y+.025), (x+sign*.019, y+.037)], "#566774")
                if i >= 5:
                    b.line([(x, y), (x+sign*.051, y-.1)], "#dae9ea", .007)
                    b.poly([(x+sign*.043, y-.08), (x+sign*.047, y-.136),
                            (x+sign*.081, y-.172), (x+sign*.077, y-.129)], rng.choice(colors))
        for x, y in [(.39, .61), (.45, .65), (.51, .58)]:
            b.poly([(x-.025, y-.041), (x, y-.015), (x+.034, y-.036), (x, y+.02)], WHITE)
    else:
        b.rect((0, .79, 1, 1), "#468993")
        for _ in range(135):
            x, y = rng.random(), rng.uniform(.8, 1)
            b.line([(x, y), (x+rng.random()*.053, y)], rng.choice(["#62a9a9", "#8fc1b2", "#276e81"]), .002)
        for _ in range(46):
            x, y = rng.uniform(.62, 1.02), rng.uniform(.02, .76)
            for _ in range(55):
                b.disk(x+rng.gauss(0, .033), y+rng.gauss(0, .074), rng.uniform(.005, .027),
                       rng.choice(["#426e46", "#577f4e", "#89a760", "#5b894f", "#375e3c"]))


def _graffiti(b):
    """雨蚀后的竖向残漆。独立干刷、滴挂与多尺度剥落遮罩。"""
    seed = _seed(b.key)
    rng = random.Random(seed)
    for i in range(83):
        x, y = rng.gauss(.5, .125), rng.uniform(.09, .82)
        length, drift = rng.uniform(.045, .32), rng.uniform(-.087, .087)
        color = rng.choice(("#364f85", "#244475", "#4666a1", "#5775b4", "#9ab0bf"))
        for j in range(23):
            u = x + rng.gauss(0, .043)
            v = y + rng.gauss(0, .018)
            b.line([(u, v), (u+drift*.41, v+length*.47),
                    (u+drift, v+length*rng.uniform(.75, 1.08))], color, rng.uniform(.003, .014))
        if i % 4 == 0:
            b.line([(x, y), (x+.004, y+length+.11)], color, .003)
    data = np.array(b.image)
    rng = np.random.default_rng(seed)
    shape = data.shape[:2]
    wear = _noise(rng, shape, 15, 28)+.64*_noise(rng, shape, 63, 118)+.45*_noise(rng, shape, 226)
    data[:, :, 3] = _u8(data[:, :, 3]*_unit(1.45-wear))
    b.image = Image.fromarray(data)


def _boards(fonts, layout):
    def panel(key, aspect, bg, **kw):
        return Board(key, aspect, bg, fonts, **kw)

    def vertical(key, aspect, words, bg=BLUE):
        board = panel(key, aspect, bg, border=WHITE, radius=.065)
        board.rows(words, (.13, .057, .87, .943), fill=.84)
        return board

    def circle(key, word, col=INK):
        board = panel(key, 1, None, edge=1024)
        board.disk(.5, .5, .493, WHITE, RED, .078)
        if word:
            board.text(word, (.17, .19, .83, .81), col, bold=7)
        return board

    b = panel("S01", 6.5/2.6, "#d680aa")
    b.text("115", (.18, .128, .86, .85), WHITE, align="stretch", bold=15)
    # 数字中的树枝暗纹只作用于原有字形。
    pattern = b.image.copy()
    ink = ImageDraw.Draw(pattern)
    rng = random.Random(115)
    for _ in range(18):
        x, y = rng.randrange(b.w), rng.randrange(b.h)
        for _ in range(6):
            nx, ny = x+rng.randint(-62, 66), y-rng.randint(18, 64)
            ink.line((x, y, nx, ny), fill="#ad5f84", width=4)
            ink.line((x, y, nx+40, ny-15), fill="#bc7999", width=2)
            x, y = nx, ny
    b.image.paste(pattern, mask=b.image.getchannel("G").point(lambda v: 255 if v > 180 else 0))
    yield b
    b = panel("S01_forest", 2.85, "#dfe7dc")
    _landscape(b, True)
    yield b

    b = panel("S02", .65/1.15, GOLD, border=INK)
    for top in (.059, .327):
        b.line([(.5, top), (.781, top+.241), (.219, top+.241), (.5, top)], INK, .028)
    b.text("慢", (.407, .166, .593, .279), INK)
    b.rect((.404, .437, .596, .55), INK, radius=.09)
    b.rect((.405, .489, .595, .55), INK)
    b.rect((.444, .46, .556, .551), GOLD, radius=.052)
    b.poly([(.442, .55), (.5, .493), (.558, .55)], INK)
    b.rows(["路况复杂", "减速慢行，注意", "避让行人、自行", "车。"],
           (.066, .579, .934, .967), INK, align="left")
    yield b
    for variant, base, col, count in (("red", WHITE, RED, 3), ("black", GOLD, INK, 5)):
        b = panel("S02_stripe_"+variant, .91, base, edge=1024)
        for k in range(-count, count):
            t = k/count
            b.poly([(0, t), (1, 1+t), (1, 1+t+.5/count), (0, t+.5/count)], col)
        yield b
    b = panel("S03", .85/.70, "#e1bf56", border=INK)
    for x in (.29, .71):
        b.line([(x, .09), (x+.163, .422), (x-.163, .422), (x, .09)], INK, .023)
        b.text("!", (x-.03, .215, x+.03, .383), INK)
    b.line([(.04, .48), (.96, .48)], INK, .01)
    b.rows(["前方路口", "减速慢行"], (.11, .506, .89, .93), INK, align="stretch")
    yield b
    b = circle("S04", "")
    b.line([(.184, .186), (.816, .814)], RED, .079)
    yield b
    yield circle("S05", "慢")
    yield circle("S05_speed", "30")
    b = panel("S06", .35/.55, BLUE, border=WHITE)
    b.disk(.5, .144, .146, RED, WHITE, .009)
    b.rect((.4, .126, .6, .163), WHITE)
    for x, words in [(.785, "禁止通行"), (.5, "水超涉水线"), (.215, "前方30米有涉水线")]:
        b.rows(words, (x-.113, .273, x+.113, .932), fill=.87)
    yield b
    b = panel("S06_gauge", .25/.85, BLUE, border=WHITE)
    b.rows("涉水警示线", (.19, .055, .81, .82), fill=.85)
    for y in (.853, .888, .923):
        b.line([(.1+i/50, y+.012*math.sin(i*.47)) for i in range(41)], WHITE, .022)
    yield b
    b = panel("S07", 2/3, BLUE, border=WHITE, radius=.05)
    b.rows(["前方涵洞", "路段危险自", "行车下车推", "车走行人道"], (.082, .058, .918, .803),
           align="stretch", fill=.72)
    b.line([(.552, .827), (.435, .904)], WHITE, .036)
    b.line([(.435, .84), (.435, .904), (.531, .904)], WHITE, .036)
    yield b
    b = panel("S08", .75/1.1, "#257568", edge=1024, border=WHITE)
    b.blur((.09, .09, .91, .89), WHITE, 12)
    yield b
    b = panel("S09", .8, "#4282a7", edge=1024, border="#cccac2")
    b.disk(.5, .31, .21, "#d4ded9")
    b.blur((.12, .54, .91, .93), WHITE, 3)
    yield b
    b = panel("S10", 3.6/2.8, "#dcded9")
    b.draw.rectangle((0, 0, b.w-1, b.h-1), outline="#e35b43", width=round(.055*b.h))
    for word, area in [("广州华", (.144, .162, .312, .22)), ("桥实业有限公司", (.48, .162, .87, .22)),
                       ("华南快速", (.285, .391, .715, .509)), ("管理中心", (.361, .582, .639, .65)),
                       ("凤翔路55号", (.686, .801, .887, .843))]:
        b.text(word, area, INK, align="stretch", bold=8)
    b.blur((.31, .152, .477, .229), "#65685a")
    yield b
    for key, num in [("S11", "154"), ("S11_east", "155")]:
        b = panel(key, 1.5, "#41494d", edge=1024)
        b.text(num, (.22, .18, .78, .62))
        b.blur((.12, .735, .88, .838), "#d2d5cc")
        yield b
    b = panel("S12", .45/.65, SKY)
    b.rows(["此区域", "禁止", "停车"], bold=8)
    yield b
    yield vertical("S13", .32/.65, "禁止骑行")
    b = panel("S14", .40/.62, "#329767", border=WHITE, radius=.062)
    b.text("华农停车", (.111, .055, .889, .172), bold=8)
    _symbol_code(b, .5, .403, .622)
    b.text("扫码缴费", (.19, .639, .81, .731))
    b.text("01 进入公众号", (.055, .775, .474, .845))
    b.text("02 选停车缴费", (.526, .775, .945, .845))
    b.text("温馨提示：请缴费后十五分钟内", (.073, .905, .928, .954), bold=1)
    yield b
    b = panel("S15", 2.3/.95, "#f5eee6")
    b.line([(.044, .932), (.044, .647), (.027, .647), (.09, .445), (.154, .647),
            (.136, .647), (.136, .969)], RED)
    b.line([(.133, .968), (.133, .464), (.078, .464), (.2, .103), (.313, .464)], RED, .024)
    b.disk(.203, .351, .142, "#e7b55d", RED, .012)
    b.poly([(.164, .382), (.204, .263), (.233, .382), (.201, .334)], RED)
    b.rect((.349, .131, .808, .382), RED, .026)
    b.text("户外劳动者", (.374, .165, .783, .347), bold=6)
    b.text("工会爱心驿站", (.225, .469, .957, .827), RED, bold=6, align="stretch")
    b.poly([(.49, .894), (.766, .825), (.913, .826), (.984, .91), (.818, .885), (.68, .936)], RED)
    yield b
    b = panel("S15_window", .59, "#6cb5d8", edge=1024)
    b.poly([(.5+.28*math.sin(i*math.pi/3), .32+.17*math.cos(i*math.pi/3)) for i in range(6)], "#2479a2")
    b.blur((.13, .54, .87, .89), WHITE, 6)
    yield b
    b = panel("S16", .75/.95, SKY)
    b.rows(["此区域禁止停车", "违停车辆", "统一拖走"], align="stretch", bold=7)
    yield b

    yield vertical("S17", .15/.55, "禁止出校", GREEN)
    yield vertical("S17_east", .15/.55, "人行入口", GREEN)
    yield vertical("S18", .15/.55, "人行出口", GREEN)
    for key, label, light in [("S17_stop", "×", "#ee404b"), ("S17_entry", "入口", "#4de3ad"),
                              ("S18_exit", "出口", "#4de3ad")]:
        b = panel(key, 1, None, edge=1024)
        b.disk(.5, .5, .49, "#142b2c", light, .056)
        b.text(label, (.142, .194, .858, .806), light, bold=8)
        yield b

    yield vertical("S19", .11/.42, "非机动车道出口", GREEN)
    b = panel("S19_switch", 1/3, WHITE)
    b.rows("勿需触摸，", (.56, .05, .934, .69), INK, fill=.85)
    b.rows("感应式开关", (.069, .05, .447, .69), INK, fill=.85)
    b.disk(.5, .834, .377, WHITE, RED, .044)
    b.rect((.367, .81, .629, .902), INK, .086)
    for j in range(4):
        x = .367+j*.072
        b.rect((x, .754+abs(j-1)*.009, x+.049, .828), INK, .022)
    b.line([(.43, .88), (.269, .827)], INK, .069)
    b.line([(.244, .752), (.756, .916)], RED, .055)
    yield b
    b = panel("S19_ring", .8, "#151a1d", edge=1024)
    b.disk(.5, .4, .334, None, "#48acfd", .047)
    b.text("开关", (.29, .765, .71, .905))
    yield b
    b = panel("S20", .26/.72, "#db941d")
    b.draw.rectangle(b.box((.172, .052, .828, .286)), outline=WHITE, width=round(b.w*.031))
    b.text("P", (.311, .087, .691, .251), bold=7)
    b.text("PARKING SYSTEM", (.349, .335, .651, .942), rotate=True, align="stretch")
    yield b
    for key, ratio, words in [("S21", .78/.08, "一车一杆，损坏赔偿500元"),
                              ("S22", 1.05/.08, "入闸请刷卡 一车一杆，损坏赔偿500元")]:
        b = panel(key, ratio, "#125849", border=WHITE)
        b.text(words, (.027, .163, .973, .837), align="stretch", bold=6)
        yield b
    b = panel("S23", .55/.75, "#4988a5")
    b.disk(.139, .092, .071, "#aac5c4")
    b.blur((.232, .035, .58, .145), WHITE)
    b.text("执勤表", (.594, .051, .925, .138))
    for j in range(3):
        for i in range(4):
            x, y = .053+.23*i, .195+.26*j
            b.blur((x, y, x+.181, y+.161), "#d5d0c5")
            b.blur((x, y+.16, x+.181, y+.215), WHITE, 2)
    yield b
    for key, word in [("S24", "华农保卫处"), ("S24_right", "防暴器")]:
        b = panel(key, .475/1.5, "#555c61")
        b.rows(word, (.249, .083, .751, .083+.167*len(word)), bold=5)
        yield b

    # 保留原件 9 行正文的断词和标点，落款右对齐。
    notice = next(s["transcription"] for s in layout["signs_manifest"] if s["id"] == "S25")
    lines = notice.replace("（右对齐）", "").split(" / ")
    if len(lines) != 11 or any("[" in line for line in lines):
        raise ValueError("S25 需九行正文及两行落款")
    b = panel("S25", .60/1.15, "#23568c")
    for i, line in enumerate(lines[:9]):
        y = .069 + i*.082
        b.text(line, (.218 if i == 0 else .045, y, .958, y+.05), align="left", bold=2)
    b.rows(lines[9:], (.209, .825, .927, .971), align="right", fill=.59, bold=2)
    yield b
    b = panel("S26", .70/1.10, "#5396bd")
    b.rect((0, .078, 1, .269), "#e2e6e5")
    b.blur((.09, .013, .91, .071), WHITE)
    b.blur((.06, .314, .94, .477), "#d9e6e8", 2)
    b.rows(["电动自行车", "禁止入校"], (.076, .491, .924, .868), bold=6)
    b.rect((0, .9, 1, 1), "#e8ece9")
    yield b
    yield vertical("S27", .26/.45, "来访登记")
    b = panel("S28", .7/1.1, "#499bcc")
    b.rows(["东北门", "来访扫码登记", "刷身份证入校"], (.057, .047, .943, .421), bold=6)
    _symbol_code(b, .5, .69, .731, circular=True)
    yield b
    b = panel("S29", .28/.45, BLUE, edge=1024)
    b.rect((0, .216, 1, .803), WHITE)
    b.disk(.5, .501, .381, WHITE, RED, .056)
    b.text("校外", (.292, .397, .708, .514), INK)
    b.blur((.163, .05, .837, .168), WHITE)
    b.blur((.098, .822, .901, .955), WHITE, 2)
    yield b
    b = panel("S29_stencil", 3.41, None)
    b.text("东北门", (.04, .058, .96, .94), bold=8, align="stretch")
    yield b
    yield vertical("S30", .30/.62, "禁止骑行")
    b = panel("S30_093", .09/.14, GOLD, edge=1024)
    b.blur((.112, .08, .888, .241), INK, 2)
    b.text("093", (.083, .393, .917, .801), INK, bold=9)
    yield b

    b = panel("S31", 2.4/.35, GREEN)
    b.text("东北门", (.312, .113, .688, .887), align="stretch", bold=7)
    yield b
    b = panel("S31_south", 2.4/.35, GREEN)
    _emblem(b, .132, .5, .39)
    b.text("华南农业大学", (.231, .122, .896, .878), align="stretch", bold=7)
    yield b
    b = panel("S31_led", 1.2/.55, "#1a1517")
    b.rows(["外来车辆", "预约入校"], (.071, .026, .929, .974), "#ff3025", align="stretch", bold=6)
    for x in range(0, b.w, 10):
        b.draw.line((x, 0, x, b.h), fill="#211719", width=2)
    for y in range(0, b.h, 10):
        b.draw.line((0, y, b.w, y), fill="#211719", width=2)
    yield b
    b = panel("S31_parking", .77, BLUE, border=WHITE)
    b.text("P", (.212, .107, .788, .647), bold=12)
    b.text("ETC", (.144, .744, .663, .898))
    yield b
    b = panel("S31_speed", .55/.85, BLUE, border=WHITE)
    b.text("校园限速", (.104, .065, .896, .225), bold=6)
    b.disk(.5, .51, .386, WHITE, RED, .066)
    b.text("30", (.262, .368, .738, .556), INK, bold=10)
    b.text("km/h", (.381, .579, .619, .657), INK)
    b.blur((.123, .835, .877, .929), WHITE)
    yield b
    b = panel("S32", .62/1.15, SKY)
    b.rows(["东北门", "外来车辆", "预约入校"], (.084, .043, .916, .526), bold=7)
    _symbol_code(b, .5, .758, .674)
    code_area = (0, round(b.h*.55), b.w, b.h)
    b.image.paste(b.image.crop(code_area).filter(ImageFilter.GaussianBlur(2.5)), code_area)
    yield b
    b = panel("S32_road", 3.2, None)
    b.text("校内专用", (.01, .04, .99, .96), "#bc9857", align="stretch", bold=10)
    yield b
    for key, ground, letters in [("S33", RED, WHITE), ("S33_white", WHITE, RED)]:
        b = panel(key, .55/.12, ground)
        b.text("华农 保卫", (.047, .094, .953, .906), letters, align="stretch", bold=9)
        yield b
    b = panel("S34", 1, None, edge=1024)
    b.disk(.5, .5, .496, BLUE, RED, .078)
    for a, c in [(.18, .82), (.82, .18)]:
        b.line([(.18, a), (.82, c)], RED, .076)
    yield b
    b = panel("S34_plate", .65/.22, WHITE, border=INK)
    b.text("全路段禁停机动车", (.049, .139, .951, .861), INK, bold=6, align="stretch")
    yield b
    b = panel("S34_parking", 1, BLUE, edge=1024, border=WHITE)
    b.text("P", (.186, .131, .814, .869), bold=12)
    yield b
    b = panel("S35", .35/.5, BLUE, border=WHITE)
    b.draw.rounded_rectangle(b.box((.096, .056, .904, .704)), radius=47, outline=WHITE, width=14)
    b.disk(.377, .153, .061, WHITE)
    b.draw.arc(b.box((.181, .309, .674, .659)), -3, 248, fill=WHITE, width=46)
    b.line([(.382, .236), (.42, .413), (.641, .413), (.769, .56), (.828, .541)], WHITE, .049)
    b.line([(.412, .318), (.604, .318)], WHITE, .041)
    b.text("无障碍通道", (.083, .766, .917, .923), align="stretch")
    yield b
    b = panel("S35_lightbox", 3.4/1.4, "#90baa2")
    _landscape(b, False)
    b.text("生态之城", (.071, .21, .396, .385), bold=3)
    b.text("幸福广州", (.162, .415, .488, .59), bold=3)
    b.blur((.11, .68, .46, .724), WHITE, 2)
    yield b
    for suffix in ("west", "east"):
        b = panel("S35_red_"+suffix, 3.1, "#a63641", edge=1024)
        b.blur((.081, .22, .891, .802), "#f1cec4", 2)
        yield b
    for pier in ("A02", "A03"):
        b = panel("P01_"+pier+"_paint", .52, None)
        _graffiti(b)
        yield b
    for pier in ("A02", "A04"):
        b = panel("P01_"+pier+"_red", .81, None, edge=1024)
        if pier == "A04":
            b.rect((.19, .075, .81, .411), "#a5323c")
        else:
            b.text("4847 3", (.071, .178, .929, .341), "#a5323c")
        b.text("4", (.268, .483, .732, .931), "#a5323c", bold=9)
        yield b
    b = panel("P01_D01_chalk", 2, None, edge=1024)
    b.text("865", (.056, .143, .944, .857), WHITE, bold=0)
    yield b
    for kind in ("straight", "bend"):
        b = panel("P01_D01_"+kind, .45, None)
        paint = "#aa915e"
        if kind == "straight":
            b.rect((.404, .302, .596, .968), paint)
            b.poly([(.5, .027), (.916, .411), (.5, .325), (.084, .411)], paint)
        else:
            b.line([(.246, .966), (.246, .507), (.258, .43), (.312, .368), (.423, .324), (.65, .274)],
                   paint, .153)
            b.poly([(.977, .172), (.584, .425), (.587, .307), (.284, .222)], paint)
        yield b


# 名称、像素、默认色（参考照片中位数并补偿桥下阴影）、粗糙度、金属度、UV 覆盖米数。
# 竖直面 v=0 在地面，底锈放在 PNG 下缘。
PBR = {
    "deck_concrete": (2048, "#84817c", .79, 0, (5.4, 5.4)),
    "old_asphalt": (2048, "#85817d", .84, 0, (4.5, 4.5)),
    "pier_concrete": (2048, "#8c8882", .81, 0, (4.24, 5.8)),
    "green_corrugated": (2048, "#1f4638", .39, .18, (2.4, 2.75)),
    "grass_mesh": (2048, "#15684c", .73, 0, (1.8, 1.8)),
    "red_wood": (2048, "#7a372f", .59, 0, (2.8, 2.8)),
    "brushed_steel": (1024, "#bdc0bf", .32, .92, (1.0, 1.0)),
    "yellow_enamel": (1024, "#da941f", .43, .12, (.36, 1.05)),
    "granite": (2048, "#89857e", .82, 0, (1.25, 1.25)),
    "red_pavers": (2048, "#956861", .84, 0, (2.4, 2.4)),
    "tactile_yellow": (1024, "#e4b555", .73, 0, (.6, .6)),
    "plaza_pavers": (2048, "#d6c5ae", .77, 0, (2.4, 2.4)),
    "rubble_stone": (2048, "#93867c", .91, 0, (3.4, 3.4)),
    "dark_iron": (1024, "#354245", .53, .65, (1.2, 1.2)),
    "galvanized_pipe": (1024, "#a3a7a4", .46, .84, (.5, 1.2)),
}


def _unit(a):
    return np.clip(a, 0, 1)


def _seam(t, radius, shoulder):
    """周期为一的接缝，肩部斜坡避免垂直断层。"""
    return _unit((radius - np.abs((t + .5) % 1 - .5))/shoulder)


def _masonry(x, y, rng, nx, ny, stagger):
    """错缝砌砖，边缘倒角和同块色差共用砖索引。"""
    row = np.floor(y*ny).astype(np.int32)
    u = x*nx + (row % 2)*stagger
    per_tile = rng.standard_normal((ny, nx), dtype=np.float32)
    tile = per_tile[row % ny, np.floor(u).astype(np.int32) % nx]
    joint = np.maximum(_seam(u, .0038*nx, .002*nx), _seam(y*ny, .0038*ny, .002*ny))
    return tile, joint


def _stone_field(x, y, rng, shape):
    """环绕网格上的不规则片石。保留最近两块石心距离得到灰缝。"""
    nx, ny = 10, 14
    centers = rng.uniform(.11, .89, (ny, nx, 2)).astype(np.float32)
    tone = rng.standard_normal((ny, nx), dtype=np.float32)
    gx, gy = x*nx, y*ny
    ix, iy = np.floor(gx).astype(np.int32), np.floor(gy).astype(np.int32)
    dx, dy = gx-ix.astype(np.float32), gy-iy.astype(np.float32)
    d1 = np.full(shape, 10, dtype=np.float32)
    d2, tile = d1.copy(), np.zeros_like(d1)
    for v in (-1, 0, 1):
        for u in (-1, 0, 1):
            a, b = (iy+v) % ny, (ix+u) % nx
            cx, cy = centers[a, b, 0], centers[a, b, 1]
            dist = (dx-u-cx)**2 + (dy-v-cy)**2
            tile = np.where(dist < d1, tone[a, b], tile)
            d2 = np.minimum(d2, np.maximum(d1, dist))
            d1 = np.minimum(d1, dist)
    return tile, np.sqrt(d2)-np.sqrt(d1)


def _blade_layer(size, seed):
    """用成束短纤维覆盖底网，图边绕回。"""
    rng = random.Random(seed)
    im = Image.new("L", (size, size), 74)
    draw = ImageDraw.Draw(im)
    for _ in range(32500):
        x, y = rng.randrange(size), rng.randrange(size)
        h = rng.uniform(16, 54)
        lean = rng.uniform(-.41, .39)*h + 8*math.sin(x*.049)
        color = rng.randint(66, 222)
        for ox in ([0, size] if x < 36 else [0, -size] if x >= size-36 else [0]):
            for oy in ([0, size] if y < 55 else [0]):
                a, b = x+ox, y+oy
                draw.line([(a, b), (a+lean*.33, b-h*.45), (a+lean, b-h)], fill=color, width=4)
                draw.line([(a+1, b-5), (a+lean*.33+1, b-h*.45), (a+lean, b-h)], fill=color+29, width=1)
    return (np.asarray(im, dtype=np.float32)-132)/55


def _material_maps(key):
    size, base, roughness, _, _ = PBR[key]
    shape = (size, size)
    seed = _seed(key)
    rng = np.random.default_rng(seed)
    x = np.arange(size, dtype=np.float32)[None, :]/size
    y = x.T
    tau = 2*math.pi

    def noise(nx, ny=None):
        return _noise(rng, shape, nx, ny)

    grain = rng.standard_normal(shape, dtype=np.float32)
    broad = noise(6)
    mid = noise(55)
    fleck = noise(size//4)
    rain = np.maximum(0, noise(128, 4) + .35*mid - .62)
    stains = _unit(.74*broad + .39*mid - .6)
    pores = _unit(-fleck - .44*grain - 1.63)
    shade = 4*broad + 3*mid + 3*fleck + 4*grain - 6*rain - 8*stains
    height = 128 + 5*fleck + 6*grain + 2*mid - 16*pores
    rough = 255*roughness + 7*mid + 5*grain + 5*broad + 11*pores
    rust = None

    if key in ("deck_concrete", "old_asphalt"):
        # U 横向，V 沿车道。轮迹宽度和补丁轮廓由独立噪声调制。
        rut = _seam(2*x+.24+.026*noise(7, 3)+.005*mid, .112, .083)
        polished = rut*_unit(.65+.27*noise(14, 5)+.14*mid)
        rough -= 43*polished
        if key == "deck_concrete":
            seam = np.maximum(_seam(x+.002*mid+.27, .0034, .0025),
                              _seam(2*y+.002*mid+.22, .006, .004))
            oil = _unit(noise(8, 6)+.29*mid+.13*fleck-.92)
            damp = _unit(.7*broad+.26*mid+.52*oil+.18)
            tread = _seam(46*y+.23*noise(36, 12), .33, .11)
            shade += 3*mid-38*seam-(16+7*tread)*polished-12*pores-23*oil-9*damp
            height -= 86*seam+14*pores
            rough += 16*seam-48*oil-44*damp
        else:
            aggregate = .65*noise(size//2)+.49*noise(370)+.35*noise(151)
            patch = _unit(2.9*(noise(7, 5)+.26*mid+.09*fleck-1.25))
            chips = _unit(aggregate+.54*grain-1.23)
            shade += 11*aggregate+6*grain+16*chips-8*polished-13*patch
            height += 17*aggregate+8*grain+12*chips-8*polished-6*patch
            rough += 9*aggregate-26*patch
    elif key == "pier_concrete":
        lime = _unit(.83*noise(19, 3) + .32*mid + .25*fleck - .72)
        casting = _seam(2*x+.052, .0035, .002) + _seam(4*y+.34, .005, .004)
        dirt = _unit((y-.79+.035*mid+.08*broad)*6)
        shade += 19*lime - 33*rain - 21*pores - 14*casting - 20*stains - 25*dirt
        height += 11*lime - 13*pores + 9*casting
        rough += 15*lime - 9*rain
    elif key == "green_corrugated":
        flute = _unit((np.cos(tau*x*16) + .39)*1.52)
        lap = _seam(3*x+.03, .014, .011)
        shade += 28*flute - 14 - 22*lap - 9*rain
        height = 47 + 139*flute + 15*lap + grain*2
        rust = _unit((y-.954)*17 + .28*mid + .18*fleck + .32*rain)
    elif key == "grass_mesh":
        thread = np.maximum(_seam(87*x, .12, .081), _seam(87*y, .12, .081))
        blade = _blade_layer(size, seed)
        clumps = noise(38, 56)+.48*noise(94)
        shade += 19*blade + 14*clumps - 9*thread + 3*grain
        height += 36*blade + 22*clumps - 12*thread
        rough += 11*blade
    elif key == "red_wood":
        wave = y + .0037*noise(6, 19) + .0009*noise(14, 84)
        grain_line = np.sin(wave*tau*147) + noise(14, 317)
        seam = _seam(y*15, .044, .025)
        slat = rng.standard_normal(15, dtype=np.float32)[(15*y).astype(int)]
        shade += 5*grain_line + 6*slat - 35*seam
        height += 5*grain_line - 69*seam
    elif key == "brushed_steel":
        brushing = noise(5, size) + .46*noise(44, size//2)
        shade = 5*grain + 8*brushing - 3*rain - 6*stains
        height = 127 + 7*brushing + 2*grain
        rough += 15*brushing + 13*stains
    elif key in ("yellow_enamel", "dark_iron", "galvanized_pipe"):
        scratch = _unit(noise(8, 409) + .23*grain - 2)
        shade = shade*.55 - 19*scratch
        height = 128 + .34*(height-128) - 16*scratch
        rough += 24*scratch
        if key == "galvanized_pipe":
            zinc = noise(69) + .5*noise(143)
            flake = np.floor(zinc*1.04)
            shade += 7*flake
            rough += 6*flake
        else:
            edge = np.maximum(_seam(x, .07, .068), _seam(y, .053, .052))
            rust = _unit((edge+stains*.42)*1.63 + .56*fleck + .3*grain - 1.78)
    elif key == "granite":
        crystals = noise(531) + .46*grain
        shade += 15*crystals - 41*_unit(-crystals-1.1) + 37*_unit(crystals-1.36)
        height += 13*crystals
        rough -= 15*_unit(crystals-1)
    elif key in ("red_pavers", "plaza_pavers", "tactile_yellow"):
        nx, ny, stagger = {"red_pavers": (12, 24, .5), "plaza_pavers": (8, 16, 0),
                           "tactile_yellow": (2, 2, 0)}[key]
        tone, joint = _masonry(x+.00063*mid, y+.00063*mid, rng, nx, ny, stagger)
        shade += 9*tone - 32*joint - 12*pores + 4*grain
        height += 7*tone - 67*joint
        rough += 8*joint
        if key == "tactile_yellow":
            ridge = _seam(8*x+.5, .264, .1)*_unit(1-_seam(2*y, .094, .043))
            height += ridge*81
            rough -= ridge*24
            shade += ridge*9
    elif key == "rubble_stone":
        block, gap = _stone_field(x+.006*mid+.012*broad, y+.006*mid+.009*noise(8), rng, shape)
        mortar = _unit((.082-gap)/.052)
        shade += 18*block + 8*mid + 5*grain - 27*mortar
        height += 15*block + 9*mid - 72*mortar + 13*_unit(gap*5)
        rough += 9*mortar
    else:
        raise KeyError(key)
    rgb = np.frombuffer(bytes.fromhex(base[1:]), dtype=np.uint8).astype(np.float32) + shade[:, :, None]
    if rust is not None:
        rgb += rust[:, :, None] * (np.array([128, 65, 34], dtype=np.float32)-rgb)
        height -= 24*rust
        rough += 65*rust
    if key == "green_corrugated":
        rough = np.clip(rough, 92, 107)
    if key == "grass_mesh":
        rgb[:, :, 0] += 16*_unit(clumps+blade)
        rgb[:, :, 2] -= 20
    return {"color": Image.fromarray(_u8(rgb)), "roughness": Image.fromarray(_u8(rough)),
            "bump": Image.fromarray(_u8(height))}


def _save_png(image, directory, key, channel):
    suffix = "rough" if channel == "roughness" else channel
    path = _safe_target(directory / f"{key}_{suffix}.png")
    image.save(path, compress_level=4)
    return str(path)


def verify_manifest_files(manifest):
    """核对 35 组、各 PBR 通道、像素尺寸及文件完整性。"""
    _ensure_imaging()
    expected = {f"tex_s{i:02}" for i in range(1, 36)} | {"tex_"+k for k in PBR}
    if not expected.issubset(manifest):
        raise ValueError(f"贴图清单缺项：{sorted(expected - manifest.keys())}")
    paths = set()
    for key, item in manifest.items():
        channels = ("color", "roughness", "bump") if item["kind"] == "pbr" else ("color",)
        for channel in channels:
            path = Path(item[channel])
            if path in paths:
                raise ValueError(f"{key} 贴图文件重复")
            with Image.open(path) as im:
                if im.format != "PNG" or list(im.size) != item["size_px"] or max(im.size) not in (1024, 2048):
                    raise ValueError(f"{key} 尺寸或格式有误")
                im.verify()
            paths.add(path)
    return len(paths)


def _contact_sheet(directory, manifest, pbr, font_info):
    items = [(k, v) for k, v in sorted(manifest.items()) if (v["kind"] == "pbr") == pbr]
    cell_w, cell_h, columns = (560, 212, 3) if pbr else (254, 207, 7)
    rows = math.ceil(len(items)/columns)
    sheet = Image.new("RGB", (columns*cell_w, rows*cell_h), "#22292e")
    pen = ImageDraw.Draw(sheet)
    font = ImageFont.truetype(font_info["latin_bold"], 15, index=font_info["latin_index"])
    channels = ("color", "roughness", "bump") if pbr else ("color",)
    for i, (key, item) in enumerate(items):
        x, y = i % columns * cell_w, i // columns * cell_h
        w = cell_w//len(channels)
        for j, field in enumerate(channels):
            with Image.open(item[field]) as im:
                im.thumbnail((w-12, cell_h-38), Image.Resampling.LANCZOS)
                offset = (x+j*w+(w-im.width)//2, y+(cell_h-25-im.height)//2)
                sheet.paste(im, offset, im.getchannel("A") if im.mode == "RGBA" else None)
        pen.text((x+9, y+cell_h-26), key[4:], font=font, fill="#eee9d3")
    name = "pbr_contact_sheet.jpg" if pbr else "signs_contact_sheet.jpg"
    sheet.save(_safe_target(directory/name), quality=93, subsampling=0)


def ensure_textures(out_dir, layout_path=None, *, force=False, contact_sheets=False,
                    font_cjk=None, font_latin=None):
    """生成或复用与源码、清单及字体指纹匹配的本地缓存。"""
    directory = _safe_target(Path(out_dir).expanduser().resolve())
    directory.mkdir(parents=True, exist_ok=True)
    _ensure_imaging()
    source = Path(layout_path or DEFAULT_LAYOUT_PATH)
    layout = json.loads(source.read_text(encoding="utf-8"))
    font_info = resolve_fonts(font_cjk, font_latin, cache_dir=directory)
    print(f"Fonts: {font_info['cjk_name']} + {font_info['latin_name']}", flush=True)
    digest = hashlib.sha256()
    for path in (__file__, source, font_info["cjk_source"], font_info["latin_source"]):
        digest.update(Path(path).read_bytes())
    signature = digest.hexdigest()
    index = _safe_target(directory / "texture_manifest.json")
    manifest = {}
    if not force and index.is_file():
        try:
            data = json.loads(index.read_text(encoding="utf-8"))
            if (isinstance(data, dict) and data and len(data) == data["tex_s01"]["entries"]
                    and all(v["source_sha256"] == signature and Path(v["color"]).parent == directory
                            for v in data.values())):
                verify_manifest_files(data)
                manifest = data
        except (KeyError, TypeError, ValueError, OSError, SyntaxError):
            pass
    if not manifest:
        fonts = {lang: ImageFont.truetype(font_info[lang+"_bold"], 256, index=font_info[lang+"_index"])
                 for lang in ("cjk", "latin")}
        for board in _boards(fonts, layout):
            key = "tex_" + board.key.lower()
            if key in manifest:
                raise ValueError(f"重复标牌：{key}")
            wear = 3.9 if board.key.startswith("P01_D01") else 2.25 if board.key.startswith(("P01_", "S32_road", "S29_stencil")) else 1
            image = _weather(board.image, key, wear)
            manifest[key] = dict(kind="decal" if image.mode == "RGBA" else "sign",
                                 id=board.key, size_px=list(image.size), text=board.lines,
                                 color=_save_png(image, directory, key, "color"),
                                 font_cjk=font_info["cjk_name"], font_latin=font_info["latin_name"])
        print(f"Signs and decals: {len(manifest)}", flush=True)
        for name, (size, _, _, metallic, span) in PBR.items():
            key = "tex_" + name
            maps = _material_maps(name)
            manifest[key] = dict(kind="pbr", size_px=[size, size], metallic=metallic, uv_span_m=list(span))
            for channel, image in maps.items():
                manifest[key][channel] = _save_png(image, directory, key, channel)
            print(f"{name} ({size})", flush=True)
        for item in manifest.values():
            item.update(source_sha256=signature, entries=len(manifest))
        verify_manifest_files(manifest)
        index.write_text(json.dumps(manifest, ensure_ascii=False, indent=2, sort_keys=True)+"\n",
                         encoding="utf-8", newline="\n")
    if contact_sheets:
        for pbr in (False, True):
            _contact_sheet(directory, manifest, pbr, font_info)
    return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--layout", type=Path)
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--contact-sheets", action="store_true")
    parser.add_argument("--font-cjk")
    parser.add_argument("--font-latin")
    args = parser.parse_args()
    result = ensure_textures(args.out, args.layout, force=args.force, contact_sheets=args.contact_sheets,
                             font_cjk=args.font_cjk, font_latin=args.font_latin)
    print(f"Verified {len(result)} entries, {len(result)+2*len(PBR)} PNGs.")


if __name__ == "__main__":
    main()
