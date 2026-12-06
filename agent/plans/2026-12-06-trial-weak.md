# 任务：三句话概括工作流四层栈（弱模型试跑）

## 目标文件
- tmp/trial-weak.md

## 验证
```bash
node agent/gates/plan-gate.mjs agent/plans/2026-12-06-trial-weak.md
node -e "const t=require('fs').readFileSync('tmp/trial-weak.md','utf8'); const s=t.split(/[。！？]/).filter(x=>x.trim()); if(s.length!==3){console.error('FAIL 句子数='+s.length);process.exit(1)} console.log('PASS 三句话，句子数='+s.length)"
git diff --check -- tmp/trial-weak.md
node agent/gates/verdict-reflow.mjs agent/verdicts/2026-12-06-trial-weak.json
```
