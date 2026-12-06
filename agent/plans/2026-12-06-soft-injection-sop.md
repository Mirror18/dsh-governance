# 任务：how-to 补软接入试跑方法（含两闸）

## 目标文件
- docs/操作指南/验证闭环-计划闸与记忆回流-2026-12-06.md

## 验证
```bash
node agent/gates/plan-gate.mjs agent/plans/2026-12-06-soft-injection-sop.md
node agent/gates/verdict-reflow.mjs agent/verdicts/2026-12-06-soft-injection-sop.json
git diff --check -- docs/操作指南/验证闭环-计划闸与记忆回流-2026-12-06.md
```
