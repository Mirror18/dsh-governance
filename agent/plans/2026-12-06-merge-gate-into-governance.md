# 计划：把 dsh-gate 合并进 dsh-governance（一个插件解决验证闭环）

用户拍板：①合并进 dsh-governance，删独立 CLI；②触发起点是「第一次需要验证的工具调用时」。

## 目标文件
- /home/mirror/src/dsh-governance/lib/verdicts.js（新建：VERIFY.md 发现 + verdict 读取 + 工作区识别，纯函数便于测试）
- /home/mirror/src/dsh-governance/lib/policy.js（修改：evaluateAsk 增加「需验证时无 VERIFY.md / 无合格 verdict」两类 ask）
- /home/mirror/src/dsh-governance/index.js（修改：onPreExecute 传入 agent cwd；version 升 0.4.0）
- /home/mirror/src/dsh-governance/test/verdicts.test.js（新建）
- /home/mirror/src/dsh-governance/test/policy.test.js（追加用例）
- /home/mirror/src/dsh-governance/README.md（文档：新增规则说明）
- /home/mirror/src/dsh-governance/CHANGELOG.md（记 0.4.0）
- /home/mirror/.dsh/AGENTS.md（改写「跨项目工作流约定」段：从 dsh-gate CLI 改为治理插件）

## 验证
```
cd /home/mirror/src/dsh-governance && npm test
node /home/mirror/src/dsh-gate/test.mjs   # 合并前基线
```

判据：治理插件测试 75 条基线全绿 + 新增用例全绿；无 CLI 依赖残留。

## 明确不做什么
- 不改 cordis.patch.yml（插件已装在 profile，`link:` 生效）
- 不重启 dsh-web（本轮只改源码与测试）
- 不删 dsh-gate 源码目录（保留作参考，仅从 PATH 摘 symlink 由用户决定）
