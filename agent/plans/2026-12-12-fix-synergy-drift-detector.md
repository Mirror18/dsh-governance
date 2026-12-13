# 计划：修正「全局配合」面板的 4 处误报漂移（修检测器，不改宿主配置）

## 背景

用户请求（m04337）：「将全局配合中，漂移的内容，都给治理回来」，经确认选「修检测器」——让 dsh-governance 的蓝图/判定认识真实 profile 的 `config:` 嵌套与真实补丁版本，使面板如实显示无漂移；不改宿主 profile 配置值。

LIVE 诊断（curl POST `{"action":"stitch-diagnose"}`）显示 driftCount=4，逐项根因：

1. **dsh-mnemon（5 项全 missing）**：真实 profile 的 `mnemon` 块把 5 个键都放在 `config:` 下；`classifyConfig` 用 `readPath(block.tree, cfg.key)` 只读块顶层，不回退 `config.`+key。且两处推荐值形状过期：`idleReview` 推荐 `{mode:'silent',trigger:'spawn'}` 实际是 `{silent:true,provider:'spawn',...}`；`memoryView` 推荐标量 `'default-three-tier'` 实际是 `{strategyTypeId:'default-three-tier',...}`。
2. **dsh-taskboard**：`isolation` 的台账键实为 `defaultIsolation:'worktree'`，`pick('isolation')` 读不到 → unreadable；`turnErrorCapture` 与 patch 写死旧 `dsh-taskboard@0.10.1.patch`，真实登记 `0.10.4`（pnpm-workspace.yaml + 文件均在）。
3. **dsh-streamfold**：蓝图虚构 `pinPrompt` 键（真实插件 cordis.patch.yml 只有 `insert`）；写死旧补丁 `0.7.14`，真实为 `0.7.15`。
4. **dsh-bws**：蓝图虚构 `injectionMode` 键（真实插件无此键，bws 设计中就走 bws_run 环境变量注入）。

## 目标

把 4 个误报漂移全部消掉（driftCount → 0），且判定如实：能核对的按真实结构核对并断言 match；无法从配置核对的标为不可比（matches:null），不伪装成 match，也不再计入漂移。不改宿主 profile 任何配置值、不新增/覆盖补丁文件。

## 目标文件

- `lib/services/stitch-sync.js`：`classifyConfig` 增加 `config.` 回退；两处形状归一（`idleReview` / `memoryView`）；带 `advisory` 标记的蓝图项返回不可比行（matches:null）。
- `lib/services/stitch-blueprint.js`：`pinPrompt` / `injectionMode` 两项加 `advisory:true` + 说明；补丁版本 `0.10.1`→`0.10.4`、`0.7.14`→`0.7.15`（含 turnErrorCapture 的 file 与 patch 条目）。
- `lib/services/outside-recs.js`：`readLedgerValues` 增读 `defaultIsolation`；isolation 分支改读它并更新说明；turnErrorCapture 读 `0.10.4`；`loadSitePatches` 默认行改 `0.10.4`/`0.7.15`。
- `test/stitch-ecosystem.test.js`：更新夹具/断言到新语义（config 嵌套、新补丁版本、advisory 不可比、defaultIsolation）。
- `test/panel-contract.test.js`：如需要，锁住 advisory 行不计漂移的契约。

## 验证

```bash
cd /home/mirror/src/dsh-governance && node --check lib/services/stitch-sync.js && node --check lib/services/stitch-blueprint.js && node --check lib/services/outside-recs.js
cd /home/mirror/src/dsh-governance && npm test
# 实时判据：诊断接口 driftCount 归零
curl -s -X POST -H 'Content-Type: application/json' -H 'Origin: http://127.0.0.1:3080' --data '{"action":"stitch-diagnose"}' http://127.0.0.1:3080/dsh-governance | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s);console.log('driftCount=',j.driftCount,'profileReadable=',j.profileReadable)})"
```

判据：语法检查通过；`npm test` 全绿；部署后 `stitch-diagnose` 的 driftCount=0、profileReadable=true，且 4 个插件的每一项 matches 为 true 或 null（无 false）。

## 明确不做

- 不改宿主 `~/.dsh/profiles/web/cordis.patch.yml` 的任何配置值。
- 不改 dsh-taskboard 台账、不生成/覆盖补丁文件、不升版本号（同版本覆盖）。
- 不改前端面板渲染逻辑（本轮只动检测器的数据）。
