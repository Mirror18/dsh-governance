# 工作流方案管理器（面板重构）

## 目标

把现在只做「验证门禁」的治理环面板，改造成**工作流方案管理器**：一屏看清每个工作区按哪套方案跑、用了哪些能力、哪里配置不齐。方案是声明式的，插件按区校验并在工具调用前拦不合规的用法。

用户 2026-12-06 拍板三项：

1. 强制层级 = **声明式方案 + 按区校验**（不做真·按区启停插件——宿主 loader 是进程级，做不到）。
2. 面板主体 = **工作区 × 方案矩阵**（左工作区列，右该区方案详情）。
3. 分层 = **全局只读 / 项目可覆盖**。

## 设计

### 方案文件（两层 + 预设）

| 层 | 路径 | 权限 |
|---|---|---|
| 全局默认 | `~/.dsh/dsh-governance/schemes/default.json` | 面板只读（手改文件） |
| 预设模板 | `~/.dsh/dsh-governance/schemes/presets/<name>.json` | 面板只读，可「套用」 |
| 项目方案 | `<工作区>/agent/workflow.json` | 面板可编辑 |

解析顺序：项目文件逐键覆盖全局默认；项目没有该键就继承全局。项目文件 `scheme: "<preset名>"` 时以该预设为基底再叠加项目里的差异。

### 方案内容

```json
{
  "version": 1,
  "scheme": "default",
  "capabilities": {
    "verification": { "enabled": true, "note": "跑 docs-index-sync + plugin-manifest" },
    "planning":     { "enabled": true },
    "memory":       { "enabled": true },
    "taskboard":    { "enabled": true },
    "web-search":   { "enabled": false }
  }
}
```

能力点内置注册表（id / 中文名 / 检查方式），面板按它渲染矩阵列。**检查方式尽量客观**：

- `verification` → 本区有没有 `VERIFY.md` 且闸门脚本文件存在。
- `planning` / `memory` / `taskboard` → 读 profile 的 `package.json` 依赖里有没有对应包（**已知局限：这是「装了」而非「进程里活着」，面板上必须写明**）。
- `web-search` → 同上。

### 按区校验（真强制，不是画的）

`tools/pre-execute` 已有的 ask 逻辑之外，新增一层：该会话工作区的方案里某能力 `enabled: false`，而本次调用正是该能力的工具 → `ask`。只对**语义明确的一对一工具**生效（`web-search` ↔ `web_search`/`web_fetch`），不做模糊匹配——宁可漏问，不误伤（沿用插件既有红线）。

### 数据结构（后端）

`readSchemes()` → `{ global, presets }`；`readProjectScheme(root)` → 项目层（无则 null）；
`resolveScheme(root)` → 合并结果 + `sources`（每个键来自哪层，面板要显示）；
`checkScheme(root, resolved)` → `{ capability: { declared, actual, ok, detail } }`（只算差，不写盘）。

`listWorkspaces()` 扩展为每区带 `scheme: { name, hasProjectFile, ok, issues }`，供矩阵一次性渲染。

### 面板

- 左列：工作区（宿主台账全量，新工作区自动出现，无方案文件的显示「未配置 · 用全局默认」）。
- 右列：该区方案——全局层卡片（只读，标「全局」）+ 项目层卡片（可勾选、可写备注）+ 预设套用 + 「检查」结果（缺失/冲突逐条）。
- 写入项目层走 `POST {action:'scheme-set', workspaceId, patch}`，只允许写 `capabilities` 与 `scheme`，路径必须落在该工作区根内。

## 目标文件

- `~/src/dsh-governance/lib/scheme.mjs`（新建：注册表、读写、合并、校验）
- `~/src/dsh-governance/index.js`（改：gateInfo 扩成 schemeInfo；新增 setProjectScheme；pre-execute 接能力开关）
- `~/src/dsh-governance/lib/route.js`（改：新增 `scheme` / `scheme-set` 两个 action）
- `~/src/dsh-governance/client.js`（改：Panel 重写为工作区 × 方案矩阵）
- `~/src/dsh-governance/test/scheme.test.js`（新建：合并/校验/写盘围栏）
- `~/src/dsh-governance/test/route.test.js`（追加：scheme-set 白名单与越界拒绝）
- `~/src/dsh-governance/CHANGELOG.md`、`README.md`（版本 0.8.0）
- `~/.dsh/dsh-governance/schemes/default.json`（新建：全局默认方案）
- `~/.dsh/dsh-governance/schemes/presets/*.json`（新建：`minimal` / `full` 两个预设）
- `~/work-flow/agent/workflow.json`（新建：本区方案，作示范）

## 验证

1. `cd ~/src/dsh-governance && npm test` —— 现有 115 项全绿 + scheme 新用例全绿。
2. 合并语义：项目无文件 → 全取全局默认且 `sources` 全为 global；项目覆盖一键 → 只该键来自 project；预设基底 + 项目差异 → 三层对齐。
3. 校验语义：声明 `verification: true` 但本区无 `VERIFY.md` → `ok:false` 且 detail 指明缺文件；`web-search: true` 但 profile 无搜索包 → `ok:false`。
4. 写盘围栏：`scheme-set` 传 `path` 字段 / 传未知 workspaceId / 传未知能力键 → 400/409，且**盘上文件不变**（加前后 hash 断言）。
5. 端到端：`curl POST {action:'scheme', workspaceId:'work-flow'}` 返回本区方案 + 检查结果；浏览器打开面板能看到 12 个工作区，右侧显示 work-flow 的方案，勾掉一项后文件真的变了。
6. `cd /home/mirror/work-flow && dsh-gate gate docs-index-sync --force` 仍能跑（回归：面板重构不得影响闸门链路）。
