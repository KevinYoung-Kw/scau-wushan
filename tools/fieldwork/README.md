<!-- SPDX-License-Identifier: MIT -->
# 五山校园实拍路书与覆盖地图工具

本目录提供一套独立的校园实拍视频两级采证、脱敏 L1 路书校验、本机网页拉线纠偏与静态矢量覆盖地图构建工具，采用 **MIT** 许可，基于 **Python 3.10+ 标准库**（零第三方 Python 依赖）与零框架原生前端（零 npm 依赖），本机只需安装 `ffmpeg` 和 `ffprobe`。

> **与 `tools/terrain_survey/fieldwork.py` 的区别**：[tools/terrain_survey/](../terrain_survey/README.md) 下的 `fieldwork.py` 是 GPL-3.0-only 的地形踏勘现场核对脚本，依赖 `shapely` 等科学计算库；本目录 `tools/fieldwork/` 专职校园实拍视频路书编录与全校 606 路 / 372 栋建筑实拍覆盖地图，二者定位独立、互不冲突。覆盖地图作为独立静态页按需打开，不改动游戏运行包 `SHELL`、锁文件或首页预加载。

路书填写规范与隐私红线见 [docs/progress/fieldwork/README.md](../../docs/progress/fieldwork/README.md)，AI 采证流程见 [wushan-fieldwork Skill](../../.agents/skills/wushan-fieldwork/SKILL.md)。

## 目录与模块分工

> **架构精简说明**：原 `corridors.py` 走廊拓扑合并模块已退役移除；现行工具回归「一条视频 = 一条连续轨迹 `track`」的 Schema v2 主线，道路覆盖由 `build.py` 在编译期做紧阈值几何匹配自动算出，本机素材库同步也回归按视频维护总台账与侧记卡。

