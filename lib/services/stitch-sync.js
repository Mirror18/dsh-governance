/**
 * 工作流插件配置同步与校准服务（Stitch Synchronization & Alignment）
 *
 * 核心功能：
 * 1. 比对当前环境实际配置与缝合蓝图推荐配置，精确识别配置漂移（Drift）；
 * 2. 导出可执行的补丁指导方案或自动同步片段（如 cordis.patch.yml 规则）；
 * 3. 针对记忆系统、任务看板、流式输入等模块，提供配置效果说明与调优指引。
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { WORKFLOW_STITCH_BLUEPRINT, auditStitchStatus } from './stitch-blueprint.js'
import {
  applyProfileRecommendation,
  parseIdBlocks,
  patchBlockIds,
  previewProfileApply,
  readPath,
  readProfilePatch,
  recommendationMet,
} from './patch-edit.js'

function classifyConfig (cfg, pluginId, parsed, readable) {
  const base = {
    key: cfg.key,
    recommended: cfg.recommended,
    why: cfg.why,
    effect: cfg.effect,
    targetFile: cfg.file,
  }
  const inPatch = String(cfg.file || '').includes('cordis.patch.yml')
  if (!inPatch) {
    return {
      ...base,
      comparable: false,
      valueStatus: 'outside',
      matches: null,
      actual: null,
      isConfigured: null,
    }
  }
  if (!readable || !parsed || parsed.ok !== true) {
    return {
      ...base,
      comparable: false,
      valueStatus: 'unreadable',
      matches: null,
      actual: null,
      isConfigured: null,
    }
  }
  const block = parsed.blocks.find((item) => patchBlockIds(pluginId).includes(item.id))
  if (!block) {
    return { ...base, comparable: true, valueStatus: 'missing', matches: false, actual: null, isConfigured: false }
  }
  const got = readPath(block.tree, cfg.key)
  if (got.unverifiable) {
    return { ...base, comparable: false, valueStatus: 'unreadable', matches: null, actual: null, isConfigured: null }
  }
  if (!got.found) {
    return { ...base, comparable: true, valueStatus: 'missing', matches: false, actual: null, isConfigured: false }
  }
  const matches = recommendationMet(got.value, cfg.recommended)
  return {
    ...base,
    comparable: true,
    valueStatus: matches ? 'match' : 'mismatch',
    matches,
    actual: got.value,
    isConfigured: matches,
  }
}

function readAnywhere (parsed, key) {
  if (!parsed || parsed.ok !== true) return { found: false }
  for (const block of parsed.blocks) {
    if (block.id === key) {
      const direct = readPath(block.tree, 'auto')
      if (key === 'compaction-basic' && direct.found) return direct
    }
    const got = readPath(block.tree, key)
    if (got.found) return got
  }
  return { found: false }
}

/**
 * 聚合时的成本叠注入。只使用仓库里已有的口径，不报 Token 数、配额余额或账单。
 */
