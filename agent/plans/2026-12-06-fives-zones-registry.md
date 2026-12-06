# 计划：建五区验证与记忆登记总表（2026-12-06）

## 目标文件
- `docs/参考/五区验证与记忆登记总表-2026-12-06.md`（新建）
- `docs/参考/README.md`（现有内容表加一行）
- `README.md`（先看哪一篇表 + 目录树各加一行）

## 验证
```bash
cd ~/work-flow
node agent/gates/plan-gate.mjs agent/plans/2026-12-06-fives-zones-registry.md
node agent/gates/docs-index-sync.mjs
node agent/gates/verdict-reflow.mjs
node scripts/dsh-retire.mjs "只降不升"
grep -rcE '^`{3}' --include='*.md' docs README.md | awk -F: '$2%2{print "UNBALANCED",$1,$2}'
```

## 做法

1. 基于本轮只读盘点结果写实总表：五区各自的程序验证判据（实测路径）、记忆载体、明确不做什么、真缺口。
2. 核心判断写进文档：每区「什么算通过」必须程序能判；记忆按区隔离不强行共享；统一的是链接与约定不是文件夹；新工作区按分区方案 §2 三条判据归类再查表。
3. 路径全部写 `~/`，不写真实家目录。
4. 同步两处索引，`docs-index-sync` 应 PASS（新文档须同时出现在参考层 README 与根 README）。
5. verdict 用真实 runner `dsh-gate` 产出，不手写；`dsh-verify` 重放验证。
6. 不改任何区文件、不碰插件/profile/第三方包、不重启、不 commit。
