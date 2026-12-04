# 失败归因分类法（agent/eval/FAILURE-TAXONOMY.md）

> 阶段 3 落地件。每条失败记录一行，**主键用 I‑n 锚点**（不是日期）：编号是 [故障与决策](../../docs/参考/故障与决策.md) 里稳定、可 grep 的锚点，日期在不同机器/时间线会变，用编号才可重放。
> 行格式：`编号 | 现象 | 归因类 | 修复 | 闸门化？`。
> 记录规则：失败发生后当场记行；「闸门化？」列填已上线闸门名 / `提案：<名>` / `否（一次件）`；
> 同一归因类累计 **≥3 次**必须提出闸门化提案（提案 → 人批 → `agent/gates/` 上线）——`dsh-report` 会自动把达线的类标成提案候选。

## 归因类（五类，按治理环五概念）

| 类 | 定义 | 硬化方向 |
|---|---|---|
| 导向失效 | 规则在注入层但模型/人没跟，或经验没固化成规则 | 硬化成闸门，或标 `[lore]` 承认是经验 |
| 判据缺失 | 没有可执行检查拦住，靠肉眼/口头发现 | 新闸门提案（可重放判据） |
| 记忆失效 | 过期 / 缺位 / 污染的知识、配置、凭证 | 五态迁移 + audit |
| 编排越界 | 相位 / 权限 / 实例 / 槽位边界被破坏 | taskboard / gate 收紧 |
| 外部事实错误 | 上游 / 文档 / 环境变了，本机没跟上 | 更新 + 兼容审计 |

## 事故归因表（I‑1 ～ I‑37，取自 [故障与决策](../../docs/参考/故障与决策.md) 索引，逐条映射）

| 编号 | 现象 | 归因类 | 修复 | 闸门化？ |
|---|---|---|---|---|
| I‑1 | 多开 `dsh web`，模型列表 `Failed to fetch` | 编排越界 | 重启前杀干净；systemd 与手工不并存 | 否（一次件，靠重启纪律） |
| I‑2 | 启动 3–5 分钟 / `Cannot find package cordis` | 导向失效 | 不在 profile `pnpm add` 核心包；overrides 兜底 | compat-audit（hoist 检查） |
| I‑3 | 聚合包装卸不动，一升级全组绑死 | 编排越界 | 拆成单功能包，删聚合包 | 否（已拆，结构性解决） |
| I‑4 | 计费面板数据不全 | 判据缺失 | 换 `@wingsky-1` 聚合方案 | 否（一次件） |
| I‑5 | CodeArts 401/403，`4004 benefit not found` | 外部事实错误 | UA 改 `CodeArts-Agent/1.0`；排障序 UA→ref→benefit | doctor.sh（原生 UA 核对） |
| I‑6 | 上游已修 UA，本机还留旧补丁 | 记忆失效 | 删旧补丁，检查脚本改核对原生 UA | doctor.sh（已改），过时检查退役 |
| I‑7 | 思考框自动上滑，不能回看 | 外部事实错误 | 关 `streamfold` 对应开关 / 跟上游 | 否（上游 UI 行为） |
| I‑8 | 提问卡只占 576px，右侧留白 | 外部事实错误 | 上游修 `dsh-claude-question-width` | 否（原生已含） |
| I‑9 | diff 表格消失，`tool.call.toolview` 槽冲突 | 编排越界 | 卸载 `dsh-diff-viewer`，槽位归核心 | 否（已卸载） |
| I‑10 | 升核心时两插件被兼容闸门挡并回滚 | 编排越界 | 精确 `allow-version`；脱离会话延时重启 | compat-audit（豁免复核） |
| I‑11 | 核心与插件重叠，记忆体无唯一入口 | 编排越界 | 卸载第三方，归核心单一入口 | 否（已归一） |
| I‑12 | 同一页两套 Team 面板 | 编排越界 | 卸 `dsh-agent-teams`，解冻核心 Team | 否（已归一） |
| I‑13 | `pnpm-lock.yaml` 落后 `package.json` 13 版本 | 判据缺失 | 逐条修 specifier 漂移 | compat-audit（第②层） |
| I‑14 | 官方能力“没有”，其实是默认关闭 | 记忆失效 | 查 profile 开关，别急着装插件 | 否（知识层，已入能力全景） |
| I‑15 | 多出没记载的包，日志 `MODULE_NOT_FOUND` | 判据缺失 | 查来源、补记载或卸载 | compat-audit（bundle 对账） |
| I‑16 | 双 Team + `node_modules` 手工补丁 | 编排越界 | 回归核心清补丁 | 否（已清） |
| I‑17 | MCP 没 server、LSP 工具不可用 | 判据缺失 | 接 `mcp-manager` / LSP 三包，补检查 | compat-audit（6.5 供给链） |
| I‑18 | 同一槽位两个 diff 插件，补丁链越滚越长 | 编排越界 | 卸一个，补丁退役 | 否（已退役） |
| I‑19 | 置顶提问条贴左缘，与消息列错位 | 外部事实错误 | `dsh-streamfold` 站点补丁（横向跟列） | 站点补丁（补丁链核对） |
| I‑20 | 顶部两行少 134px，输入区跳 217px | 外部事实错误 | 源码版四处改动 → 换回 npm 原生 | 否（原生已含/UI 现值） |
| I‑21 | 标签条挤右侧，工具簇开屏乱跳 | 外部事实错误 | 同上，跟原生版 | 否（原生/UI 现值） |
| I‑22 | 空白会话两枚分支胶囊；平台默认关 | 外部事实错误 | profile patch 收紧平台开关 | 否（开关层，已入能力全景） |
| I‑23 | chezmoi 到底能恢复多少配置 | 记忆失效 | 明确恢复边界，关键项另备份 | 否（知识层） |
| I‑24 | 凭证散落明文，想要本机离线金库 | 记忆失效 | 装 `dsh-bws`，密文 + 可提交索引 | compat-audit（`link:` 检查） |
| I‑25 | 换机配 dsh，profile 该带哪些文件 | 记忆失效 | `dshcfg` 三类分层，SOP 固化 | 否（SOP 已写） |
| I‑26 | 插件普遍落后 npm 最新，升级会不会炸 | 外部事实错误 | 批量升级 + 逐条兼容复核 | compat-audit（升级后复核） |
| I‑27 | 换回原生 claude-style 后“样式很乱” | 导向失效 | 按 UI 现值调，别按旧清单改 | 否（经验 `[lore]`：以 UI 为准） |
| I‑28 | 盘上改 bundles 行为不变；`dump-config` 报错 | 判据缺失 | 加配置漂移审计，patch 登记对齐 | compat-audit（补丁三件套） |
| I‑29 | 第二轮批量升级 + 本机实测 | 外部事实错误 | 升 8 包 + 模型连通性核对 | compat-audit |
| I‑30 | WSL mirrored 下局域网访问超时 | 外部事实错误 | 改用 `127.0.0.1` / 关闭 mirrored | 否（环境事实） |
| I‑31 | WSL 扫码登录报“没找到 Chrome/Edge” | 外部事实错误 | `dsh-xdpool` 站点补丁（Chromium + DISPLAY） | 站点补丁（补丁链核对） |
| I‑32 | 长会话卡死、CPU 飙升 | 外部事实错误 | patch 层禁用 translator/cot-translation/delete-message | 否（能力取舍 + 重启验证） |
| I‑33 | 看板执行记录只剩裸「turn error」 | 判据缺失 | `dsh-taskboard@0.10.1` 站点补丁（对象错误取 `.message`） | 站点补丁（补丁链核对） |
| I‑34 | 插件开发规范定稿上墙 | 导向失效 | 六条硬规则 + `dsh-plugin-dev` skill + `dsh-dev` | skill/AGENTS 注入层（本治理环同类） |
| I‑35 | 勾了 WorkBuddy 模型，选择器不出现 | 外部事实错误 | 按 xdpool 新版本口径改配置 | 否（上游版本行为） |
| I‑36 | 装 `dsh-governance` 0.3.1 后 dsh-web 每 5 秒重启（`startup failed`） | 判据缺失 | 补 `exports["./client"]`；**同一判据做两处前置**：`dsh-dev` manifest 预检 + 闸门 `plugin-manifest` | **plugin-manifest 闸门 + dsh-dev 预检（已上线，2026‑12‑04）** |
| I‑37 | 治理环设置面板点开 404，`reflect.get('webServer')` 永远拿不到服务 | 判据缺失 | 服务晚到时用 `ctx.inject(['webServer'], cb)` 延迟注入，探测不到不等于不存在 | 否（面板属 UI，靠浏览器实测兜底；`routeMounted` 字段进 `/dsh-governance` 响应可 curl 查） |

