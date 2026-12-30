# 五山校园实拍路书（L1 脱敏索引）

本目录用于存放华农五山校区实拍视频的**脱敏 L1 路书**。每份路书用轻量 JSON 记录一条视频的完整连续轨迹、沿途经过哪些建筑与片区、以及画面是白天清晰还是夜景待补拍——既能点亮全校 606 路与 372 栋建筑的实拍覆盖地图，也能在建模开工前帮大家快速定位参考秒数。

- **按视频分片**：`routes/` 目录下**一条视频对应一个独立 JSON 文件**，多人同时提 PR 补充路线不会互相冲突。
- **格式与工具**：现行路书统一采用 **Schema v2**（顶层连续 `track` + 语义大段 `segments`，向下兼容 [route.v1.schema.json](schema/route.v1.schema.json)），校验规则以 `tools/fieldwork/validate.py` 为准；抽帧、GPX 脱敏导入、校验与本机网页拉线纠偏命令见 [实拍路书工具说明](../../../tools/fieldwork/README.md)，AI 辅助采证流程见 [wushan-fieldwork Skill](../../../.agents/skills/wushan-fieldwork/SKILL.md)。

## 提交新路书的 5 条脱敏与诚实红线

对照 [贡献指南](../../../CONTRIBUTING.md) 的隐私与诚实要求，所有提交到 `routes/` 的路书必须遵守以下 5 条红线（`validate.py` 会自动拦截违规项）：

1. **零原片、零 `.gpx`、零本机路径**：原视频、照片、原始 `.gpx` 轨迹文件、九宫格、缩略图和本机盘符/用户名路径一律留在自己电脑的未入库目录（如 `<local-dir>`），公开 JSON 中只使用匿名 `video_id`，严禁出现绝对路径、原始视频文件名或 `.gpx` 文件名。
2. **零原始 GPS、零设备指纹**：不写手机原始经纬度，也不写手机型号、相机序列号等设备元数据。轨迹坐标 `track[].xy` 只填写校内平面米制坐标，且严禁拿漂移的单点 GPS 直接连线。
3. **零个人隐私**：只记录校园道路与建筑构造，不出现路人人脸特写描述、车牌号、学号、手机号或宿舍具体房号私人物品。
4. **三态事实、夜景降级不脑补**：每条观察事实必须显式标明 `certainty` 三态——`observed`（实拍确认，必填秒数 `t_sec`）、`estimated`（地图依据或视觉估算）、`unreadable`（看不清/遮挡/过暗留待核实）。观察类别支持路面、楼体、出入口、高差、照明及 `greenery`（行道树与绿化带泛称，夜景也可记录乔木轮廓而不猜具体树种）、`roadside_facility`（围墙、护栏、花池、岗亭、候车亭等路侧设施）。凡是夜景（`night`）或逆光晃动（`backlight_shaky`）片段，必须设 `night_degraded: true`，对招牌文字（`signage`）、材质细部（`material`）、栏杆根数（`railing_count`）、树种（`tree_species`）四类细部严禁猜写，只能标 `unreadable`。
5. **初标必写 `unverified`，严禁脑补跳接**：AI 辅助生成或首次编录的路书与每个片段，必须先写 `review_status: "unverified"`；遇瞬移、超速等异常必须停下重查，绝不编造“视频剪辑跳接”圆场。待你在本机覆盖地图网页上结合视频拖点核对无误后，再锁定为 `"human_verified"`。

## Schema v2 结构说明（视频主线）

Schema v2 将「几何轨迹」与「语义分段」解耦：**不再强制按 60 m 碎 OSM 路切段，也无需手填 `road.segment_key`**；道路覆盖、顺逆方向与趟次由 `build.py` 在编译期按紧阈值（横向 ≤ 4 m、航向角 ≤ 30°、双路歧义差 ≥ 1.5 m）自动几何匹配算出。

