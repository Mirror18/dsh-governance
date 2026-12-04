---
name: dsh-plugin-dev
description: 本开发者在 DSH 里写插件的流程规范。当要新建一个 DSH 插件（host 插件、客户端面板、agent 工具、bundle）或对已有插件做功能/安全改动时，先加载本规范；它规定从「值不值得写」到「发布回收」的五个闸门、每次改动的验收清单，以及本机专属约束（link: 安装、延时重启、node:sqlite、安全评审）。
---

# DSH 插件开发规范

这份规范只管**本机自己写的插件**（`~/src/*` 下的 `link:` 包）。上游 npm 插件照它的 README 用，不走这套闸门。

## 0. 先判「值不值得写」

判据是机器上的**现象**，不是想法：

- 同一个命令组合在 `~/.bash_history` 里出现 ≥5 次；或
- 一个手工步骤每周至少做一次；或
- 已发生过的数据/安全问题（明文散落、配置漂移、重复劳动）。

三条都落不到就去改现有插件，别开新坑。**先能画出数据流，再动手**——画不出说明需求还没清楚到能写（反例：dshcfg 功能都写了但没人接着用）。

## 1. 五个闸门（按这个顺序，不许跳）

| # | 闸门 | 什么时候 | 谁做 | 过不了怎么办 |
|---|---|---|---|---|
| 1 | **需求** | 动手前 | 自己 | 画不出数据流 → 停在想法 |
| 2 | **安全评审** | 写完 agent 工具 / 面板路由后、提交前 | 另一个 subagent（无上下文） | 有绕过路径 → 先补测试再改代码 |
| 3 | **回归** | 每次提交 | `npm test` + CI | 红 → 不提交，不重启 |
| 4 | **本地跑通** | 每次改代码 | `dsh-dev` 一条命令 | 测试不过 / manifest 预检不过 → 不重装、不重启 |
| 5 | **回收** | 每 2–4 周 | 自己 + subagent | 无人用、问题已消失 → 归档 |

**闸门 2 是唯一能挡住 0.4.1 级漏洞的动作。** dsh-bws 在 0.4.0→0.4.2 三次提交里都在修同一类东西（授权绕过、空身份降级、自我提权），靠的是事后挖坑挖三轮——换成事前挡一次。

## 2. 每次改动的验收清单

提交前逐条勾，勾不了就不提交：

- [ ] `npm test` 全绿（新功能带新用例；修 bug 先写一个能复现的失败用例）
- [ ] CI 全绿（`.github/workflows/test.yml` 在跑）
- [ ] CHANGELOG 写清「破坏性变更 / 行为变更 / 修复 / 测试数」
- [ ] 有权限的代码路径只有**一处判断**（如 bws 的 `agentGate()` + `canAccess()`），没有第二条分支
- [ ] 解析不出身份的输入**默认拒绝**，不是默认放行
- [ ] 明文/密钥不返回给模型、不写日志、不进会话记录
- [ ] 危险操作（删除/推送/重启）失败时**不回滚**，让人看见错误
- [ ] 版本号升了（语义化：破坏性 → minor 或 major，看是否已开源）

## 3. 安全评审怎么跑（闸门 2）

```
subagent({
  description: "安全评审 lib/tools.js",
  prompt: "读 ~/src/<pkg>/lib/*.js（只读），专门找：1) 哪条路径能让调用方绕过 <权限函数>；
           2) 解析不到身份时会退化成什么；3) 有没有一处判断与另一处判断不一致。
           只报能复现的洞，每条给最小触发步骤，不要给风格建议。"
})
```

- **必须另起一个模型**（`subagent`，不带 fork 上下文），否则它会继承你的假设。
- 只给它代码，不给你的设计意图：让它从代码反推契约。
- 报出来的洞，**先用一个失败测试钉住，再改代码**。

## 4. 本地跑通用 dsh-dev（闸门 4）

