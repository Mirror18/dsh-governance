# 前置计划：治理环面板信息架构重排（数据驱动基线对齐）

## 目标

按用户 2026-12-15 拍板，重做治理环面板（client.js）的**信息展示逻辑**，不是加卡片：
- 名字雅致：四区命名 定盘星 / 人与关口 / 各安其位 / 全景护栏图，诊断收进「溯源匣」；
- UI 有实际治理能力（可点选、可治理），复用既有动作，不新增后端写/跑脚本能力；
- **核心新功能：基线对齐**——AI 做事越久风格越偏，必须有基线做对齐；
- 新环境可一键快速搭建（复用 applyArchitecture）；
- **数据驱动，不硬链接写死**：判据从文件/配置读，面板按 drift[] 通用渲染。

## 目标文件

1. `lib/baseline.js`（新增，纯只读）：`buildBaselineReport({ workspaces, globalArch, capability, config })`。
   - 从**已算好的事实**（各区的 arch / method / docsSource / signals、全局 fingerprints、capability 诊断）比对「声明基线 vs 实况」，产出 `drift[]`。
   - 每条 drift 字段固定：`{ id, kind, title, baseline, actual, anchor, severity, fix }`；`fix = { action, label, workspaceId? }`，action 只能是既有动作名（`arch-dispatch` / `arch-apply` / `gate-approve` / `gate` / `stitch-diagnose`），面板据此渲染对齐按钮，**不新造后端能力**。
   - kind：`setup`（S0 未搭建）、`method`（声明方法 vs 目录指纹不符）、`gate`（闸门待审/欠账）、`verdict`（无 6h 合格 verdict）、`owner`（能力孤儿/多主人/缺位）。
   - 纯函数、不读文件、不 spawn、不读凭证；数据由调用方注入，便于单测。

2. `index.js`：`archInfo` 返回新增 `alignment: buildBaselineReport({ workspaces, globalArch, capability: buildCapabilityMap(...), config: readGlobalArchConfig? })`。复用已读数据，不新增路由（攻击面不变）。同一函数只调一次。

3. `client.js`（重排，不删功能）：
   - 头部三条 lead 改为四区导览语（定盘星/人与关口/各安其位/全景护栏图）。
   - 全局视图按四区组织：
     - **定盘星**：一句定位 + 三层分工 + 「基线对齐」drift 列表（按 `info.alignment.drift[]` 通用渲染，每条带 fix 按钮）+ 新环境一键搭建入口。
     - **人与关口**：posture 说明、待审闸门、人审 hash、6h verdict 窗、红灯回流——把 gateCard 的人审部分与 posture 归到一起。
     - **各安其位**：coopCard + capabilityCard（冲突检测视图：孤儿/多主人/缺位），砍掉"其余依赖 dump"的视觉权重（移入溯源匣）。
     - **全景护栏图**：每区一行（阶段/方法/闸门/verdict/待审）的矩阵，点行切换工作区。
   - **溯源匣**：`<details>` 收纳 rulesCard / injectionsCard / cacheCard / sharedCard / pluginCard 的"其余依赖" / 全局 JSON——数据不删，降视觉权重。
   - 工作区视图保持不变（本区护栏详情 + 待审横幅 + 闸门），仅文案对齐新命名。
   - 所有对齐按钮复用既有 handler（dispatchArch/applyArch/approveGate/runGate/refreshCoop），不新增 callApi action。

4. `test/baseline.test.js`（新增）：drift 各 kind 的判定；fix.action 白名单；纯函数无副作用；空事实返回空数组。
5. `test/panel-contract.test.js`：更新被改动的断言（四区命名、溯源匣、基线对齐卡、复用既有 action），保留未变的契约。
6. `test/capability-map.test.js` 若有 contract 受影响则同步。

## 不改的文件（边界）

- 不改判定逻辑（onPreExecute / posture 适配 / runGate / route actions）。
- 不改 host、profile、审批策略、旧检出。
- 不碰他人持有的看板卡。
- 不新增后端写/跑脚本/读凭证能力；面板对齐按钮只触发既有动作。

## 验证

1. `dsh-gate plan agent/plans/2026-12-15-panel-ia-redesign.md` exit 0 才动手。
2. 测试驱动：先写失败测试（baseline + panel-contract）→ 实现 → `npm test` Fail 0。
3. 三闸：docs-index-sync / plugin-manifest --force；verdict-reflow 用 `node agent/gates/verdict-reflow.mjs` 直跑。
4. `dsh-gate verify agent/verdicts/<最新>.json`。
5. 面板改动做无上下文只读安全评审（subagent 找授权绕过/身份降级/判断分叉/XSS/TDZ）。
6. `dsh-dev dsh-governance` 重装 + 延时重启；浏览器刷新治理环面板，确认四区呈现、基线对齐可用、console 无报错。

## 交付

- 本地 git commit（不 push）。
- 看板卡 t-mxndpovi-ga1l4k 追加评论记录；状态保持 in_progress，done 由用户确认。