- **顶层元数据**：
  - `schema_version`：固定写 `2`（校验器同时兼容历史 `1`）；
  - `track_source`：轨迹来源，取 `"gpx"`（本机 WGS84 `.gpx` 脱敏导入，自动合入草稿）、`"road_snapped"`（无 GPX 两段式：AI 语义路口打卡经 `snap_route.py` 沿 OSM 路网自动连线与弧长插值生成）、`"ai_draft"`（AI 初标草稿）、`"human_edit"`（网页拖点人工纠偏）或 `"migrated_v1"`（由旧版 v1 锚点无损迁移）；
  - `edit_version`：正整数乐观锁版本号，每次在网页保存时自动递增防覆盖；
  - `time_of_day`（可选）：路线级光照时段 `"day"` / `"night"` / `"mixed"`，须与各语义段实际时段集合一致。
- **无 GPX 视频两段式采集规范**：AI 看高清联系表（骑行 2 秒/帧、步行 4 秒/帧，640px）时，**严禁盲猜密集 `(x, y)` 坐标**，只需产出轻量「语义路口打卡 JSON（`waypoints.json`）」，交由 `python3 -I tools/fieldwork/snap_route.py` 沿 OSM 真实路网自动寻路连线、弯道加密（相邻点距 ≤ 30 m）与单调时间插值。
- **顶层连续轨迹 `track[]`**（必填非空点列，按时间单调不减）：
  - `t_sec`（必填）：到达该点的视频秒数；
  - `xy`（必填）：校内平面米制坐标 `[x, y]`（允许主底图包围盒外扩 800 m 以覆盖校外接驳段，自动拦截广州经纬度）；
  - `rating`（可选）：该点五档画质评级（`"excellent"` 很好 / `"good"` 好 / `"fair"` 中 / `"poor"` 差；未拍路段在覆盖索引中记为第五档 `"uncovered"`）；
  - `scenery_note`（可选，≤ 120 字）：该位置处的路面、行道树绿化、围墙护栏或视野遮挡简记，接受全量隐私正则扫描；
  - `label` / `certainty`（可选）：地标说明与三态确信度；
  - `locked`（可选布尔值）：时间锁，设为 `true` 时网页拉线纠偏会锁定该点时间，不被插值改写；
  - `t_end_sec`（可选数字）：原地停留时的离开秒数（须 ≥ `t_sec` 且不超视频总时长），停留时长不计入移动速度计算；
  - `break_before`（可选布尔值）：显式断轨标记，仅用于真实跳剪且 `dt > 0` 处；设为 `true` 时禁止与前一点之间插值与道路投影。**严禁对首点或连拍同秒（`dt == 0`）路口打 `break_before: true`**。
- **语义大段 `segments[]`**（必填非空数组）：
  - 按真实路口、片区大段或画质变化划分，无需再填 `road` 或 `anchors`；
  - 可选 `label` 标注语义段名，保留 `seg_idx`、`t_start`、`t_end`、`time_of_day`、`quality`、`rating`、`night_degraded`、`visible_buildings`、`permanent_summary`、`observations` 与 `review_status`。
- **主要道路分级（`road_tier`）**：底图编译时结合道路等级、正式路名与路宽（`width_m`）自动划分为 `"primary"`（主干及正式命名车行校道或路宽 ≥ 6 m）、`"secondary"`（次要生活街与内部服务支路）和 `"foot"`（步道、小径、台阶与骑行道），方便优先排查主干道白天与夜景盲区。

## 物理连续性门禁分级规则

`validate.py` 对每条路书的连续 `track` 执行物理连续性体检，自动识别 7 类异常并区分 `hard_break`（硬断轨）与 `soft_warn`（软警不切轨）：

| 异常类型 | 分级 | 触发条件 | 说明 |
| --- | --- | --- | --- |
| `OUT_OF_BOUNDS` | `hard_break` | 点位超出底图主包围盒外扩 800 m | 防止错位坐标跨校拉直线，编译器切分趟次 |
| `EXPLICIT_BREAK` | `hard_break` | 非首点、`dt > 0` 且设 `break_before: true` | 真实跳剪显式断轨，禁止插值与投影并切分趟次 |
| `FALSE_EXPLICIT_BREAK` | 无条件 `ERROR` | 首点或 `dt <= 0`（连拍同秒路口）设 `break_before: true` | 假断轨滥用，草稿态也直接硬拦截 |
| `SAME_TIME_JUMP` | `soft_warn` | `dt == 0` 且位移 > `3.0 m` | 同秒异位瞬移，地图标红但不切轨 |
| `TELEPORT_JUMP` | `soft_warn` | `dt > 0`、位移 > `45.0 m` 且速度超跳变阈（步行 `8.0 m/s`，其余 `18.0 m/s`） | 大跨度瞬移，地图标红但不切轨 |
| `OVERSPEED` | `soft_warn` | `dt > 0`、位移 > `15.0 m` 且速度超拍摄模式上限（步行 `4.5 m/s`、骑行/混合 `15.0 m/s`、定点环拍 `6.0 m/s`） | 超速漂移或时间轴错位，地图标红但不切轨 |
| `SPARSE_GAP` | `soft_warn` | 非 `fixed_pan` 下点距 > `80.0 m` 或（`dt > 30.0 s` 且位移 > `10.0 m`） | 点位过稀易切弯漏匹配，仅软告警不切轨 |

