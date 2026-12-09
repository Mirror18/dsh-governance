// lib/services/synergy-hub.js
// 工作流多插件协同中枢 (Cross-Plugin Synergy Hub)
// 缝合 Mnemon (长期记忆) ↔ Taskboard (任务流转) ↔ dsh-gate (独立裁决) ↔ 记忆回流 (自我演进)

import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { assertPathInWorkspace, safeWriteInRoot } from '../core/safety.js'
import { WORKFLOW_STITCH_BLUEPRINT } from './stitch-blueprint.js'

/**
 * 读取工作区最近的 verdicts 状态
 * @param {string} workspaceRoot
 * @returns {Array<{ file: string, gate: string, verdict: string, startedAt: string, ageHours: number, command?: string, stderr?: string }>}
 */
export function getWorkspaceVerdicts(workspaceRoot) {
  const verdictsDir = join(workspaceRoot, 'agent', 'verdicts')
  if (!existsSync(verdictsDir)) return []

  const now = Date.now()
  const results = []
  try {
    const files = readdirSync(verdictsDir).filter((f) => f.endsWith('.json'))
    for (const f of files) {
      try {
        const full = join(verdictsDir, f)
        const raw = readFileSync(full, 'utf8')
        const data = JSON.parse(raw)
        const mtime = statSync(full).mtimeMs
        const ageHours = Math.round((now - mtime) / (1000 * 3600) * 10) / 10
        results.push({
          file: f,
          gate: data.gate || f.replace(/\.json$/, ''),
          verdict: String(data.verdict || 'UNKNOWN').toUpperCase(),
          startedAt: data.startedAt || new Date(mtime).toISOString(),
          ageHours,
          command: data.command,
          stderr: data.stderr || (Array.isArray(data.failedItems) ? data.failedItems.join('; ') : undefined),
        })
      } catch {
        // ignore single corrupt verdict
      }
    }
  } catch {
    return []
  }

  return results.sort((a, b) => a.ageHours - b.ageHours)
}

/**
 * 统计记忆回流中的记录
 * @param {string} workspaceRoot
 * @returns {{ count: number, anchors: string[], recentSymptom?: string }}
 */
export function getReflowSummary(workspaceRoot) {
  const reflowPath = join(workspaceRoot, 'agent', '记忆回流.md')
  if (!existsSync(reflowPath)) {
    return { count: 0, anchors: [] }
  }

  try {
    const text = readFileSync(reflowPath, 'utf8')
    const matches = Array.from(text.matchAll(/^###\s+([^\n]+)/gm)).map((m) => m[1].trim())
    let recentSymptom = ''
    const symptomMatch = text.match(/-\s*症状[:：]\s*([^\n]+)/)
    if (symptomMatch) {
      recentSymptom = symptomMatch[1].trim()
    }
    return {
      count: matches.length,
      anchors: matches,
      recentSymptom,
    }
  } catch {
    return { count: 0, anchors: [] }
  }
}

/**
 * 获取 Taskboard 中属于本工作区的任务清单（只读读取 ~/.dsh/dsh-taskboard.json）
 * @param {string} workspaceRoot
 * @returns {Array<{ id: string, title: string, status: string, urgency: string }>}
 */
export function getWorkspaceTasks(workspaceRoot) {
  const tbPath = join(homedir(), '.dsh', 'dsh-taskboard.json')
  if (!existsSync(tbPath)) return []

  try {
    const raw = readFileSync(tbPath, 'utf8')
    const data = JSON.parse(raw)
    const tasks = Array.isArray(data.tasks) ? data.tasks : []
    const wsAbs = resolve(workspaceRoot)

    return tasks.filter((t) => {
      const tWs = t.workspaceId || t.workspace || ''
      return tWs === wsAbs || tWs === workspaceRoot || tWs.endsWith(workspaceRoot)
    }).map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      urgency: t.urgency || 'normal',
      checklistCount: Array.isArray(t.checklist) ? t.checklist.length : 0,
      checkedCount: Array.isArray(t.checklist) ? t.checklist.filter((c) => c.checked).length : 0,
    }))
  } catch {
    return []
  }
}

/**
 * 获取完整工作流协同流水线状态
 * @param {string} workspaceRoot
 */
