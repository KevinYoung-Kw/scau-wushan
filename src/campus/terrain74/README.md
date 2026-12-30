# 在 Blender 里重建华南农业大学

[项目首页](../../../README.md) · [共建手册](../../../REFERENCE.md) · [小蓝骑行分场](../ride69/)

想改一处窗框，先试下面的单体示例。想从宁荫湖一路走上坡，再切到教学楼里，用整校构建。

## 先选你想改的部分

| 类别 | 直接下载 .blend |
| --- | --- |
| 单体示例 | [五号楼](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/Demo-five.blend) · [五号楼分层](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/Demo-five-layers.blend) · [综合体育馆](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/Demo-arena.blend) · [教四钟楼与圆厅](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/Demo-landmark.blend) · [宁荫湖单株荷花](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/Demo-lotus.blend) |
| 建筑和构件 | [五号楼构件拆解](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/Five-Hall-assembly.blend) · [洪泽湖惠泽亭](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/Huize-Pavilion.blend) · [教五前院与北廊桥](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/R62-Teaching-5.blend) · [教五 A702 自修室](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/R63-A702.blend) |
| 局部空间 | [三角市超市内装](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/R62-Market.blend) · [华宏局部](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/R63-h01.blend) · [A03 独立开间](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/R63-A03.blend) |
| 车辆 | [小蓝与骑手装配](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/R66-Bike-Rider.blend) · [小蓝与小黄转向](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/Bikes-Steering.blend) |

小文件下载后直接用 Blender 打开，建议使用 5.2.2 LTS。五号楼和第五教学楼是两处建筑。独立模型保留各自的编辑视角，部分场景需要通过集合追加到其他工程中。

## 只用代码打开第一个模型

