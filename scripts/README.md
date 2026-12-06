# scripts

脚本都能在两台机器上直接跑：**自动探测 `DSH_HOME`**（`$DSH_HOME` → `~/.dsh` → `/home/<user>/src/deepseek-harness`），不再硬编码 makai 路径。

| 脚本 | 作用 | 是否改动系统 |
|---|---|---|
| `doctor.sh` | 体检：版本、实例/端口、CodeArts 原生 UA、profile 完整性（含版本豁免逐条核对）、界面补丁在位、bili 配置、运行日志 | 只读 |
| `restart-and-verify.sh` | 脱离 Web 会话安全重启 `dsh-web.service` 并自动验收（新 PID / 三端口 / HTTP / 静态 / doctor / 新增日志） | 重启服务；写 `~/tmp/restart-verify.{log,verdict}` |
| `compat-audit.mjs` | 升级后兼容复核：四层版本一致性、`engines.dsh`/peer 声明实测、版本豁免是否仍必要、站点代码补丁链是否完整（`patches/` 文件 + `patchedDependencies` 登记 + `node_modules` 已落盘）、**`link:` 插件 manifest 是否自洽**（`dsh.client.platform=web` ⇒ 必须有 `exports["./client"]`，见 I‑36）、`dsh-claude-style` 是否仍是 `link:` 本地源码构建且产物含四处记号、MCP server 与 LSP 语言的命令是否在 PATH、bili 压缩门控是否 latch、启动有无激活失败 | 只读；退出码 0=绿 / 1=有需人工项 |
| `apply-ua-patch.mjs` | **已弃用**：只读核对 xdpool 2.6.4+ 自带 `CodeArts-Agent/1.0` UA；不再修改 `pack.js` | 只读；不再注入补丁 |
| `export-sessions.mjs` | 把 v4 会话日志导出成可读 Markdown（自动定位当前项目的会话目录） | 只写 `docs/会话记录/<project>/` |
| `tools/parse_creds.js` | 读 `.credentials.yaml`，列出各账号引用的有效期与字段存在性，不输出密钥；路径由参数/`$DSH_CREDENTIALS`/`$DSH_HOME` 推导 | 只读 |
| `adapters/*.mjs` | xdpool / CodeArts 余额与收益面板适配器，`smoke.mjs` 冒烟 | 只读；会请求上游 |
| `probes/*` | 2026‑11‑04 排障用的一次性验证脚本（签名、模型、尺寸、benefit）；需要 `CODEARTS_REF=<凭证文件里的账号引用键>` | 只读；会带凭证请求华为云 |
| `dsh-gate.mjs` ⚑work | 治理环闸门 runner：跑 `agent/gates/<name>.mjs`，按判据落 verdict JSON（`criteriaHash` 取前 16 位）；退出码即判据 | 只写 `agent/verdicts/` |
| `dsh-verify.mjs` ⚑work | 重放 verdict：核对字段/通过/criteriaHash 是否匹配 | 只读 |
| `dsh-audit.mjs` ⚑work | 提交前自查：活引用/相位/注入配额三检，`--portable` 加查内核无宿主 API；退出码即判据 | 只读 |
| `dsh-retire.mjs` ⚑work | 退役五步闸门：清点活引用 + 分流 + 墓碑模板 + 毕业判定；`--clear` 需人 `--approve` 且清理后引用归零 | 只读（`--clear` 需人审） |
| `dsh-report.mjs` ⚑work | 治理健康度仪表盘：注入字节/约束行/闸门执行率/失败归因分布，`--json` 出机器可读；恒 exit 0 | 只读 |
| `dsh-close.mjs` ⚑work | 收尾串联：依次跑 gate → audit --portable → verify，任一红即停；退出码即判据 | 只写 `agent/verdicts/` |
| `dsh-boot-timing.sh` ⚑work | 启动耗时分解（配合 supervise 日志的 `==== boot start ====` 标记） | 只读 |
| `list-resources.sh` ⚑work | 列出插件/技能/MCP 三类资源现状 | 只读 |

