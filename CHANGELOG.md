## 缝合蓝图补 capabilityKey，激活多主人判据（方案二收尾，2026-12-15，版本仍是 0.13.0）

数据补齐（用户 m00611「继续进行下一步」，承接上轮安全评审的附带观察）：方案二的 `analyzeCapabilityGap` 多主人判据支持 `capabilityKey` 归一，但真实 blueprint 的 10 条 `capability` 都是各不相同的自然句、无 key，结构上永远 0 conflict（静默放行）。本轮补齐声明源。
- `lib/services/stitch-blueprint.js`：10 项 WORKFLOW_STITCH_BLUEPRINT 各补唯一稳定 `capabilityKey`（memory/taskboard/verification/layout/credentials/summarization/context-compaction/usage-display/planning/web-search）；`auditStitchStatus()` 结果透传该字段。
- `lib/services/stitch-sync.js`：`diagnosePluginAlignment()` 的 diagnoses 项透传 `capabilityKey`，与 audit 同源。
- 端到端实测：10/10 diagnoses 带 key、真实数据 0 conflict（无误报）、注入第二同 key owner → 1 conflict（管道打通）。
- 测试：先写 3 条失败测试（唯一 key / 两层透传 / 端到端管道）转绿；`test/stitch-ecosystem.test.js` +2、`test/capability-map.test.js` +1。`npm test` **499/499/0**。
- 安全评审适用性：本轮仅补声明数据 + 字段透传，无新判断/授权/路由分支；判据本体上一轮已做无上下文安全评审，不重复送审。plan 闸 + 三闸 + verify 全 PASS。

## 能力地图 gap 实时判定（方案二 / 宪法 §2，2026-12-15，版本仍是 0.13.0）

行为变更（用户 m00316「执行方案二」）：`needed.gap` 从 2026-12-12 硬编码 `0` 快照改为从可观测事实实时派生，能力地图第三问从「盘点快照」升级为「实时缺口」。判定层仍纯只读（不写盘、不 spawn、不读凭证）。
- 新增 `analyzeCapabilityGap({diagnoses, plugins})` 纯函数：三判据——多主人（同能力 ≥2 个 installed 且 sole 的 owner → conflict，declared）、能力缺位（handoff.plugin 目标不在位 → missing，declared）、孤儿插件（在位 workflowPlugin 无 capability 声明且非 handoff 目标 → unmodeled，inferred，按 role 回退）。在位全集含 `others`（dsh-squeeze/dsh-claude-style 等交接目标只数 workflowPlugins 会误报缺位）；无数据时 `dataAvailable=false`，不冒充 0 缺口。
- `buildCapabilityMap` 接受 `diagnoses` 注入：有则 `gap/gapBasis/gaps/conclusion` 实时派生；无则如实标「未探测（回退快照口径）」。扁平整项 `needed.gaps[]` 供面板逐项渲染。`index.js:capabilityInfo()` 注入 `diagnosePluginAlignment().diagnoses`，与「插件配合」卡同源，避免判断分叉。
- 面板能力地图卡新增「能力缺口 · N 处」段：逐项显示 kind 徽标 + 详情，可点「定位到配合行」用 `getElementById('govx-coop-'+targetId)` + `scrollIntoView` 滚到配合卡对应行（**纯 DOM，不写入、不发 action、不 eval**）；配合行加 `id` 锚点。
- 测试：新增 `test/capability-map.test.js` 12 条（9 条判据/接线 + 3 条安全评审回归）；`test/panel-contract.test.js` 新增 1 条缺口 UI 契约（定位纯 DOM、配合行锚点）。`npm test` **496/496/0**。实测本机 diagnoses 产出 3 处 unmodeled（两个 subagent + dsh-plugin-guard，均未声明 capability）、0 conflict/0 missing，无误报。
- 安全评审：无上下文只读 subagent 报 2 洞 + 1 判据失效，先写 3 条失败测试（S1/S2/S3）钉住再修：①诊断源失败（diagnoses=[]）时不再把所有在位插件误报「未建模」——孤儿循环加 `diagnoses.length>0` 前提、`dataAvailable` 改以声明集为准；②抽单一口径 `hasLive` 统一 gaps/gap/gapBasis/conclusion，未探测时不再冒出「无需新装」肯定判断；③多主人判据支持显式 `capabilityKey` 归一（真实 blueprint 补 key 属声明源改进，另案）。targetId 注入/绕过/自签查为无洞。回流见 `agent/记忆回流.md` cap-gap-secreview 锚点。最终 `npm test` **496/496/0**。

## 面板按插件主线重排（2026-12-15，版本仍是 0.13.0）

行为变更（用户 m00034「按照这个插件的主线方向再进行优化」；m00085 选「主线重排，低风险」）：插件主线定位是元层整合器（盘能力 → 定工作流 → 配插件 → 看落点），但此前主线第一问「三问盘点」被折叠在溯源匣 `<details>` 里、四区平铺无收敛路径。本轮只做展示层重排，判定/后端/gap 口径零改动。
- **能力地图三问提为全局视图第一张一级卡**（加 accent 强调、「主线第 ① 步」kicker），仍严格只读（卡内无 `action:` / `workspaceId` / `disabled:`，三问文案与只读契约不变）；从溯源匣移出，溯源匣保留其余低权重诊断（识别规则/注入/缓存/共享/插件清单），数据不删。
- **globalView 顺序**：三问（盘能力/定工作流）→ 插件配合（配插件）→ 定盘星 → 人与关口 → 全景护栏（看落点）→ 全局说明 → 溯源匣。
- **顶部三段导览**改为「主线 ① 盘能力·定工作流 / ② 配插件·管配合 / ③ 看落点·基线对齐」，govx-sub 同步主线说明。
- 测试：更新 `test/panel-contract.test.js` 的顺序/文案契约（4 处失败转绿），新增「能力地图为主线首卡且仍只读」断言；`npm test` **484/484/0**。
- 自验：`dsh-gate plan` PASS；docs-index-sync/plugin-manifest/verdict-reflow 三闸 PASS + verify 判据未变；`node --check client.js` OK；profile `link:` symlink 指向本源码、client 侧刷新即生效（无需重启）。`dsh-gate audit` 报 1 项疑似欠账（`t-mxndpovi`，他人 in_review 任务、近似匹配，非本轮引入），如实上报不自行判过。

## 面板信息架构重排 + 数据驱动基线对齐（2026-12-15，版本仍是 0.13.0）

行为变更（用户 m01454/m01497/m01502「治理环的 UI 优化，不是打地鼠，整个 UI 展示逻辑都要改变」）：
- **四区导览**（全局视图）：定盘星（定位 + 基线对齐 + 新环境入口）· 人与关口（审批姿态）· 各安其位（插件配合 + 冲突检测）· 全景护栏图（每区一行矩阵）。低权重诊断收进「溯源匣」`<details>`，数据不删。
- **新增 `lib/baseline.js`**：`buildBaselineReport({workspaces, diagnoses})` 纯函数，把「声明基线 vs 实况」比对成 `drift[]`（kind：setup/method/gate/verdict/owner）。判据全部来自注入的文件事实，不硬编码插件名；每条 drift 带 `fix.action`（白名单：arch-apply/arch-dispatch/gate-approve/gate/stitch-diagnose）与锚点。**对齐按钮只定位到对应工作区或刷新配合，不代批、不代跑**（人审 approve 仍由人点）。
- `index.js`：`archInfo` 新增 `alignment`（= buildBaselineReport）与 `approval`（只读 `configuredPolicy` + `POSTURE_INFO` + 宪法路径）。`stitchDiagnose` 与 `alignment` 同源（同一次 diagnosePluginAlignment），避免两处调用得出不同结论。
- `lib/posture.js`：新增 `POSTURE_INFO` 只读常量（三 posture 的 label/behavior/rule），与判定同源，避免 UI 解释分叉。
- 测试：新增 `test/baseline.test.js`（10 条：空事实、setup/method/gate/verdict/owner 各 kind、字段齐全、fix 白名单、id 去重、summary 一致、纯函数不改入参）；`test/posture.test.js` 加 2 条 `POSTURE_INFO`；`test/panel-contract.test.js` 更新为四区契约（含溯源匣与「能力地图/缓存不占主视图」）。`npm test` 483/483/0。
- 安全评审：无上下文只读 subagent 查五类（授权绕过/身份降级/判断分叉/XSS/TDZ），结论「无」。

## 治理环：上下文缓存命中的只读体检（2026-12-14，版本仍是 0.13.0）

行为变更（用户 m02234「把本会话最近命中率做成只读条目」）：此前命中率塌陷只能翻 `bili.log` 才发现（见 `docs/解释/上下文缓存命中率诊断-2026-12-14.md`），面板上没有事实入口。
- 新增 `lib/cache-health.js`：`summarizeCacheUsage(text, {sample})` 纯函数 + `readCacheHealth({logPath, tailBytes, sample})` 有界读。只读 bili 日志**尾部** 256 KiB（追加写，尾部才是现状），lstat 必须普通文件、拒符号链接与目录；解析 `[acp-usage] input= cached= (cache hit N%)`，取最后 40 条算平均/最差命中。
- 塌陷签名：`cached` 众数占比 ≥60% 且 `input` 跨度 ≥2 倍 → `collapsed`，等级置 `broken`；仅凭平均命中不够（重启冷启动也会压低均值）。
- `lib/injections.js` 的 `injectionBoard()` 返回值加 `cache` 字段；面板新增只读卡「上下文缓存命中」，显示等级（命中良好/偏低/塌陷）、样本数、平均与最差百分比、`collapsed` 时的成因提示。**只给百分比与等级，不报 Token 数、额度、账单**。
- 测试：新建 `test/cache-health.test.js`（8 条：健康序列、塌陷签名、跨度不足不误判、只取尾部、空文本、尾读、符号链接、目录冒充日志）；`test/panel-contract.test.js` 加 1 条 UI 契约（含「不得出现 Token/账单字段」断言）。`npm test` 453/453/0。
- **冷启动口径**：进程刚起时缓存未建立，命中接近 0（实测出现 4%）。这类样本单列为 `coldStarts`，均值/最差只在热样本上算，面板显示「样本 N 次（含 M 次冷启动，已剔除）」——否则健康会话会被自己的冷启动误报成偏低。
- 实测：本机 bili 日志最近 40 次请求含 1 次冷启动，剔除后平均命中 99%、最差 81%、`cachedPinned=false`、grade=healthy。`npm test` 454/454/0。

## 注入重复审计的锚点误报修正 + 删 work-flow 里与全局重复的跨项目段（2026-12-14，版本仍是 0.13.0）