```bash
bash ~/.dsh/skills/dsh-plugin-dev/bin/dsh-dev ~/src/<pkg>                    # 测试 → 重装 link → 15s 后重启
bash ~/.dsh/skills/dsh-plugin-dev/bin/dsh-dev ~/src/<pkg> --now              # 终端里用，立即重启
bash ~/.dsh/skills/dsh-plugin-dev/bin/dsh-dev ~/src/<pkg> --no-restart       # 只测+重装，不重启
bash ~/.dsh/skills/dsh-plugin-dev/bin/dsh-dev ~/src/<pkg> --verify '<判据>'  # 重启后自动跑版本专属验收，verdict 落 ~/tmp
bash ~/.dsh/skills/dsh-plugin-dev/bin/dsh-dev ~/src/<pkg> --no-restart --verify '<判据>'  # 不重启，验当前运行态
```

它的价值不在省事，在于**把顺序写死**：测试不过就绝不重装、绝不重启。重启默认走 `systemd-run` 延时 15 秒——会话（agent bash）里直接 `systemctl restart` 会杀掉正在跑的回合。

**dsh-dev 还前置一道 manifest 预检**（2026-12-04 加，mirror I‑36）：凡声明了 `dsh.client.platform="web"` 的包，必须在 `package.json` 里有 `exports["./client"]`（string 或 `{default: string}`），且目标文件存在；`dsh.bundle.patch` 指向的文件也要在。宿主 `@deepseek-ai/dsh-client-modules` 的 `resolveMeta()` 解析不到就 `throw`，而它是 required 插件——于是 `startup failed`、dsh-web 每 5 秒重启一次。这道预检在**重装之前**跑，不过就 `exit 1`，profile 一个字节不动。仓库侧同一判据还有独立闸门 `node agent/gates/plugin-manifest.mjs`（提交前自查用，`--profile <dir>` 可指定）。

| 只写 host 侧 | 只写面板（`dsh.client`） |
|---|---|
| 不用 exports；`main` 指 index.js 即可 | **必须** `exports["./client"]` 指向 client.js，否则装了起不来 |

**`--verify` 是收尾的一半**（makai 分支 I-23 教训：盘上已新 ≠ 进程已新）：判据必须**版本专属**——只有新代码才有的字段/行为（例：dsh-bws 0.4.2 → `/bws/status` 必须出现 `agentAllowed`），判据命令自己带认证（token/cookie）。重启+判据脱离式排程，本回合安全；结果看 `cat ~/tmp/dsh-dev-verify-<pkg>.verdict`（PASS/FAIL + 输出尾 30 行）。

## 5. 本机专属约束

| 约束 | 内容 |
|---|---|
| 安装方式 | `dsh plugin --profile web add "link:$HOME/src/<pkg>"`；host 侧代码**必须重启**才生效，client 侧刷新页面即生效 |
| 能用什么 | 宿主 Node 24.9+，**直接用 `node:sqlite`**，不要引入 `better-sqlite3` |
| 必须声明 | `engines.dsh` 写你验证过的区间（参考 `>=0.2.2-rc.3`）；`peerDependencies` 只在真依赖宿主内部包时才写 |
| 面板 | `dsh.client` + `dsh.bundle.patch` + 一条 `cordis.patch.yml` 的 `insert` 行；client 侧以字符串注入 `__ModuleLoader__` |
| 存储 | 数据落 `$DSH_HOME/<pkg>/`，权限 0600；密文与可提交的索引分开放（bws 的做法） |
| 别重复实现 | 插件健康隔离用 `dsh-plugin-guard`；凭证用 `dsh-bws`；profile 配置备份用 `dsh-config-sync`。先查这三个的边界再写新代码 |
| 补丁位 | 修上游插件/宿主行为用 `pnpm patch` 三件套（patches/ + pnpm-workspace.yaml + compat-audit 登记），升级即失配，见 dsh-private 仓库 AGENTS.md「站点补丁」 |

## 6. 别做

- 别为「想写插件」找需求。先有现象。
- 别在没跑测试的情况下重启 dsh-web。
- 别用「就这一个洞，先上线再补」。0.4.0 的洞就是那么来的。
- 别把同一判断写两遍（`store.isLocked()` 和 `agentGate()` 分叉是 bws 注释里明确写下的教训）。
- 别跳过 CHANGELOG。它是三个月后你自己唯一的线索。

## 7. 与 bws / dshcfg 的分工

- `dsh-bws`：管**值**（密钥、口令、连接串）
- `dsh-config-sync`（dshcfg）：管**声明**（profile 配置备份/还原/verify）
- 本规范：管**动作**（怎么写、怎么验、怎么发）

三者不重叠。
