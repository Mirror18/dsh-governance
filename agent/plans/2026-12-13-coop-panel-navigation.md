# 计划：全局配合面板——能写的写明位置，写不了的给精确导航

## 背景

用户（m05034，中文原话）：「里面大部分都是只能看，业务通过 UI 闭环上，不太可能。其次就是配合管理其他插件的配置，没有做到」。经确认选（m05056）：「能写的就写，写不了给导航」。

实时 `stitch-diagnose`（curl）显示 10 插件全在位、driftCount=0、所有可比项 matches=true——漂移治理已在前一轮完成。本轮解决的是**可用性**：面板把每一项「在哪个文件、能不能写、为什么」倒像调试日志，用户看不懂「去哪里改、怎么改」。

逐项真实落点（已核实）：
- `dsh-mnemon` 5/5：`profile 的 cordis.patch.yml`，`writable:true`——已有「准备写入/确认写入」，保持不变（这就是「能写的就写」）。
- `dsh-taskboard`：`allowClaimFromLinkedRoots` / `isolation` 落在 `~/.dsh/dsh-taskboard.json`（**就是看板自己的任务台账，外部写会抢写**）；真实写入口是任务看板的「设置 → 看板设置 → 通用设置」，i18n 中文标签：`从关联工作区根目录认领` = `允许/禁止`、`默认执行隔离`，保存按钮「保存设置」。`turnErrorCapture` 落在补丁文件，蓝图无正文。
- `dsh-gate`：`architecture` 是 CLI 在位性（不是配置键，已有「准备安装」）；`approvalToken` 是各区 `agent/gate-approvals.json`（已有工作区闸门行「确认批准」）。
- `dsh-streamfold`：`pinPrompt` 是 advisory（内建行为，非键）；补丁已登记。
- `dsh-bws`：`injectionMode` 是 advisory（内建行为）。
- 其余 5 插件无配置项。

## 目标

1. 每一个「面板写不了」的配置/补丁行，都带一个明确的 `navigate` 导航对象：`{ label, text }`，告诉用户**去哪个 UI、点哪里、改什么名字**；区分「设置面板可改」「升级插件更新补丁」「内建行为无需改」三类，不再只丢一句 `writeBlock` 技术说明。
2. 面板把 `navigate.text` 渲染成醒目的一行「去哪改：…」，让只读项从「看不懂的日志」变成「照着做就能改」。
3. 可比且 `writable:true` 的行保持现有写入闭环；advisory 行明确「内建行为，无需改」，不制造焦虑。
4. 不写台账、不生成补丁、不改宿主配置、不升版本号（同版本覆盖）、不引入第三方依赖。

## 目标文件

- `lib/services/outside-recs.js`：
  - `classifyOutsideConfig` 的 `allowClaimFromLinkedRoots` / `isolation` / `turnErrorCapture` / `architecture` / `approvalToken` 分支：给返回的每行加 `navigate: { label, text }`。
  - `classifySitePatch`：补丁行加 `navigate`（指向「升级 dsh-taskboard / dsh-streamfold 插件」）。
  - 保留所有 `writeBlock` 原文（测试锚点依赖它），`navigate` 是新增、不是替换。
- `lib/services/stitch-sync.js`：`classifyConfig` 的 advisory 分支加 `navigate: { label: '无需改', text: '…内建行为…' }`。
- `client.js`：配置行渲染（约 1379-1387）与补丁行渲染（约 1388-1394）之后，若 `c.navigate` / `p.navigate` 存在，渲染「去哪改」行（复用 `govx-hint`，前面挂一个 `govx-pill` 或 kicker 让眼睛抓得到）；CSS 若需要加一条 `.govx-nav` 样式。
- `test/stitch-ecosystem.test.js`：给现有夹具断言加 `navigate` 存在性与关键中文（看板设置、通用设置、升级插件、内建行为）。
- `test/panel-contract.test.js`：锁住面板渲染「去哪改」与 navigate 字段。
- `CHANGELOG.md`：加一条本轮记录（版本号不变）。
- `agent/记忆回流.md`：若出现红灯按症状/原因/修正回流。

## 验证

```bash
cd /home/mirror/src/dsh-governance
node --check client.js && node --check lib/services/outside-recs.js && node --check lib/services/stitch-sync.js
npm test
dsh-gate plan agent/plans/2026-12-13-coop-panel-navigation.md
```

部署（同版本覆盖）：`bash ~/.dsh/skills/dsh-plugin-dev/bin/dsh-dev dsh-governance`（测试绿才继续），15s 延时 timer 重启 dsh-web。部署后核对：
```bash
curl -s -H 'Origin: http://127.0.0.1:3080' -H 'Content-Type: application/json' \
  -d '{"action":"stitch-diagnose"}' http://127.0.0.1:3080/dsh-governance \
  | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s);let n=0;for(const d of j.diagnoses)for(const c of (d.configs||[]))if(c.navigate)n++;console.log('driftCount=',j.driftCount,'navigable rows=',n)})"
```

判据：语法检查通过；`npm test` 全绿（基线 369）；`dsh-gate plan` exit 0；部署后 `stitch-diagnose` 的 driftCount 仍为 0，且只读/补丁/advisory 行都带 `navigate`（navigable rows ≥ 8）。

## 明确不做

- 不改 `~/.dsh/dsh-taskboard.json`（看板台账，外部写抢写）。
- 不改 `~/.dsh/profiles/web/cordis.patch.yml` 的任何值（本轮不动真实配置）。
- 不生成/覆盖补丁文件、不改 AGENTS.md、不执行 npm install -g。
- 不升版本号（0.13.0 同版本覆盖）、不改后端 route 结构（只扩 diagnose 返回字段）。
