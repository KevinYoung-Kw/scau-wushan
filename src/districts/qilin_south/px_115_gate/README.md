# SPDX-License-Identifier: GPL-3.0-only

# 启林南 · 飘香路 01 段 · 华快 115 涵洞东口门岗

[启林南清单](../../../../docs/progress/districts/audit/qilin_south.md) · [分区接口](../../CONTRACT.md) · [测绘、物件与机位](layout.json)

从华快桥下东北门沿飘香路向东，出闸后折向公交总站。主段 **S=0..51.27 m**，起点 (556.216, 240.959)，终点 (604.283, 229.585)。五山世界坐标 X 东、Y 北、Z 上，沿线左侧为正偏距 n。底本采样延至 S=-16..56 m，西端覆盖涵洞口。墙面实拍编号 115 与底本对象名中的 109 分开记录。

本包生成独立模型或 R74.4 的本地副本。相机和道闸动画供 Blender 对照，尚未烘焙到游戏，未测游戏内双向通行、碰撞和传送。实拍帧、字体、贴图和工程均留在包外。

## 哪些有实物依据

- **实拍确认**　A、B、C 三路影像记录了南北两条走廊、两侧人行闸机、出入校双杆、四根近景圆墩、坡口 4+5 颗石球、093 灯杆与公交站西口。逐件帧号、朝向线索、文字转录及可信度见 [layout.json](layout.json) 的 `objects_manifest`、`signs_manifest`。
- **底本实测**　按 `r74_source` 的 SHA-256 核对 Blender 5.2.2 LTS 底本。主断面保留原始路面与 DSM。装配时另测路缘、立缘、下穿与北环服务通道。原西桥南墩和初稿驿站背面相交，复核数据见下。新增圆墩接原梁底约 Z=-0.52 m，桥下净高约 7.8 m，高于实拍目测的 5 至 5.5 m。原桥面、涵洞及通道均不裁切。
- **比例估算**　物件尺寸、相对位置、植被冠幅和 8 个镜头位姿按画面估计。平台自 S=-2.5 起坡，S=3.5..25.5 沿中线抬高 0.55 m，至 S=33 回到原路。西南角在 n=-3.10..-3.00 加密路缘与路面断面。西侧四球各自向原路投射取高。屏幕叠图用于发现偏差，不代表相机已精确解算。
- **盲区**　桥面伸缩缝、支座顶部、围挡背后、驿站内景和公交总站东半部缺少视角。远处海报、二维码、人像及不可读小字用色块或图形示意，未制作可用的登记或支付入口。

## 55 项物件

编号均带 `P01_` 前缀。每项可在场景中拆成多个带同一 `px115_id` 的对象。

| 分组 | 物件编号与内容 |
| --- | --- |
| A 桥涵 · 11 | A01 西桥西墩，A02 西桥东墩，A03 东桥西墩，A04 东桥东墩，A05 北排四墩，A06 双孔东口与彩绘锥坡，A07 管理中心大门，A08 分类箱，A09 北侧步道与围墙，A10 花池盆栽，A11 水马与铁马 |
| B 门岗 · 12 | B01 抬高平台，B02 银色岗亭，B03 爱心驿站，B04 人行入口，B05 人行出口，B06 出校道闸，B07 入校道闸，B08 感应立柱，B09 刷卡柱与天线，B10 防暴柜，B11 消防箱与监控，B12 机动车岗亭及隔离网 |
| C 隔离 · 7 | C01 六根弹力柱，C02 西坡四球，C03 东坡五球，C04 西护栏，C05 东护栏，C06 公交站三短柱，C07 支路人行护栏 |
| D 地面 · 7 | D01 台面标线，D02 涵洞斑马线，D03 东侧沥青坪与黄字，D04 井盖，D05 支路斑马线与箭头，D06 砖广场与盲道，D07 红砖过渡带 |
| E 路侧 · 10 | E01 白灯杆 093，E02 南侧绿围挡，E03 北侧绿网墙，E04 西坡锈杆，E05 通告与登记牌，E06 桌椅，E07 车道 A 字牌，E08 禁停杆与监控门架，E09 弯臂灯与停车杆，E10 无障碍指示杆 |
| F 公交 · 3 | F01 北宣传亭，F02 西候车亭，F03 南候车亭 |
| G 植被 · 5 | G01 驿站阔叶树，G02 东坡灌乔木，G03 三株榕树与低缘树池，G04 涵洞草坡乔木，G05 支路行道树 |

## 35 组标牌与贴花