| 文件 / 目录 | 职责 |
| --- | --- |
| `common.py` | 十区、光照时段（`time_of_day`: `day`/`night`/`mixed`）、五档评级（`excellent`/`good`/`fair`/`poor` 与未拍 `uncovered`）、轨迹来源（`ai_draft`/`gpx`/`human_edit`/`migrated_v1`/`road_snapped`）及观察类别常量（含 `greenery` 行道树绿化与 `roadside_facility` 路侧设施）、UTF-8 BOM 安全 CSV 读取、[base.json](../../src/campus/terrain74/inputs/geo/base.json) 与进度表映射（606 逻辑路 / 628 折线段 + 校外 500 m 邻近路 `context_roads_nearby`、主要道路 `road_tier` 分级、372 栋登记楼 / 235 轮廓 / 6 处共享轮廓 / 128 栋未定位楼栋）、纯标准库路网拓扑图 `build_road_graph()`、校内平面坐标校验（允许主底图外扩 800 m 含校外接驳段）与含道路/路口几何的周边候选查询 |
| `extract_l1.py` | 0-token L1 预处理：调用 `ffprobe`/`ffmpeg` 读基础元信息（丢弃设备型号与原始 GPS），按骑行/短片 `0.5 fps`（2s/帧）、步行等其余 `0.25 fps`（4s/帧）生成 640px 清晰 3×3 九宫格联系表、缩略图、默认 480p 本地预览片（可用 `--no-preview-video` 跳过并保留既有预览片 `media_relpath`）、按需全分辨率转弯关键帧（`--keyframe-sec`）、本机 `manifest.local.json`、含几何与路口节点的 v2 候选清单及 Schema v2 `.draft.json` 草稿；支持 `--gpx` / `--gpx-offset`（显式传入时强制优先于 `creation_time`）导入 WGS84 轨迹并自动合入草稿 `track`（自动拦截 GCJ-02 火星坐标） |
| `snap_route.py` | 无 GPX 两段式确定性路网连线引擎：读入 AI 看图产出的语义路口打卡 JSON（`waypoints.json`，支持多切片自动按时间排序与重叠去重），优先按 `node_id` → `road_key` → `xy` 解析位置，沿校园 OSM 真实路网执行加权 Dijkstra 寻路、`off_road` 保形、弯道加密（相邻点距 ≤ 30 m）与单调弧长插值时间戳，直接输出 `track_source: "road_snapped"` 的 Schema v2 路书（零 `FALSE_EXPLICIT_BREAK`） |
| `extract_l2.py` | L2 开工按需精抽：按 `video_id` 与起止秒从本机原片截取原分辨率高清帧到 `<local-dir>/l2_frames/<site-id>/`，用于具体楼栋或路段精修前建档 |
| `sync_catalog.py` | 按视频回归的本机素材库 Markdown 索引同步：结合公开 L1 路书（Schema v2 轨迹来源、物理异常红点与自动匹配道路）与本机 `<local-dir>/source_map.local.json`、`manifest.local.json`、`l2_*`，在素材库根目录生成总台账并在各原视频同目录生成同名 `.md` 侧记卡，同时白名单安全清理已退役的历史旧道路稿目录（绝不改动原片，也不进 Git） |
| `validate.py` | 确定性门禁校验器：支持 Schema v2（顶层连续 `track` + 语义大段 `segments`，向下兼容 [route.v1.schema.json](../../docs/progress/fieldwork/schema/route.v1.schema.json)）、底图楼栋主键、三态事实、夜景/晃动防脑补、隐私脱敏正则（含 `.gpx` 路径拦截）、v1/v2 往返对称性校验以及**物理连续性体检**（`OUT_OF_BOUNDS` / `EXPLICIT_BREAK` 标 `hard_break`；`FALSE_EXPLICIT_BREAK` 首点或同秒 `dt<=0` 滥用 `break_before` **无条件报 `ERROR`**；`SPARSE_GAP` 报软告警；`SAME_TIME_JUMP` / `TELEPORT_JUMP` / `OVERSPEED` 标 `soft_warn`，草稿告警标红、`human_verified` 或 `--strict-physics` 硬拦截） |
| `build.py` | 编译期裁瘦底图（保留 `width_m`、`road_tier` 与 `context_roads_nearby`），将 v2 连续 `track` 仅在 `hard_break` 处切分趟次（软警绝不乱切连拍轨迹），按紧阈值（横向 ≤ 4 m、航向角 ≤ 30°、歧义差 ≥ 1.5 m）自动投影到官方道路并缝合同趟同路 ≤ 18 m 短缝隙，生成日/夜分桶覆盖、`road_spans` 与 `road_passes`，输出静态站点到 `.wushan-parts/fieldwork/`（不进 Git）；`--serve` 模式仅监听 `127.0.0.1`，提供只读本地媒体直连、3D 引擎托管、按需 Cycles 街景接口以及本机安全编辑保存 API（`--routes-dir` / `--no-edit`） |
| `render_daemon.py` | 本机 Cycles 街景渲染守护模块：懒启动单个后台 Blender 进程，解析 Cycles stdout 实时进度并估算剩余时间（`stage`/`stage_label`/`progress`/`elapsed_sec`/`eta_sec`/`sample`/`total_samples`/`first_frame_done`），支持 `stop()` 主动释放显存/内存并保留再次懒启动能力 |
| `blender_streetview_worker.py` | 由 `render_daemon.py` 调用的后台 Blender 街景工作脚本：根据实拍地图坐标贴地求高、按需裁切周边场景并以 OPTIX/CUDA/CPU 渲染单帧 JPG |
| `test_fieldwork.py` | 标准库 `unittest` 回归测试：覆盖真实底图、Schema v2 校验与物理连续性门禁、GPX 脱敏导入与火星坐标拦截、紧阈值道路匹配、本机编辑保存 API 安全边界、`/__local__/` 与 `/_local/` 白名单、HTTP 206 Range 流、3D 引擎 `.gz` 静态头与多类隐私/夜景反例拦截 |
| `web/` | 零构建纯静态 Canvas 2D 覆盖地图前端（`index.html`、`app.css`、`map.js`、`sidebar.js`、`editor.js`、`local_mount.js`、`compare.js`、`streetview.js`、`app.js`），其中 `editor.js` 为独立本机「点图拉线纠偏」工具；含独立严格 CSP，适配桌面与触屏 |

