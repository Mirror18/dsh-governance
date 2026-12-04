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