| 位置 | 编号与内容 |
| --- | --- |
| 涵洞 | S01 粉墙 115 与山林画，S02 慢行避让，S03 前方路口，S04 模糊圆牌，S05 慢与限速 30，S06 涉水线与标尺，S07 下车推行，S08 远处告示，S09 坡地禁令 |
| 西入口 | S10 华南快速管理中心，S11 分类箱 154/155，S12 此区域禁止停车，S13 禁止骑行，S14 华农停车，S15 工会爱心驿站，S16 违停拖走 |
| 闸口 | S17 禁止出校与人行入口，S18 人行出口，S19 非机动车道出口与开关，S20 PARKING SYSTEM，S21 一车一杆，S22 入闸请刷卡，S23 执勤表，S24 华农保卫处器械柜 |
| 通告 | S25 保卫处电动自行车通告，S26 电动自行车禁止入校，S27 来访登记，S28 来访扫码登记，S29 围挡小牌与东北门喷字 |
| 东出口 | S30 禁止骑行与 093，S31 岗亭眉檐、预约屏和限速牌，S32 预约立架与校内专用，S33 华农保卫，S34 禁停与停车牌，S35 无障碍通道及广州灯箱 |

## 只读底本和两组可逆掩蔽

[build.py](build.py) 的 `install_geometry(parent=None, ...)` 返回新根集合。重装只回收 `config.is_gate_root` 认领的本地集合及署名成员，保留外部链接和后加对象。只校正新材质的 Alpha，复用旧图时需要修改或打包就先复制。独立版提供参考地面和程序树，底本版直接复用 R74.4 树网格。两种方式都不改写输入工程。

默认给 `行道路灯` 添加反向 MASK 修改器 `PX115_Mask_Conflict_Lamps` 和顶点组 `PX115_Hide_Conflict_Lamps`。先校验 35,400 顶点、53,100 面、4,425 个连通岛，再按原始岛号和世界包围盒核对灯杆、灯臂、灯头，坐标容差 0.1 mm。仅掩蔽 35023（西坡树基）和 35047（机动车出口），共 6 岛 48 顶点。保留远灯 29167、29191、35119。传 `--no-mask-old-lamps` 或调用 `apply_conflict_lamp_mask(False)` 移除本包的组与修改器，传 `True` 重新开启。

默认给 `启林联系通道 · 下穿` 添加顶点组 `PX115_Hide_Legacy_Channel` 与反向 MASK 修改器 `PX115_Mask_Legacy_Channel`。只选 115 双孔内及桥下至施工网南侧的栏座、上下横杆与立柱。原网格有 13,992 个顶点、26,796 个面。实测断面和索引以 [layout.json](layout.json) 的 `legacy_channel_rails` 为准。装配先核验原网格名称、顶点数、面数、顶点与矩阵的 SHA-256，再核对栏座和金属杆件的材质槽。选中 1,052 个顶点，保留 12,940 个，沥青面、标线、东侧北栏与重建范围外的灯杆和通道不参与。

调用 `apply_legacy_channel_mask(False)` 可卸掉组和修改器，传 `True` 重新开启。命令行 `--no-mask-legacy-channel` 可另存未掩蔽的诊断副本。还原原护栏会重现穿模，建议该副本省去构建时的 `--verify-out`，另用 `verify.py --no-expect-channel-masked` 记录实测冲突。此选项只指定遮罩期望状态，铺面遇到旧栏穿出仍报失败。

## 在仓库根目录复建

使用 Blender 5.2.2 LTS 和带 NumPy、Pillow 的 Python。以下为 shell 示例，`BASE` 指向只读底本，`REAL` 指向本地已获授权的实拍 PNG。所有输出目录都在包外。已有工程需显式加 `--overwrite` 才能覆盖，严禁将输出指向底本。

```sh
P=src/districts/qilin_south/px_115_gate
JOB=.wushan-parts/px_115_gate
BASE=Wushan-kit/Wushan/Wushan-R74.4.blend
REAL="$JOB/l2_frames"
python -E -S -B "$P/test_config.py"
blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P "$P/test_install.py"
python -I -B "$P/textures.py" --out "$JOB/tex_cache" --force --contact-sheets
```

[贴图生成器](textures.py) 按字体、输入和代码的指纹复用缓存。若 Blender 不在 PATH，可设置 `WUSHAN_BLENDER` 为可执行文件路径。生成器优先使用 Blender 自带的 Noto Sans CJK 与 Inter，也可传 `--font-cjk`、`--font-latin`。若 Pillow 无法直接读取 WOFF2，可安装 fontTools 与 Brotli。已提供的 `--tex-cache` 有清单时装配端只读，改过标牌后请重新运行贴图生成器。