修复（用户 m01259 选「① 删重复的跨项目段」，执行中发现上一轮审计本身在误报）：
- **误报根因**：`TOPIC_ANCHORS` 原为「任一片段命中（OR）」，`执行层`、`交付前`、`重装`、`工作区隔离` 这类单词在其他领域也常见。实测 `docs-zmt/AGENTS.md` 讲的是内容仓库自己的「知识层 / 执行层 / 协议层 / 记忆层」四层与「交付前自问」，却被判成「三层分工」「交付动作验证」重复——照此建议用户删文件会删掉别人项目里完全不相干、且很关键的协议条款。审计工具错判比没有审计更危险。
- `lib/injections.js`：锚点结构 `any` 改为 `groups`，语义为「**组内 AND、组间 OR**」。三层分工必须出现 `三层分工` 或「`判定层` 与 `触发层` 同现」；交付验证必须出现 `交付动作`/`交付前验证`/`合格 verdict`/`git commit`/`in_review`，裸 `交付前` 不再命中。
- `test/injection-audit.test.js` 新增 3 条回归用例（先写成失败）：内容仓库四层文本 + 「交付前自问」必须 `no`；只有 `判定层` 不算三层分工；`判定层 + 触发层` 同现才算。
- 修正后本机实测：重复主题由「全局 ↔ work-flow ↔ docs-zmt」收敛为「全局 ↔ work-flow」5 条，`docs-zmt` 完全退出重复源（它本来就不该在里面）。
- `/home/mirror/work-flow/AGENTS.md` 按导流原则重写：删掉与 `~/.dsh/AGENTS.md` 重复的三层分工表、交付动作定义、`dsh-dev`/`systemctl` 重启纪律细节（改为一句指向全局记忆），保留项目特有事实（插件定位、代码导航、判定不在宿主跑、路径白名单、面板边界、成本只标等级、安全评审、版本纪律、本区自验命令），并补一条容易踩的目录事实：宿主实际加载 `~/src/dsh-governance`，`/home/mirror/work-flow` 是滞后的 dsh-private 检出。5736 → 3901 字节（约 -0.6K token）。
- 如实记一处未收敛：重写后面板仍报「全局 ↔ work-flow」5 条重复。原因是关键词级判定分不清「复述」与「指引」——work-flow 只在开头那句点名了这些主题（说明它们由全局文件统一定义）以及 §4 写了本项目自己的闸门命令。要压到 0 条只能靠删掉这些指引性文字，那是拿可读性换绿灯，故不做；面板同时给出源与体量，由人判断。
- 按全局纪律「记忆按工作区隔离：不跨区写文件」，`docs-zmt` 一字未动（评审确认那里不存在重复，无需改）。

## 审批同意后自动补跑一次闸：修「点同意也照样循环弹 init/gate」（2026-12-13，版本仍是 0.13.0）

行为变更（用户 m00001「依旧会提醒 dsh-gate init 并且同意后，依旧没得执行，因为下次 git 操作的时候依旧会出现」；m00366 选定方向 B）：修一个**死循环**而不是换文案。根因在宿主 `@deepseek-ai/dsh-tools/lib/pipeline.js`：`serviceAsk` 把审批结果 `allowed-once` 一对一映射成 `{ kind: 'allow' }`，只放行**那一次**工具调用；插件 ask 里让人跑的 `dsh-gate init` / `dsh-gate gate` 宿主一个字都不会执行。于是没有新 verdict，`lib/verdicts.js` 的 6 小时窗口一过，下次 `git commit` 又弹同一句 ask——「同意」被误当成「已经跑过闸」。
- 新模块 `lib/approve-auto-gate.mjs`（纯逻辑 + 注入依赖，可测）：`createPendingAsks`（callId + agent 身份双绑定的短命关联表，TTL 5 分钟 / 上限 64 / 取走即删 / 撞键不覆盖）、`planAutoGate`（零闸门或无 VERIFY.md → `null`，不假装跑过；有闸门 → VERIFY.md 声明顺序第一条，窗口过期时才 `--force`）、`extractVerdictPath`、`autoGateOnApprove`。判定仍全部委托 CLI（插件只 spawn，不实现闸门）。
- `index.js` 新增第 2 个钩子 `approval/request`（`prepend: true` 挂最外层，才能看到宿主**真实**裁决）：先 `await next()`，仅在 `outcome === 'allowed-once'` 且命中本插件自己那次 ask 时，**在后台**补跑 `dsh-gate`；闸门绿灯后再用相对路径重放 `dsh-gate verify`。裁决立即原样返回，跑闸结果绝不改变 outcome——红灯/超时/spawn 失败一律只记日志。
- 六条硬边界（各有测试）：①只在 `allowed-once` 跑，`rejected/cancelled/unavailable` 一律不跑；②只跑本插件自己发起的 ask（`callId` + 发起审批的 agent 对象**双重**绑定），别人的审批、别的会话撞同一个 `callId` 都不碰；③只在会话**自己的**目录跑，`workdir` / `git -C` 换过根一律跳过；④6 小时内已有合格 verdict 就不重跑；⑤没有 VERIFY.md 时绝不自动 `init`；⑥异常不冒泡、不把「同意」变成「拒绝」。
- 安全评审（无上下文 subagent 只读审读审批路径）修掉四个**本改动引入**的问题：
  - **H1 任意目录执行闸门脚本**：`allowed-once` 只授权那一次工具调用，但原实现会按判定根（可被模型用 `workdir` / `git -C` 换到任意目录）执行该目录 VERIFY.md 声明的 Node 脚本，且先于被批准的动作。改为只在会话自己的活投影根（`workingDirectory.get(session)` → `header.cwd`）执行，换根即跳过并记日志；审批文案也不再暗示跨目录授权。
  - **M1 跨会话借用/覆盖**：`callId` 由模型/提供商给（缺省 `call-<index>` 可预测），而根级未打 scope tag 的监听会收到所有会话的审批。关联表改为 `callId + agent` 身份双绑定：撞键拒绝覆盖，身份不符不取走。
  - **M2 审批被挂住**：原实现 `await` 闸门（最长 2×120s），期间 `approval/decided` 不落账，宿主取消信号还会与它竞速把 `allowed-once` 变成 `cancelled`。改为后台补跑、裁决立即返回。
  - **M3 `--force` 无脑绕过当日去重**：自动路径不再无条件 `--force`；6 小时内已有合格 verdict 直接跳过，只在窗口确已过期时才 `--force`（否则 CLI 当日去重会让补跑永远无效）。
  - **M4 自动 init 在任意目录写骨架**：删除自动 `init` 分支，没有 VERIFY.md 时只记日志交回人决定。
- **披露一个既有缺陷（本轮未修，评审 H2）**：`agent/gate-approvals.json` 与 verdict 都在工作区内，agent 自己写一份即可让 `evaluateVerify` 的 6 小时窗口静音。修它需把审批记录移出工作区并加签名，属跨模块设计变更，另行处理。本轮改动没有加重它。
- 配置回退：`autoVerifyOnApprove: false`（cordis.patch 插件 config）即完全不挂审批钩子；`autoVerifyTimeoutMs` 可调后台超时（默认 120s，与 CLI 侧闸门上限对齐）。
- 测试：新建 `test/approve-auto-gate.test.js`（34 条：纯函数、TTL/cap、身份绑定、全部 reason 分支、与 `apply()` 接线含 prepend/dispose/关闭回退/next 抛错/不阻塞/换根不执行）；`test/apply.test.js`、`test/apply-route.test.js` 的严格 mock 改为分开记 `approval/request`。`npm test` **441 pass / 0 fail**（基线 394）。
- 已知边界（如实记录，不假装治好）：本区完全没有 VERIFY.md 时不再自动 `init`，ask 会继续出现——这是正确行为（本区确实没声明「什么算通过」）；要根治得人工跑 `dsh-gate init` 并在本区 VERIFY.md 里写闸门。

## 注入去重与成本体检：治理环两张卡增只读审查（2026-12-13，版本仍是 0.13.0）

行为变更（用户 m00001「每次开会话…上下文注入…是否有重复注入…成本是否合适」）：用户拍板改 src 提权重装重启 + 增强现有两张卡（不新建视图），沿用「只标等级、不报 Token 数/额度/账单」口径。
- `lib/injections.js` 新增纯函数 `auditRepeated(sources)`（导出）与内部 `boundedText`：只读、有界（每源 8KB）、零写盘，用固定主题锚点（三层分工 / 交付验证 / 测试闸门 / 重启纪律 / 记忆隔离）检测「同主题落在≥2个每会话注入源」，诚实三态 verdict（已抓到重复=yes；无重复但证据不全=possible；全可读且干净=no），注入体量按合计字节分 light/medium/heavy 三档。`injectionBoard()` 返回值加 `audit`；skills 只取 frontmatter 不参与重复判定以避免误报。仍不参与 evaluateAsk / verdict / gate。
- `client.js` 注入卡加「重复注入审查」子段（verdict 徽标 + 重复主题列表 + 注入体量等级）；成本卡「哪里在省成本」段加「注入体量 / 重复主题」只读条目。
- 判断分叉修复（live 取证发现，非设计预期）：`injections` action 原先调无参 `injectionBoard()`，只读全局 AGENTS.md；而面板两处（globalArch / archInfo）传了 `listWorkspaceRecords()`。同一进程两个入口给出相反结论——action 侧 `verdict=no / light / readBytes 7038`，面板侧 `verdict=yes / heavy / readBytes 65832`。收敛为唯一入口 `injectionSnapshot()`，三处调用同源；`panel-contract.test.js` 加断言锁死「不得出现无参 injectionBoard()、只允许构造一次、三处调用同源」。
- 安全评审（无上下文 subagent 只读审读路径）结论：路径可控/遍历、回传文件原文、回流判定授权三项 CLEAN；另修掉两个诚实性缺陷：
  - **同名工作区读错文件**（评审 finding，可复现）：原按 `title` 反查台账取原始路径，title 重名时永远命中第一条——第一个区的 AGENTS.md 被读两次、第二个根本没读，重复结论是假的。改为直接遍历台账记录取 `raw.path`（与 `readWorkspaceAgents` 共用 `MAX_WORKSPACES` 上界），不再二次 `find`。
  - **截断当干净**：每源只读前 8KB，锚点落在 8KB 之后时原实现报确定 `no`（「没读到」冒充「没有」）。`boundedText` 改返回 `{text, truncated}`，`auditRepeated` 新增 `partial` 计数：有截断源且未抓到重复 → `possible`，面板写明「有 N 个源只读到开头」。
- 测试：新建 `test/injection-audit.test.js`（10 条：三态 / yes 优先 / 分档 / 截断 / 同名工作区各读各的文件 / 8KB 后锚点；后两条用临时 `DSH_HOME` 隔离真实文件，不碰本机 `~/.dsh`）；`test/panel-contract.test.js` 增 UI 与同源契约断言。`npm test` **432 pass / 0 fail**。
- 本机实测（两入口一致）：全局 AGENTS.md + 4 个工作区 AGENTS.md 在 5 类主题上重复，verdict=yes，体量 heavy，readBytes 65832，partial 5（有 5 个源超过 8KB 只读到开头，已按 possible 口径标注）。结论直给用户的问题——**确有重复注入，且体量已到偏重档**。

## 治理「可能叠上」：读真实证据收敛为确定三态（2026-12-13，版本仍是 0.13.0）

补记（用户 m02210「dsh-context 的 System Prompt 前后缀 可能叠上」）：最后一条 `dsh-context-prefix` 也由 `possible` 转 `no`。取证链——Settings 对插件 config 的编辑由 config-editor 写回 profile 的 `cordis.patch.yml`（非内存值），而该文件可读且没有 `dsh-context`/`context` 的 `systemPromptPrefix`/`systemPromptSuffix` 键；`dsh --profile web --dump-config` 的 dsh-context 块只有 id/name 无 config 覆盖；运行服务无 `--patch` 覆盖层。故生效值是 schema 默认空串，dsh-context 注入空内容，确定未叠上。这推翻了此前无上下文安全评审 finding #3「值可能只在内存、落盘看不到」的假设（finding #3 对当时证据成立，但持久化路径查实后不再适用）。`contextOverlapFromAffixes` 增加 readable 三态：源不可读→possible、可读无前后缀键→no、读到非空正文→yes。`readContextAffixes` 返回 `readable`。至此 6 条全部确定：6 no / 0 possible。`npm test` 394/394/0；判据改为 6 no / 0 possible 并对旧进程先验证 FAIL，dsh-dev 重装 + 延时重启后 verdict PASS @22:20:40，live 实测 6 no / 0 possible。