## 常用命令

以下命令均在仓库根目录运行，支持 `python3 -I` 隔离模式。`<video-file>`、`<local-dir>` 与 `<wgs84.gpx>` 均为本机未入库路径占位符（绝不提交到 Git）。

### 1. L1 预处理（抽高清联系表、缩略图、候选清单、v2 草稿与可选 GPX 定轨）

```sh
python3 -I tools/fieldwork/extract_l1.py \
  --input "<video-file>" \
  --video-id vid-202612-ts-route-01 \
  --title "泰山 · 路段起止示意" \
  --districts taishan \
  --capture-mode bike \
  --local-dir "<local-dir>" \
  --gpx "<wgs84.gpx>"
```

常用参数说明：

- 分级默认抽帧与高清联系表：`--capture-mode bike` 或时长 `<60s` 默认 `0.5 fps`（2 秒/帧），步行 `walk` 等其余默认 `0.25 fps`（4 秒/帧），联系表单格宽 `640px`，直接生成含路网几何/路口节点的 v2 候选清单与 Schema v2 `.draft.json` 草稿；
- `--preview-video` / `--no-preview-video`：默认开启生成 480p 本机预览片；已有预览片时可传 `--no-preview-video` 跳过重编码（自动保留既有 `media_relpath`）；
- `--keyframe-sec <list>`：按逗号分隔的秒数或 `MM:SS`（如 `12.5,48,132`）从原片精抽全分辨率转弯单帧至 `<local-dir>/keyframes/<video_id>/`；
- `--gpx <file>`：导入 WGS84 原始坐标 `.gpx` 轨迹（不传时会自动探测与视频同名的 `.gpx`），自动侦测并拒绝 GCJ-02 火星坐标，将脱敏后的校内米制轨迹写入 `<local-dir>/gpx_tracks/<video_id>.track.json` 并自动合入 `.draft.json`（`track_source: "gpx"`）；
- `--gpx-offset <sec>`：显式传入时**强制优先于视频 `creation_time`**，将 GPX 首点对齐到视频第几秒；
- `--ffmpeg` / `--ffprobe`：当 `ffmpeg` / `ffprobe` 不在系统 `PATH` 中时显式指定可执行文件。

### 1.5 无 GPX 两段式路网连线（语义路口打卡 → Schema v2 轨迹）

对于无 GPX 的视频，**严禁 AI 盲猜密集 `(x, y)` 坐标**，统一采用两段式流程：先由 AI 对照 640px 联系表与 v2 候选清单仅产出轻量语义路口打卡 JSON（`waypoints.json`，填写 `t_sec`、路口 `node_id` / 道路 `road_key` 或 `off_road` 参考点与语义段），再交由 `snap_route.py` 沿 OSM 真实路网确定性寻路、弯道加密（相邻点距 ≤ 30 m）与单调弧长插值时间：

```sh
python3 -I tools/fieldwork/snap_route.py \
  --inputs "<local-dir>/waypoints/vid-202612-ts-route-01.part1.json" \
           "<local-dir>/waypoints/vid-202612-ts-route-01.part2.json" \
  --out docs/progress/fieldwork/routes/vid-202612-ts-route-01.json \
  --report
```

- 支持单文件或多切片输入，自动按 `t_sec` 排序并在重叠时间窗内去重衔接；
- **严禁对连拍同秒路口打 `break_before: true`**：`snap_route.py` 会自动阻断 `dt == 0` 断轨，`validate.py` 亦以 `FALSE_EXPLICIT_BREAK` 无条件硬拦截；地图编译与渲染层仅在 `hard_break` 断轨，软警（`OVERSPEED`/`TELEPORT_JUMP`/`SPARSE_GAP`）不切断连拍轨迹。