安装 [Blender](https://www.blender.org/download/) 和 Python 3，在仓库根目录运行下面的命令。五份文件会保存在新建的 `examples/` 目录。

~~~sh
python3 src/export_examples.py
~~~

| 打开哪个文件 | 能改什么 |
| --- | --- |
| `five.blend` | 五号楼整楼 |
| `five-layers.blend` | 分层查看五号楼的构件 |
| `arena.blend` | 综合体育馆的游泳馆、竞赛馆、训练馆与树伞广场 |
| `landmark.blend` | 教四钟楼与圆厅 |
| `lotus.blend` | 宁荫湖单株荷花 |

只导出一份可以加 `--only five`。导出和构建命令都支持用 `--blender` 指定 Blender 可执行文件，用 `--out` 选择新的输出目录。

## 只建地形、校道和桥隧

![按 R74 同一套地形计算生成的五山地面研究模型](ground.png)

只想修一处坡度或桥头，就不用下载整校底本。使用 Python 3.13 和 Blender 5.2.2 LTS，在仓库根目录运行。以下命令采用 macOS 或 Linux 终端语法。

~~~sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r src/campus/terrain74/requirements.txt
python src/campus/terrain74/rebuild.py --ground-only
~~~

打开 **Wushan-ground/Wushan-ground.blend**。地形、校道、桥隧、水面分成四组，用颜色区分。入口沿用整校版的高程、道路和桥面计算。仓库中另含从底本提取的步行铺地、路灯、河段和门口数据。此模式不含建筑、树木、远山、表演和正式材质。

## 用 GEDTM30 v1.2 校正校园坡地

可选参数 `--gedtm12` 使用[一角秒缓冲区栅格](CREDITS.md#地图和高程)。不加此参数仍按原版复建。以下入口在仓库根目录运行，各自写入全新的目录，依赖与上文相同。

~~~sh
# 独立研究模型，含校道、桥隧、水面
python src/campus/terrain74/rebuild.py --ground-only --gedtm12

# 整校工作副本，需要已经校验的 R60.1 底本
python src/campus/terrain744/rebuild.py --gedtm12 --base SCAU-Student-Day-R60.1.blend --gis
~~~

前者生成 `Wushan-ground-GEDTM12/Wushan-ground-GEDTM12.blend`，后者生成 `Wushan-R744-GEDTM12/Wushan-R74.4-GEDTM12.blend`。这两个工程采用不同的道路与楼前接坡基线。全校工程另走物件归属、树木接地、地脚、灯座、车辆及回读检查。网页地图使用单独的装配数据，启动 Blender 构建不会更新网页。

[修正脚本](gedtm12.py)用 GeoTIFF 仿射变换定位像元中心。原始 Float32 值单位为米，按项目原点取约 `Z = H − 30`。在此约定下，游戏 Y 约为 `H − 36.13`。没有独立水准联测，绝对高程仍有不确定性。约 28 × 31 米的观测间距无法分辨门槛和桥上桥下。重采样至 2 米只为匹配地形网格。

在道路和铺装完成接触校正后，脚本依次锁定道路、桥隧、地坪、入口、水体、运动场与控制点，按模型三角面的水平投影包围盒保留地面支撑。仅在校界内其余区域平滑拟合新高程与原设计面的差值。相邻固定表面附近逐步减弱改动。每点修正限于 ±3 米，每个方向相邻 2 米顶点的修正差不超过 14 厘米。这些是保留现有通行关系的建模约束，不能当作实测精度或总坡度上限。

输出目录的 `terrain74/model/gedtm12.json` 记录输入摘要、改动范围和设计面在发生变化的原始像元中心的残差，`gedtm12.npz` 记录以毫米计的变化、改动前地面值和保护区。重开 Blender 后脚本会再核对模型和修正量。需要单独复核时，在生成的 `terrain74/` 目录内执行 `python -B gedtm12.py --check`。原版 `compare.py` 的字节级基准仍只用于未启用修正的历史版本。

### 独立研究模型的复验

在同一环境里生成有、无 `--gedtm12` 的两份 `--ground-only` 工程后，可从仓库根目录运行以下命令，逐项核对原始地面、路桥和水面。改变默认输出路径时，请相应修改命令中的两个目录。

~~~sh
python -B Wushan-ground-GEDTM12/terrain74/gedtm12.py --check --baseline Wushan-ground
python -IB -m unittest discover -s src/campus/terrain74 -p test_gedtm12.py
~~~

实测使用 Linux、Python 3.12、[锁定依赖](requirements.txt)与 Blender 4.3.2。核对了重开的 66 个网格。校界含附加区内有 693,851 个地表顶点，184,985 个发生变化，范围为 −3.000 至 +2.394 米，454,582 个保护点均未动。57 组道路、桥隧及配套数据的 3,534,905 个顶点和 11 组水面均与原版一致。对车行道、路缘、步道和入口铺地的顶点、三角形中心及边中点进行了 10,953,464 次采样，未发现地面穿出路面。

`terrain74/model/gedtm12-verified.json` 记录实际地形三角网的高程复核和路面检查结果。将原始格心处的网格高度加 30 米后，与 GEDTM30 v1.2 的差值如下。全域统计包含没有变动的地块，湖面和道路覆盖处取下方地形网格。数字反映模型与拟合来源的一致性，不能用作现场测量精度。

| 取样范围 | 格心数 | 平均绝对差，修正前 → 后（米） | 均方根差，修正前 → 后（米） |
| --- | ---: | ---: | ---: |
| 地形有变化处 | 890 | 1.662 → 1.258 | 2.110 → 1.794 |
| 校界含附加区 | 3,167 | 1.877 → 1.764 | 2.520 → 2.450 |

另用 [FABDEM v1.2](https://doi.org/10.5523/bris.s5hqmjcdj8yo2ibzi9b4ew3sn)（Neal、Hawker 等，2023，University of Bristol，[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)）在相同 3,167 处作外部对照，平均绝对差由 2.282 增至 2.361 米。两套地形估计之间存在分歧，未用 FABDEM 生成或调整网格。仓库不包含该数据。这轮回读仅覆盖 R74 独立研究模型，未用 R60.1 底本复核整校场景。

## 重建整校 R74

**当前快照为 R74 地形开发版，基准 J。** 这一版直接在可编辑的 R60.1 整校工程上重建地形和道路，再把建筑、树木、湖岸和镜头放回相应高度。底本里有四季、建筑内外、人物、动画和打包的贴图，Python 源码无法单独还原这些资产。

[查看 Release 和校验清单](https://github.com/KevinYoung-Kw/scau-wushan/releases/tag/blender-v1.0.0)。只想直接打开底本或骑行分场，也可以单独[下载 Blender 工程小工具](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/Download-Blender.zip)。

以下命令在仓库根目录执行。验证环境为 macOS、Blender 5.2.2 LTS、Python 3.13。建议预留 16 GB 磁盘空间，供分卷、底本、构建缓存和成品使用。

~~~sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r src/campus/terrain74/requirements.txt
python src/campus/terrain74/download.py
python src/campus/terrain74/rebuild.py
python src/campus/terrain74/compare.py Wushan-R74
~~~

1. 下载工具会把 33 卷合并为 **SCAU-Student-Day-R60.1.blend**，约 3.23 GB。它会逐卷核对 [SHA-256](base.json)，再校验完整文件。中断后重跑会复用已校验的分卷。已有分卷可加 `--parts 分卷目录` 离线合并。只想看四季和室内场景，到这里就可以直接打开底本。
2. 构建工具在新目录内提取底本的网格和定位数据，计算场地与道路，保存为 **Wushan-R74/Wushan-R74.blend**，随后重开检查。底本不会被覆盖。默认读取当前目录的底本，也可以用 `--base 路径` 指定通过校验的副本。
3. 在 Blender 右上角选择「00 · R74 五山地形巡看」，用左右方向键逐帧切换机位。想换季节，选择「春 · 五山」等场景。旧镜头和表演时间线保留，地形改动后尚未逐镜重剪。

## 单独打开骑行镜头

R69 的动作分场独立于整校文件。按需运行其中一行，不用先合并整校底本。

~~~sh
python3 src/campus/terrain74/download.py --model bump
python3 src/campus/terrain74/download.py --model pickup
python3 src/campus/terrain74/download.py --model buckle
~~~

三行分别对应教二西侧过减速带、启林北从车筐取盔、扣好安全盔。每行得到一份可编辑的 .blend。打开时可禁用自动执行脚本。详见[分卷校验值](rides.json)和[骑行动作说明](../ride69/README.md)。

## 怎么确认建对了

[重建脚本](rebuild.py)用独立的 Blender 进程重开输出文件，检查对象丢失、外链、相机切换、地形和道路的坐标误差。报告在 `Wushan-R74/terrain74/checked/reopen.json`。

[比对脚本](compare.py)会进一步检查[基准指纹](reference.json)。本次同环境复建对齐了 13 个场景、49 个巡看机位、地形高度、98 组网格的顶点与三角面及材质索引、12 项水面记录、近景与远山接缝，还有物体位移、树木和动画轨迹。跨平台浮点运算可能产生差异，脚本会列出变动项。这里没有逐像素比对所有镜头。

## 从哪里改起

| 想改的地方 | 入口 |
| --- | --- |
| 山岗走势、湖面标高和控制点 | [trend.py](trend.py) · [earth.py](earth.py) |
| 校道坡度、路口与桥面 | [design.py](design.py) · [roads74.py](roads74.py) · [decks.py](decks.py) |
| 综合体育馆和楼前台阶 | [sport74.py](sport74.py) · [footings.py](footings.py) |
| 树根、建筑落位和巡看机位 | [rooted.py](rooted.py) · [place.py](place.py) · [shots.py](shots.py) |
| 导入 Blender 和回读验收 | [apply74.py](apply74.py) · [readback.py](readback.py) |

[输入数据](inputs/)固定了本轮采用的路网、建筑轮廓、地形采样、校道平面调整和西侧场地拟合。单位为米。局部原点是东经 113.353°、北纬 23.160°。道路坡度、桥面、台地与水岸含拟合和建模估计，不能作为测绘成果。

旧版 [recreate.sh](../recreate.sh) 和 [四季试景脚本](../../seasons/build.sh)保留各自的制作过程，依赖另外的中间文件和素材目录。R74 的复建不需要运行这两条命令。独立骑行、雪景试片和网页各有自己的场景与程序，不会在这次整校构建中生成。

[数据、模型与字体署名](CREDITS.md)