行为变更（用户 m01379「将可能叠上给转换为确定的结果」）：原先三条 `possible` 是面板没去读证据，不是真在叠。改为真读来源、读到判 yes/no、读不到才保留 possible（诚实三态，不编造结论）。
- `outside-recs.js` 新增 `readHotMemory(options)`：只读 `~/.mnemon/runtime/{MEMORY.md,USER.md}`（`MNEMON_HOME` 可覆盖、`options.hotMemory` 可注入），拒符号链接、限 512 KiB；文件不存在=空文本（确定 no），在但读不到=unreadable（保留 possible）。新增 `hotMemoryHas(text,kind)` 用结构标记判断计划全文 / 原文摘录是否被并行灌进热记忆。
- `dsh-context-prefix` 经无上下文安全评审（finding #3）纠正：前后缀正文可由 dsh-context 设置页的内存值提供，落盘配置看不到，「这里没读到」不等于「没有叠」。保持 `possible` 并写明内存值不可核实，不冒充绿色「未叠上」。`contextOverlapFromAffixes` 维持原诚实口径。
- `stitch-sync.js` 的 `assessCostOverlap` 加第 4 参 `options` 并接入热记忆；`plan-and-memory` / `squeeze-memory` 不再硬编码 `possible`；`diagnosePluginAlignment` 透传 `options`；`stitch-install.js` 默认读真实文件。
- 测试 `npm test` 395 pass / 0 fail；注入用例覆盖三条的 yes/no/possible 三态；口径文本仍不写 Token 数/数字。live `diagnosePluginAlignment()` 由 3 no/3 possible 收敛到 4 no/2 possible（`plan-and-memory`、`squeeze-memory` 读热记忆转 no；`billion-context-stack`、`modsearch-quota` 前一轮已转 no；`dsh-context-prefix` 因内存值不可核实保留 possible）。

## 面板：「刷新配合」可见反馈 + 人读文本样式（2026-12-13，版本仍是 0.13.0）

行为变更（用户 m00948「刷新配合没有用处……文本显示和编辑，都是适合人来做的样式」）：全审计确认 15 个 action 后端全有实现、onClick 全有 handler，无死按钮；问题是刷新后数字不变时用户看不到变化。
- `client.js`：`refreshCoop` 成功记 `coopRefreshedAt`，按钮旁渲染「刚刚读取 HH:MM:SS」；`.govx-textarea` 由 11px 等宽代码字体改为 `font:inherit`/13px/1.6 人读样式，新增 `.govx-textarea-code` 只给「高级：自由 JSON」域保留等宽。`test/panel-contract.test.js` 加 2 条契约断言。纯前端展示与交互反馈，不碰后端判定 / action / 权限。

## 修复成本叠注入的两处「只读一层配置源」误报（2026-12-13，版本仍是 0.13.0）

行为变更：`assessCostOverlap`（`lib/services/stitch-sync.js`）原只扫 profile 的 `cordis.patch.yml`，而 `compaction-basic.config.auto=false` 与 `@liustack/modsearch` 的 `web.config.fetchProvider=http` 实际写在插件 bundle 层（`node_modules/*/dsh.bundle.patch.yml` / `cordis.patch.yml`）且嵌在 `config:` 下，于是两项从本应「未叠上」被误降级成「可能叠上」——与上一轮 synergy-detector「读错源/键名过期」同类。
- 新增 `loadBundleConfigs`（`lib/services/outside-recs.js`）：按包 `package.json` 的 `dsh.bundle.patch` 声明定位 patch，只读、拒绝对路径与 `..` 上跳、限 512 KiB、拒符号链接。
- `readAcross` 跨 profile + bundle 两层依次查找，`readPathNested` 兼容顶层与 `config.` 嵌套；`diagnosePluginAlignment` 与安装预览 `overlapFor` 均接入 bundle 配置。
- 回归测试 `test/stitch-ecosystem.test.js` 一条（先失败后修）：嵌套 `config.auto` / `config.fetchProvider` 必须读到并判 `no`。
- `npm test` 391 pass / 0 fail。live `diagnosePluginAlignment()` 由 1 no/5 possible 变为 3 no/3 possible（billion-context-stack、modsearch-quota 转 no）。

## 治理环生命周期派生状态机 S0–S3（2026-12-13，版本仍是 0.13.0）

行为变更（2026-12-13 用户拍板 m00545「派生 / 按推荐来 / 全做」）：
- **单一真源**：新增 `lib/lifecycle.js`（`deriveLifecycle` + `STAGE_S0..S3`），从可观测事实（会话数 / 骨架 / 闸门声明数 / 近期合格 verdict）现算 stage 与 locked，不存盘。`lib/architecture.js` 与 `lib/services/architecture.js` 两处 `architectureState` 委派为单一真源；locked 派生与改造前等价，reason 文案保留。stage 仅面板展示，无鉴权消费者，锁定决策仍读 locked。
- **S1 空骨架分流**：`lib/verdicts.js` 的 `evaluateVerify` 加零闸门分支——有 VERIFY.md 但零真实闸门时发「补闸门声明」ask，取代无法满足的「去跑闸」ask。分支排在近期 verdict 检查之前、返回 ask 而非免问，严格更严。
- **VERIFY.md init 模板瘦身**：`lib/gate.mjs` 与 `src/dsh-gate/lib-gate.mjs` 删除「记忆载体 / 明确不做什么」两段散文，改为一句指向 AGENTS.md 单一真源；闸门声明段保留。
- **修复**：`src/dsh-gate/bin/dsh-gate.mjs` USAGE 重复打印两遍的 approve 用法行去重（文件内与 --help 输出均只出现一次）。

测试 `npm test` 388 pass / 0 fail（baseline 352/0；新增 lifecycle 8 例 + verdicts S1 1 例 + CLI 模板断言 + scheme-wiring fixture 修正）。无上下文安全评审结论 CLEAN（无授权绕过 / 身份降级 / 判断分叉）。plan、plugin-manifest、docs-index-sync、verdict-reflow 交付前重跑全 PASS；红灯/纠正四条三段式锚点回流 `agent/记忆回流.md`。注：`src/dsh-gate` 非 git 仓，其两处改动不随本提交入库。

## 派发的整理任务改为 todo（2026-12-13，版本仍是 0.13.0）

行为变更：`buildReorgTask`（`lib/arch-board.js`）派出的任务状态从 `backlog` 改为 `todo`。原因：`claim = todo→in_progress`，`backlog` 是「未授权/待批准」，agent 认领不了——任务能建出来却停在 backlog 无法执行。改为 todo 后「派发即可认领」，去掉一次人工批准步骤。承接前一轮修复（面板传工作区标题时按根路径反查台账拿规范 UUID，任务才能落到正确项目；文档方法下拉 6→10 种）；本轮只改 status 一个字段，派发正文/清单/标题不变。测试 `test/architecture.test.js` 断言同步改为 todo。

## 能力地图：三问盘点的只读视图（2026-12-12，版本 0.13.0）

新增附属能力「能力地图」，在治理环全局视图里回答三个问题：① DSH 已内置哪些能力（底座六组静态盘点）② 插件能提供哪些能力（六大工作流域：实时在位的按 role 归组 + 29 个已装插件静态目录）③ 最终需要哪些能力（用户 2026-12-12 决策快照 + 6 套按项目类型预设的选型）。新增 `lib/capability-map.js`（纯函数，只读合成，不读盘不 spawn）、`index.js` 的 `capabilityInfo()` API、`lib/route.js` 的只读 `capability-map` 动作、`client.js` 的只读卡片。

硬边界：纯只读，不写任何文件、不按区开关插件（宿主是进程级）、不接受路径或区 id、不引入第三方依赖。取数失败只在卡内显示错误，不拖垮主面板。静态盘点来源写进 `source` 字段（work-flow 的三问盘点参考文档），不冒充程序探测。

版本升 0.13.0。无上下文安全评审（只读代码、不给设计意图）结论：**无授权绕过、无身份降级、无副作用**（纯函数 + 继承三道守卫 + 不收路径/区 id）。报出 3 个「判断分叉」均已按「先写失败测试再修」闭环：
- F1（中）：原 `gap=0`「无需新装插件」是冻结快照，与实时「插件配合」卡的漂移/待装提示分叉——改为「盘点快照（2026-12-12）」措辞，明示「实时在位/缺口以插件配合卡为准」，不冒充实时。
- F2（低）：`perWorkspace=false` 原为硬编码，改为跟随 `input.plugins.perWorkspace` 权威值；注入的 `shared` 原被丢弃，改为如实暴露到 `shared` 字段（含 ok/detail）并在面板「共享设施」行展示，`checkShared()` 不再白跑。
- F3（低）：`检索` 角色的插件原被归到 B1「记忆与知识」，B5「检索与工具」永远空——改 `检索` 归 B5、B1 只留 `记忆体`，与 `lib/plugins.js` 的 `WORKFLOW_PLUGINS.role` 权威口径一致。

顺带闭合治理欠账：两条历史 `docs-index-sync` FAIL verdict（12-08/12-09，三篇文档缺两处索引，12-12 已转绿但无回流锚点）与 verdict-reflow 自指循环（自身 FAIL verdict 被自己扫描）各写一条「症状/原因/修正」锚点到 `agent/记忆回流.md`，verdict-reflow 已转绿。根治自指（FAIL verdict 不写进被扫描目录/文件名带 startedAt）列为另案，本次不动闸门判据。

`npm test` 全绿 366 pass / 0 fail（capability-map 11 例含 4 条回归锚点、route 2 例、panel-contract 1 例）；apply-route 两处版本断言随升版改 0.13.0。plan-gate、plugin-manifest、docs-index-sync、verdict-reflow 交付前重跑。dsh-dev 重装重启按插件开发规范执行。

## 高危命令放行给宿主（2026-12-12，版本号仍是 0.12.0）

行为变更：`evaluateAsk` 命中「高危命令 / 写全局配置」不再返回 `ask`，改为放行（交回 `next()`）。理由：宿主 DSH 原生审批（`approval/policy` + `dsh-user-approval` 的 `tools/pre-execute` ask）+ auto-review 已覆盖这类命令；治理环重复发 ask 在 `policy=never`（danger-full-access 预设捆绑）下直接变 `rejected`，宿主自带 auto-review 根本跑不到，形成「有自动审批却自动拒绝、无放行路径」。现在命令交给宿主正常处理，治理环不再造第二套拦截。

识别函数（`isHighRiskCommand` / `writesGlobalConfig` / `shellWritesGlobalConfig` / `HIGH_RISK_PATTERNS` 等）全部保留 export，但仅作测试锚点（验证「识别到了仍放行」）；当前面板/审计均未 import，不是运行时判定，不再在 `evaluateAsk` 里产生 ask。

未变：验证闭环（`lib/verdicts.js`：交付前无 VERIFY.md / 无近期合格 verdict → ask）是宿主没有的能力，原样保留——这是治理环唯一仍会 ask 的情形。测试同步改写（policy / apply / apply-route / hardening），隔离 HOME 下 `node --test test/*.test.js` 350 pass / 0 fail / 2 skip；plan-gate 与 plugin-manifest PASS；`git diff --check` 干净。源码改动未重启生效，最后那一下重启由人在侧栏终端亲自执行。

## 人审推荐值与锁定区自定义闸门（2026-12-10，版本号仍是 0.12.0）

`dsh-gate` 蓝图里 `approvalToken` 的推荐值改成和现行人审记录一样：`{ "<gate>": { "hash": "<16位哈希>", "approvedAt": "<ISO时间>" } }`，落在各工作区的 `agent/gate-approvals.json`。不再推荐环境变量 `DSH_GATE_APPROVED`。「看推荐片段」按这个对象打出 JSON。插件配合这一行的 `matches` 仍是空，不拿它跟某一个工作区的哈希比，也不从这张卡写入。

