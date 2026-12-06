# 安全评审高危修复（治理插件 0.8.1）

## 背景

无上下文安全评审（sec-review）对 `/home/mirror/src/dsh-governance` 0.8.0 的结论里，
两条高危都直接绕过了本项目的立论「程序约束 > agent 自觉」：

- **H1 verdict 合格性口径太窄**：插件侧 `isQualifiedVerdict(v)` 只验 `pass===true` 与
  `startedAt` 可解析，**不验 `gate` 是否在 VERIFY.md 声明、不验 `criteriaHash`、不验 `exit`**。
  于是本区 `dsh-gate init` 之后，agent 手写一个
  `{"pass":true,"startedAt":"<now>"}` 到 `agent/verdicts/x.json`，此后所有交付动作的 ask
  全部消失，闸门一次没跑。CLI 的 `cmdVerify` 有这三段校验（`lib/gate.mjs:210-232`），
  插件侧漏了 —— 这是**判断口径分叉**，不是设计取舍。
- **H2 判定根用的是过期 cwd**：`onPreExecute` 读 `exec.agent.session.header.cwd`，
  那是**会话创建时**的冻结元数据；宿主里可变的是 workingDirectory 投影
  （`dsh-working-directory` 的 `get(session)` / `ensure(agent)`），`working_directory` 工具
  或 bash 的 `workdir` 参数都能让实际执行目录与 `header.cwd` 不同。结果：在已验证的 A 区
  里 `bash({command:"git commit …", workdir:"/unverified/B"})` 会被判成「A 区合格」而放行。

另有四条中危与若干低危同批修（见「目标文件」）。

## 目标文件

- `/home/mirror/src/dsh-governance/lib/verify-md.mjs`：`isQualifiedVerdict` 加严（要 `gate` + `exit===0`）；
  新增 `isVerdictUsableAt(root, v, now)` —— 额外要求 `criteriaHash` 与当前脚本 hash 一致。
- `/home/mirror/src/dsh-governance/lib/verdicts.js`：`verdictTimes`/`hasRecentPassingVerdict` 改用
  「可用 verdict」，把 root 真正用起来（现在 `verdictTimesShared(root)` 只看时间不看判据）。
- `/home/mirror/src/dsh-governance/index.js`：判定根改为**活的 workingDirectory**
  （`ctx.workingDirectory.get(session)`，取不到才回落 `header.cwd`）；并对 `bash` 的
  `workdir` 参数按宿主同口径 `resolveWorkdir` 换算后再判定；`buildGateInfo` 不再把 `root` 下发给浏览器。
- `/home/mirror/src/dsh-governance/lib/scheme.mjs`：`writeProjectScheme` 加 realpath 围栏
  （`agent/` 是符号链接时拒绝写）。
- `/home/mirror/src/dsh-governance/lib/cli-status.mjs`：`SCRIPT_EXTS` 与 CLI/`readGates` 对齐（去掉 `.cjs`）。
- `/home/mirror/src/dsh-gate/lib-gate.mjs`：`cmdApprove` 加 TTY 要求（agent 走管道无 TTY，自批失败）。
- `/home/mirror/src/dsh-governance/test/verdict-hardening.test.js`（新建）：手写 JSON 必须仍 ask。
- `/home/mirror/src/dsh-governance/test/root-drift.test.js`（新建）：header.cwd ≠ 实际执行目录时不得放行。
- `/home/mirror/src/dsh-governance/test/scheme.test.js`：补符号链接拒绝用例。
- `/home/mirror/src/dsh-governance/CHANGELOG.md`、`README.md`、`package.json`：版本 0.8.1 + 安全修复段。

## 验证

```bash
cd /home/mirror/src/dsh-governance && node --check index.js && node --check lib/verdicts.js
cd /home/mirror/src/dsh-governance && npm test
```

验收判据（必须看到的具体结果）：
1. 新测试 `verdict-hardening` 在修复前红、修复后绿：手写 `{pass:true,startedAt}` 不得消除 ask。
2. 新测试 `root-drift`：`header.cwd` 是已合格区、`workdir` 指向未初始化区时仍 ask。
3. `npm test` 总数 > 144 且 `fail 0`。
4. 端到端：在一个临时区里手写假 verdict + 真 VERIFY.md → 仍 ask；换成真实 `dsh-gate gate` 产物 → 放行。

## 边界

- 不 patch taskboard、不改 profile。
- 重启 dsh-web 需用户许可，本轮只做到「测试绿 + 盘上新」，重启由用户定。
