# 计划：视图分离、识别规则只读、闸门分层、全局注入展示（D-39）

## 背景

用户 m02544 在 0.11.0 落定后给出四条新反馈：

1. 「针对共有，并且各个工作区没办法更改的，在工作区内就不显示了。」
2. 「知识库架构识别的，就不让改[规则]了，只让能看，格式是适合人类阅读的，毕竟是用我们自己的知识库架构创建的，所以修改识别条件，其实没得用。」
3. 「闸门的编写，可以参考 agents.md 的写法，项目一份，根目录有一份总的分层的，并且跟项目的是一致的。也就是分通用性和各自项目自定义的。」
4. 「那么其实也可以展示 agents.md 和 skills 的。这里的调整，都能影响实际的项目。」

即：把面板按「全局节点 / 工作区节点」彻底分开——共享且不可改的内容只出现在全局节点；
识别规则降级为只读人类可读；闸门按「通用（根目录总表，与项目一致）」+「本区自定义」分层；
补一张全局注入（AGENTS.md / skills）展示卡。另需收 agent-3 安全评审结论并处置。

## 目标

- **视图分离**：`sharedCard` / `pluginCard` / `globalCard` 只在「全局架构层」节点显示；
  工作区视图只保留「本区架构 / 目录指纹（只读）/ 本区闸门（分层）」。修掉当前
  client.js 里 `isGlobal ? null : globalCard` 导致全局卡泄漏进工作区视图的问题。
- **识别规则只读**：`fingerprints` 不进入可编辑 JSON；`writeGlobalArch` 在服务端强制
  回填内置 `DEFAULT_ARCH.fingerprints`（客户端传什么忽略什么）；面板单独一张
  「人类可读」卡（方法名 → 认哪些目录 / 别名 / 辅助文件，散文式），注明「随本仓知识库
  架构内置，改识别条件没用」。
- **闸门分层**：全局视图显示「通用闸门（根目录总表）」= `DEFAULT_GATES` + `gatePasses`，
  只读；工作区视图把 `effectiveGates` 按 `source` 分两组——`source!=='project'` 为
  「通用（与根目录一致，只读）」，`source==='project'` 为「本区自定义（可编辑 pass，
  可新增）」。`setGatePass` 只写本区 `docs.gates.add`，不再把通用闸门误转成自定义。
- **全局注入展示**：新增 `lib/injections.js` 有界只读——全局 `~/.dsh/AGENTS.md` 预览、
  `~/.dsh/skills/` 下每个 skill 名与描述、各工作区自己的 `AGENTS.md` 是否存在；
  全局视图加一张卡，写明「这些每会话注入，调整会实际影响项目」，只读。
- 收 agent-3（无上下文安全评审 0.11.0）结论，报出的洞先写失败测试再修。
- 版本升 0.11.1，文档/LEDGER D-39/STATE/记忆回流同步。

## 目标文件

- `/home/mirror/src/dsh-governance/lib/global-arch.js`：`writeGlobalArch` / `mergeArch` 强制 `fingerprints` 内置。
- `/home/mirror/src/dsh-governance/lib/injections.js`（新增）：有界读 AGENTS.md / skills / 各区 AGENTS.md。
- `/home/mirror/src/dsh-governance/index.js`：`globalArch()` 加 `injections` 与 `commonGates`；`VERSION=0.11.1`。
- `/home/mirror/src/dsh-governance/client.js`：视图分离、人类可读识别卡、闸门分层卡、注入卡。
- `/home/mirror/src/dsh-governance/test/config.test.js`：加「fingerprints 不可改」失败测试。
- `/home/mirror/src/dsh-governance/package.json`、`CHANGELOG.md`：0.11.1。
- `/home/mirror/work-flow/docs/解释/全局架构层与插件联动-2026-12-06.md`：补 D-39 一节。
- `/home/mirror/work-flow/agent/{LEDGER.md,STATE.md,记忆回流.md}`：D-39 行 / 相位 / 教训。
- 新 verdict `/home/mirror/work-flow/agent/verdicts/2026-12-06-view-separation.json`。

## 验证

```bash
cd /home/mirror/src/dsh-governance && npm test
cd /home/mirror/src/dsh-governance && node --check client.js index.js lib/*.js lib/*.mjs
cd /home/mirror/work-flow && node agent/gates/docs-index-sync.mjs && node agent/gates/verdict-reflow.mjs && node agent/gates/plugin-manifest.mjs
cd /home/mirror/work-flow && node scripts/compat-audit.mjs && bash scripts/doctor.sh
cd /home/mirror/work-flow && node /home/mirror/src/dsh-gate/bin/dsh-gate.mjs verify agent/verdicts/2026-12-06-view-separation.json
```

判据：npm test 全绿且「fingerprints 不可改」用例通过；三闸 exit 0；新 verdict `PASS verdict 完整且判据未变`；
compat-audit ✓16 ✗0、doctor ✓11 ✗0；markdown 围栏闭合、新文档三处索引同步。
