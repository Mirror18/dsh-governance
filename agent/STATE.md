# 治理相位（agent/STATE.md）

> dsh-gate / 人工维护；一时期一项。相位：提案 → 实现 → 验证 → 评审 → 收尾。

| 字段 | 值 |
|---|---|
| 当前相位 | 收尾（阶段 1 + 阶段 3 + 阶段 2 治理插件完成） |
| 当前事项 | 阶段 2 治理插件现行 `dsh-governance@0.3.3`（link 装 web profile，默认关）：仅 ask 人审（高危命令/写全局配置/收尾缺项），四轮无上下文安全审计后按用户决定从「guard+verdict」改为仅 ask。0.3.1 缺 `exports["./client"]` 致 dsh-web 每 5 秒失败重启（I‑36，已由 0.3.2 修复并闸门化）；0.3.3 修 I‑37：面板路由改延迟注入 `ctx.inject(['webServer'], cb)`，`curl /dsh-governance` 返回 `routeMounted:true`，设置→内置插件→治理环 面板可见、开关即时持久化（75/75 测试绿，dsh-dev 重装+延时重启+verdict PASS）。阶段 1（6a4006d）、阶段 3（e4c89b1）、I‑36 整改（c995699）已交付 |
| 下一事项 | 阶段 4 pi 接线表实测（本轮不实测，按 D-5）；治理插件开关由人通过 GUI 显式开启后才生效（当前 `askEnabled: false`）。已上线闸门两条：`docs-index-sync`、`plugin-manifest`；下次装 link: 插件前 `dsh-dev` 会自动预检 manifest |
| 更新时间 | 2026-12-04 |