### 独立空场景

```sh
blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P "$P/build.py" -- \
  "$JOB/standalone" --procedural-foliage --tex-cache "$JOB/tex_cache" \
  --verify-out "$JOB/standalone/verify.json"
```

输出为 `standalone/px_115_gate.blend`。若只要原型树，替换 `--procedural-foliage` 为 `--r74-blend "$BASE"`。参考地面和程序树便于核对近景构件，桥面与邻域以底本模式为准。

### 挂底本并复开体检

```sh
MODEL="$JOB/r3/px_115_gate_r74.blend"
blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P "$P/build.py" -- \
  --context "$BASE" --out "$MODEL" --tex-cache "$JOB/tex_cache" \
  --verify-out "$JOB/r3/verify_r3.json"
blender -b --factory-startup --disable-autoexec "$MODEL" --python-exit-code 1 -P "$P/verify.py" -- \
  --context --expect-lamps-masked --expect-channel-masked --out "$JOB/r3/reopen_r3.json"
```

[体检脚本](verify.py) 对照 55 个网格 ID、35 组标牌、打包图像及树库来源，检查非有限顶点与面积小于 10⁻⁸ m² 的面。在四墩、九球、白灯杆中心量埋深，沿平台双向发射竖直射线检查顶面与底裙。按实体杆端位置测量旋转角度，两组掩蔽测试各自在内存中切换开、关、开，逐步比对原始指纹、实际求值坐标及保护范围，最后恢复原配置。关闭旧灯遮罩时传 `--no-expect-lamps-masked`，独立版传 `--standalone` 或 `--no-context`。

保护项包括 `华南快速 · 7`、`华南快速 · 9`、`R74 · 箱涵洞口与内壁 109`、`启林通道 · 隧道口与挡墙`、`校园车行道` 和 `五山地貌 · DSM 滤波与场坪修正`。装配前后对照指定 R74.4 的顶点数、面数、世界包围盒、可见性及修改器。另对照 `r74_mesh_sha256`，按索引顺序读取顶点 XYZ，再拼接行序世界矩阵，均采用小端 float32。换版应重新测量和核对。

### 日光对照与动态序列

```sh
blender -b --factory-startup --disable-autoexec "$MODEL" --python-exit-code 1 -P "$P/render.py" -- \
  --mode daylight --views all --res 1920x1080 --samples 96 --real-dir "$REAL" --out "$JOB/r3/renders"
blender -b --factory-startup --disable-autoexec "$MODEL" --python-exit-code 1 -P "$P/render.py" -- \
  --mode compare-video --skip-existing --start-frame 240 --end-frame 285 --step 5 \
  --res 1280x720 --samples 48 --out "$JOB/r3/boom_test"
```

[渲染脚本](render.py) 使用 Cycles，优先 OptiX、其次 CUDA，采用 OpenImageDenoise 和 AgX。按广州午间高太阳估计光向，太阳角直径 8°，两侧桥口各有 190 W、8 × 9 m 的面光朝桥下漫射，桥下曝光 +0.47 EV。Video A 在帧 360 至 480 平滑过渡至 +0.20 EV。渲染时在内存中把对象材质覆盖合并为共享网格变体，启用持久数据，贴图上限 2048 像素。以 S=18 为中心，跳过世界包围盒完全落在 270 m 见方邻域外的底本物件，保留跨界道路、地形和本包全部对象。远景可能因此简化。渲染不保存工程。

| 机位 | 原帧 | 等效焦距 | 核对部位 |
| --- | --- | --- | --- |
| CAM01 | A_000s.png | 27 mm | 出闸全景 |
| CAM02 | C_324s.png | 19 mm | 黄机箱与出口 |
| CAM03 | C_320s.png | 19 mm | 西坡与爱心驿站 |
| CAM04 | C_329s.png | 19 mm | 东坡、灯杆与石球 |
| CAM05 | A_033s.png | 27 mm | 公交站西口 |
| CAM06 | B_314s.png | 27 mm | 回望双走廊 |
| CAM07 | B_322s.png | 27 mm | 入校岗亭与闸机 |
| CAM08 | A_008s.png | 27 mm | 双孔涵洞与粉墙 |

