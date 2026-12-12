# 高危命令放行给宿主（2026-12-12）

## 背景与目标

用户拍板（2026-12-12）：治理环的定位是「只补宿主原生提供不了的能力」。高危命令（systemctl/npm -g/写全局配置）宿主原生有审批机制，治理环重复发 ask 造成死路——
`ask` → 宿主 `approval/policy=never`（danger-full-access 预设捆绑）→ `dsh-user-approval:200` 直接 `rejected`，连宿主自带的 auto-review 都跑不到，形成「有自动审批却自动拒绝、无放行路径」。

决策（用户选路 1）：**保留高危命令/全局配置的识别逻辑，但 `evaluateAsk` 命中时不再返回 `ask`，改为放行（交回 next），让命令交给宿主正常执行。** 验证闭环（`lib/verdicts.js`：交付前无 VERIFY.md/无近期合格 verdict → ask）是宿主没有的能力，原样保留。

不重启：改完源码后运行中的 dsh-web 进程仍带旧逻辑；最后那一下重启由用户在侧栏终端亲自执行（人输入不经 agent 的 pre-execute 钩子，不会被旧逻辑拦）。

## 目标文件
- `lib/policy.js` —— `evaluateAsk` 三段高危/全局配置 branch 由 `return {kind:'ask'}` 改为放行；保留识别函数与 export；更新文件头注释
- `test/policy.test.js` —— 高危/全局配置相关断言由 `ask` 改为放行（`undefined`/`next`），识别函数断言不变
- `test/apply.test.js` ——「高危弹 ask」改为「高危放行」
- `test/apply-route.test.js` —— 4 处用 systemctl 触发 ask 的断言改为放行（路由/热重载/缺 webServer 测试改为验证钩子仍挂载）
- `test/hardening.test.js` —— H4 shell 写全局配置断言由 ask 改为放行（识别断言保留）
- `agent/记忆回流.md` —— 三段式记录本次教训
- `agent/LEDGER.md` —— 记一条决策
- `CHANGELOG.md` —— 记行为变更

## 验证
```bash
cd ~/src/dsh-governance
node --check lib/policy.js
HOME=$(mktemp -d) node --test test/*.test.js   # 隔离 HOME 绕开已知环境依赖失败(stitch-install:31)
node agent/gates/plan-gate.mjs agent/plans/2026-12-12-highrisk-release-to-host.md
node agent/gates/plugin-manifest.mjs
git diff --check
```
