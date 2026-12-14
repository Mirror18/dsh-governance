/**
 * 工作区架构状态识别、首次搭建骨架与安全文档桩生成服务
 */
import {
  closeSync,
  existsSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { PROJECT_SCHEME_REL } from '../scheme.mjs'
import { mkdirInsideRoot } from '../core/safety.js'
import { deriveLifecycle } from '../lifecycle.js'
import { hasRecentPassingVerdict, VERDICT_MAX_AGE_MS } from '../verdicts.js'

function dshHome() {
  return process.env.DSH_HOME || join(homedir(), '.dsh')
}

function resolveSessionCount(root) {
  try {
    const dir = join(dshHome(), 'sessions')
    if (!existsSync(dir)) return 0
    let count = 0
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      if (!ent.isDirectory()) continue
      const metaFile = join(dir, ent.name, 'session.json')
      if (!existsSync(metaFile)) continue
      try {
        const meta = JSON.parse(readFileSync(metaFile, 'utf8'))
        const ws = meta?.workspace?.path || meta?.cwd || meta?.workspacePath
        if (typeof ws === 'string' && resolve(ws) === resolve(root)) count++
      } catch {
        /* skip corrupted */
      }
    }
    return count
  } catch {
    return 0
  }
}

export function relativeInRoot(root, p) {
  try {
    const abs = resolve(root, p)
    const rel = relative(root, abs)
    if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) return null
    return rel
  } catch {
    return null
  }
}

export function architectureState(root) {
  if (typeof root !== 'string' || root === '') {
    return { root: null, sessions: 0, skeleton: { hasScheme: false, hasVerify: false, ready: false }, stage: 'S0', locked: false, reason: '未指定工作区路径' }
  }
  let real
  try {
    real = realpathSync(root)
  } catch {
    return { root, sessions: 0, skeleton: { hasScheme: false, hasVerify: false, ready: false }, stage: 'S0', locked: false, reason: '工作区目录在盘上不存在' }
  }
  const hasScheme = existsSync(join(real, PROJECT_SCHEME_REL))
  const hasVerify = existsSync(join(real, 'VERIFY.md'))
  const ready = hasScheme && hasVerify
  const sessions = resolveSessionCount(real)
  // 单一真源（2026-12-13 m00545）：locked/stage 从事实派生，会话数用本服务的
  // resolveSessionCount（与宿主 session.json 同尺子），不复制第二套锁定逻辑。
  // 2026-12-14：S3 生产可达——注入近期合格 verdict，否则面板永远停在 S2。
  const life = deriveLifecycle(real, {
    sessions,
    hasScheme,
    hasVerify,
    recentVerdict: hasRecentPassingVerdict(real, Date.now(), VERDICT_MAX_AGE_MS),
  })
  const skeleton = { hasScheme, hasVerify, ready }
  let reason
  if (sessions > 0) reason = `本区已有 ${sessions} 个会话历史记录；架构已锁定，调整请派发整理任务。`
  else if (ready) reason = '本区已有完整治理骨架（agent/workflow.json 与 VERIFY.md），为防止覆盖已有配置，架构已锁定。'
  else reason = '本区未运行过会话且骨架尚未就绪，可以安全进行首次架构搭建。'
  return {
    root: real,
    sessions: life.facts.sessions,
    skeleton,
    stage: life.stage,
    locked: life.locked,
    reason,
  }
}

export function validateNewWorkspacePath(rawPath, title, baseHome = null) {
  if (typeof rawPath !== 'string' || rawPath.trim() === '') {
    return { ok: false, message: '工作区路径不能为空' }
  }
  const home = baseHome || process.env.DSH_TEST_HOME || homedir()
  let realHome
  try {
    realHome = realpathSync(home)
  } catch {
    return { ok: false, message: '无法解析家目录路径' }
  }

  let target = rawPath.trim()
  if (target === '~' || target === '~/' || target.startsWith('~' + sep) || target.startsWith('~/')) {
    target = join(home, target.slice(2))
  } else if (!isAbsolute(target)) {
    target = resolve(home, target)
  }

  let real
  try {
    real = realpathSync(target)
  } catch {
    return { ok: false, message: '工作区必须是磁盘上真实存在的物理目录' }
  }

  try {
    if (!statSync(real).isDirectory()) {
      return { ok: false, message: '指定路径不是一个有效目录' }
    }
  } catch {
    return { ok: false, message: '无法读取指定目录属性' }
  }

  if (real !== realHome && !real.startsWith(realHome + sep)) {
    return { ok: false, message: '工作区必须位于当前用户家目录范围之内，禁止逃逸' }
  }

  const cleanTitle = typeof title === 'string' && title.trim() !== '' ? title.trim().slice(0, 120) : basename(real)
  return { ok: true, root: real, title: cleanTitle }
}

