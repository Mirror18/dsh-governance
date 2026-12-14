# 2026-12-14 锚点误报修正 + 删除 work-flow AGENTS.md 里与全局重复的跨项目段

用户 m01259 回「1」：执行上一轮建议 ①「删 work-flow / docs-zmt AGENTS.md 里和全局重复的跨项目段（零风险，省 1–2K tok）」。

## 背景与取证（先于改动）
- 上一轮的 5 类「重复主题」里，**docs-zmt 的两条是误报**：它的 AGENTS.md 讲的是内容仓库自己的「知识层 / 执行层 / 协议层 / 记忆层」四层与「交付前自问」，与插件的「判定层 / 触发层 / 执行层」三层分工、「交付动作需先验证」不是同一概念。误报来自单字词锚点（`执行层`、`交付前`）。
- 真重复只有「全局 `~/.dsh/AGENTS.md` ↔ `/home/mirror/work-flow/AGENTS.md`」5 条。
- 纪律约束：全局规则「记忆按工作区隔离：不跨区写文件」→ **不动 docs-zmt**（非本会话工作区）；只改当前工作区 work-flow。

## 目标
1. `lib/injections.js`：`TOPIC_ANCHORS` 由「任一片段命中（OR）」改为「组内 AND / 组间 OR（`groups`）」，消除跨领域同名单词误报（`执行层`、`交付前`、`重装`、`工作区隔离` 单独出现不再命中）。`auditRepeated` 命中逻辑同步改。
2. `test/injection-audit.test.js`：先写失败用例钉住误报（内容仓库四层文本 + 「交付前自问」→ 必须 `no`；只出现 `判定层` 无 `触发层/执行层` → 不算三层分工；`判定层+触发层` 同现 → 命中），再改实现。
3. `/home/mirror/work-flow/AGENTS.md`：删掉与全局重复的跨项目段——三层分工表、「交付动作」定义、`dsh-dev`/`systemctl` 重启纪律细节；改为一句指向全局记忆。保留项目特有事实（插件定位、代码导航、判定不在宿主跑、路径白名单、面板不是控制台、安全评审、版本纪律、本区自验命令），并补一条目录事实：宿主实际加载 `~/src/dsh-governance`，`/home/mirror/work-flow` 是滞后检出，改代码改 src。
4. 不动 `~/.dsh/AGENTS.md`（全局跨项目约束的唯一真源，是用户自己的文件，且本次任务是删重复端而不是删真源）。

## 目标文件
- /home/mirror/src/dsh-governance/lib/injections.js
- /home/mirror/src/dsh-governance/test/injection-audit.test.js
- /home/mirror/work-flow/AGENTS.md
- /home/mirror/src/dsh-governance/CHANGELOG.md（追加误报修正与实测口径变化）

## 验证
```bash
cd /home/mirror/src/dsh-governance
dsh-gate plan agent/plans/2026-12-14-injection-anchor-fp.md
node --test test/injection-audit.test.js     # 先红（误报用例）后绿
npm test                                      # Fail 0，基线 432
dsh-gate gate docs-index-sync --force
dsh-gate gate plugin-manifest --force
dsh-gate gate verdict-reflow --force
dsh-gate verify agent/verdicts/<本轮>.json
bash ~/.dsh/skills/dsh-plugin-dev/bin/dsh-dev /home/mirror/src/dsh-governance \
  --verify 'bash /home/mirror/tmp/verify-injection-audit.sh'
```
判据：重载后 `injections` 入口 `audit.repeated` 不再含 docs-zmt（其 label 不出现在任何 `sources` 里），`verdict` 仍为 `yes`（全局 ↔ work-flow 5 条真重复），`partial` 为整数；work-flow/AGENTS.md 体积明显下降且不含「三层分工表 / 交付动作定义 / dsh-dev 命令」原文。

## 明确不做
- 不跨区改 docs-zmt 的任何文件。
- 不删全局 `~/.dsh/AGENTS.md` 里任何一条（那是跨项目真源）。
- 不改 `partial`/截断语义、不改面板渲染、不改 action/权限。
- 不 git commit/push，不把任务移 done。
