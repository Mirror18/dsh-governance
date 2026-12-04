# dsh-governance 项目约定

治理环一体化仓库 = **插件**（DSH 结构强制层）+ **内核**（agent/ 协议与 scripts/ 五命令）+ **知识库**（docs/）。设计解释、SOP 与来源映射见 [docs/README.md](docs/README.md)；本文件是 agent 注入层，只放硬规则。

## 硬规则

1. 收尾前 `npm test` 与 `node scripts/dsh-gate.mjs docs-index-sync` 必须全绿，不过不提交。
2. `docs/` 新增或移动文档必须同步**本层 README** 与**根 README 目录树**（`agent/gates/docs-index-sync.mjs` 强制）。
3. 内核纯净：`agent/` 与 `scripts/` 六命令不得出现宿主 API（`@deepseek-ai/*`、`ctx.tools` 等）与真实家目录字样，`node scripts/dsh-audit.mjs --portable` 全绿为准。
4. 知识库上游是 [Mirror18/dsh-private](https://github.com/Mirror18/dsh-private)（`local`/`work` 分支）；本仓改动不回写上游，向上游搬运经验需注明适用条件。
5. 本仓是公开仓：入库不得含真实家目录、账号标识、一次性 token（写法同 dsh-private 红线：`~/` 路径、占位符、`<REDACTED>`）。
6. 文档语义级改动在 [docs/操作指南/治理环-实施与开发记录-2026-12-03.md](docs/操作指南/治理环-实施与开发记录-2026-12-03.md) §4 开发记录留一行；`agent/CONSTITUTION.md` 行级改动另走 LEDGER 与五步闸门。

## 快速指引

- 知识库入口与阅读路径：[docs/README.md](docs/README.md)
- 治理环日常操作（五命令、退役、评估闭环）：[docs/操作指南/治理环工作流.md](docs/操作指南/治理环工作流.md)
- 插件面板与开关：[README.md](README.md)「开关与状态」
- 开发流水账：[docs/操作指南/治理环-实施与开发记录-2026-12-03.md](docs/操作指南/治理环-实施与开发记录-2026-12-03.md) §4