锁定的工作区不能从面板改自定义闸门。「保存验收条件」和「添加自定义闸门」都走 `gate-set` → `setGatePass`。写入前用 `lib/architecture.js` 的 `architectureState`：`locked = sessions > 0 || skeleton.ready`，skeleton ready 是 `agent/workflow.json` 和 `VERIFY.md` 都在。锁定就拒绝，不写盘。人审「确认批准」和 `dsh-gate approve` 不检查这把锁。

`package.json` 的 `dsh.bundle.patch`、`cordis.patch.yml` 和 `files` 未动。`dsh-governance-draft/` 与 `dsh-skill-draft/` 仍留在仓库里。

## 治理环界面（2026-12-10，版本号仍是 0.12.0）

按业务把治理环排清楚。页头三格一直在：这些插件怎么配合、人怎么管理这套配合、哪里在省成本。插件配合卡里，成本叠注入单独成段，每一行分成能力、交接、成本，行末是准备写入 / 确认写入、准备安装 / 确认安装。工作区状态栏分成架构、文档方法、人审、闸门四格。待审闸门的「确认批准」跟在该行的哈希说明旁边。760px 及更窄时，页头三格和能力三格改成一列，状态四格改成两列。入口仍叫「治理环」。自定义闸门的「保存验收条件」「添加自定义闸门」在锁定时拒绝，不写盘，见文首。`package.json` 的 `dsh.bundle.patch`、`cordis.patch.yml` 和 `files` 未动。

## 插件配合（2026-12-10，版本号仍是 0.12.0）

人审改到治理环的闸门行：待审时写出闸门名和当前脚本的 16 位哈希，点「确认批准」才写入该区 `agent/gate-approvals.json`。没有确认不写。合格判定仍要脚本哈希与人审记录一致，这套条件没有放宽。随包 CLI 的 `dsh-gate approve <闸门名>` 与面板「确认批准」写同一份记录，合法闸门成功退出。插件的 `ACTIONS` 和路由的 `GATE_ACTIONS` 都不含 `approve`。面板没有「复制 approve 命令」。

入口名字定为「治理环」：侧栏、页标题、设置页签，以及交付前询问的短句，都用这个名字。左列是「配合与工作区」，第一个节点是「全局配合（本机一份）」。说明卡是「全局说明」，按钮是「保存全局说明」。第一张卡仍是「插件配合」。插件要做的事仍是缝合各个插件、管配合，并在聚合能力时省成本。不在位的插件包可以「准备安装」，确认后执行 `dsh plugin --profile web add <包名>`。`dsh-gate` 同一张卡也有「准备安装」和「确认安装」，执行的是包内 `node bin/install-dsh-gate.mjs --yes`，把 `bin/dsh-gate.mjs` 链到 `~/bin/dsh-gate` 或 `DSH_GATE_CLI`。五个判定子命令 `init`、`plan`、`gate`、`verify`、`audit` 在 `lib/gate.mjs`，不含 `approve`。外壳另有 `approve`。已有 CLI 不覆盖。



主线按用户定的来写：缝合 DSH 里的各个插件，管它们怎么配合，管人怎么管理，并在聚合能力时省成本。共享设施本机一份只读、锁定工作区不在面板里改文件，仍是约束怎么划。

- 全局视图第一张卡是「插件配合」。一行一个蓝图插件。在位看 `installed` / `dataReady`，就绪个数看 `summary.ready`，漂移看 `hasDrift` / `driftCount`。后来的界面把这一行分成能力、交接、成本三格，卡内先写「哪里在省成本」，再写「这些插件怎么配合」，见上一节。成本不写数字，不另开卡。
- 「刷新配合」走 `stitch-diagnose`。「看推荐片段」走 `stitch-snippet`，只展示，不写入 profile。「准备写入」先给出差异，「确认写入」才改 `cordis.patch.yml` 里该插件的推荐键。文件缺失、符号链接或不是 `- id:` 分段时不写。`arch` 响应带 `stitchDiagnose`。
- 漂移按嵌套值比对，不再用键名子串。`installed` 不单独计入漂移。`configs` 与 `patches` 都空时，没装上也是无漂移。`dsh-gate` 的 `architecture` 把探测路径上有没有可执行文件当成 `matches`，没有则这一行有漂移。看板的 `allowClaimFromLinkedRoots` 和 `isolation` 读 `~/.dsh/dsh-taskboard.json`，面板不改这份台账；patch 里已经有的认领键可以确认后改。补丁只核对 profile 的 `patches/` 和 `pnpm-workspace.yaml`，不生成补丁。插件配合这张卡不比对、不写人审哈希。`dsh-context` 的前后缀若写在 `cordis.patch.yml` 里，按空或非空标成未叠上或会叠上，不展示正文；没写进 YAML 时仍是可能叠上，并写明设置页路径。成本不报 Token 数。
- 蓝图补上 `dsh-squeeze`、`billion-context`、`dsh-context`、`dsh-planning-with-files`、`@liustack/modsearch`，以及每项的 `capability` / `handoff` / `cost`。`configs` 为空的项不因没装上而算漂移。
- 全局架构默认说明改成这句主线，并加一条 `cooperation` id `cost`。定位字段现在叫「这个插件做什么」。
- 工作区视图仍是状态栏、首次搭建或架构已锁定、目录指纹、闸门。自定义闸门的「保存验收条件」「添加自定义闸门」走 `gate-set`。锁定时拒绝，不写盘。人审「确认批准」不检查这把锁。

## 面板收拢（2026-12-09，版本号仍是 0.12.0）

展示层收拢，产品规则没改。`package.json` 的 `dsh.bundle.patch`、`cordis.patch.yml` 和 `files` 列表未动。

- 当天侧栏叫「项目架构」，页标题叫「项目整体架构」，设置页签叫「治理环」。页标题和侧栏后来也改成「治理环」，见上一节。页头仍是「版本 x.y.z · 人审归宿主」。标题无表情。错误在页内红条。
- 左列工作区只显示名称和方法。锁定、不一致、待审、红灯只在选中区的状态栏。
- 全局节点卡片顺序：全局架构层（定位 / 插件联动 / 验收说明，JSON 在「高级：自由 JSON」）、知识库架构识别规则、全局注入、共享设施、工作流相关插件、判定分层。插件实况只看「工作流相关插件」。最上面的「工作流插件缝合」以及「一键生态体检」「查看推荐配置补丁」已从面板拿掉，对应 action 仍在。
- 工作区视图顺序：状态栏、首次搭建或架构已锁定、目录指纹、闸门。流水线、记忆中枢、跨工作区任务三张卡已从面板拿掉，对应 action 仍在。
- 锁定：有会话，或 `agent/workflow.json` 与 `VERIFY.md` 都在。未锁定按钮「搭建架构」。已锁定不在面板改文件。「派发整理任务」固定在锁定卡上。
- 状态栏和闸门卡写明两套口径：红灯按每个闸门最新一份的 `pass` / `exit`；交付 ask 仍是 6 小时内仍可用的合格 verdict，并且不把 `dsh-gate` 当交付动作。
- 本区自定义闸门的「保存验收条件」「添加自定义闸门」仍写 `docs.gates.add`。锁定时拒绝，不写盘。人审「确认批准」不检查这把锁。
- `docs-index-sync` 脚本只索引解释、参考、操作指南。通用闸门上那句把教程也写进去的通过条件不参与判定。
- 创建尚不存在的子目录时，先解析最近一个已存在的祖先，越出工作区就不建目录。这一步已经随 PR #5 落在 main。

## 0.12.0 — 2026-12-07

准备开源发布（同 dsh-bws 标准）：开源 Apache-2.0 协议，解开交付拦截死锁，补齐全量测试与架构看板。

### 修复与加固
- **补回 bundle 注册（发布后修复）**：0.12.0 开源发布清理时误删了 `dsh.bundle.patch` 声明与
  `cordis.patch.yml`，宿主 `dsh-plugin-manager` 据此判 `not-bundle`，装配被回滚，
  `dsh.profile.bundles` 不登记，`apply()` 从未被调用——插件「装上了却没运行」、
  `GET /dsh-governance` 返回 404。现补回声明与 patch 文件，并在 `test/manifest.test.js`
  加回归断言钉死（漏声明即红）。同时把 `index.js` 的 `VERSION` 从遗留的 `0.11.1` 对齐到 `0.12.0`。
- **加固 plugin-manifest 闸门（发布后）**：旧判据只在「声明了 `dsh.bundle.patch`」时检查文件是否在位，
  「字段完全没声明」是判据外的盲区——这正是它能对 0.12.0 的 `not-bundle` 一声不吭放行 PASS 的原因。
  现改为：列入 `dsh.profile.bundles` 的 link: 插件必须声明 `dsh.bundle.patch`（漏声明即 FAIL，
  文案含 `not-bundle`）、必须是包内 `./` 相对路径、且文件在位；名单外的纯依赖不强制，避免误伤。
  配 `test/plugin-manifest-gate.test.js` 临时 profile fixture 测试（含真实 profile 冒烟）钉死判据本身。
- **收紧 bundle patch 的包内与文件形态判据**：`./../` 这种声明会通过「以 `./` 开头」的检查，
  解析后却落在插件包外；`existsSync` 对目录和指向包外的符号链接也会判存在。
  现与宿主 `bundlePatchPaths` + `readFileSync` 对齐，并比宿主多一条包内约束：
  解析后落在包外即 FAIL；目标必须是普通文件（目录、指向目录的符号链接 FAIL）；
  声明路径留在包内、但符号链接指向包外普通文件的，放行——宿主 `readFileSync` 会跟随，
  不按 realpath 封包（与 icon 的封包不是同一条口径）。
  文件是否存在按宿主的 `join` 路径判断（`./cordis.patch.yml/` 这种末尾斜杠会 FAIL），
  普通文件还要当前进程可读。面板默认的 `plugin-manifest` 通过条件同步改成同一句。
  `scripts/compat-audit.mjs` 改为调用同一 `lib/bundle-patch.mjs`，列入 bundles 却未声明 patch 不再报自洽。
  本机 profile 冒烟在没有 profile、或输出里没有可冒烟的 bundle patch 时 `t.skip`，不再用 `return` 记成通过。
- **plugin-manifest 补上 file:、坏 bundles 与坏 JSON**：闸门和 `compat-audit` 原先只检查依赖规格以 `link:`
  开头的插件，`file:` 即使列在 `dsh.profile.bundles` 里且没声明 `dsh.bundle.patch` 也会被跳过。
  `dsh.profile.bundles` 不是数组时被当成空名单，漏声明的 patch 同样通过。profile 的 `package.json`
  不是合法 JSON 时 `JSON.parse` 未捕获抛错。现改为 `link:` 与 `file:` 同一套本地包判据；bundles 缺省仍是空名单，
  写成非字符串数组即 FAIL；坏 JSON 与非对象根输出闸门 FAIL。去掉闸门里未使用的 `statSync` 导入。
  包内路径判据不变：`./../` 出包 FAIL，目录和末尾斜杠 FAIL，不可读的普通文件 FAIL，
  包内符号链接指向包外普通文件仍 PASS。