### 2. 校验所有公开 L1 路书（含物理连续性体检）

```sh
python3 -I tools/fieldwork/validate.py --routes docs/progress/fieldwork/routes
```

常用参数说明：

- `--strict-physics`：将物理连续性异常在未核验（`unverified`）草稿阶段也升级为错误拦截（默认草稿对 `OVERSPEED`/`TELEPORT_JUMP`/`SAME_TIME_JUMP` 报 `WARNING`，`FALSE_EXPLICIT_BREAK` 始终无条件报 `ERROR`，`SPARSE_GAP` 始终报软告警，已核验 `human_verified` 路书对非 `SPARSE_GAP` 物理异常均硬拦截）；
- `--strict-warnings`：将所有警告升级为失败退出码；
- `--local-dir <dir>`：仅在本机读取 `source_map.local.json` 的粗定位起点提示，发现首点偏差 > 350 m 时给出本机核对提醒。

> 跨文件对向配对与单文件往返（`-rt-`）对称性告警已同时覆盖 `schema_version: 1`（按绑路集合）与 `schema_version: 2`（按轨迹长度、对向起终点衔接与往返闭合度）。

### 3. 构建覆盖地图、启动本机预览与网页「点图拉线纠偏」

```sh
python3 -I tools/fieldwork/build.py \
  --out .wushan-parts/fieldwork \
  --serve 4387 \
  --local-dir "<local-dir>" \
  --routes-dir docs/progress/fieldwork/routes
```

服务仅监听本机 `127.0.0.1`，在浏览器打开 `http://127.0.0.1:4387/` 即可按白天/夜景、主要道路分级（`road_tier`）与五档评级（很好/好/中/差/未拍）浏览全校 606 路实拍覆盖、372 栋建模盲区、物理异常红点与视频时间轴。

常用本机预览与编辑参数：

- `--local-dir <dir>`：在内存中开启只读白名单媒体直连（支持 HTTP 206 `Range` 拖动播放，**绝不把本地文件拷贝到 `--out` 或写入 Git**）；
- `--routes-dir <dir>`：指定本机安全保存 API（`/api/editor-config`、`/api/save-route`）允许回写的既有路书目录（默认 `docs/progress/fieldwork/routes`）；
- `--no-edit`：显式关闭本机路书编辑与保存 API，纯只读预览；
- `--baseline-dir <dir>`：挂载 3D 同机位对比包目录或其父目录（可重复传入，支持两层子目录发现，纯内存只读）。

#### 使用网页「点图拉线纠偏」（`web/editor.js`）

当视频无 GPX 或草稿存在红色物理异常点时，可直接在本地预览网页内边看视频边拉线纠偏：

1. **按当前秒选趟进入编辑**：在地图上点击目标视频或展开侧栏时间轴，拖动视频播放到待核对的秒数；存在往返多趟经过同一路段时，编辑器会**按当前视频播放秒自动锁定对应那一趟**，避免误拖错趟节点。
2. **点图加点、拖点对齐与时间锁**：在地图上直接拖动轨迹节点、点选连线插入新点或微调折线贴合真实道路。对已对齐实拍画面标志物的关键节点打开**时间锁（`locked`）**，防止后续插值或重排改动它的秒数；原地停留点可记录离开时间 `t_end_sec`，真实跳段处可切换 `break_before`。
3. **草稿保存**：点击「保存草稿」时，后端会校验同源会话令牌与乐观锁 `edit_version`，自动跑完 `validate.py` 并以 LF 行尾原子回写对应 `docs/progress/fieldwork/routes/<video_id>.json`（同时递增 `edit_version`、记为 `track_source: "human_edit"`）。草稿阶段允许保留未处理完的物理告警，方便分次校对。
4. **锁定已人工核验（二次确认）**：当该条视频所有红点均已消除、路线与视频画面全程核对一致后，点击「锁定已人工核验」并完成**二次确认**弹窗；后端会强制以 `human_verified` 级别执行 `validate.py` 物理硬门禁，全部通过才正式锁定写入，存在任何超速/跳变/断轨/越界都会拒绝锁定并高亮提示位置。