export function getPipelineStatus(workspaceRoot) {
  assertPathInWorkspace(workspaceRoot, workspaceRoot)

  // 1. 文档方法配置
  let docsMethod = 'freeform'
  let docsEntry = 'docs/README.md'
  const wfPath = join(workspaceRoot, 'agent', 'workflow.json')
  if (existsSync(wfPath)) {
    try {
      const wf = JSON.parse(readFileSync(wfPath, 'utf8'))
      docsMethod = wf.docs?.method || 'freeform'
      docsEntry = wf.docs?.entry || 'docs/README.md'
    } catch {}
  }

  // 2. 闸门判据清单
  const gates = []
  const verifyPath = join(workspaceRoot, 'VERIFY.md')
  if (existsSync(verifyPath)) {
    try {
      const vText = readFileSync(verifyPath, 'utf8')
      const matches = Array.from(vText.matchAll(/`dsh-gate\s+gate\s+([a-zA-Z0-9_-]+)`/g))
      const seen = new Set()
      for (const m of matches) {
        if (!seen.has(m[1])) {
          seen.add(m[1])
          gates.push(m[1])
        }
      }
    } catch {}
  }

  // 3. 实时 verdicts
  const verdicts = getWorkspaceVerdicts(workspaceRoot)
  const recentValidVerdicts = verdicts.filter((v) => v.ageHours <= 6 && v.verdict === 'PASS')
  const failVerdicts = verdicts.filter((v) => v.verdict === 'FAIL')

  // 4. 记忆回流
  const reflow = getReflowSummary(workspaceRoot)

  // 5. 看板任务
  const tasks = getWorkspaceTasks(workspaceRoot)

  // 6. 综合流水线健康度打分 (0 - 100)
  let healthScore = 100
  const gaps = []

  if (!existsSync(verifyPath)) {
    healthScore -= 30
    gaps.push('缺失 VERIFY.md 判据声明')
  } else if (gates.length === 0) {
    healthScore -= 15
    gaps.push('VERIFY.md 未声明任何有效门禁')
  }

  if (recentValidVerdicts.length === 0) {
    healthScore -= 20
    gaps.push('近 6 小时内无合格 PASS verdict（交付动作将被拦截）')
  }

  // 未回流份数只多给面板一个只读数字。扣分条件不变：有未回流才减 15。
  let unreflowedFailures = 0
  if (failVerdicts.length > 0) {
    const unreflowed = failVerdicts.filter((fv) => {
      return !reflow.anchors.some((a) => a.includes(fv.gate))
    })
    unreflowedFailures = unreflowed.length
    if (unreflowed.length > 0) {
      healthScore -= 15
      gaps.push(`存在 ${unreflowed.length} 个未回流的红灯 verdict`)
    }
  }

  if (tasks.some((t) => t.status === 'in_progress') && recentValidVerdicts.length === 0) {
    gaps.push('有进行中任务，但当前尚未跑通任何门禁')
  }

  return {
    workspaceRoot,
    docs: {
      method: docsMethod,
      entry: docsEntry,
      configured: existsSync(wfPath),
    },
    gates: {
      declared: gates,
      totalVerdicts: verdicts.length,
      validPassCount: recentValidVerdicts.length,
      failCount: failVerdicts.length,
      recentVerdicts: verdicts.slice(0, 5),
    },
    reflow: {
      totalAnchors: reflow.count,
      recentSymptom: reflow.recentSymptom,
    },
    tasks: {
      total: tasks.length,
      active: tasks.filter((t) => t.status === 'in_progress').length,
      inReview: tasks.filter((t) => t.status === 'in_review').length,
      items: tasks,
    },
    rulesPresent: existsSync(join(workspaceRoot, 'AGENTS.md')),
    health: {
      score: Math.max(0, healthScore),
      readyForDelivery: recentValidVerdicts.length > 0 && failVerdicts.length === 0,
      gaps,
      unreflowedFailures,
    },
  }
}

/**
 * 自动红灯自愈回流 (Auto-Reflow Failure)
 * 寻找指定门禁最近的 FAIL verdict 并追加写入 agent/记忆回流.md
 * @param {string} workspaceRoot
 * @param {{ gateName?: string, customCause?: string, customFix?: string }} options
 */
export function autoReflowFailure(workspaceRoot, options = {}) {
  assertPathInWorkspace(workspaceRoot, workspaceRoot)

  const verdicts = getWorkspaceVerdicts(workspaceRoot)
  const fail = options.gateName
    ? verdicts.find((v) => v.gate === options.gateName && v.verdict === 'FAIL')
    : verdicts.find((v) => v.verdict === 'FAIL')

  if (!fail) {
    return { ok: false, error: '未找到匹配的 FAIL verdict，无需回流' }
  }

  const reflowPath = join(workspaceRoot, 'agent', '记忆回流.md')
  let existingContent = ''
  if (existsSync(reflowPath)) {
    existingContent = readFileSync(reflowPath, 'utf8')
  } else {
    existingContent = '# 记忆回流记录（红灯与故障沉淀）\n\n'
  }

  const anchor = `${fail.gate}@${fail.startedAt}`
  if (existingContent.includes(anchor)) {
    return { ok: true, alreadyExists: true, anchor, message: '该红灯记录已在回流台账中存在' }
  }

  const symptom = fail.stderr || (fail.command ? `命令 ${fail.command} 非 0 退出` : '执行红灯，断言未通过')
  const cause = options.customCause || '自动化验证未通过，执行结果与预期判据不符。'
  const fix = options.customFix || '排查对应闸门检查项，修复代码或配置后重新执行 dsh-gate gate。'

  const entry = [
    `\n### ${anchor}`,
    `- 症状: ${symptom.replace(/\n+/g, ' ').slice(0, 300)}`,
    `- 原因: ${cause.replace(/\n+/g, ' ')}`,
    `- 修正: ${fix.replace(/\n+/g, ' ')}`,
    '',
  ].join('\n')

  const writeRes = safeWriteInRoot(workspaceRoot, join('agent', '记忆回流.md'), existingContent + entry)
  if (!writeRes.ok) {
    return { ok: false, error: writeRes.message }
  }

  return {
    ok: true,
    anchor,
    symptom,
    message: `成功为 ${fail.gate} 生成记忆回流锚点`,
  }
}