- **闸门不再把假通过和抛栈混进 PASS**：插件 `package.json` 是 JSON `null` 时，闸门和 `compat-audit` 在读 `.dsh` 前抛 TypeError，后面的插件也不再检查。`exports["./client"]` 指向目录或不可读文件时 `existsSync` 仍算存在，闸门 PASS，宿主加载客户端会失败。空的 `file:` 会解析成 profile 自己的 `package.json`。未列入 bundles 的 `file:` 压缩包被当成「没有 package.json」的坏插件。`verdict-reflow` 碰到一份非法 JSON 会抛栈，同目录里其它 FAIL verdict 的缺锚点也就报不出来。`removeCustomGate` 在 `agent/gates` 是指向区外的目录符号链接时，会删掉区外的真实文件；`VERIFY.md` 若是符号链接，保存/删除闸门会跟随写到区外。现改为：插件清单必须是 JSON 对象；client 入口必须是可读普通文件（指向包外普通文件的符号链接仍放行）；空路径 FAIL；未列入 bundles 的 `file:` 普通文件跳过，列入了则 FAIL；坏 verdict 记 FAIL 并继续扫其余文件；  删除闸门前确认父目录仍在工作区内，符号链接的 `VERIFY.md` 不跟随。
- **创建目录前先确认祖先没有链出工作区**：`saveCustomGate`、`dsh-gate init`、跑闸写 verdict、首次搭建文档桩、写全局架构，原先都是先 `mkdir` 再看 realpath。`agent/` 或 `docs/` 若是指向区外的目录符号链接，缺失的子目录会建到区外；`init` 还会把 `记忆回流.md` 写出去并报 PASS，跑闸会把 verdict 写出去。`--force` 遇到 verdict 文件本身是符号链接时会覆盖区外目标。现改为先解析最近一个已存在的祖先，越出根目录就拒绝且不创建；写入锚定在真实目录上；verdict 与记忆回流若不是普通文件则拒绝写入。
  `cmdInit` 在 `VERIFY.md` 是坏掉的符号链接时仍会跟随写到区外并报 PASS，现改为不是普通文件就拒绝。
  `verdict-reflow` 与 `docs-index-sync` 读到目录或符号链接时会抛错或读到区外内容，现改为 FAIL，不跟随符号链接。
- **补齐文档索引**：`事件簿.md`、`记忆实现对比-2026-12-03.md`、`升级后兼容复核.md` 写入对应层 README 与根 README。
- **解开交付判定死锁**：在 `lib/verdicts.js` 中将 `dsh-gate-invoke` 从 `FINALIZE_PATTERNS` 移除，确保跑验证门禁命令（`dsh-gate plan/gate/verify/audit/init`）永远不被当作交付动作拦截。
- **环境前缀正则容错**：优化 `git-finalize` 正则，支持识别带环境变量前缀的提交命令（如 `ENV=1 git commit`）。
- **生命周期清理**：增强路由注销与生命周期处置，避免热重载时路由重复挂载报错。
- **开源发布规范**：移除 `private: true`，增加 Apache-2.0 完整 `LICENSE`，补齐 repository、keywords 等发布元数据。

### 测试
- 发布后加固当时的 `npm test`：在没有外部 `dsh-gate` CLI 的环境是 **247 tests / 245 pass / 0 fail / 2 skipped**。
  先前写成 247 pass 不准确。2 条 skipped 来自 `test/parity.test.js`：找不到 `dsh-gate` 的 `verify-md` 时主动 `t.skip`，不是失败。
- 本轮收紧 patch 判据并补索引之后，同一类环境（无 `dsh-gate` CLI、无本机 web profile）的 `npm test` 是 **260 tests / 257 pass / 0 fail / 3 skipped**。
  第 3 条 skip 是 `plugin-manifest: 本机真实 profile 应通过`：没有 `profiles/web/package.json` 时 `t.skip`，不再用 `return` 记成通过。
- 补上 `file:`、非数组 bundles 与坏 JSON 之后，同一类环境（无 `dsh-gate` CLI、无本机 web profile）的 `npm test` 是 **276 tests / 273 pass / 0 fail / 3 skipped**。
  3 条 skip 仍是 `test/parity.test.js` 的两条（找不到 `dsh-gate` 的 `verify-md`）和 `plugin-manifest: 本机真实 profile 应通过`。
- 补上 client 文件形态、坏插件清单、`file:` 压缩包、verdict 坏 JSON 与闸门删除围栏之后，同一类环境的 `npm test` 是 **292 tests / 289 pass / 0 fail / 3 skipped**。
  3 条 skip 与上一轮相同。
- 补上「创建目录前确认祖先仍在工作区内」之后，同一类环境（无 `dsh-gate` CLI、无本机 web profile）的 `npm test` 是 **298 tests / 295 pass / 0 fail / 3 skipped**。
  3 条 skip 仍是 `test/parity.test.js` 的两条和 `plugin-manifest: 本机真实 profile 应通过`。
- 补上 `VERIFY.md` 符号链接与非普通文件的索引/回流读取之后，同一类环境的 `npm test` 是 **302 tests / 299 pass / 0 fail / 3 skipped**。
  3 条 skip 与上一轮相同。

## 0.11.1 — 2026-12-06

把面板按「共有 vs 每区」重新分视图，并把「能看的」和「能改的」彻底分开（用户 m02544，D-39）。

### 行为变更（破坏性）
- **视图分离**：共享且各区改不了的（共享设施 / 工作流插件 / 全局架构层 / 目录识别规则 /
  全局 AGENTS.md + skills）**只在左侧第一个「全局架构层」节点显示**；工作区视图不再显示它们，
  只留本区的东西：首次搭建/锁定、目录指纹体检、闸门（通用只读 + 自定义可编辑）。
  修掉 0.11.0 里 `sharedCard`/`pluginCard` 无条件渲染、`globalCard` 泄漏进工作区视图的问题。
- **识别规则改为内置只读、人类可读**：`fingerprints` 不再出现在可编辑 JSON 里，
  `readGlobalArch()` 与 `writeGlobalArch()` 双端强制回填内置值（直接 POST 或手改文件都改不动）。
  面板单独一张「目录识别规则」卡，用自然语言列出每种方法认哪些目录名 / 辅助文件 / 后缀。
  理由（用户原话）：「用我们自己的知识库架构创建的，所以修改识别条件，其实没得用。」

### 新增
- **闸门分层**：像 AGENTS.md 那样「项目一份，根目录有一份总的分层的，并且跟项目的是一致的」——
  `index.js` 的 `globalArch()`/`archInfo()` 返回 `commonGates`（根目录总表 `DEFAULT_GATES`）；
  面板把生效清单按 `source` 拆成「通用闸门（根目录总表，与项目一致 · 只读）」和
  「本区自定义闸门（`docs.gates.add` · 可编辑）」，后者还能在面板新增自定义闸门
  （`gate-set` 写 `docs.gates.add`）。通用闸门只展示 `pass`，不给编辑框。
- **`lib/injections.js`**：只读有界展示全局注入——`~/.dsh/AGENTS.md`（前 1200 字节）、
  `~/.dsh/skills/*/SKILL.md` 的 frontmatter（上限 64 个、每个 4096 字节）、各工作区自己的
  `AGENTS.md`（前 320 字节）。全部 `lstat` 必须常规文件（软链/FIFO 不跟随）、定长 `readSync`，
  不整份读入。`globalArch()`/`archInfo()` 返回 `injections`，面板只读卡展示——用户点出
  「这里的调整，都能影响实际的项目」，所以只展示不代改。
- `test/config.test.js` 增加失败测试「fingerprints 是只读识别规则——写盘时被强制回填内置值」
  （含直接手写 config.json 带假规则的绕过尝试）。

