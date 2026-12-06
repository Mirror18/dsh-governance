# 2026-12-06 全局架构层 / 插件联动 / 闸门可改 / 目录指纹

## 背景

0.10.0 已重启生效。用户第 5、6 轮反馈（m01814 / m01846）：

1. 「交付动作人审提醒 这个 dsh 本身就有一套。看功能是否重复，重复就给删了。」
2. 「多一层目录，是全局性架构。也是可以调的，将各个工作区内，重复且不可更改的内容，给放到这里面。」
3. 「闸门么，里面的验收通过条件，其实也算是不同的吧。但是我在页面上却无法修改。」
4. 「项目架构，可以根据程序判断，当前架构是什么样的，每种模式，docs 下的目录，其实是不一样的，所以可以根据这点，来判断是什么样的架构。」
5. 「还可以展示，当前的 dsh，是用了哪些工作流去搭建 dsh，并且里面开启了什么样的配置，才能达到当前各个插件之间的联合使用……并且还能直接在这里进行修改，可以达到的是什么样的效果。这一套描述，可以不固定，后续插件的升级，可能会解决这些问题。我这个插件，充当的就是缝合。所以重点是各个插件之间的联动配合，加上我这个插件的配合补充，达到的效果。」

两个只读调研已经回来：
- agent-2：目录指纹**不能替代** `docs.method`，只能做只读「体检 / 建议器」；返回 `{inferred, candidates, evidence, mismatch, declared}`，声明永远优先。6 种方法里只有 `diataxis` 有可复现目录契约，`kcs`/`story-bible` 是项目私名，`sop`/`code-as-truth`/`freeform` 没有目录层表达。
- agent-1：DSH 原生人审机制与 `lib/policy.js` 的重复度结论（用于决定第 1 点删到什么程度）。

## 目标

- **全局架构层（多一层）**：新增 `~/.dsh/dsh-governance/architecture/config.json`，把各工作区重复且不可按区更改的内容集中：共享设施说明、插件联动配合描述、闸门验收条件目录、方法目录指纹定义。面板里作为左列顶部一个「全局架构」节点，可直接编辑（自由 JSON，描述不固定）。
- **插件联动配合展示**：`cooperation[]` 每条带 `title / plugins / config / effect / gap / stitch`，回答「哪些插件、开了什么配置、怎么联动、达到什么效果、本插件缝了什么」；`stitch` 顶层写「缝合」定位。数据来自全局配置，不写死在前端。
- **闸门验收通过条件可在页面改**：`DEFAULT_GATES` 与 `cleanGateEntry` 增加 `pass`（验收通过条件描述，可带 script）；面板逐闸显示 `pass` 与 `script`，保存到本区 `agent/workflow.json` 的 `docs.gates.add`（复用 H1 写盘围栏）。改脚本会让人审 hash 失效，面板明示。
- **程序判断当前架构**：新增只读 `fingerprint(root)`，规则来自全局配置 `fingerprints`，纯 `exists()`、确定性、可重放；只产出「声明 vs 实况」证据，不改写 `docs.method`。
- **删重复功能**：若 agent-1 判定重复，删面板「交付动作人审提醒」开关卡及对应后端 `set`/askEnabled 路径；不重复则保留并在文档写明边界。

## 目标文件

插件侧 `/home/mirror/src/dsh-governance/`：
- 新增 `lib/global-arch.js`（全局架构层读写 + DEFAULT_ARCH 种子，含 H1 同款写盘围栏）
- 新增 `lib/fingerprint.js`（目录指纹打分器）
- `lib/scheme.mjs`（`DEFAULT_GATES` 加 `pass`、`cleanGateEntry` 接受 `pass`、`resolveGates` 透传、读全局配置覆盖默认）
- `index.js`（`api.globalArch()` / `setGlobalArch()` / `setGatePass()`，`archInfo` 加 `fingerprint`，VERSION 0.11.0）
- `lib/route.js`（新增 `global` / `global-set` / `gate-set` 三个 action）
- `lib/policy.js` + `lib/config.js` + `state.json`（按 agent-1 结论处置人审开关）
- `client.js`（左列「全局架构」节点、联动卡、指纹卡、闸门可编辑、全局 JSON 编辑器、删人审卡）
- `package.json` / `CHANGELOG.md`（0.11.0）
- `test/global-arch.test.js` / `test/fingerprint.test.js` / `test/global-route.test.js` / `test/scheme.test.js` / `test/route.test.js`

全局配置：`~/.dsh/dsh-governance/architecture/config.json`（首次由面板保存创建，缺失时读 DEFAULT_ARCH）。

仓内文档 `/home/mirror/work-flow/`：
- 新增 `docs/解释/全局架构层与插件联动-2026-12-06.md`
- `docs/解释/工作流方案管理器-不是验证门禁-2026-12-06.md`（补 0.11.0 一节）
- `docs/解释/README.md`、根 `README.md` 入口表与目录树、`AGENTS.md`
- `agent/LEDGER.md`（D-38）、`agent/STATE.md`、`agent/记忆回流.md`

## 验证

```bash
cd /home/mirror/src/dsh-governance && npm test
cd /home/mirror/work-flow && node agent/gates/docs-index-sync.mjs && node agent/gates/verdict-reflow.mjs && node agent/gates/plugin-manifest.mjs
cd /home/mirror/src/dsh-governance && node --check index.js && node --check client.js && node --check lib/global-arch.js && node --check lib/fingerprint.js && node --check lib/route.js
cd /home/mirror/work-flow && node scripts/compat-audit.mjs && bash scripts/doctor.sh
```
判据：`npm test` 全绿（含新写盘围栏失败测试）；三闸 exit 0；`node --check` 全 OK；新增/移动文档同步两处 README；`dsh-gate verify` 新 verdict PASS；改了面板路由后做一次无上下文 subagent 安全评审。