可选 `--views CAM01,CAM07` 或 `--res 1920x1080`。每个机位输出 `CAM0X_render.png`，提供 `--real-dir` 时另生成左实拍右渲染的 `CAM0X_side_by_side.png` 和同尺寸等权叠图 `CAM0X_overlay50.png`。若 Blender 内置 Python 缺 Pillow，自动调用系统 Python 合成。含实拍的图片只供本地校准。

`compare-video` 输出对照用渲染帧 `video_a_0000.png` 等，省去帧范围和步长参数即为 Video A 的 [14, 34) 秒、30 fps、0..599 帧。第 600 帧只作插值端点，`--end-frame` 含末帧。相机与目标点分别插值。出校杆 `P01_B06_BoomPivot` 在 240、248、255、263、270、278、285 帧分别达到 0°、2°、12°、36°、60°、78°、85°，采用自动钳制的 Bézier 切线，前后保持静止。入校杆保持关闭。

### 对比序列续渲与合成

全段渲染使用独立目录，省去抽帧示例的起止帧与步长。`--skip-existing` 检查 PNG 签名、尺寸和文件结束块。先读取同目录的 `render_report.json`，保留既有帧的耗时、位置和角度。已有 PNG 缺失历史耗时时记录为 null。每帧完成后原子替换报告，`total_seconds` 表示本次运行耗时。换版或更改采样数后应使用新目录。以下 `VIDEO_A` 指向获许可的本地原视频。先截取 14 至 34 秒，按时间戳重采样到 30 fps，再和右侧画面逐帧并排。含实拍的合成片只供本地核验。

```sh
blender -b --factory-startup --disable-autoexec "$MODEL" --python-exit-code 1 -P "$P/render.py" -- \
  --mode compare-video --skip-existing --res 1280x720 --samples 64 --out "$JOB/r3/video"
ffmpeg -i "$VIDEO_A" -framerate 30 -start_number 0 -i "$JOB/r3/video/video_a_%04d.png" \
  -filter_complex "[0:v:0]trim=start=14:end=34,setpts=PTS-STARTPTS,fps=30,scale=1280:720:flags=lanczos,setsar=1[l];[1:v:0]setsar=1[r];[l][r]hstack=inputs=2:shortest=1[out]" \
  -map "[out]" -frames:v 600 -r 30 -fps_mode cfr -an -c:v libx264 -crf 17 -pix_fmt yuv420p \
  -colorspace bt709 -color_primaries bt709 -color_trc bt709 "$JOB/r3/compare.mp4"
```

## Round 3 核验与偏差

本地 Blender 5.2.2 LTS 读取指定 SHA-256 的 R74.4 副本，覆盖 55/55 项、35/35 组标牌，打包 114 张贴图。六件锁定对象装配前后顶点数、面数、世界包围盒、可见性及修改器状态均一致。旧灯和旧下穿的每次开关也用同一指纹和求值顶点逐项核对。未发现非有限顶点和退化面。唯一网格按数据块去重，不等于可见实例的渲染开销。

| 试装 | 自建顶点 | 复用树木顶点 | 合计顶点 | 自建面 | 复用树木面 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Round 1 | 124,399 | 3,213,972 | 3,338,371 | 88,347 | 2,571,146 |
| Round 2 | 173,271 | 1,400,482 | 1,573,753 | 126,218 | 1,058,766 |
| Round 3 | 225,837 | 1,400,482 | 1,626,319 | 173,622 | 1,058,766 |

41 株树共享 7 个底本网格。黄叶原型沿用对象级混色，节点接入活动着色组的 `Diffuse`。东坡围挡外增加两株阔叶树。程序树独立模式仍使用四套原型。上表不含渲染时的材质变体和邻域。

