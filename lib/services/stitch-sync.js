/**
 * 工作流插件配置同步与校准服务（Stitch Synchronization & Alignment）
 *
 * 核心功能：
 * 1. 比对当前环境实际配置与缝合蓝图推荐配置，精确识别配置漂移（Drift）；
 * 2. 导出可执行的补丁指导方案或自动同步片段（如 cordis.patch.yml 规则）；
 * 3. 针对记忆系统、任务看板、流式输入等模块，提供配置效果说明与调优指引。
 */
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
import {
  classifyOutsideConfig,
  classifySitePatch,
  contextOverlapFromAffixes,
  hotMemoryHas,
  loadBundleConfigs,
  loadLedger,
  loadSitePatches,
  readContextAffixes,
  readHotMemory,
} from './outside-recs.js'

// 真实插件把配置项放进了 `config:` 段（例如 mnemon），蓝图却按块顶层键写。
// 顶层读不到时回退到 `config.<key>`；优先顶层，保持旧夹具与老结构兼容。
function readConfigValue (block, key) {
  const direct = readPath(block.tree, key)
  if (direct.found) return direct
  return readPath(block.tree, 'config.' + key)
}

// 蓝图的推荐值是理想形状，真实插件用了等价但不同的形状。这里做有限归一，
// 只对蓝图明确标注 equivalent 的项生效，避免泛化掩盖真实漂移。
function equivalentRecommendation (cfg, actual) {
  // 形状不适用时返回 null，交回 recommendationMet 按原样比对（兼容标量夹具）。
  if (cfg.equivalent === 'idleReview-shape') {
    // {mode:'silent',trigger:'spawn'} ≡ {silent:true,provider:'spawn',...}
    if (actual && typeof actual === 'object' && !Array.isArray(actual) &&
        'silent' in actual && 'provider' in actual) {
      return actual.silent === true && actual.provider === 'spawn'
    }
    return null
  }
  if (cfg.equivalent === 'memoryView-shape') {
    // 标量 'default-three-tier' ≡ {strategyTypeId:'default-three-tier',...}
    if (actual && typeof actual === 'object' && !Array.isArray(actual) &&
        'strategyTypeId' in actual) {
      return actual.strategyTypeId === cfg.recommended
    }
    return null
  }
  return null
}