## 聚合视图

`node scripts/dsh-report.mjs`（加 `--json` 出机器可读）从本表自动算出各类计数与提案候选，无需手改数字。
本表基线分布（37 条）：导向失效 3 / 判据缺失 8 / 记忆失效 5 / 编排越界 8 / 外部事实错误 13。

- **提案候选的判定**：只看「闸门化？」列以 `否` 开头的**未硬化**条目，同类累计 ≥3 才报候选；已上闸门/站点补丁的不再计入，避免每类因历史存量都被误报。
- 当前未硬化达线：记忆失效(3)、编排越界(7)、外部事实错误(8)。其中外部事实错误多属环境/上游，靠 `compat-audit` 与站点补丁链兜底、不靠注入层记忆——候选只是**提示人工判断**，不是自动升级；判据缺失与编排越界合计 15 条才是优先补「可重放判据」闸门的方向。

### I‑36 的归因说明（为什么记成「判据缺失」而不是「外部事实错误」）

失败链条是：`dsh-governance` 声明 `dsh.client.platform="web"` 但 `package.json` 没有 `exports["./client"]` → 宿主 `@deepseek-ai/dsh-client-modules` 的 `resolveMeta()` 调 `clientExportOf()` 抛错 → `client-modules` 是 required 插件 → `startup failed` → systemd 每 5 秒拉起一次。

- **不是**外部事实错误：宿主行为没变，声明规则在 `dsh-plugin-dev` skill 里本来就写着（「面板 = `dsh.client` + `dsh.bundle.patch` + …」），是**我没有一条可执行检查去核它**。
- **是**判据缺失：整个流程里「测试绿 → 重装 link → 重启」三步都过了，缺的是第四步之前的一次静态核对。人眼审了 API、审了安全，就是没让机器核 manifest。
- **固化方式**（两条，都不依赖记忆）：`dsh-dev` 在**重装之前**跑 manifest 预检（不过就 exit 1，profile 一字节不动）；仓库侧 `node agent/gates/plugin-manifest.mjs` 用与宿主 `clientExportOf()` 同口径的逻辑扫 profile 里所有 `link:` 插件。判据是抄宿主源码的，不是抄文档的——文档过期时它仍然对。

## 相关

- [治理环工作流](../../docs/操作指南/治理环工作流.md)：`dsh-report` 的决策树位置与收尾三件
- `agent/CONSTITUTION.md` / `LEDGER.md` / `STATE.md`：约束与记账层
