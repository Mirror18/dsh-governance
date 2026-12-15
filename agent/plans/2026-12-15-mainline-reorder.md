# 前置计划：治理环面板主线重排（2026-12-15）

## 目标

按插件主线定位（元层整合器：盘能力 → 定工作流 → 配插件 → 看落点）重排治理环全局视图的信息架构。
本轮为**低风险纯 UI 重排**：只改 client.js 的展示层与 `test/panel-contract.test.js` 的契约断言，不改判定层、不改后端路由、不改 gap 口径、不新增任何写/跑脚本能力。

用户原话（m00034）：「那么按照这个插件的主线方向。再进行优化」；前一轮确认（m00085）选「主线重排（推荐，低风险）」。

## 目标文件

- `/home/mirror/src/dsh-governance/client.js` —— CSS 加一个主线容器样式；新增一个复用现有 `capabilityCard` 的主线锚点条；调整 header 导览文案；重排 globalView 子节点顺序。
- `/home/mirror/src/dsh-governance/test/panel-contract.test.js` —— 更新受影响的全局视图顺序断言，新增主线锚点的契约断言，保留「能力地图只读、三问齐全、收进溯源匣数据不删」的既有约束。

不改：`lib/capability-map.js`、`lib/baseline.js`、`index.js`、`lib/route.js`（判定与后端零改动）。

## 具体改动

1. **三问提到主线首位（仍只读）**：把现有 `capabilityCard` 从 traceBox 里取出，作为 globalView 的第一张一级卡，并加 `data-accent` 强调；三问内部（① DSH 内置 / ② 插件可提供 / ③ 最终需要）原样保留，卡片内不出现 `action:` / `workspaceId` / `disabled:`（维持只读契约）。traceBox 不再包含 capabilityCard，但保留 rulesCard/injectionsCard/cacheCard/sharedCard/pluginCard，数据不删。
2. **主线锚点导航条**：在 header 的 govx-lead 里把第三格从「各安其位 · 全景护栏」升级为主线索引（盘能力→定工作流→配插件→看落点），并在 govx-sub 补一句主线说明。只改文案/说明，不动结构判定。
3. **四区重排**：globalView 子节点顺序改为：`capabilityCard`（盘能力/定工作流）→ `coopCard`（配插件）→ `northStar`（定盘星/基线）→ `postureCard`（人与关口）→ `guardMatrix`（全景护栏/看落点）→ `globalCard` → `lastCard` → `traceBox`。
4. **契约测试同步**：更新 panel-contract.test.js 中受影响的顺序断言（`northStar < postureCard < coopCard < guardMatrix < globalCard`、`capabilityCard 收进 traceBox` 两处），改为新顺序；新增断言锁定「能力地图是一级卡且不再是 traceBox 子节点」「主线四段文案齐全」。所有只读/不写入断言保留。

## 验证

```bash
# 1. 前置计划闸（本文件）
cd /home/mirror/src/dsh-governance && dsh-gate plan agent/plans/2026-12-15-mainline-reorder.md

# 2. 单元测试全绿（Fail 0）
cd /home/mirror/src/dsh-governance && npm test

# 3. 本区验证闭环（never 策略：跑闸产 verdict + verify 判据，不依赖人审 hash）
cd /home/mirror/src/dsh-governance && dsh-gate gate docs-index-sync --force
cd /home/mirror/src/dsh-governance && dsh-gate gate plugin-manifest --force
cd /home/mirror/src/dsh-governance && dsh-gate gate verdict-reflow --force
cd /home/mirror/src/dsh-governance && dsh-gate verify agent/verdicts/<最新>.json
cd /home/mirror/src/dsh-governance && dsh-gate audit

# 4. 重装 + 延时重启 + 判据验收（host 侧改动）
bash ~/.dsh/skills/dsh-plugin-dev/bin/dsh-dev dsh-governance --verify '面板全局视图首卡为能力地图三问，四区按主线重排'
```