export function assessCostOverlap (diagnoses, parsed) {
  const installed = new Set(diagnoses.filter((item) => item.installed === true).map((item) => item.id))
  const findings = []

  if (installed.has('dsh-context')) {
    const owners = []
    if (installed.has('dsh-mnemon')) owners.push('dsh-mnemon 的记忆注入')
    if (installed.has('dsh-planning-with-files')) owners.push('dsh-planning-with-files 的计划注入')
    if (installed.has('billion-context')) owners.push('billion-context 的长会话压缩')
    findings.push({
      id: 'dsh-context-prefix',
      concern: 'context',
      stacked: 'possible',
      title: 'dsh-context 的 System Prompt 前后缀',
      detail: '用量面板上的成本是启发式估算，不是账单。前后缀会追加到每个会话，包括子代理。cordis.patch.yml 里读不到前后缀正文，这里不报 Token 数。',
      change: owners.length
        ? '前后缀留空。已在位的注入留给 ' + owners.join('、') + '，不要用前后缀再灌一遍。'
        : '前后缀留空，避免把一段说明写进每个会话。',
    })
  }

  if (installed.has('billion-context')) {
    const auto = readAnywhere(parsed, 'compaction-basic')
    const compact = parsed && parsed.ok
      ? parsed.blocks.find((item) => item.id === 'command-compact')
      : null
    const disabled = compact ? readPath(compact.tree, 'disabled') : { found: false }
    let stacked = 'possible'
    let detail = '长会话压缩只应由 billion-context 做。压缩结果不是原始记录，面板不报缓存命中次数。'
    if ((auto.found && auto.value === true) || (disabled.found && disabled.value === false)) stacked = 'yes'
    if (auto.found && auto.value === false && disabled.found && disabled.value === true) stacked = 'no'
    if (!auto.found && !disabled.found) {
      detail += ' 这份文件里没看到 compaction-basic 的 auto，也没看到 command-compact 的 disabled，不能判断另一套压缩是否还开着。'
    } else if (stacked === 'yes') {
      detail += ' 读到另一套压缩还开着，会和 billion-context 叠在同一次请求上。'
    } else if (stacked === 'no') {
      detail += ' 读到 compaction-basic 的 auto 为 false，且 command-compact 的 disabled 为 true。'
    } else {
      detail += ' 只读到其中一项，另一项看不到。'
    }
    findings.push({
      id: 'billion-context-stack',
      concern: 'context',
      stacked,
      title: '长会话压缩是否叠了两套',
      detail,
      change: '另一套自动压缩关掉，只留 billion-context。',
    })
  }

  if (installed.has('dsh-mnemon')) {
    const diag = diagnoses.find((item) => item.id === 'dsh-mnemon')
    const view = (diag && diag.configs || []).find((cfg) => cfg.key === 'memoryView')
    let stacked = 'possible'
    let detail = 'memoryView 的省法是 default-three-tier：热记忆常驻，索引和冷存按需展开。面板不报展开了多少 Token。'
    if (view && view.matches === true) {
      stacked = 'no'
      detail += ' 当前值与这项推荐一致。'
    } else if (view && view.matches === false) {
      stacked = 'yes'
      detail += ' 当前值不是这项推荐，记忆有可能整段进上下文。'
    } else {
      detail += ' 现在读不到这项的值。'
    }
    findings.push({
      id: 'mnemon-tier',
      concern: 'token',
      stacked,
      title: '记忆是否按三层按需展开',
      detail,
      change: '记忆注入只由 dsh-mnemon 做。要用三层策略，在这一行确认写入推荐配置。',
    })
  }

  if (installed.has('dsh-planning-with-files') && installed.has('dsh-mnemon')) {
    findings.push({
      id: 'plan-and-memory',
      concern: 'context',
      stacked: 'possible',
      title: '计划文件和热记忆',
      detail: '计划每轮注入的是 task_plan.md、findings.md、progress.md。若热记忆里再写一份计划全文，同一次会话会看到两遍。面板没有去读这两处正文，也不报 Token 数。',
      change: '计划只留在那三份文件里，不要再写进热记忆全文或 System Prompt 前后缀。',
    })
  }

  if (installed.has('dsh-squeeze') && installed.has('dsh-mnemon')) {
    findings.push({
      id: 'squeeze-memory',
      concern: 'context',
      stacked: 'possible',
      title: '长材料摘要和热记忆',
      detail: '长材料交 dsh-squeeze 的 helper 摘要，主模型只拿答案。材料会外发给 helper。若再把原文放进热记忆，主模型仍会看到长文。面板不报 helper 的花费。',
      change: '摘要只由 dsh-squeeze 做。要留下的结论再进记忆，不要把原文当热记忆展开。',
    })
  }

  if (installed.has('@liustack/modsearch')) {
    let fetchProvider = { found: false }
    if (parsed && parsed.ok) {
      for (const block of parsed.blocks) {
        const got = readPath(block.tree, 'fetchProvider')
        if (got.found) fetchProvider = got
      }
    }
    let stacked = 'possible'
    let detail = 'keyless 配额要自己管。省法是把抓取钉在本地 http，避免云侧 reader 去共享搜索额度。面板不报剩余额度。'
    if (fetchProvider.found && fetchProvider.value === 'http') {
      stacked = 'no'
      detail += ' 读到 fetchProvider 为 http。'
    } else if (fetchProvider.found) {
      stacked = 'yes'
      detail += ' 读到 fetchProvider 不是 http，云侧抓取会去共享搜索额度。'
    } else {
      detail += ' 这份文件里没看到 fetchProvider。'
    }
    findings.push({
      id: 'modsearch-quota',
      concern: 'quota',
      stacked,
      title: '联网抓取是否共用搜索额度',
      detail,
      change: '抓取保持本地 http。长文交给 dsh-squeeze，不整篇注入会话。',
    })
  }

  return { ok: true, findings }
}

