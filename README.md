# dsh-governance

治理环（governance loop）的一体化仓库：**插件**（DSH 结构强制层）+ **内核**（host-agnostic 治理协议与五命令）+ **知识库**（`docs/`）。

> 知识库与协议内核自 [Mirror18/dsh-private](https://github.com/Mirror18/dsh-private) 迁入（`local` 分支 `db7d7d5`、`work` 分支 `3ee5f00`，2026-12-04 快照），逐篇来源映射与改写说明见 [docs/README.md](docs/README.md)。

## 仓库结构

```
dsh-governance/
├── index.js                  # 插件入口（0.3.3，ask 钩子 + 延迟挂载路由）
├── client.js                 # 面板 client
├── lib/                      # config / parse / policy / route
├── locale/                   # i18n
├── test/                     # node:test，75 项
├── cordis.patch.yml          # 插件 profile patch（默认关闭）
├── package.json              # npm files 白名单；exports["./client"]
├── agent/                    # 内核：host-agnostic 治理协议
│   ├── CONSTITUTION.md       # 宪法：约束层主表（C-n）+ 相位 + 当前事项
│   ├── STATE.md              # 状态锚点：当前相位 / 门 / 事项
│   ├── LEDGER.md             # 记忆配额账本：D-1 ～ D-13 持久决策
│   ├── gates/                # 判据脚本（docs-index-sync / plugin-manifest）
│   ├── verdicts/             # 验收 verdict（JSON，互斥收尾闸门证据）
│   └── eval/FAILURE-TAXONOMY.md   # 失败归因表：I-n 主键判据
├── scripts/                  # 内核：五命令（dsh-gate / dsh-verify / dsh-audit / dsh-retire / dsh-report + dsh-close 串联）
├── dsh-governance-draft/     # skill 源稿（SKILL.md / bin×7 / wiring / 规范.md）
├── dsh-skill-draft/          # 插件开发 skill 源稿（dsh-plugin-dev）
├── docs/                     # 知识库（解释 / 操作指南 / 参考）
└── CHANGELOG.md              # 插件版本史
```

## 一、插件：结构强制层

治理环的**结构强制层**：把「高危操作该让人先看一眼」这件事做成 DeepSeek Harness 插件的一部分。

### 它做什么

在 `tools/pre-execute` 钩子上，对命中高危模式的工具调用返回 `{ kind: 'ask' }`，把决定权交回给你（宿主 approval 层会弹确认）。可在 **设置 → 内置插件 → 治理环** 面板里实时开关。

### 它**不**做什么（重要）

- **不做自动拒绝**（不注册 `ctx.tools.guard()`）：插件拿不到宿主真实 argv（`exec` 只有 `{name, arguments}`），文本匹配必可被 `sudo` / `bash -c` / 编码绕过。自动拒绝会给出「已拦截」的错觉。
- **不做 verdict 放行**：verdict 文件无签名，能写文件就能伪造。
- 只做「提醒层」：漏匹配 = 不多问（等价没装插件）；人批准即解决路径，语义诚实。

### 提醒哪些操作

- 改全局配置（`cordis.patch.yml`，含 shell 重定向/`sed -i`/`cp`/`mv`/`rm`/`ln`/`install` 等）
- 重启/停止 systemd 服务
- 全局安装/卸载 npm 包（`-g` / `--global`）
- 收尾提交时缺项（仅当 `closingState` 配置了收尾三件状态）

### 开关与状态

- 默认关闭。开关持久化在 `$DSH_HOME/dsh-governance/state.json`（0600），**优先级高于** `cordis.patch.yml` 的 `askEnabled` 默认值；面板点开关即时生效，不用重启。
- 路由用 `ctx.inject(['webServer'], cb)` **延迟挂载**：插件 `apply` 早于宿主 `provide('webServer')`，一次性探测必然为空（0.3.3 修的 I‑37）。
- 面板接口：`GET /dsh-governance` 读状态；`POST` `{action:'set', askEnabled:<boolean>}` 改开关。
  **路由刻意不挂在 `/api` 下**：宿主对 `/api` 有 prefix 鉴权（`dsh-client-connection` 的 `admit`），
  而 exact 路由优先于该层，挂进去等于绕过它。自防三道门：peer 回环 socket、Host 头回环
  （防 DNS rebinding）、POST 必须明确同源 Origin + `application/json`。

### 已知局限

文本层固有边界：未定义变量当动词、多轮嵌套变量、子 shell 里 `cd` 后改相对路径、自定义脚本体内的行为——这些情况可能漏问（不多问）。这不是安全边界，正常审批流程仍然有效。

（0.3.1 已补：命令替换 `$(...)`/反引号/进程替换/`find -exec`/`xargs` 内层命令、`sudo git` 等包装形式。）

## 二、内核：host-agnostic 治理协议

`agent/` 协议与 `scripts/` 五命令不依赖任何宿主，换机器/换宿主时原样搬迁（换宿主只改 `dsh-governance-draft/wiring/`）。日常用法（在仓根执行）：

```bash
node scripts/dsh-gate.mjs docs-index-sync   # 单闸门：0 过 / 1 硬失败 / 2 需人
node scripts/dsh-verify.mjs                 # 收尾闸门（verdict 互斥）
node scripts/dsh-audit.mjs                  # 审计：活引用 / 相位越界 / 记忆配额
node scripts/dsh-retire.mjs                 # 退役五步闸门（方向退役）
node scripts/dsh-report.mjs                 # 状态报告
node scripts/dsh-close.mjs                  # 串联：audit → gate → verify → report
```

- 仓根定位：`dsh-governance-draft/bin/_repo.sh` 先找 `DSH_GOV_REPO`，再凭 `agent/CONSTITUTION.md` + `scripts/dsh-gate.mjs` 特征向上探测。
- 纪律详见 skill：`dsh-governance-draft/`（源稿，与 live `~/.dsh/skills/dsh-governance/` 逐字同步；换机安装：把 `SKILL.md`、`bin/`、`wiring/` 复制为 `~/.dsh/skills/dsh-governance/`，`规范.md` 留作设计稿）。
- 协议装件清单与维护规程：[docs/操作指南/治理环-实施与开发记录-2026-12-03.md](docs/操作指南/治理环-实施与开发记录-2026-12-03.md)。
- 插件的开发决策史：[agent/LEDGER.md](agent/LEDGER.md) D-8 ～ D-13（0.2.0 仅 ask → 0.3.3 延迟注入），版本沿革见 [CHANGELOG.md](CHANGELOG.md)。

## 三、知识库（docs/）

按 Diátaxis 分三层，入口与阅读路径见 [docs/README.md](docs/README.md)：

- [docs/解释/](docs/解释/README.md) — 为什么这么设计：[DSH治理环-约束编排与进化的扩展层实现-2026-12-03.md](docs/解释/DSH治理环-约束编排与进化的扩展层实现-2026-12-03.md)、[记忆生命周期与方向退役-2026-12-03.md](docs/解释/记忆生命周期与方向退役-2026-12-03.md)
- [docs/操作指南/](docs/操作指南/README.md) — 可照做的 SOP：[治理环工作流.md](docs/操作指南/治理环工作流.md)、[自写插件开发工作流.md](docs/操作指南/自写插件开发工作流.md)、[治理环-实施与开发记录-2026-12-03.md](docs/操作指南/治理环-实施与开发记录-2026-12-03.md)、[升级后兼容复核.md](docs/操作指南/升级后兼容复核.md)
- [docs/参考/](docs/参考/README.md) — 事实账本：[故障与决策.md](docs/参考/故障与决策.md)、[记忆实现对比-2026-12-03.md](docs/参考/记忆实现对比-2026-12-03.md)、[事件簿.md](docs/参考/事件簿.md)

新文档必须同时登记进本层 README 与根 README，由 `agent/gates/docs-index-sync.mjs` 强制。

## 测试与闸门

```bash
npm test                                  # node:test，75 项
node scripts/dsh-gate.mjs docs-index-sync # 知识库索引同步闸门
```
