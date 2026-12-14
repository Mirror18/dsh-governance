# 前置计划：never 审批策略下验证闭环的确定性 posture

## 目标

按 C 卡概念宪法（`docs/解释/治理环概念宪法-2026-12-14.md` §1）落地 R1–R3：
让治理环在 `approval/policy=never` 下不再"ask 被宿主 reject 成无解硬拒绝"，
而是按 posture 走确定性判定（自动跑闸+red-light 上报，不阻断）。

## 目标文件

1. `lib/posture.js`（新建）——纯函数模块：
   - `resolvePosture({policy, skeletonReady, gateCount})` → `'cooperative' | 'deterministic' | 'unsupported'`
     （C 卡 R1：ask 优先；never 且有骨架有闸门 → deterministic；never 且无骨架/无闸门 → unsupported）。
   - `decideVerification({posture, usableVerdict, ...})` → 决策对象：cooperative 且不可用 → ask；
     deterministic 且不可用 → `{kind:'run-gate', reason}`（触发自动跑闸，不 approve）；
     unsupported → `{kind:'pass-with-flag', flag:'verification: unsupported-never'}`。
2. `lib/policy.js` / `lib/verdicts.js`——`evaluateAsk`/`evaluateVerify` 接入 posture：
   从宿主 `ctx.approval.effectivePolicy(session)` 读策略（在 index.js 注入），
   deterministic 时不再返回 ask，改返回 `run-gate` 指令由调用方执行。
3. `index.js`——`onPreExecute` 读取审批策略并注入 posture；
   对 `run-gate` 决策：在**本会话的工作区根**用 `resolveCliPath()` 跑一次闸门（复用 runner.mjs，
   不新造执行路径），判据失败则原样红灯写入决策 reason，**不阻断**工具调用（return next()）；
   对 `unsupported`：放行并标记。保留 cooperative 下现有 ask + 方向 B 补手逻辑不变。
3b. S3 生产可达（checklist 第5项）：`lib/architecture.js:81-85` 与 `lib/services/architecture.js:77` 的 `deriveLifecycle()` 调用注入 `recentVerdict`——用 `verdictTimes(root).some(t => now - t <= VERDICT_MAX_AGE_MS)` 计算（形状齐全+判据未失效的 verdict 才计入）。加测试断言面板 stage 能到 S3。
4. `test/posture.test.js`（新建）+ 扩展 `test/policy.test.js` / `test/verdicts.test.js` / `test/architecture.test.js`——失败测试先行：
   - 三种 posture 判定逐格测试；
   - never+有闸门+无 verdict → 返回 run-gate 而非 ask；
   - never+无闸门 → pass-with-flag；
   - ask 策略行为不变（回归）。
5. `README.md` / `docs/解释/README.md`——若新增概念需同步说明（仅当确有新增对外口径时）。

## 不改的文件（边界）

- 不改宿主 DSH / profile / 审批策略本身。
- 不改 `/home/mirror/work-flow` 旧检出。
- 不动 A 卡范围（deja 快照 / 探针路径 / 闸门格式统一 / 死代码退役）——那是下一张卡。

## 验证

1. `dsh-gate plan agent/plans/2026-12-14-never-posture.md` exit 0。
2. 失败测试先行：新增 test 先写、先跑出 RED，再改实现转 GREEN。
3. `npm test` Fail 0。
4. `dsh-gate gate docs-index-sync/plugin-manifest --force` + `node agent/gates/verdict-reflow.mjs`（自指闸用 node 直跑）PASS。
5. `dsh-gate verify agent/verdicts/<最新>.json`。
6. `dsh-dev <pkg> --verify '<版本专属判据>'` 重装+延时重启后验收（判据锚定本轮新行为：never 下交付动作不再 ask-rejected）。

## 交付

- 完成后本地 git commit（不 push）——连同 C 卡文档一起解开机审哈希死锁。
- 若验证红灯，原样上报，判断权交回委托人。