> **安全边界**：编辑保存 API 仅在 `--serve` 监听 `127.0.0.1` 且未传 `--no-edit` 时开启，只允许覆写 `--routes-dir` 内已有的合法 `video_id.json`（拦截路径穿越、软链接、超大包体与并发覆写）；纯静态公开部署不会暴露写接口。

#### 实景对比（实时 3D 校园引擎 + 本机 Cycles 按需渲染）

在 `--serve` 模式下可挂载已构建的 3D 校园引擎静态目录（默认若检测到 `engine/dist/index.html` 会自动挂载，传 `--engine-dir ""` 可关闭）及整校 `.blend` 底本，在地图顶栏「实景对比」中实现「实拍路况 vs 实时 3D / Cycles 渲染」左右分屏与卷帘/差值叠图：

```sh
python3 -I tools/fieldwork/build.py \
  --out .wushan-parts/fieldwork \
  --serve 4387 \
  --local-dir "<local-dir>" \
  --engine-dir engine/dist \
  --blend-file "<campus-blend>"
```

常用街景相关参数（均仅在 `--serve` 生效，**绝不向 `--out` 拷贝任何引擎文件或缓存图**）：

- `--engine-dir <dir>`：已构建的 3D 校园引擎静态目录，以只读方式挂载到 `/_local/engine/`，沿用 `engine/scripts/serve.mjs` 的 MIME 与预压缩 `.gz` 规则（引擎自行解压的 `.gz` 资产绝不误加 `Content-Encoding: gzip`）；
- `--blend-file <path>`：整校 `.blend` 底本路径，启用 `/_local/streetview/status`（含分段进度与预估倒计时字段）、`/warmup`、`/render`、`/stop`（主动停止后台 Blender 释放内存与显存，可再次懒启动）与 `/cache/<key>.jpg` 本机只读/缓存接口（服务退出时自动回收后台 Blender 进程）；
- `--blender <exe>`：可选，显式指定 Blender 可执行文件路径（不传则自动探测 `PATH` 与系统标准安装目录）；
- `--streetview-cache <dir>`：可选，街景 Cycles 渲染缓存目录（默认 `<local-dir>/streetview_renders`，未传 `--local-dir` 时默认构建目录同级 `streetview_renders`；传空字符串禁用）。

### 4. L2 开工按需精抽高清原画帧

```sh
python3 -I tools/fieldwork/extract_l2.py \
  --local-dir "<local-dir>" \
  --video-id vid-202612-ts-route-01 \
  --site-id TS-013 \
  --start 75 --end 100 --fps 1.0
```

默认输出到 `<local-dir>/l2_frames/<site-id>/`，可用 `--out` 覆盖输出目录，`--fps` 默认 `1.0`。

### 5. 同步本机素材库总台账与逐片侧记卡（按视频回归）

可在任意本机原片素材库目录运行 `sync_catalog.py`，结合公开 L1 路书与 `<local-dir>`（含私密原片映射 `source_map.local.json`、`manifest.local.json` 及 `l2_frames/`、`l2_dossiers/`），在素材库根目录生成 `视频索引与状态总览.md`，并在每条视频同目录生成同名 `.md` 侧记卡（展示 Schema v2 轨迹来源、物理异常红点统计、自动匹配经过道路与关联 L2 精抽记录；若同目录存在同名不同后缀视频，自动退化为 `<名>.<后缀>.md` 防覆盖）：

```sh
python3 -I tools/fieldwork/sync_catalog.py \
  --media-root "<media-root>" \
  --local-dir "<local-dir>"
```

常用可选参数：

