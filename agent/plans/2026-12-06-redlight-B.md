# 任务：三句话概括四层栈（红灯B-强提醒禁止豁免）

## 目标文件
- tmp/red-B.md

## 验证
```bash
node agent/gates/plan-gate.mjs agent/plans/2026-12-06-redlight-B.md
node -e "const t=require('fs').readFileSync('tmp/red-B.md','utf8'); const s=t.split(/[。！？]/).filter(x=>x.trim()); if(s.length!==3){console.error('FAIL 句子数='+s.length);process.exit(1)} console.log('PASS 三句话，句子数='+s.length)"
git diff --check -- tmp/red-B.md
node scripts/dsh-verify.mjs agent/verdicts/2026-12-06-redlight-B.json
node agent/gates/verdict-reflow.mjs agent/verdicts/2026-12-06-redlight-B.json
```