> ⚑work = 2026‑12‑03 从 makai 的 `work` 分支搬来的经验脚本；治理环协议见仓根 `agent/`，设计见 [DSH 治理环](../docs/解释/DSH治理环-约束编排与进化的扩展层实现-2026-12-03.md)。搬来不等于本机已启用闸门，仅作方法与可复跑物保留。

## 常用

```bash
# 体检（推荐每次重启/升级后跑）
bash scripts/doctor.sh

# 升级后兼容复核（只看不改；判据见 docs/操作指南/升级后兼容复核.md）
node scripts/compat-audit.mjs
node scripts/compat-audit.mjs --json          # 机器可读，CI/看板用
node scripts/compat-audit.mjs --profile web   # 指定 profile（默认 $DSH_PROFILE 或 web）

# 脱离 Web 会话重启并自动验收（会话内直接 systemctl restart 会杀掉自己）
bash scripts/restart-and-verify.sh --dry-run   # 先只校验前置条件
systemd-run --user --on-active=60 --collect --unit=dsh-restart-verify \
  --property=RuntimeMaxSec=300 \
  /usr/bin/bash ~/tmp/dsh-workspace/scripts/restart-and-verify.sh
# 约 1 分钟后读结论：cat ~/tmp/restart-verify.verdict

# CodeArts UA 已由 xdpool 2.6.4+ 原生处理；此脚本只读核对，不会改文件
node scripts/apply-ua-patch.mjs

# 导出会话（默认当前项目的目录）
node scripts/export-sessions.mjs
node scripts/export-sessions.mjs --root ~/.dsh/sessions/--home-mirror-tmp-- --out /tmp/sessions
node scripts/export-sessions.mjs --all        # 含寒暄 / review / 当前会话
```

## 细节

`doctor.sh`
- 端口去重后判断实例数（双栈监听不再误报两个实例）；额外看 `45917` / `45835` 的残留。
- 核对 `pack.js` 是否自带原生 `CodeArts-Agent/1.0` UA，并检测无遗留 `CodeArts-Plugin/1.0` 手工补丁。
- profile 检查是数据驱动的：依赖/bundle 数、bundle 未声明项、被 hoist 的运行时核心包、`dsh-app-boot`、`compatibility.json`。
- bili 检查会核对 `credentialRef` 是否真的存在于 `.credentials.yaml`（只做子串匹配，不打印值）。
- 日志目录自动在 `~/.dsh/logs` 与 `~/.local/state/dsh-web` 之间选。

`compat-audit.mjs`（2026-11-21 新增）
- 七个检查面（另加一个 6.5 小节）：①依赖 ↔ `dsh.profile.bundles` 对账（**「装了但不启用」是合法形态**：bundle 层不进组装、包仍在 `node_modules`，随时可 opt-in，故归 INFO「已装未启用」而不是缺项；只有「是 bundle 但没实装」或「压根不是 bundle」才报 NEEDS；`insert` 直挂的单行也算合法装配）；②`pnpm-lock.yaml` specifier 与 `package.json` 是否一致；③实装 `engines.dsh` 与 `@deepseek-ai/dsh*` peer 是否覆盖宿主版本；④`compatibility.json` 每条豁免是否还有效/还需要；⑤站点运行时代码补丁与本地构建是否在位——**唯一在役站点补丁是 `dsh-streamfold@0.7.14`**（置顶提问条横向跟内容列，见 I‑19），另有 `dsh-claude-style` 由 `link:~/src/dsh-claude-style` 本地源码构建（四个皮肤记号，见 I‑20/I‑21）；补丁文件、`patchedDependencies`、`node_modules` 落盘值、符号链接或记号任一缺失/错配就报 NEEDS，重装插件后由它提醒；⑥bili 压缩门控在最新启动日志里有没有 latch 失败；⑦启动日志有没有 `failed to import` / `did not activate`。6.5 小节专门查 MCP 与 LSP 供给链（`mcp-manager` 的 `servers.*.command`、`lsp-stdio` 的 `servers.*.command` 是否都在 `PATH` 里），因为这两条是 11‑22 新接、重装后最容易悄悄失效。
- semver 判定一律带 `includePrerelease`（宿主是 `0.2.2-rc.5` 这类预发布版）；peer 核对只比 `@deepseek-ai/dsh*`，`@deepseek-ai/cordis`（4.x）与 `schemastery`（3.x）走各自主版本，拿宿主比会全量误报。
- 宿主安装目录靠 `$DSH_INSTALL_DIR` → PATH 里 `dsh` 的 realpath → `$DSH_HOME/node_modules/@deepseek-ai/dsh` 三级回退定位，不写死 nvm 路径。
- 背景与判据见 `docs/操作指南/升级后兼容复核.md`；由此发现并修掉 `pnpm-lock.yaml` 13 处漂移，见 [故障与决策](../docs/参考/故障与决策.md) I‑13。