/**
 * 针对具体任务进行智能门禁绑定推断 (Task-to-Gate Matcher)
 * @param {string} workspaceRoot
 * @param {{ title: string, changedFiles?: string[] }} task
 */
export function matchTaskGates(workspaceRoot, task) {
  const verifyPath = join(workspaceRoot, 'VERIFY.md')
  const availableGates = []
  if (existsSync(verifyPath)) {
    try {
      const vText = readFileSync(verifyPath, 'utf8')
      const matches = Array.from(vText.matchAll(/`dsh-gate\s+gate\s+([a-zA-Z0-9_-]+)`/g))
      for (const m of matches) {
        if (!availableGates.includes(m[1])) availableGates.push(m[1])
      }
    } catch {}
  }

  const matched = []
  const title = (task.title || '').toLowerCase()
  const files = (task.changedFiles || []).map((f) => f.toLowerCase())

  // 规则 1: 涉及文档变更
  if (title.includes('文档') || title.includes('doc') || title.includes('readme') || files.some((f) => f.includes('docs/'))) {
    if (availableGates.includes('docs-index-sync')) matched.push('docs-index-sync')
  }

  // 规则 2: 涉及插件入口/配置变更
  if (title.includes('插件') || title.includes('manifest') || files.some((f) => f.includes('package.json') || f.includes('client.js'))) {
    if (availableGates.includes('plugin-manifest')) matched.push('plugin-manifest')
  }

  // 规则 3: 默认质量回流检查
  if (availableGates.includes('verdict-reflow')) {
    matched.push('verdict-reflow')
  }

  // 如果没有匹配到专门闸门，回退到全部可用闸门
  const recommendedGates = matched.length > 0 ? matched : availableGates

  // 生成推荐的 Taskboard DoD Checklist 项
  const checklist = recommendedGates.map((g) => `通过 ${g} 闸门并产出近 6 小时有效 PASS verdict`)
  checklist.push('完成自验并在任务评论中记录变更与风险点')

  return {
    recommendedGates,
    checklist,
    pipelineAdvice: `建议在提交交付前依次运行：${recommendedGates.map((g) => `dsh-gate gate ${g}`).join(' && ')}`,
  }
}

/**
 * 生成全套 5 大核心插件的一键缝合集成配置 (Full Stitch Config)
 */
export function generateFullStitchConfig() {
  return [
    '# ============================================================================== #',
    '# dsh-governance 全工作流插件体系一体化缝合配置 (cordis.patch.yml)             #',
    '# 覆盖: Mnemon(记忆) + Taskboard(任务) + dsh-gate(裁决) + Streamfold(排版) + BWS(凭证) #',
    '# ============================================================================== #',
    '',
    '# 1. 记忆系统 (dsh-mnemon): 项目级隔离 + BM25稀疏增强',
    '- id: mnemon',
    '  storageScope: workspaces',
    '  runtimeMemory:',
    '    bm25Recall: true',
    '    indexPush: true',
    '    inheritToSubagents: true',
    '  idleReview:',
    '    mode: silent',
    '    trigger: spawn',
    '  memoryView:',
    '    strategy: default-three-tier',
    '    autoCapture: true',
    '',
    '# 2. 任务看板 (dsh-taskboard): 开启关联工作区跨根认领 + Worktree 隔离',
    '- id: taskboard',
    '  allowClaimFromLinkedRoots: true',
    '  isolation: worktree',
    '  defaultPermission: workspace-write',
    '',
    '# 3. 交互控制 (dsh-streamfold): 提问栏居中对齐与锁定',
    '- id: streamfold',
    '  pinPrompt: true',
    '  alignWithContentColumn: true',
    '',
    '# 4. 凭证金库 (dsh-bws): 15分钟自动锁定 + 细粒度注入',
    '- id: dsh-bws',
    '  autoLockMinutes: 15',
    '  injectToSubprocess: true',
    '',
    '# 5. 多 Agent 团队模式 (agent-team)',
    '- id: agent-team',
    '  defaultEnabled: true',
    '  maxTasks: 256',
  ].join('\n')
}
