# 约束宪法（agent/CONSTITUTION.md）

> 治理环强制层的行级约束。每行三要素：状态标记 `[active|guard|retired]` + 来源 + 复核日。
> 维护规则：新增 / 毕业 / 退役行必须经 taskboard 提案卡（backlog = 未授权）由人批准；
> 退役走五步闸门（见 [DSH 治理环](../docs/解释/DSH治理环-约束编排与进化的扩展层实现-2026-12-03.md) §5 与
> [记忆生命周期与方向退役](../docs/解释/记忆生命周期与方向退役-2026-12-03.md) §4），墓碑进事件簿；
> 活引用审计 `dsh-audit` 属阶段 2，未实现前人工 grep 代替。本文件进 git，改动必须留 LEDGER 记录。

| 状态 | 约束 | 来源 | 复核日 |
|---|---|---|---|
| [guard] | 入库脱敏：路径写 `~/`；账号标识 / 密钥用占位符（`<OLD>`/`<MAKAI>` 等）；一次性 token URL 写 `<REDACTED>` | AGENTS.md「脱敏红线」 | 2027-03-01 |
| [guard] | main 分支含脱敏前原件，只留本地永不推送；同步 GitHub 一律在 work 分支提交后 `git push` | AGENTS.md「仓库约定」 | 2027-03-01 |
| [active] | 新增文档必须同步 README 入口表与目录树（可执行判据：`agent/gates/docs-index-sync.mjs`） | AGENTS.md「仓库约定」；LEDGER D-3 | 2027-03-01 |
| [active] | dsh-web 会话内重启必须延时（`systemd-run --user --on-active=15s`），禁止直接 `systemctl restart` | 自写插件开发工作流 §2（I-32 教训，local） | 2027-03-01 |
| [active] | 记忆退役走五步闸门，墓碑只进教训层（事件簿），不进现行层 | 记忆生命周期与方向退役 §4 | 2027-03-01 |
| [retired] | ~~复盘产出只降不升~~ → 已由「容器自由生长 + 注入层可回滚（告知+快照+可降级）」替代（I‑39，2026-12-06 人批关案） <!-- retire-exempt:只降不升 --> | DSH 治理环 §4（旧）；方向翻转 D‑17 / I‑39 | 2026-12-06 |