- **接地和铺面**　107 个非树自建网格共取 11,736 个地脚或连接样本。地脚最大正间隙 3.76 mm，平台 72 点检查中两端接缝最大差值 5.76 mm。九组铺面与漆面共 76,158 个采样点，旧面穿出为零。D01、D02、D03 路字及 D05 标线各用独立网格，漆面不投影，目标离地 6.5 mm。洞口接坡沿东端 1.35 m 顺坡落回底本，并共享原路沥青材质。
- **全量构件检查**　`intersections` 扫描 97 个非铺装自建网格的全部 4,656 对。排除树木原型、平台、洞口接坡、铺面及标线，含墙的 A09 整件在检查内。17 组合法接触逐一列在 `structural_contacts`，含墩梁连接、步道基脚、坡脚、串联铁马、草坪接锥坡。其余交叠为零。107 件自建网格与两座华快共查 214 对，只有 A01、A03 盖梁接对应原桥。程序检查面交线，不覆盖单个合并网格内部的全部接缝或完全包容。
- **驿站与高架**　原西桥南墩 X=564.67..567.14、Y=233.41..235.26 m，驿站北面双窗、西面、东门和山花保留，背墙及后檐收进后最南顶点 Y=235.33557 m。原东桥南墩约在 (578.8, 233.4)。北灰墙和压顶在 S=21.89..25.28 断开避让原北墩。两幅盖梁宽 12.80 m，原梁净高比实拍估计高约 2.3 至 2.8 m。
- **涵洞**　实拍 115 中隔墙中心取 S=-14.65、n=+0.68 m。11.35 m 斜向内腔按原低槽估算，西向纵坡 1.7%。封背为本地展示边界，不能用作游戏通行碰撞。橙框中心 S=-6.06，伸缩门中心 S=-0.84。白色回墙在原 109 箱涵以西转向，门轨在其南侧。与 `R74 · 箱涵洞口与内壁 109` 无交叠。锁定的 `启林通道 · 隧道口与挡墙` 仍与 A06 相交 **244 对面，其中上部 152 对**，位于西侧斜腔 S≈-26..-14.65。旧壁定位及两套内壁的接管方式待总装确认，保留原物。
- **旧下穿**　`legacy_upper_contacts` 按旧面中心高于中线路面 30 cm 统计，含 `启林通道 · 隧道口与挡墙`。Round 2 的 344 对中，82 对涉及洞底原路面和标线，随新覆面顺坡消除。Round 3 原网格复算的栏杆交叠为 A02 70、A03 38、A06 78、B02 76 对。开启局部掩蔽后，`启林联系通道 · 下穿` 求值上部交叠为零。基脚接触单列于 `legacy_contacts_including_foundations`。施工网南侧的 D03 随绿网走向延伸，网后在旧下穿路面收边，底裙埋入地形。南支路自 n=-24 末断面沿切向再铺 14 m，避让华快 9 原墩。偏差尚待在允许跨目录修改时同步登记。
- **反向机位**　CAM06 从 X=608.16 m 东退到 609.66 m。按 B_314s 调整机动车亭中心至 S=16.75、n=+6.13 m，东杆末端距车道中线约 7.72 m。四号墩右侧可见红字 LED 和「115」粉墙，首位数字被挡，菱形网经过下半部。完整墙面见 CAM08。
- **轨迹**　Video A 保留 30 fps 和原始道闸时序。停车桩位取 S=15.38 m，使 27 mm 镜头在抬杆时看得到横杆和轴端。600 帧逐帧核对 107 个自建网格，最近实体为白灯杆，帧 478 距表面 0.53146 m，帧 480 距轴线 0.62242 m。全段 600 帧未渲。
- **精渲抽检**　Blender 5.2.2 LTS、RTX 3080、Cycles OptiX，8 机位 1920 × 1080、96 次采样，含实拍并排和叠图共 129.03 秒。CAM05 近端斑马线仍见细暗边。CAM08 橙框已退出近景，路牌遮住首位数字的一部分。
- **抬杆抽检**　同一进程开持久数据，在 240 至 285 帧每 5 帧渲一张，1280 × 720、48 次采样，共 71.44 秒。首帧 16.01 秒，后九帧平均 6.06 秒。整卡每 250 ms 采样峰值 10,937 MiB。第 240、265、285 帧的场景角为 0°、43.138°、85°，独立拟合 PNG 上绿色杆贴主轴得到 -0.68°、43.40°、85.00°。十帧依次升起，入校杆不动。相同目录跳过已有帧保留原角度和耗时。抽帧未覆盖全段显存变化。
- **网页预算**　近景树沿用共享原型，程序树为四套。网页碰撞代理目标不超过 1.5 万面、4 MiB。仅导出铺装支撑、实体挡墙、杆柱、亭体与可交互闸杆等简化面，树冠、贴花、透空网丝和封背不参与。尚未导出代理、接入游戏或测双向骑行。

## 来源与许可

- Python 源码采用 GPL-3.0-only。装配隔离、测试和 Cycles 材质去重复用[泰山北大门](../../taishan/piaoxiang_north_gate/README.md)的实现。
- Noto Sans CJK 和 Inter 按 SIL Open Font License 1.1 使用，见 [OFL-Noto.txt](OFL-Noto.txt)。本包只含程序绘制规则，不分发字体二进制。
- 路网参照校园底本与 [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)（ODbL 1.0）。树木沿用底本中的东岸榕荫分件和 Poly Haven 原型（CC0），具体网格、材质和源对象见 `r74_foliage_donors`。
