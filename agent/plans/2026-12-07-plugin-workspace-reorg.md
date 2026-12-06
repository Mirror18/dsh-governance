# 工作区完全改造为插件开发工程计划（2026-12-07）

## 背景与目标
当前工作区是从旧的 `dsh-private`（DSH 基础运维资料仓）分化而来的，遗留了大量无关的 DSH 系统配置文档、旧运维脚本、外部工具草稿等。
本计划旨在将当前工作区彻底改造为纯粹、标准、健壮的 `dsh-governance` 插件开发工程，实现代码健壮性、业务闭环性、文档专业化和测试全绿。

## 目标文件
- `package.json`
- `index.js`
- `client.js`
- `icon.svg`
- `cordis.patch.yml`
- `CHANGELOG.md`
- `README.md`
- `AGENTS.md`
- `VERIFY.md`
- `lib/architecture.js`
- `test/architecture.test.js`
- `docs/README.md`
- `docs/参考/README.md`
- `docs/操作指南/README.md`
- `docs/解释/README.md`
- `agent/gates/docs-index-sync.mjs`

## 验证
执行以下命令验证计划与实施结果：
```bash
npm test
node agent/gates/docs-index-sync.mjs
node agent/gates/plugin-manifest.mjs
dsh-gate audit
```