/**
 * 诊断指定插件或全量插件的配置对齐状态
 */
export function diagnosePluginAlignment(pluginId = null, options = {}) {
  const audit = auditStitchStatus()
  const source = options && Object.prototype.hasOwnProperty.call(options, 'sourceText')
    ? { ok: true, content: options.sourceText == null ? '' : String(options.sourceText) }
    : readProfilePatch()
  const readable = source.ok === true
  const parsed = readable ? parseIdBlocks(source.content || '') : { ok: false, blocks: [] }

  const targets = pluginId
    ? audit.items.filter((item) => item.id === pluginId)
    : audit.items

  const diagnoses = targets.map((plugin) => {
    const configDrifts = []

    for (const cfg of plugin.configs) {
      configDrifts.push(classifyConfig(cfg, plugin.id, parsed, readable))
    }

    const patchStatuses = plugin.patches.map((p) => {
      // 检查补丁文件是否存在于工作区或项目根
      const patchPath = join(process.cwd(), p.file)
      const patchFilePresent = existsSync(patchPath)
      return {
        id: p.id,
        file: p.file,
        why: p.why,
        installed: patchFilePresent,
        status: patchFilePresent ? 'applied' : 'missing-patch-file',
      }
    })

    const hasDrift = configDrifts.some((c) => c.matches === false)

    return {
      id: plugin.id,
      title: plugin.title,
      category: plugin.category,
      role: plugin.role,
      installed: plugin.installed,
      dataReady: plugin.dataReady,
      detail: plugin.detail,
      installCmd: plugin.installCmd,
      hasDrift,
      configs: configDrifts,
      patches: patchStatuses,
      stitch: plugin.stitch,
      capability: plugin.capability,
      handoff: plugin.handoff,
      cost: plugin.cost,
    }
  })

  return {
    ok: true,
    total: diagnoses.length,
    driftCount: diagnoses.filter((d) => d.hasDrift).length,
    summary: audit.summary,
    profileReadable: readable,
    profileNote: readable ? '' : (source.message || '读不到 profile 的 cordis.patch.yml，不能按值判断漂移。'),
    costOverlap: assessCostOverlap(diagnoses, parsed),
    diagnoses,
  }
}

export function previewAlignmentApply (pluginId) {
  return previewProfileApply(pluginId)
}

export function applyAlignment (pluginId, confirm) {
  if (confirm !== true) {
    return { ok: false, message: '需要在面板上确认后才写入。这次没有写 profile。' }
  }
  return applyProfileRecommendation(pluginId)
}

/**
 * 生成推荐的配置补丁片段（可用于查看或合入 profile 配置）
 */
export function generateAlignmentPatchSnippet(pluginId) {
  const plugin = WORKFLOW_STITCH_BLUEPRINT.find((p) => p.id === pluginId)
  if (!plugin) {
    return { ok: false, message: `未知的插件 ID: ${pluginId}` }
  }

  const lines = [
    `# ==========================================`,
    `# 缝合配置推荐: ${plugin.title} (${plugin.name})`,
    `# 解决需求: ${plugin.why}`,
    `# 缝合效果: ${plugin.stitch.role} - ${plugin.stitch.description}`,
    `# ==========================================`,
  ]

  for (const cfg of plugin.configs) {
    lines.push(`# [配置项] ${cfg.key}`)
    lines.push(`# 目的: ${cfg.why}`)
    lines.push(`# 效果: ${cfg.effect}`)
    lines.push(`${cfg.key}: ${JSON.stringify(cfg.recommended)}`)
    lines.push('')
  }

  return {
    ok: true,
    pluginId,
    title: plugin.title,
    snippet: lines.join('\n'),
  }
}