门禁分流与地图渲染规则：

- **假断轨硬拦截**：`FALSE_EXPLICIT_BREAK` 无论草稿还是核验态一律报 **`ERROR`**；
- **软警不乱切线**：`build.py` 切分趟次与地图前端绘线时，仅在 `hard_break` 处断开，所有 `soft_warn` 均保留连续轨迹（同趟同路 ≤ 18 m 路口过渡缝隙自动缝合），避免把连拍视频误切成碎段；
- **草稿态 vs 核验态**：草稿态（`unverified`）对除 `FALSE_EXPLICIT_BREAK` 外的异常报 **`WARNING`** 并在地图标红（加 `--strict-physics` 可提前硬拦截）；核验态（`human_verified`）下除 `SPARSE_GAP` 外一律升级为 **`ERROR`**，且 v1/v2 往返路线均接受对向衔接与闭合度对称性检查。

## 存量 15 条视频现状

当前 `routes/` 内共登记 **15 条**实拍视频，已**全部无损迁移至 Schema v2**（完整保留原有锚点画质 `rating` 与周边实景笔记 `scenery_note`）：

- **启林南 3 条**已完成人工核对与路线纠偏；
- **其余未核验视频**中的历史断跳点与超速点已由物理门禁自动标红，待拍摄者在本地覆盖地图网页中边看视频边拖点核验，全部消除红点后再锁定 `human_verified`。

## 命名与编号约定

- **文件名与 `video_id`**：统一使用 `vid-YYYYMM-<片区简称>-<路线简称>-NN.json`（仅允许小写字母、数字和短横线，匹配 `^vid-[0-9]{6}-[a-z0-9-]{2,40}$`），例如 `vid-202612-ts-eastfield-01.json`。
- **十区代号**：沿用 [十区地图](../districts/README.md) 的标准英文代号：`center`、`south`、`history`、`huashan`、`songshan`、`taishan`、`qilin_north`、`yanshan`、`qilin_south`、`chashan`。
- **建筑与道路参考**：建筑 `building_id` 查 [exteriors.csv](../districts/exteriors.csv)（如 `TS-015`），底图暂缺轮廓的未定位楼栋同样可以填进 `visible_buildings`；道路名称与位置参考 [roads.csv](../districts/roads.csv)，v2 路书无需手填 `road.segment_key`。

## 提交前自检

在仓库根目录运行以下命令，确认路书校验通过且暂存区干净：

```sh
python3 -I tools/fieldwork/validate.py --routes docs/progress/fieldwork/routes
python3 -I tools/fieldwork/test_fieldwork.py -v
git diff --cached --check
python3 -I tools/ci/check_contributions.py
```

如需在浏览器检查轨迹并做点图拉线纠偏，可运行 `python3 -I tools/fieldwork/build.py --out .wushan-parts/fieldwork --serve 4387 --local-dir "<local-dir>"` 打开本地覆盖地图核对。

## 许可与署名

- 本目录公开路书 JSON 与说明文档采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.zh-hans)（`CC-BY-4.0`）许可。
- 路书引用的校园道路与建筑轮廓源自仓库底本：地图数据 © [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)（[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)）；补充轮廓参考 [East Asian Buildings](https://doi.org/10.5281/zenodo.8174931)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)，`doi:10.5281/zenodo.8174931`）。详见 [地形数据来源](../../../src/campus/terrain74/CREDITS.md)。