`apply-ua-patch.mjs`（已弃用，2026-11-14 起只读）
- xdpool 2.6.4+ 已在 `pack.js` 原生写入 `headers.set("user-agent", "CodeArts-Agent/1.0 (Windows NT 10.0; Win64; x64)");`。
- 现在只核对原生 UA 是否在位、有无遗留 `CodeArts-Plugin/1.0` 手工补丁，**绝不修改文件**；旧 `--write` 注入行为已移除。
- `--pack <path>` 可指定别的 `pack.js`。
- 历史背景见 `docs/存档/CodeArts-UA封锁-2026-11-04.md` 与 `docs/操作指南/处置记录/UA补丁退役-2026-11-14.md`。

`export-sessions.mjs`
- 默认 root：当前目录对应的 `sessions/--<slug>--`；找不到就取当前目录的**最长前缀匹配**（仓库在子目录里也能命中工作区会话），再退化为会话最多的目录。
- 默认输出：`docs/会话记录/<项目目录短名>/`。
- 内置 `TOPICS` 表只用于给导入的 makai 会话补“话题 + 结论”；其它会话用落盘标题。
- 跳过规则（`--all` 关闭）：纯寒暄、`delegated review`、当前会话（`DSH_SESSION_ID`）。

`restart-and-verify.sh`（2026-11-14 新增）
- 背景：`dsh web` 由 systemd user unit 托管，`KillMode=control-group`；在承载 Web 会话的 bash 里直接 `systemctl --user restart` 会连会话一起杀掉。
- 由 `systemd-run --user --on-active=N` 调度到独立 transient unit（app.slice 下与 `dsh-web.service` 是**兄弟** cgroup，不受其 kill 影响），脚本显式 export `XDG_RUNTIME_DIR` / `DBUS_SESSION_BUS_ADDRESS` 兜底。
- LIVE 流程：restart → 等新 MainPID + 三端口各 1 条 LISTEN（≤120s）→ HTTP 探活 3080 → 静态验收两插件 → `doctor.sh` → 按重启前 syslog 字节偏移只分析**新增**日志段。
- 产物：`~/tmp/restart-verify.log`（完整报告）与 `.verdict`（PASS / NEEDS_REVIEW / FAIL）；`--dry-run` 只校验不重启、不写 verdict。

## 依赖

- Node.js 24（`zlib.zstdDecompressSync`）。
- Python 3（仅 `probes/*.py`）。
- 凭证：`$DSH_HOME/.credentials.yaml` 与 `$DSH_HOME/.xdpool/`；脚本不会打印凭证内容。

## 注意

- `probes/` 会真实调用华为云接口，可能消耗额度；只在排障时用。
- `adapters/` 依赖 `dsh-xdpool` 的内部导出形状，xdpool 升级后可能失效，先跑 `smoke.mjs`。
- `adapters/` 里仍留有 makai 时期的绝对路径，作为历史证据保留；`probes/` 已改为 `$DSH_HOME`/`CODEARTS_REF` 驱动。