/**
 * 根据知识库方法生成结构完整、高质量的文档模板
 */
export function buildDocScaffoldContent(entryPath, methodId, methodLabel) {
  const filename = basename(entryPath)
  const id = (methodId || 'diataxis').toLowerCase()

  if (id === 'diataxis') {
    return `# ${filename} - 项目知识库 (Diátaxis 架构)

> 本知识库遵循 **Diátaxis 四象限架构** 组织：以受众需求为核心，清晰划分四种文档职责。
> 项目治理方案：\`${methodLabel || 'Diátaxis 知识库'}\`。判据规则见 \`VERIFY.md\`。

---

## 1. 知识库四象限全景索引

| 象限 | 定位与目标 | 对应目录 | 核心文档索引 |
|:---|:---|:---|:---|
| **教程 (Tutorials)** | 学习导向：面向新手从零上手，提供确定性步骤与可见结果 | \`docs/教程/\` | • \`docs/教程/从零搭建与跑通.md\` |
| **操作指南 (How-to Guides)** | 目标导向：面向实际任务，解决具体问题，步骤可复跑 | \`docs/操作指南/\` | • \`docs/操作指南/环境配置与常用操作.md\` |
| **参考 (Reference)** | 信息导向：严谨的客观事实，API 参数、配置字典、命令清单 | \`docs/参考/\` | • \`docs/参考/配置字典与决策台账.md\` |
| **解释 (Explanation)** | 理解导向：架构演进、设计原因、深层背景与权衡考量 | \`docs/解释/\` | • \`docs/解释/架构设计与选型理由.md\` |

---

## 2. 文档落位与时效约定

1. **落位判断五问**：
   - 这是帮助新手上手（教程），还是解决具体问题（操作指南）？
   - 这是机器/程序可查的精确清单（参考），还是阐述为什么这么做（解释）？
2. **时效轴与归档**：
   - 现行有效的事实与规范统一维护在四象限；
   - 阶段性调研或已失效的历史记录移动至 \`docs/存档/\`，不在现行索引中保留。
`
  }

  if (id === 'kcs') {
    return `# ${filename} - 问题知识库 (KCS 规范)

> 本知识库采用 **KCS (Knowledge-Centered Service)** 模式构建：
> 以「一个具体问题」为管理单元，随排障与日常开发随用随记、随用随改。
> 方案方法：\`${methodLabel || 'KCS 问题库'}\`。

---

## 1. 常见问题检索索引 (FAQ / Issues)

| 编号 | 现象与问题摘要 | 适用环境 / 模块 | 核心解决思路 | 详细文档链接 |
|:---|:---|:---|:---|:---|
| **ISSUE-01** | 环境初始化或依赖安装失败 | Node.js / pnpm | 清理本地缓存并核对版本对齐 | \`docs/issues/ISSUE-01.md\` |
| **ISSUE-02** | 运行时凭证或权限校验不通过 | BWS / 环境变量 | 检查凭证授权与环境变量注入 | \`docs/issues/ISSUE-02.md\` |

---

## 2. KCS 单篇文档标准结构 (模板)

新建问题记录时，请严格遵循四段式：
- **问题现象 (Problem)**：错误日志、报错信息与具体复现路径；
- **解决对策 (Resolution)**：明确的可操作命令或代码改动；
- **排查依据 (Root Cause)**：为什么会出现该问题，背后的运行机理；
- **有效边界 (Boundary)**：该方案适用的系统版本、环境限制与不适用场景。
`
  }

  if (id === 'sop') {
    return `# ${filename} - 标准作业程序 (SOP 操作手册)

> 面向操作与交付的标准作业手册：步骤可严格照做、每步有可见预期产物与验证判据。
> 方案方法：\`${methodLabel || 'SOP 手册'}\`。

---

## 1. 标准流程一览表

| 编号 | 作业场景 | 前置条件 | 关键动作 | 验收判据与命令 |
|:---|:---|:---|:---|:---|
| **SOP-01** | 全新开发环境启动 | 安装 Node 24 | 执行 \`npm test\` | 单元测试 100% 全绿 |
| **SOP-02** | 代码提交与自验准出 | 完成功能开发 | 跑闸门 \`dsh-gate gate\` | 产出合格 verdict 并合流 |

---

## 2. 作业执行铁律
1. **先读后动**：作业前先核对前置环境与权限；
2. **步步留痕**：每一步操作必须记录命令与关键输出；
3. **红灯立停**：遇到非零退出码立刻上报，不私自放行。
`
  }

  if (id === 'code-as-truth') {
    return `# ${filename} - 工程架构与代码真相

> 本项目遵循 **「代码即真相」** 原则：代码结构与测试用例即核心文档。
> 方案方法：\`${methodLabel || '代码即真相'}\`。

---

## 1. 核心架构与模块导航

- \`lib/\`：业务核心模块与底层服务实现；
- \`test/\`：单元测试与全量自动化验收用例；
- \`index.js\`：主插件入口与生命周期装配；
- \`VERIFY.md\`：工作区准出自动化闸门声明。

---

## 2. 核心验证命令

\`\`\`bash
# 运行全量单元测试
npm test

# 验证文档与规范索引一致性
node agent/gates/docs-index-sync.mjs
\`\`\`
`
  }

  if (id === 'story-bible') {
    return `# ${filename} - 设定圣经与世界观架构

> 本知识库采用 **故事圣经 (Story Bible)** 体系：
> 统一维护核心设定、角色名录、世界观规则与时空事件线，防止创作设定冲突与脱节。
> 方案方法：\`${methodLabel || '故事圣经'}\`。

---

## 1. 核心设定索引

| 类别 | 设定名称 | 核心特征 / 规则 | 详细档案 |
|:---|:---|:---|:---|
| **世界观** | 基础法则与时空背景 | 科技背景与基础物理/魔法法则 | \`docs/设定/世界观.md\` |
| **角色谱** | 主角与关键人物名录 | 身份动机、人际关系与成长弧线 | \`docs/角色/人物总表.md\` |
| **时间线** | 纪元与重大历史事件 | 关键历史节点与不可逆转折点 | \`docs/事件/时间线.md\` |
`
  }

  // 默认 freeform 自由记录
  return `# ${filename} - 工作区文档入口

> 本工作区采用自由记录方法：\`${methodLabel || '自由记录'}\`。
> 当记录条目超过约 30 篇或需要严谨协作时，可随时在看板中派发任务平滑升级为 Diátaxis、KCS 或 SOP 架构。

---

## 1. 快速导航
- 随手笔记与待办整理
- 架构设计思考
- 关键决策与日志
`
}

