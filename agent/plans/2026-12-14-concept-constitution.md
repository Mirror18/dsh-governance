# 前置计划：治理环概念宪法（never 立场与生态/记忆/sole 边界）

## 目标

把 2026-12-14 三路代码审查发现的治理环概念断裂，固化成一份现行有效的概念宪法文档，
作为后续 B（never 死锁实现）、A（轻修复）两张卡的判据来源。只写文档与索引，不改宿主代码、不碰审批机制实现。

## 目标文件

1. `docs/解释/治理环概念宪法-2026-12-14.md`（新建）——Diátaxis explanation 层，五个主题：
   - §1 never 审批策略下验证闭环的立场：写成可判定规则（fail-open / fail-closed / 声明不支持三选一的条件与阈值），
     带源码锚点 `lib/policy.js:85-103`、`lib/verdicts.js:110-149`、`index.js:434-441`、`verify-md.mjs:156-173`。
   - §2 生态模型：从静态清单（`PLUGIN_CATALOG` 29 项 / `WORKFLOW_PLUGINS` 11 正则 / `needed.gap=0`）
     升级为插件自报能力注册表 + 冲突检测；给出 owner→能力映射与"孤儿插件/多主人"判定口径。
   - §3 记忆治理边界：只读诊断 mnemon、不写 mnemon 文件；与 `scheme.mjs` 只读共享设施口径统一；
     标注 `memory-governor.js:216-294` 直写为待废止行为。
   - §4 sole owner 统一：联网收敛为 `@liustack/modsearch` 唯一 owner；清 `dsh-deja` 过时快照
     （`capability-map.js:40,53`）；`dsh-plugin-rea` 不占检索 owner。
   - §5 信任根：人审 hash 移出工作区或签名的判定口径；`cmdVerify` 只校验判据 hash、
     免 ask 校验三项（判据 hash + 人审 hash + 时间窗）的分叉讲清。
   每节含：现状事实（文件:行号）、概念立场、可执行判据、验收方式；禁用"应该/可以"式无判据散文。
   文首声明与现有三篇概念文档的关系（一致或 supersede 哪条）。

2. `docs/解释/README.md`——在"核心架构与演进"表顶部新增本宪法文档索引行。

## 不改的文件（边界）

- 不改任何 `lib/**`、`index.js`、`client.js`、`test/**` 宿主代码（那是 B / A 卡的活）。
- 不改 `/home/mirror/work-flow`（滞后旧检出）。
- 不改 profile、不改审批策略。

## 验证

1. `dsh-gate plan agent/plans/2026-12-14-concept-constitution.md`（exit 0 才动手）。
2. `npm test` —— Fail 0（本卡不碰代码，回归确认）。
3. `dsh-gate gate docs-index-sync` —— 新文档必须已入 `docs/解释/README.md` 索引，否则红灯。
4. `dsh-gate gate plugin-manifest` —— 入口/exports 未动，应 PASS。
5. `dsh-gate gate verdict-reflow` —— 记忆回流无新增红灯则应 PASS。
6. `dsh-gate verify agent/verdicts/<最新>.json` —— 判据未失效。
7. 结构自查：五个主题各成节、never 立场为可判定规则、无无判据散文段。

## 交付

- 完成并自验后本地 git commit（不 push）。
- 若 never 策略下 git commit 被治理环 ask 硬拒，按红灯纪律原样上报命令/退出码/stderr，
  判断权交回委托人，不自行绕过（此现象本身是 B 卡要解决的问题）。