### 测试
- `npm test` → **227 tests / 227 pass / 0 fail / 204ms**（0.11.0 是 222，0.11.1 初版 223）。
- `node --check` client.js / index.js / lib/*.js / lib/*.mjs 全绿；`injectionBoard()` 对真实机器冒烟通过。
- 新增 `test/security-0.11.test.js`（4 条）：无上下文安全评审 agent-3 的 V2/V3/V5 回归，先写红再修。

### 安全修复（无上下文评审 agent-3）
- **V2 同步阻塞 / 坏规则**：`fingerprint.js` 的 `scanTree` 原先只在 walk 入口查 `MAX_DIRS`，
  单个目录里上千子目录会被一次循环全 push（实测回面板 801 条、巨型工作区同步扫全树）；
  规则里 `exts:[null,{}]` 会让 `e.startsWith` 抛 TypeError 把 `archInfo` 打成 400。
  修为：dirs/files 在**每次 push 时**查上限、规则上限 32 条 / 每数组 64 项 / 每项 120 字、
  进循环前统一 `strArray()` 清洗（非字符串/超长/越界一律丢，不抛）、`structure` 回面板也截 ≤600。
- **V3 人审令牌从请求体注入**：`route.js` 原把 `body.approvedHash`（任意合法 16 位 hex）
  透传 `runGate → runCli → DSH_GATE_APPROVED` env，绕过「approve 只能由人在真终端执行」的封禁
  （hash 只是脚本 sha256 前 16 位、可从脚本算出，不是秘密）。修为三层都不再从请求体接收令牌：
  route 不读 `body.approvedHash`、`runGate` 去掉第 5 参、`runCli` 不再构造带令牌的 env；
  `test/route.test.js` 的旧断言「合法 hex 会被转发」改为「任何形状都不转发」。
- **V5 写盘 TOCTOU**：`writeGlobalArch()` 原用字面 `dir`/`target` 做 lstat/open/rename，
  与 realpath 校验之间可被换软链接。修为解析出 `realDir` 后，tmp/target/lstat/rename 全部锚定
  `realDir`，不再引用可能被替换的字面路径。
- **V1 / V4 明确不改**：V1（三门守卫只验网络形状、本地任意进程可抵达写口）= 已知 M3，
  需宿主侧会话 token/nonce，插件层做不出真授权，不假装修好；V4（`enabled` 恒 true 依赖宿主
  approval/policy 降级）经评审确认方向是 fail-closed，且本就该由宿主决定。

### 已知未处理
- M3 / 评审 V1（面板路由只验网络形状、不验调用者身份，本地任意进程可抵达写口）仍需宿主侧方案，本版未动；V3 的「请求体注入令牌」已封堵，但「谁在调这个面板」仍归宿主。
- 盘上 0.11.1 生效需要重启 dsh-web（进程内仍是旧版）；重启按 dsh-dev 规范延时执行。
- 三个闸门脚本仍待人审：`docs-index-sync` `d034fb08178e5254` /
  `plugin-manifest` `436452aad5f01287` / `verdict-reflow` `725606543d9b31a7`；
  agent 不得自行 `approve`。

## 0.11.0 — 2026-12-06

把「全局架构层」补齐，并删掉与宿主重复的第二套人审开关（用户 m01814 / m01846 / m02023，D-38）。
这一版回答三件事：**哪些是共享的、插件之间怎么联动、剩下的每区自己定什么**。

### 行为变更（破坏性）
- **删除重复的「交付动作人审提醒」**：DSH 宿主原生就有 `approval/policy`（ask/never）+
  `tools/pre-execute` 的 ask 承载机制；插件再开第二套 `askEnabled` 开关（面板 toggle + `set`
  action + `lib/config.js` 的 `state.json` + 收尾三件死代码）会造出「面板显示关、宿主仍弹窗」
  的判断分叉。0.11.0 起人审开关只归宿主，插件恒定做判定——**验证闭环完整保留**：
  `evaluateAsk` 壳 / `verdicts.js` / `verify-md.mjs` / `runner.mjs` / 外部 `dsh-gate` CLI 一行未删。
- **多一层目录 = 全局架构层**：`~/.dsh/dsh-governance/architecture/config.json`（本机一份、
  全项目共用、面板可读可改）集中各工作区里重复且不可更改的内容——插件联动配合
  （`cooperation`）、本插件的缝合定位（`stitch`）、闸门验收通过条件（`gatePasses`）、
  目录指纹规则（`fingerprints`）。写盘复用 H1 同款围栏（目标文件 lstat 必须常规文件、
  同目录原子 rename、0600）。**改这里＝改所有区看到的说明，不改任何区的判定结果**。
- **`lib/config.js` 退役**：不再 export 任何函数，只留说明文档。旧 `state.json` 不再被读写。

### 新增
- **`lib/global-arch.js`**：`DEFAULT_ARCH`（6 条 cooperation + stitch + 3 条 gatePasses +
  6 条通用目录指纹规则）、`readGlobalArch()`（无文件给内置默认）、`writeGlobalArch()`（自由 JSON，
  顶层允许增删，坏形状段落退回默认）、`archDisplayPath()`。
- **`lib/fingerprint.js`**：只读「声明 vs 实况」体检。按 m02023「知识库都有目录分级，
  模板用各知识库认同的通用型架构，要求不必严格」——扫工作区两层目录树、用中英文通用目录名
  关键字宽松识别，一目录只归最具体关键字，有命中就给 best guess（证据少标 weak），
  纯 `exists/readdir` 零写盘；**声明永远优先，指纹只提示 `mismatch`，绝不改写 `docs.method`**。
- **闸门「验收通过条件」可在页面修改**：`cleanGateEntry` 放行 `pass` 描述文字（≤2000 字），
  `setGatePass` 把 `{name,script,pass,why}` 写进本区 `docs.gates.add`（复用 `writeProjectScheme`
  全部围栏），`archInfo` 返回 `effectiveGates` 带 `script/pass/why` 给面板编辑卡。
  pass 是给人看的说明、判定路径不读它；改脚本路径会让人审 hash 失效，需重跑 `dsh-gate approve`。
- **四个新 route action**：`global` / `global-set` / `gate-set` / `fingerprint`，同样不收请求体路径。
- `client.js` 重排：左列顶部「全局架构层」节点；新增「插件联动配合 + 缝合定位 + 可编辑 JSON」
  卡、「目录指纹：声明 vs 实况」卡、「验收通过条件可编辑」闸门卡；删除人审 toggle 卡。
  工作区视图与全局视图互不串扰，`effectiveGates` 里清单外闸门仍可手动跑。
- `index.js` 的 `archInfo` 增加 `effectiveGates`（连 script/pass 一起给面板）；`VERSION=0.11.0`。

### 测试
- 新增 `test/fingerprint.test.js`（10 条：四象限/KCS/故事圣经/英文别名/宽松 best guess/
  目录只归最具体关键字/越界特征/无效根/mismatch 不改写声明/文案）。
- 新增 `test/global-route.test.js`（14 条：global/global-set/gate-set/fingerprint 入参校验、
  不收请求体路径、能力缺位 503、非对象拒、旧 `set` 动作 400）。
- 改写 `test/policy.test.js` / `test/apply.test.js` / `test/apply-route.test.js` /
  `test/route.test.js` / `test/route-hardening.test.js` / `test/scheme-wiring.test.js` /
  `test/config.test.js`（改测全局架构层写盘围栏）。
- `npm test` → **222 tests / 222 pass / 0 fail**。

### 已知未处理
- M3：面板路由没有调用方鉴权（同源 + 回环 + JSON 已挡，但「哪个本机进程」不区分）；
  需宿主侧提供鉴权原语，不自行造。
- 进程内仍是重启前的版本，`dsh-governance` 需延时重启才见 0.11.0（重启会换 UI token）。
- 三个闸门脚本仍待人审：`docs-index-sync` `d034fb08178e5254` / `plugin-manifest`
  `436452aad5f01287` / `verdict-reflow` `725606543d9b31a7`；agent 不得自行 approve。

## 0.10.0 — 2026-12-06

把面板从「每区勾选能力」彻底改成**项目整体架构看板**（用户 m01099 / m01214 两轮反馈，D-37）。
这是行为变更：旧的「勾选即写入本项目」交互被移除，取而代之的是「首次搭建选预设 → 锁定 → 之后派任务整理」。

### 行为变更（破坏性）
- **架构只在第一次搭建时可写**：`architectureState(root)` 用两个信号判定锁定——
  `~/.dsh/sessions/<projectKey(cwd)>/` 里有会话目录，或 `agent/workflow.json` + `VERIFY.md`
  骨架已搭完。任一成立即 `locked:true`，面板不再提供任何写盘按钮。
- **锁定后改架构的唯一路径是派发 taskboard 任务**：`POST /dsh-taskboard/tasks` 派一条
  `整理文档架构 → <预设>` 的 backlog 任务到该区（`lib/arch-board.js` 生成 title/prompt/checklist）。
  任务正文只让被派发会话改本区文件，明确禁止跨区写、改全局配置、重启服务。
- **新建工作区移到面板**：`arch-new` 调宿主 `workspaceRegistry.create(path,title)`，
  路径围栏限定在家目录内的真实目录（`validateNewWorkspacePath`）。只注册，不搭骨架。
- **首次搭建 = init 前移到面板**：`arch-apply` 三件原子动作——写 `agent/workflow.json`
  （复用 `writeProjectScheme` 的 H1 围栏）→ spawn 共享 CLI `dsh-gate init`（幂等补 VERIFY.md
  与 `agent/`）→ `scaffoldEntry` 生成文档入口桩。插件仍只调用 CLI、不实现判定（D-36 分层）。

### 新增
- **六个预设模板**：`schemes/presets/{full,minimal,kcs,story-bible,sop,freeform}.json`，
  每个带 `label`/`description`/`docs.{method,entry}`，面板从文件读取、不在前端写死。
- `lib/architecture.js`：`projectKey`（逐字复刻宿主会话目录编码）、`countSessions`、
  `architectureState`、`skeletonState`、`validateNewWorkspacePath`、`scaffoldEntry`。
- `lib/plugins.js`：读 profile 的 34 个依赖 + `cordis.patch.yml` 的 disabled 项 +
  `pnpm-workspace.yaml` 的 patchedDependencies，分类出 11 个工作流相关插件，并回答
  「能不能按工作区启用插件」= **不能**（loader 进程级）与「配置由谁定」= 三个文件都由人写。
- `lib/arch-board.js`：`canDispatch` / `canApplyArchitecture` / `buildReorgTask` 纯逻辑。
- `client.js` 重写为四块：本区架构（首次搭建/派发整理）、共享设施（只读）、
  工作流三方插件（只读，含停用/补丁/link: 调整与配置来源）、本区闸门。
- 四个新 route action：`arch` / `arch-new` / `arch-apply` / `arch-dispatch`。
  请求体**不接受 root/path**（除 arch-new 的 path 交 api 侧围栏），根一律由台账解析。

### 规模调整（用户 m01099「压测调的太高了，这个只是我自己个人使用的项目」）
- `lib/verify-md.mjs`：`MAX_VERDICT_BYTES` 256KB→32KB、`MAX_VERDICT_SCAN` 200→40；
  `lib/scheme.mjs`：`MAX_SCHEME_BYTES` 256KB→32KB。
  lstat/常规文件守卫一律保留（那是真安全，与规模无关）。

### 测试
- 新增 `test/architecture.test.js`（会话探测/锁定/路径围栏/入口桩/任务正文）与
  `test/arch-route.test.js`（四个 action 的入参校验与「不透传请求体路径」）。
- **先写失败测试再修**：`scaffoldEntry` 的软链接用例当场揪出 H1 同源漏洞——
  原判 `isFile()||isDirectory()` 会漏掉软链接、`renameSync` 把软链替掉。
  改为「lstat 成功即视为已存在，一律保留不跟随」。
- `npm test` → **206 tests / 206 pass / 0 fail**。

### 已知未处理
- M3（面板路由无调用方鉴权、`approvedHash` 来自请求体）仍待宿主侧方案；
- 进程内版本要重启 dsh-web 才更新；三个闸门脚本待人审（agent 不得自行 approve）。

## 0.9.2 — 2026-12-06

无上下文安全评审（`subagent sec-review`，20 分钟 / 81 次 bash 实复现）报出 3 HIGH / 4 MED / 6 LOW。
本版本按「报出的洞先写失败测试」逐条处置，回归测试落在 `test/security.test.js`。

### 安全修复（HIGH）
- **H1 写盘可被符号链接劫持**（`lib/scheme.mjs`）：`writeProjectScheme` 原先只对 `root` 与 `agent/`
  目录做 `realpath`，**目标文件本身从不 lstat**。agent 自己 `ln -s` 一个 `agent/workflow.json`
  指向区外任意 `.json`，写盘就跟着写出去（实测把全局 `schemes/default.json` 改掉了）。
  修复：落盘前对目标文件 lstat（非普通文件一律拒绝，ENOENT 放行）+ 同目录临时文件
  `openSync(…, 'wx')` → `renameSync` 原子替换。
- **H2 自签 verdict 可静音交付 ask**（`lib/verify-md.mjs`）：判定只看形状与 `criteriaHash`，
  而 hash 谁都能算；`agent/gate-approvals.json` 与 CLI 的 TTY 人审**从未被读取**。
  修复：`isVerdictUsableAt` 增加人审校验——闸门必须在 `gate-approvals.json` 里有记录，
  且记录里的 hash 与当前脚本一致。`readApprovals` 上移到 `verify-md.mjs`（唯一口径），
  `cli-status.mjs` 只做转出。
- **H3 判定根可被 agent 挪走**（`index.js`）：`resolveExecCwd` 对绝对 `workdir` 原样采用，
  且完全不看命令里的 `git -C <dir>`。修复：解析 `git -C` 目标（取不到才回落会话根），
  误解析只会让判定更严，不会放松。

### 安全修复（MEDIUM / LOW）
- **M1 同步读盘可被 FIFO 卡死**：`readJson` / `readGates` / `readApprovals` 增加「常规文件」守卫
  （实测旧实现读 FIFO 会让宿主事件循环永久阻塞，node 被 124 杀掉）。
- **M2 verdict 目录无上限**：`verdictTimes` 只扫最近 200 个（按 mtime），免 ask 只关心 6 小时窗口，
  历史条目不可能改变判定（实测 20000 个文件曾让单次判定阻塞 403ms）。
- **M4 项目文件可被符号链接冒充**：`readProjectScheme` 对非普通文件 fail-closed（`broken: true`）。
- **L3 `docs.gates` 只有声明没有消费者**：这是 0.9.1 自己的洞——算出生效清单、面板也画了，
  但没有任何判定路径读它。修复：`checkDocs` 现在校验「脚本在本区存在」+「VERIFY.md 已声明」，
  并把清单外闸门标成提示。**该检查一上线就在本仓抓出真欠账**（`verdict-reflow` 被误登记为带参型，
  从未被 `dsh-gate gate` 跑过），已修 VERIFY.md。

### 测试
- 新增 `test/security.test.js`（9 条，H1×3 / M1×1 / M4×1 / H2×2 / H3×2）。
- 既有 fixture 补 `gate-approvals.json`（H2 之后「合格 verdict」多一个必要条件）。
- **175 pass / 0 fail**。

### 已知未处理
- M3（面板路由无调用方鉴权 / `approvedHash` 来自请求体）：需要宿主侧方案，本版本未动。
- L1 / L2 / L4 / L5 / L6 为低危或死代码，记录在 `agent/记忆回流.md` 待排期。

## 0.9.1 — 2026-12-06

### 新增
- `DEFAULT_GATES`：**闸门清单的全局默认结构**（`docs-index-sync` / `verdict-reflow`）。项目只能在
  `agent/workflow.json` 的 `docs.gates` 里 `add` / `remove`，不能整份替换——对应「预设闸门其实是默认结构」这条拍板。
- `resolveGates({globalDocs, projectDocs})`：返回 `{base, effective}`，每条带 `source`（default / global / project）。
- `DOC_METHODS` 每项补 `unit` / `index` / `breaks` 三把尺子（管理单元 / 靠什么检索 / 哪种规模会失效），
  面板与文档共用同一份事实。
- 面板：文档方法卡展示三把尺子；闸门卡新增只读「全局默认」块（生效条数 / 被移除 / 本项目新增）。

### 修复
- **设置面板不能滚动**：宿主把主面板塞进 `overflow:hidden` 的 centerCol 且不给滚动条，
  `.govx-page` 自己必须 `overflow-y:auto`（对照 dsh-taskboard `.dsh-atb-panel-root` 同做法）。

### 行为变更
- `presets` 语义收窄为「搬运模板（方法 + 入口 + 闸门增删）」，不再是架构层；不套预设 = 继承全局默认结构。

### 测试
- 162 pass / 0 fail（新增 4 条：三把尺子齐全、默认闸门继承与增删、移除不存在项记 problem、写 `docs.gates` 的围栏）。

## 0.9.0 (2026-12-06) — 架构纠偏：共享设施不是开关

用户否定了 0.8.x 的核心模型（原话见 LEDGER D-34）：

> 「记忆体，wiki，CLI，等这些都是全部项目共享的。每个项目要实现的，是文档的搭建方式。
>   也可以说，每个项目的文档，该以什么样的知识库方法去搭建。」

上一版把 `verification` / `planning` / `memory` / `taskboard` / `web-search` 做成「每个工作区 × 每项能力」的勾选框。
这是错的：**本机一份的东西被做成了可以按区关掉的开关**。一个区声明 `verification: false`，
交付前的验证追问就消失了 —— 恰好是「不能说大模型做好了，就做好了」要防的那件事。

### 破坏性变更（不向后兼容旧方案文件）

- `CAPABILITIES` 删除，换成分开的两段：
  - `SHARED`（五项只读探针）：记忆体 / Wiki 规则 / 验证 CLI / 任务看板 / 联网检索。
    **不参与三层合并、不可写盘、面板没有勾选框**——它们换到哪个项目都是同一份。
  - `DOC_METHODS`（六种知识库方法）：`diataxis` / `kcs` / `story-bible` / `code-as-truth` / `sop` / `freeform`。
- 项目方案文件换形状：旧 `{"capabilities":{...}}` **完全失效**（读到也不认），新形状是
  `{"version":1,"scheme":<预设名>,"docs":{"method":"<枚举 id>","entry":"<文档入口>","notes":"..."}}`。
- 三层合并（全局 ← 预设 ← 项目）现在**只作用于 `docs` 段**，且返回 `docsSource` 说明方法来自哪层。
- `tools/pre-execute`：**删掉**「按本区方案读 `verification.enabled` 决定是否跳过验证 ask」的逻辑。
  共享设施关不掉；本区有没有 `VERIFY.md` 只影响欠账提示。

### 新增

- `checkShared()`：五项共享设施的只读体检（在位/缺失 + 该补什么）。
- `checkDocs(root, resolved)`：只算差——没声明方法**不算欠账**（方法要人定，不该由插件替它选）；
  声明了 `entry` 但文件不在**算欠账**；方法本身**不校验目录结构**（不同项目方法不同，
  不能拿一套目录形状套所有区）。
- `writeProjectScheme` 只写 `docs` 与 `scheme`；`docs.method` 走枚举白名单，
  未知键/类型错误一律拒绝且盘上不变。安全围栏（绝对路径、真实路径二次校验）全部保留。
- 面板三卡重排：**共享设施（只读体检）** / **本项目的文档搭建方式（方法下拉 + 入口输入）** / **本区闸门与 verdict**。

### 测试

- 160 → **158**（旧的能力矩阵用例被纠偏后的语义用例替换）。
- 新增纠偏核心断言：**旧形状的 `{"capabilities":{"verification":{"enabled":false}}}` 不再能静音验证**。

### 全局方案文件

- `~/.dsh/dsh-governance/schemes/default.json` → `{"docs":{"method":"freeform"}}`（只给方法默认值）。
- `presets/full.json` → `diataxis` + `docs/README.md`；`presets/minimal.json` → `code-as-truth` + `README.md`。

## 0.8.2 (2026-12-06) — H2 修复曾被宿主代理静默挡掉

0.8.1 的 H2 修复**在生产里不存在**。这条比它要修的那个洞更值得记：测试全绿、进程 0.8.1，
而修复本身从没执行过。

### 修复
- `resolveExecCwd` 改为经 `ctx.reflect.get('workingDirectory', false)` 取活投影
  （与探测 `webServer` 同姿势），不再直接读 `ctx.workingDirectory`。
  原因：宿主 `ctx` 是 Proxy，**未在 `inject` 里声明**的服务读一次就抛
  `cannot get property "workingDirectory" without inject`（`cordis/lib/index.js:1257`）。
  0.8.1 里那句读被 `try/catch` 包着，抛了就静默回落冻住的 `header.cwd` ——
  也就是 H2 想修的那个行为原样保留，还多了一层「以为修过了」的掩护。
  本插件不声明 `inject`（声明会把 `apply` 推迟到服务就绪），所以必须走 reflect。

### 测试
- `test/root-drift.test.js` 新增「宿主 Proxy 形状」用例：ctx 换成未声明即抛的 Proxy，
  断言仍跟随活投影。原有用例用普通对象喂服务，**永远不触发那条 catch**
  —— 这是假绿的形状：拿不会抛的对象，测一个会抛的代理。
- 测试 160 → 161 全绿。该用例在修复前红（`'allow' !== 'ask'`），修复后绿。

## 0.8.1 (2026-12-06) — 安全评审高危项修复

无安全评审就没有这版。评审（无上下文 subagent 只读代码）报出两条高危，都直接打在
本插件的立论上：插件侧的判定必须是**程序可验**的，不能靠 agent 的自觉。

### 破坏性 / 行为变更
- **verdict 免 ask 的口径加严**（评审 H1）：原先只验 `pass === true` + `startedAt` 可解析，
  于是 `dsh-gate init` 之后 agent 手写一行 `agent/verdicts/x.json = {"pass":true,"startedAt":"<now>"}`
  就能把整个验证闭环永久关掉。现在必须与 CLI `cmdVerify` 同口径：
  `gate` 字符串 + `exit === 0` + `criteriaHash` 16 位十六进制 + 闸门在 `VERIFY.md` 里声明过
  + `criteriaHash` 等于**当前**脚本 hash（脚本一改旧 verdict 立即失效）。
- **判定根改用活投影**（评审 H2）：`exec.agent.session.header.cwd` 是会话创建时冻结的元数据。
  现在优先取 `ctx.workingDirectory.get(session)`；若是 bash 类工具且自带 `workdir`，按宿主
  `resolveWorkdir` 同口径（绝对路径直用 / 相对路径拼会话根）以它为准。修掉「在已验证的 A 区把
  交付动作执行到未验证的 B 区却被判成 A 区合格」。
- `dsh-gate approve` 要求**真终端**（评审 M1）：`process.stdin.isTTY !== true` 一律 exit 1。
  agent 的 bash 工具、管道、脚本不能再自批。文本层面仍可伪造 TTY（`script -qec`），
  真正的边界是「人不给 approve」——这道闸是让正常路径上必须有人的一步，并在拒绝时留下语义。

### 修复
- `lib/cli-status.mjs` 的 `SCRIPT_EXTS` 去掉 `.cjs`（评审 M3）：面板认、CLI 不认 = 两套判定。
- `writeProjectScheme` 落盘前用 `realpathSync` 复验（评审 M2）：`<root>/agent` 是区外软链接时拒绝写。
- `peerIsLoopback` 由 fail-open 改 fail-closed（评审 L2）：拿不到 `remoteAddress` 一律 403。
- `resolveScheme`/`readJson` 加 256 KB 读取上限（评审 L4）：钩子在每次工具调用时同步跑，不能同步 DoS。
- `cmdAudit` 认 `DSH_HOME`（评审 L3），与插件侧一致；测试沙盒不再读真实台账。
- `lib/runner.mjs` 的 `ACTIONS` 移除 `approve`（评审 L5）：与路由 `GATE_ACTIONS` 对齐，
  避免以后改路由时把「从 GUI 自批」漏出来。

### 测试
- 160 项全绿（原 144 + verdict-hardening 5 + root-drift 4 + parity 2 + 各回归锚点 5）。
- 新增 `test/verdict-hardening.test.js`（H1 主洞、hash 失效、未声明闸门名、`pass` 与 `exit` 矛盾、
  正例不被误伤）与 `test/root-drift.test.js`（活投影、workdir、无投影时回落 header）。
- 新增 `test/parity.test.js`：把同一批 verdict 喂插件与 CLI 两份 `verify-md.mjs`，要求判决完全一致——
  两份实现漂移正是「插件认为合格、CLI 认为不合格」这类分叉的形状。CLI 不在本机时跳过。
- `dsh-gate` CLI 38 PASS（原 30）：新增「非 TTY 拒绝 approve」三条 + 台账存在但无本区时 audit 拒绝。


## 0.8.0 (2026-12-06) — 从「验证门禁」改成「工作流方案」

### 破坏性 / 行为变更（定位重写）
- 用户定调：「这个不是验证门禁，而是整合所有要用到的插件，搭建工作流。每个工作区，
  可以用不同的方案。可以自定义方案，也可以有预设的方案……信息分为全局的，也能分为项目自己的。」
  验证闭环从**面板主体**降为**其中一项能力**（`verification`）。
- 侧栏标签「验证门禁」→ **「工作流方案」**（`sidebar.panellist` 的 `label()`）。
- 面板主体重写为 **工作区 × 方案矩阵**：左列 12 个工作区（名字 + 「方案名 · N 项未兑现」），
  右侧该区的方案来源、能力清单、检查结果、闸门清单。

### 新增
- `lib/scheme.mjs`：声明式方案内核（纯函数，不碰网、不 spawn）。
  - `CAPABILITIES` 5 项：`verification`（要 `VERIFY.md`）、`planning`（要 `agent/plans/`）、
    `memory`（要 `agent/记忆回流.md`）、`taskboard` / `web-search`（标 `global: true`，进程级能力不随区变化）。
  - `resolveScheme(root)` 三层合并 **全局默认 ← preset ← 项目**，逐键记 `sources`（`global` / `project` / `preset:<name>` / `undeclared`）。
  - `checkScheme()` 只算「声明 vs 实况」的差，**不改文件**；未声明的能力一律算通过（不替人决定）。
  - `writeProjectScheme({root, patch})` 只写项目 `agent/workflow.json` 的 `capabilities` / `scheme` 两键；
    围栏：根必须绝对路径且存在、目标必须在根内（`relative` 不含 `..`）、未知能力键拒绝。
- 预设方案文件：`$DSH_HOME/dsh-governance/schemes/default.json`（全局默认，5 项全开）、
  `presets/minimal.json`（只 verification）、`presets/full.json`（全开）。
- 接口：`POST {action:'scheme', workspaceId}`（矩阵 + 该区方案，未选区也回 matrix，200）、
  `POST {action:'scheme-set', workspaceId, patch}`（只透传 workspaceId + patch，**不透传请求体里的路径**）。
- `test/scheme.test.js` 19 项 + `test/scheme-wiring.test.js` 5 项（声明→ask 的接线是真在跑）+ `test/route.test.js` 追加 5 项。

### 修复
- 面板写盘根**只能从宿主台账按 workspaceId 查**（`api.setProjectScheme`），
  不接受请求体给 root——与 `runGate` 的 H1 修复同一原则。
- 渲染期 `state.phase` 为 `loading`/`error` 时提前返回，避免旧代码路径把未定义变量带进 JSX。

### 测试
- 144 项全绿（原 115 + scheme 19 + route 5 + wiring 5）。

> 0.8.1 起为 158 项（见上）。


## 0.7.0 (2026-12-06) — 面板挂到外面 + 验证闭环控制台

### 破坏性 / 行为变更（分层重构）
- **插件不再实现验证闭环判定**（0.7.0 当时）：删除 `lib/gate.mjs`，改为 `lib/runner.mjs` 只 spawn CLI 子进程（`execFile`，异步）。
  用户拍板：「插件调 CLI，但只调不实现……如果 CLI 必须存在，那么 CLI 部分就承担更多的内容。」
  判定层当时回归外部 CLI（`~/src/dsh-gate/lib-gate.mjs`）。现行五个判定子命令又在本包 `lib/gate.mjs`，由 `bin/dsh-gate.mjs` 拉起，见文首。跑闸仍不在宿主进程里执行工作区脚本。
- 去掉 `spawnSync`：原来跑闸会**同步阻塞宿主事件循环最长 120 秒**（评审 P1），现在异步执行，GUI 不卡。
- `runGate` 变 async；路由 `await` 它。子命令白名单增 `approve`。
- `gateRoot` 缺省值从 `process.cwd()`（dsh-web 启动目录，不是任何用户工作区）改为 **null → 拒绝**；
  根只能来自：会话 cwd / `workspaceId` 查宿主台账 / 显式 `gateRoot`（评审 H1）。

### 修复（2026-12-06 两轮安全评审）
- **H2** `script=<绝对路径>` 逃生口删除；`resolveInRoot` 增加 `realpathSync` 二次校验，堵住「工作区内软链接指向外部脚本」。
- **M1** `plan`/`verify` 路径围栏（拒绝对路径、`verify` 必须在 `agent/verdicts/` 下）；`plan` 不再回显退役约束原文（只报第 N 条）。
- **M2** `audit --all` 插件侧默认拒绝（需 `config.allowAuditAll===true`）；输出只给工作区目录名不给绝对路径。
- 低危：Host 空串不再算回环；`cmdVerify` 坏 JSON 走红灯不再抛异常（跑在宿主进程里）。
- 闸门名限定 `^[A-Za-z][A-Za-z0-9_-]*（会被拼进 verdict 文件名）。
- 判定口径统一到 `lib/verify-md.mjs`：`readGates`/`verdictTimes`/`isQualifiedVerdict` 只有一份实现，
  `pass: 1` 这类伪造 verdict 在 ask 侧与 audit 侧口径一致。

### 新增（人审闸）
- 闸门脚本首次执行需人审 hash：CLI `dsh-gate approve <name>` 写入 `agent/gate-approvals.json`。
  当时执行闸门要带环境变量 `DSH_GATE_APPROVED=<hash>`。现行推荐值和人审记录都是 `{ "<gate>": { hash, approvedAt } }`，不再用这个环境变量，见文首。脚本改过即红灯。
- 插件路由**不暴露 approve**（否则通道能自己批准自己）；`approvedHash` 只接受 16 位 hex 并原样转给 CLI。

### 面板（挂到「外面」，2026-12-06 用户要求）
- 入口从「设置 → 内置插件 → 治理环」移到与 xdpool / mnemon / taskboard 相同的位置：
  注册 `main`（主视图整页）+ `sidebar.panellist`（左侧栏行，order 70，盾牌+对勾图标）；
  设置页标签保留，不影响外面入口。
- 面板由「一个开关」扩成验证闭环控制台：人审提醒开关、本区闸门清单（VERIFY.md）、
  每个闸门的批准状态与脚本 hash、运行闸门按钮、上次运行输出、提醒规则说明。
- 新增只读接口 `POST {action:'info', workspaceId}` → `{gates, pending, approved, cli}`；
  数据来自 `lib/cli-status.mjs`（只读 `agent/gate-approvals.json` 与 VERIFY.md，**不执行任何脚本**），
  算出的 hash 与 CLI 侧一致（实测 work-flow：`docs-index-sync` d034fb08178e5254、`plugin-manifest` 436452aad5f01287）。
- **面板永远不能批准自己**（0.7.0 当时）：「运行闸门」只在已批准时可用；未批准时按钮是「复制 approve 命令」，
  只把 `dsh-gate approve <name>` 放进剪贴板。这个按钮后来拿掉了。现行人审是闸门行「确认批准」，见文首。

### 测试
- 108 项全绿（原 100 项 + 人审令牌转发 2 + 路由/安全回归）。


## 0.4.1 (2026-12-06)

### 变更
- 修复 `evaluateAsk` 签名不一致：`lib/policy.js` 已新增 `root`/`verifyEnabled`/`now` 参数，但 `index.js` 传参处、README 与调用点需同步核对（签名统一后重启生效）。
- 提升版本号以便从 `/dsh-governance` 路由的 `version` 字段确认「进程已加载新代码」（盘上新 ≠ 进程新）。

### 测试
- 100 项全绿。

## 0.4.0 (2026-12-06)

### 变更（新增：验证闭环并入本插件）
- 并入原独立 CLI `dsh-gate` 的判定语义（`lib/verdicts.js`）：交付动作（`git commit/push`、`dsh-gate`、`taskboard_move→in_review`、`taskboard_execution_report`）触发前检查本工作区。
  - 无 `VERIFY.md` → ask「先 `dsh-gate init`」；
  - 有 `VERIFY.md` 但近 6 小时内无合格 verdict（`pass===true` 的 `agent/verdicts/*.json`）→ ask「交付前先跑闸」。
- 工作区路径取自 `exec.agent.session.header.cwd`；拿不到就不判定（宁漏勿误伤）。
- 仍是 **ask，不是自动拒绝**：批准即放行，漏匹配只等于没问——与 0.2.0 的哲学一致。
- 验证闭环判定排在既有三条（高危命令 / 写全局配置 / 收尾三件）**之后**，不遮蔽更高危提醒。
- 设计动机：用户只想要一个插件承载程序强制约束，不再维护独立 CLI 与插件两套入口。

### 修复
- 「交付动作」识别从词边界改为**命令位置**（行首、或 `;|&(` 之后），`echo git commit`、`grep "git commit"` 不再误判；支持 `sudo`/`env`/`FOO=1` 前缀。

### 测试
- **100 项全绿**（原 75 + `test/verdicts.test.js` 20 + policy 接入 5）。
- 沙盒测试在 `os.tmpdir()` 造工作区，不碰真实区。

## 0.3.3 (2026-12-04)

### 修复
- **设置面板一直 404（I-37）**：`webServer` 服务由宿主在装配后期才 `provide`，而本插件
  的 `apply` 跑在它之前。原实现只在 apply 时用 `ctx.reflect.get('webServer', false)`
  探测一次，必然拿到 `undefined`，于是每次都走「宿主未提供 webServer」分支——日志里
  那句告警就是它，路由从未挂上，面板点开就是 HTTP 404。
- 改为服务晚到时的延迟注入：探测不到就 `ctx.inject(['webServer'], cb)`，由 cordis 在
  服务就绪后回调挂路由；dispose 时一并拆掉注入 fiber 与路由。不轮询、不设定时器。
- 顺带把路由挂载抽成幂等的 `mountRoute()`，避免「探测到了 + 延迟回调」双挂。

**测试**：74 → 75（新增 1 条，先红后绿）。

## 0.3.2 (2026-12-04)

### 修复
- `package.json` 补上 `exports["./client"]`（以及 main/locale/icon/package.json 映射）。0.3.1 声明了 `dsh.client.platform: web` 且有 `client.js`，却完全没有 `exports`；宿主 `@deepseek-ai/dsh-client-modules` 的 `resolveMeta()` 按 `exports["./client"]` 解析客户端 bundle，找不到就让必需的 `modules` 插件无法激活，dsh-web 启动失败并进入 5 秒重启循环。安装插件后的自动重启只是暴露该缺陷，不是 ask 钩子或 profile 配置的问题。
- 新增 manifest 回归测试：声明 web client 时必须导出存在的 `./client` 文件。

**测试**：73 → 74（新增 1 条，先红后绿）。

## 0.3.1 (2026-12-04)

安全评审 gov-review-3 的两轮修复（每条先写失败测试再改实现）。

**HIGH**
- 面板路由从 `/api/dsh-governance` 改挂 `/dsh-governance`（prefix）。宿主的 exact 路由
  优先于 `/api` 的鉴权层，挂在 `/api` 下会让本插件绕过 `dsh-client-connection` 的
  `admit()`，只剩自己那点自防。现在不在 `/api` 命名空间内。
- 三道门缺一即拒：peer socket 回环、Host 头回环（防 DNS rebinding）、POST 必须带
  明确同源 Origin 且 `content-type: application/json`（缺 Origin 的 curl、`Origin: null`
  沙箱 iframe、跨站表单全部拒绝）。此前「缺 Origin 视为同源」，理论上可被同机任意进程
  或 iframe 静默改开关。
- 热重载不再 fail-open：改为「新 apply 先拆旧实例、再注册」，注册失败清理半成品并抛出，
  不会留下「已置位但没钩子」的状态；重复 apply 不叠加钩子。

**MEDIUM**
- 状态文件拒绝跟随符号链接（`lstat` 检查），改为同目录临时文件 + rename 原子写。
- 高危文本匹配补漏：`systemctl mask/isolate/rebooot`、`rm/ln/install/truncate/dd/perl -i/node -e`
  写 `cordis.patch.yml`、`$( … )`/反引号/进程替换/`find -exec`/`xargs` 里的内层命令、
  `/usr/bin/git`、`env … git`、`sudo git`、`git -C/--no-pager` 等包装形式。
- 文案与实现对齐：只提示 `cordis.patch.yml`，不再宣称覆盖 `AGENTS.md`。

**测试**：64 → 72。

# Changelog

## 0.3.0 (2026-12-04)

### 新增
- **设置面板**：`设置 → 内置插件 → 治理环`，显示运行状态并实时切换 askEnabled（`client.js` + `slots` 注入 + `icon.svg` + `locale/`）。
- **HTTP 路由** `/api/dsh-governance`：GET 读状态、POST 改布尔开关；同源校验、只接受布尔、无其它方法。
- **状态持久化**：`$DSH_HOME/dsh-governance/state.json`（0600），人改过的开关优先于 `cordis.patch.yml` 默认值，重启后仍生效。

### 变更
- `apply()` 启动时异步读一次状态文件，不阻塞挂载。
- 路由注册失败只告警，不影响 ask 钩子。

### 测试
- 44 项（原 27 项 + 配置持久化 6 项 + 路由/同源/方法 11 项）。

## 0.2.0 (2026-12-03)

### 变更（破坏性：方案从 guard+verdict 改为仅 ask）
- 移除 `ctx.tools.guard()` 自动拒绝与 verdict 放行。原因：四轮安全审计发现文本匹配可系统性绕过、verdict 可伪造，自动拒绝会给出「已拦截」错觉。
- 仅保留 `tools/pre-execute` → `ask`（升级人审）。
- 经用户批准采用此方案（LEDGER D-8）。

### 修复（审计后加固）
- 命令文本归一化：变量展开、引号剥离、换行/分号压空格、`base64 -d` 解码。
- 参数提取分两类：命令字段（command/text/script/code）与写入路径（file_path/path/target）。
- 只读工具、`echo`/`printf` 字面说明、注释行不再误报。
- 数组型命令参数也召回。
- 27 项测试。

## 0.1.0 (2026-12-03)

- 初版：guard + verdict + ask 三件（后被 0.2.0 取代）。