function classifyConfig (cfg, pluginId, parsed, readable) {
  const base = {
    key: cfg.key,
    recommended: cfg.recommended,
    why: cfg.why,
    effect: cfg.effect,
    targetFile: cfg.file,
  }
  const inPatch = String(cfg.file || '') === 'cordis.patch.yml'
  if (!inPatch) return null

  // 咨询项：真实插件根本没有这个键，置顶/注入是内建行为，面板无可写位置。
  // 标成不可比（matches:null），既不伪装 match，也不计入漂移。
  if (cfg.advisory === true) {
    return {
      ...base,
      comparable: false,
      valueStatus: 'advisory',
      matches: null,
      actual: null,
      isConfigured: null,
      livesAt: '插件内建行为，不是 cordis.patch.yml 里的键',
      note: cfg.why || '',
      writeBlock: '面板没有这个配置项的可写位置，按插件内建行为使用，不参与漂移判定。',
      navigate: {
        label: '无需改',
        text: '这是插件内建行为，不是配置文件里的键；按插件说明直接使用即可，面板没有可写位置，也不参与漂移判定。',
      },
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
  const got = readConfigValue(block, cfg.key)
  if (got.unverifiable) {
    return { ...base, comparable: false, valueStatus: 'unreadable', matches: null, actual: null, isConfigured: null }
  }
  if (!got.found) {
    return { ...base, comparable: true, valueStatus: 'missing', matches: false, actual: null, isConfigured: false }
  }
  const equivalent = equivalentRecommendation(cfg, got.value)
  const matches = equivalent == null ? recommendationMet(got.value, cfg.recommended) : equivalent
  return {
    ...base,
    comparable: true,
    valueStatus: matches ? 'match' : 'mismatch',
    matches,
    actual: got.value,
    isConfigured: matches,
    livesAt: 'profile 的 cordis.patch.yml',
    writable: true,
    writeBlock: '',
  }
}

// 读取路径支持 config: 嵌套：真实插件 bundle 把值写在块下的 config: 里
// （例：compaction-basic 的 config.auto、modsearch web 块的 config.fetchProvider）。
function readPathNested (tree, key) {
  const direct = readPath(tree, key)
  if (direct.found) return direct
  return readPath(tree, 'config.' + key)
}

// 多个 parsed 块集合依次查找，先命中先用：profile 层优先，其次插件 bundle 层。
// 这就是「只读一层配置源」误报的根因修复——bundle 层写着的生效值也要算数。
// blockId 给定时只查该 id 的块（auto/disabled 这类通用键靠它避免撞到别的块）。
function readAcross (parsedSources, key, blockId) {
  const sources = Array.isArray(parsedSources) ? parsedSources : [parsedSources]
  for (const parsed of sources) {
    if (!parsed || parsed.ok !== true) continue
    for (const block of parsed.blocks) {
      if (blockId && block.id !== blockId) continue
      const got = readPathNested(block.tree, key)
      if (got.found) return got
    }
  }
  return { found: false }
}

/**
 * 聚合时的成本叠注入。只使用仓库里已有的口径，不报 Token 数、配额余额或账单。
 */
export function assessCostOverlap (diagnoses, parsed, extraSources, options = {}) {
  const installed = new Set(diagnoses.filter((item) => item.installed === true).map((item) => item.id))
  const sources = [parsed, ...(Array.isArray(extraSources) ? extraSources : (extraSources ? [extraSources] : []))]
  // 热记忆只读一次，供「计划+热记忆」「长材料+热记忆」两条判定使用。
  const hot = readHotMemory(options)
  const findings = []

  if (installed.has('dsh-context')) {
    const owners = []
    if (installed.has('dsh-mnemon')) owners.push('dsh-mnemon 的记忆注入')
    if (installed.has('dsh-planning-with-files')) owners.push('dsh-planning-with-files 的计划注入')
    if (installed.has('billion-context')) owners.push('billion-context 的长会话压缩')
    const looked = contextOverlapFromAffixes(readContextAffixes(parsed), owners)
    findings.push({
      id: 'dsh-context-prefix',
      concern: 'context',
      stacked: looked.stacked,
      title: 'dsh-context 的 System Prompt 前后缀',
      detail: looked.detail,
      change: looked.change,
    })
  }

  if (installed.has('billion-context')) {
    const auto = readAcross(sources, 'auto', 'compaction-basic')
    const disabled = readAcross(sources, 'disabled', 'command-compact')
    let stacked = 'possible'
    let detail = '长会话压缩只应由 billion-context 做。压缩结果不是原始记录，面板不报缓存命中次数。'
    if ((auto.found && auto.value === true) || (disabled.found && disabled.value === false)) stacked = 'yes'
    if (auto.found && auto.value === false && disabled.found && disabled.value === true) stacked = 'no'
    if (!auto.found && !disabled.found) {
      detail += ' 这些配置文件里没看到 compaction-basic 的 auto，也没看到 command-compact 的 disabled，不能判断另一套压缩是否还开着。'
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
    const planInHot = hot.ok === true && hotMemoryHas(hot.text, 'plan')
    const stacked = hot.ok !== true ? 'possible' : (planInHot ? 'yes' : 'no')
    const detail = hot.ok !== true
      ? '读不到热记忆，无法判断计划全文是否也被灌进热记忆。计划每轮注入 task_plan.md、findings.md、progress.md，若热记忆里再写一份全文，同一次会话会看到两遍。这里不报 Token 数。'
      : planInHot
        ? '在热记忆里读到计划全文（计划文件结构标记），和 planning-with-files 每轮注入的 task_plan.md、findings.md、progress.md 会重复，同一次会话看到两遍。这里不报 Token 数。'
        : '热记忆可读，里面没有计划全文（无任务计划文件的结构标记），不会和 planning-with-files 每轮注入的 task_plan.md、findings.md、progress.md 重复。这里不报 Token 数。'
    findings.push({
      id: 'plan-and-memory',
      concern: 'context',
      stacked,
      title: '计划文件和热记忆',
      detail,
      change: '计划只留在那三份文件里，不要再写进热记忆全文或 System Prompt 前后缀。',
    })
  }

  if (installed.has('dsh-squeeze') && installed.has('dsh-mnemon')) {
    const rawInHot = hot.ok === true && hotMemoryHas(hot.text, 'raw')
    const stacked = hot.ok !== true ? 'possible' : (rawInHot ? 'yes' : 'no')
    const detail = hot.ok !== true
      ? '读不到热记忆，无法判断长材料原文是否也被放进热记忆。长材料交 dsh-squeeze 的 helper 摘要，主模型只拿答案；若再把原文放进热记忆，主模型仍会看到长文。这里不报 helper 的花费。'
      : rawInHot
        ? '在热记忆里读到长材料原文/摘录，主模型仍会看到长文，和 dsh-squeeze 的 helper 摘要重复。这里不报 helper 的花费。'
        : '热记忆可读，里面没有长材料原文/摘录，只由 dsh-squeeze 的 helper 摘要，主模型拿到的是答案。这里不报 helper 的花费。'
    findings.push({
      id: 'squeeze-memory',
      concern: 'context',
      stacked,
      title: '长材料摘要和热记忆',
      detail,
      change: '摘要只由 dsh-squeeze 做。要留下的结论再进记忆，不要把原文当热记忆展开。',
    })
  }

  if (installed.has('@liustack/modsearch')) {
    const fetchProvider = readAcross(sources, 'fetchProvider')
    let stacked = 'possible'
    let detail = 'keyless 配额要自己管。省法是把抓取钉在本地 http，避免云侧 reader 去共享搜索额度。面板不报剩余额度。'
    if (fetchProvider.found && fetchProvider.value === 'http') {
      stacked = 'no'
      detail += ' 读到 fetchProvider 为 http。'
    } else if (fetchProvider.found) {
      stacked = 'yes'
      detail += ' 读到 fetchProvider 不是 http，云侧抓取会去共享搜索额度。'
    } else {
      detail += ' 这些配置文件里没看到 fetchProvider。'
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
  const ledger = loadLedger(options)
  const sitePatches = loadSitePatches(options)
  const bundleConfigs = loadBundleConfigs(options)

  const targets = pluginId
    ? audit.items.filter((item) => item.id === pluginId)
    : audit.items

  const diagnoses = targets.map((plugin) => {
    const configDrifts = []

    for (const cfg of plugin.configs) {
      const row = classifyConfig(cfg, plugin.id, parsed, readable)
      configDrifts.push(row || classifyOutsideConfig(cfg, plugin, parsed, ledger, sitePatches))
    }

    const patchStatuses = plugin.patches.map((entry) => classifySitePatch(entry, sitePatches))

    const hasDrift = configDrifts.some((c) => c.matches === false) || patchStatuses.some((entry) => entry.matches === false)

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
      capabilityKey: plugin.capabilityKey,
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
    costOverlap: assessCostOverlap(diagnoses, parsed, bundleConfigs, options),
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
