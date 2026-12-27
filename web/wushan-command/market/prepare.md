# 原生应用市场的本机基线

使用 [scau-wushan PR #54](https://github.com/KevinYoung-Kw/scau-wushan/pull/54) 的固定提交 `2b91ba37b8a051cda75eb290ba2ada72be59c7c0`。本机上游目录的 HEAD 是 `4f1dcb6`，这里用 Git 对象读取 PR 自己的文件树，不切换分支，不改工作区。保留原来的漫游、手机、背包、存档、市场、摘要校验和许可文本。基线不含任何选装玩法。

## 本机重建

`prepare.py` 需要 Python 3.10+、Git、Node.js 24、本机已有 PR 提交及目录树的 `I:\projects\scau-four-seasons-upstream` 和 `D:\Codex-TestOutputs\wushan-rts\scene-03\engine` 的依赖。脚本核对依赖锁，只复制普通目录的 node_modules。缺失的非音频 Git 对象按摘要从公开仓库定向补齐到 D 盘。不会调用远端仓库脚本、访问账号或推送。项目原始素材及贡献包保留在测试工作区内，分发须另核对 `engine/LICENSING.md`、各美术许可及构建产出的 `NOTICE.txt`。

首次准备的宿主在 `D:\Codex-TestOutputs\wushan-rts\scene-04\marketBase\engine`。重复核查时在独立的 PowerShell 子进程运行以下命令，每次使用新的 `rebuild-名称`。脚本拒绝覆盖已有宿主，实际构建前应确认 D 盘能在本批产物之外预留 30 GiB。

```powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$project = 'I:\projects\wushan-rts-3d-r5'
$label = 'rebuild-01'
$base = Join-Path 'D:\Codex-TestOutputs\wushan-rts\scene-04\marketBase' $label
python -I -B "$project\market\prepare.py" $label
if ($LASTEXITCODE -ne 0) { throw '未创建新的宿主' }
Set-Location -LiteralPath "$base\engine"
$env:TEMP = $env:TMP = $base
$env:npm_config_cache = "$base\cache"
$env:NODE_COMPILE_CACHE = "$base\cache\node"
$env:TSX_DISABLE_CACHE = '1'
$engine = 'D:\Codex-TestOutputs\wushan-rts\scene-04\engine'
node "$project\market\align.cjs" $engine
node node_modules/typescript/bin/tsc --noEmit
node --import tsx --test tests/market.test.ts
node "$project\bakePhysics.cjs" "$base\campus-all.bin" "$base\engine\node_modules\esbuild" --campus
Get-FileHash "$base\campus-all.bin"
node scripts/market.mjs --empty
node scripts/build.mjs --map=campus --community --contact-wire
```

`--empty` 只能在首次构建空市场时运行，它会重写认可表。装入本地已审阅玩法时，改用 `scripts/market.mjs` 的 `publishLocalCatalog` 生成完整目录与认可表，再执行 `node scripts/build.mjs --map=campus --community --contact-wire`。同版地图的完整版本号取构建目录 `dist/worlds/campus/maps/campus.*.json` 的 `version`。请勿用文件名里的短摘要代替。

在新的宿主目录中执行 `node scripts/serve.mjs --market` 可预览原版空市场。默认监听 `http://127.0.0.1:4187/`，端口可用 `PORT` 调整。按 P 进入手机的应用市场，也可打开 `/#market`。本机站点读取 `dist/worlds/campus` 和 `local/market/v1`，不需要修改首页。主页资源清单不应包含市场包。若做浏览器后台自动化，首次导航前按项目 AGENTS.md 的要求禁用真实指针锁定。

## 全校版

align.cjs 将宿主的地图、道路、物理读取器和相关静态资源对齐到 4f1dcb6，保留 PR 的市场审批与原生安装过程。旧宿主不识别的三项停放车辆舱门动画字段仅在构建副本中去除。单独校验原始 campus-all.bin 一致后，在该市场 engine 下执行 node "$project\market\build.mjs" "$standaloneEngine" 生成同批目录和选装文件，再运行 TypeScript 检查、市场测试和地图构建。用 node "$project\market\kit.cjs" "$standaloneEngine" release-market-唯一名称 输出增量宿主。standaloneEngine 的上级应包含 site/campus-all.bin、site/campus.dat、site/foot-campus.bin、site/path.bin、site/radar.webp 和 campus.idx.gz。运行时市场使用压缩后的资源，原始 campus-all.bin 仅用于构建前一致性校验。

## 宿主交接

`engine/docs/app-market.md`、`src/app/extraApi.ts`、`src/app/extraInstall.ts` 与 `src/app/backpack.ts` 是接口与生命周期依据。`activate(host)` 同步返回会话。此时宿主尚未保存校园，等收到 `handle('open')` 再调用 `resetForActivity()`、进入场景并返回 true。`view.onCampusFrame` 由背包持有，自动调用会话的 `draw(dt)`，不应覆盖。`modal(true)` 会暂停普通世界并允许复用静止帧。依赖持续刷新的界面可使用 `host.overlay`，自行处理输入并在 `dispose()` 中解除监听、回收自己创建的对象、恢复改过的视图参数。退出请求使用 `host.exit()`。
