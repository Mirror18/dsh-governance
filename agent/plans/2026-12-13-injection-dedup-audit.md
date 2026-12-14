# 2026-12-13 注入去重与成本体检：增强治理环两张卡

## 背景
用户 m00001：「每次开会话的时候，或者说进行发送任务的时候，会有一个上下文注入。那么这里的是否有重复注入的呢，注入的成本是否合适的」。
用户拍板（m00350）：改 src 提权重装重启；增强现有两张卡（不新建独立视图）；沿用「只标等级、不报 Token 数/额度/账单」口径。

本机取证：
- 生效插件是 `~/.dsh/profiles/web/node_modules/dsh-governance` → 软链到 `/home/mirror/src/dsh-governance`，故必须改 src 再 dsh-dev 重装 + 延时重启。
- 注入卡数据源 `lib/injections.js` 的 `injectionBoard()`（只读/有界/零写盘）；成本卡数据源 `lib/services/stitch-sync.js` 的 `assessCostOverlap()`。
- 逐字行交集：全局 `~/.dsh/AGENTS.md` 与项目 `~/src/dsh-governance/AGENTS.md` 无 ≥25 字相同行；重复是**语义/锚点级**（三层分工表、交付动作定义、npm test 全绿、dsh-dev 延时重启等），故检测用固定主题锚点，不用逐字比对。
- 工作区 AGENTS.md 现只读首行 320 字节，不足以做主题审计，需单独有界读（8KB 上限）用于审计，preview 展示仍保持首行不变。

## 目标
1. `lib/injections.js`：新增纯函数 `auditRepeated(sources)`（导出，接受 `[{label,path,present,text}]`），用固定主题锚点检测「同一主题出现在≥2个注入源」，返回诚实三态 verdict（yes/no/possible：源读不到→possible）+ `repeated[]` + `budget.level`（light/medium/heavy，按注入源字节和分档，只给等级不给占比/Token）。`injectionBoard()` 内部有界读各源后调用，返回值加 `audit` 字段。**仍只读、有界、零写盘、不参与 evaluateAsk/verdict/gate**。
2. `client.js` 注入卡（injectionsCard）：加「重复注入审查」子段，渲染 `injections.audit.repeated` 与整体 verdict 徽标；预算等级只读展示。
3. `client.js` 成本卡（coopCard「哪里在省成本」段）：加一条「注入体量」只读条目，复用 `injections.audit`（同一 globalView 作用域可见，client.js:636），只标等级不报数字。不改 `assessCostOverlap`（避免与 injections.js 重复逻辑）。
4. 测试（TDD）：新建 `test/injection-audit.test.js` 测 auditRepeated 的 yes/no/possible 三态 + budget 分档；`test/panel-contract.test.js` 加两张卡的 UI 契约断言（重复审查段、注入体量条目、只标等级不报 Token 数）。
5. 口径：不写 Token 数、剩余额度、账单、百分比占比；不把「没读到」编造成确定结论。

## 目标文件
- /home/mirror/src/dsh-governance/lib/injections.js
- /home/mirror/src/dsh-governance/client.js
- /home/mirror/src/dsh-governance/test/injection-audit.test.js（新建）
- /home/mirror/src/dsh-governance/test/panel-contract.test.js
- /home/mirror/src/dsh-governance/CHANGELOG.md

## 验证
```bash
cd /home/mirror/src/dsh-governance
dsh-gate plan agent/plans/2026-12-13-injection-dedup-audit.md
npm test                              # fail 0，pass 不降
dsh-gate gate docs-index-sync
dsh-gate gate plugin-manifest
dsh-gate verify agent/verdicts/<本轮新>.json
dsh-gate audit
bash ~/.dsh/skills/dsh-plugin-dev/bin/dsh-dev /home/mirror/src/dsh-governance   # 重装 + 延时重启
```
判据：以本区 VERIFY.md 为准——plan/node --test 全绿、闸 PASS、verdict 合格、audit 无新增欠账；重启后面板注入卡显示「重复注入审查」与预算等级，成本卡显示「注入体量」条目，均只标等级不报数字。
只改只读展示逻辑（不碰 evaluateAsk/verdict/gate/action/权限），按 injections.js「展示不是判定」定位，不触发交付前安全评审；若评审认为触及判定再补。

## 明确不做
- 不写 Token 数/额度/账单/百分比占比。
- 不改 assessCostOverlap 判定层（避免重复造逻辑）。
- 不碰 git commit/push，不把任务移 done，不自行执行 dsh-gate approve。
- 不改注入文件本身（AGENTS.md/SKILL.md 只读展示，零写盘）。
