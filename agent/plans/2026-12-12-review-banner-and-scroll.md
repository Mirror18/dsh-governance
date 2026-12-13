# 计划：治理环面板待审审批显眼化 + 消除审批后跳回顶部

## 背景

用户反馈（m03960）：能力地图上线的同一轮，「治理环面板里审批不明显」——待审闸门藏在工作区视图下方的闸门行里，要点开才看到；且「点击后自动跳转到最上面，很影响体验」。经确认指的是治理环面板的闸门批准。

根因定位（已查源码）：
- 审批入口只在 `gateRow`（client.js:1074-1088）和「清单外」行（client.js:1185-1192）的 `govx-review` 里，埋在工作区视图中下部；statusBar 的「人审 待审 N」（client.js:1530-1533）只是只读标记，不可点。
- 跳顶：`approveGate`/`runGate` 等动作后调用 `await load(state.selected)`（client.js:335/365/376/431/461/586），而 `load()` 开头把 `phase` 切成 `loading`（client.js:268），组件早退成「正在读取治理环…」小页面（client.js:589-592），`.govx-page` 滚动容器被卸载重建 → scrollTop 归零，刷新完从顶部开始。

## 目标

1. 待审审批**显眼**：工作区视图顶部新增醒目「待你批准的闸门」横幅，列出每个待审闸门名 + 哈希 + 直接可点的「批准」按钮，打开面板即见，不必翻到闸门行。
2. 动作后刷新**不跳顶**：`load` 增加 `silent` 模式，动作后局部刷新不切 `phase:'loading'`、不清空 `info`，保持 `.govx-page` DOM 节点与滚动位置。

## 目标文件

- `~/src/dsh-governance/client.js`：新增 CSS `govx-review-banner`；Panel 内 `load(which, opts)` 支持 silent；动作后 `load(..., {silent:true})`；新增 `reviewBanner` 置于 workspaceView 顶部。
- `~/src/dsh-governance/test/panel-contract.test.js`：新增契约测试——横幅存在于 workspaceView 且排在 statusBar 前、横幅按钮直调 approveGate；silent 刷新与 loading 分支分离、动作后刷新传 silent。

明确不改：后端 route.js / index.js（无新动作、无路由变更）、package.json 版本号（纯 UI 修正，不升版本）、任何配置文件。

## 验证

```bash
cd /home/mirror/src/dsh-governance && node --check client.js
cd /home/mirror/src/dsh-governance && npm test
```

判据：`node --check` 通过；`npm test` 全绿（含新增横幅与 silent 契约用例）。
部署：实测同版本覆盖安装（dsh-dev --no-restart 重装 + 延时重启），用浏览器登录 GUI 验证：待审横幅在顶部可见、点批准后面板停在原滚动位置不回顶。

## 明确不做

- 不改后端判定逻辑、不动闸门哈希与批准写入语义。
- 不做全局视图的审批（全局不可用批准，保持现状）。