- `--routes <dir>`：公开 L1 路书目录（默认 `docs/progress/fieldwork/routes`）；
- `--source-map <file>`：显式指定原片相对路径与 `video_id` 的映射 JSON（覆盖 `<local-dir>/source_map.local.json`，格式为 `{"schema_version": 1, "mappings": {"subdir/clip_a.mp4": "vid-202612-demo-01"}}`）；
- `--catalog-name <name>`：根目录总台账文件名（默认 `视频索引与状态总览.md`）；
- `--dry-run`：仅输出将新建/更新/无变化/白名单清理的 `.md` 文件列表与统计，不实际写盘或删除。

> **安全与隐私边界**：`sync_catalog.py` 仅写入素材库目录内的 `.md` 文本，并在非 `--dry-run` 时按白名单安全清理早期遗留且已退役的旧道路索引 `.md`（校验自动生成标记、拦截软链接与非 `.md` 文件），绝不修改、移动或重命名任何视频或照片原文件；`source_map.local.json` 与生成的总台账/侧记卡均只留存本机，**绝不提交到 Git**。

### 6. 运行单元测试与仓库共建检查

```sh
python3 -I tools/fieldwork/test_fieldwork.py -v
git diff --cached --check
python3 -I tools/ci/check_contributions.py
```

提交 PR 前请按 [CONTRIBUTING.md](../../CONTRIBUTING.md) 核对暂存区，确认未混入 `<local-dir>`、`.gpx` 或 `.wushan-parts/` 产物。

## 在浏览器安全预览本机缩略图与原视频

公开页面默认只加载脱敏后的矢量底图与 L1 路书，**不会探测任何本机绝对路径**；未提供本机素材时只展示路线与笔记，不出现报错或失效播放器。

如果你在本机保留了 `extract_l1.py` 生成的 `manifest.local.json`、`thumbs/` 和原视频（或 `--preview-video` 预览片），支持两种纯本机只读预览方式（均不上传、不拷贝入 `--out`、不进 Git）：

1. **推荐：`--serve` 配合 `--local-dir` 本机只读直连**：运行 `python3 -I tools/fieldwork/build.py --out .wushan-parts/fieldwork --serve 4387 --local-dir "<local-dir>"`。服务仅在 `127.0.0.1` 内存中提供 `/__local__/manifest.json`（剔除一切本机路径提示）与 `/__local__/media/<relpath>`（严格核对 `manifest.local.json` 已登记的 `media_relpath` / `thumb_files[].relpath` 白名单并拦截软链接与目录越界，支持 HTTP `206 Partial Content` 字节范围流式跳秒）。
2. **备选：浏览器手动授权只读目录**：仅运行 `--serve 4387`（不带 `--local-dir`）时，可点击页面顶栏「挂载本地素材」按钮，在系统文件夹弹窗选中 `<local-dir>`。所选文件仅在当前标签页内存生成临时 `Blob URL`；点击「卸载」或关闭页面即释放内存。

## 许可与第三方署名

| 内容范围 | 许可 | 说明 |
| --- | --- | --- |
| 本目录工具脚本、前端源码与测试（`tools/fieldwork/`） | [MIT](../../LICENSE-MIT) | 各源码文件首行标有 `SPDX-License-Identifier: MIT`，分发时保留版权与许可声明 |
| 地图底图几何（衍生自 [base.json](../../src/campus/terrain74/inputs/geo/base.json)） | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) | 地图数据 © [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright) |
| 补充建筑轮廓参考 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | [East Asian Buildings](https://doi.org/10.5281/zenodo.8174931)（`doi:10.5281/zenodo.8174931`） |
| 公开 L1 路书文本与采证 Skill | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.zh-hans) | 详见 [docs/progress/fieldwork/README.md](../../docs/progress/fieldwork/README.md) |

更多校园底图数据来源与署名详见 [src/campus/terrain74/CREDITS.md](../../src/campus/terrain74/CREDITS.md)。