/**
 * 首次搭建时把预设的 `entry` 落成内容完备、结构严谨的文档桩
 */
export function scaffoldEntry(root, entry, methodLabel, methodId = 'diataxis') {
  if (typeof entry !== 'string' || entry === '' || isAbsolute(entry)) {
    return { created: false, reason: 'entry 不是区内相对路径，跳过' }
  }
  const rel = relativeInRoot(root, entry)
  if (!rel || rel.split(/[\\/]/).includes('..')) {
    return { created: false, reason: 'entry 越出本区，跳过' }
  }
  const target = resolve(root, rel)
  try {
    lstatSync(target)
    return { created: false, reason: '入口已存在，保留：' + rel }
  } catch (error) {
    if (error && error.code !== 'ENOENT') return { created: false, reason: '无法检查入口：' + error.message }
  }

  const parent = join(target, '..')
  const parentRel = relativeInRoot(root, parent)
  if (parentRel === null) return { created: false, reason: '入口父目录越出本区，跳过' }

  const made = mkdirInsideRoot(root, parent)
  if (!made.ok) return { created: false, reason: made.message }
  const realTarget = join(made.realDir, basename(target))

  try {
    // 若方法是 diataxis，顺手将 docs/{教程,操作指南,参考,解释} 四象限目录健全建立起来！
    if (methodId === 'diataxis' && rel.startsWith('docs/')) {
      const quadDirs = ['教程', '操作指南', '参考', '解释']
      for (const q of quadDirs) {
        const quad = mkdirInsideRoot(root, join(root, 'docs', q))
        if (!quad.ok) return { created: false, reason: quad.message }
      }
    }

    const tmp = `${realTarget}.tmp-${process.pid}`
    const body = buildDocScaffoldContent(target, methodId, methodLabel)

    let fd
    try {
      fd = openSync(tmp, 'wx', 0o644)
      writeSync(fd, body)
      closeSync(fd)
      fd = undefined
      renameSync(tmp, realTarget)
    } catch (error) {
      if (fd !== undefined) {
        try { closeSync(fd) } catch {}
      }
      try { unlinkSync(tmp) } catch {}
      return { created: false, reason: '写入入口失败：' + error.message }
    }
    return { created: true, path: rel }
  } catch (error) {
    return { created: false, reason: String(error?.message ?? error) }
  }
}
