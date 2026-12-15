/**
 * 能力地图：三问盘点的**只读数据合成**（附属能力）。
 *
 * 回答用户反复要回答的三个问题（见 work-flow/docs/参考/工作流能力地图-三问盘点-2026-12-12.md）：
 *   ① DSH 本身已有哪些能力（内置底座，静态盘点）
 *   ② 插件可提供哪些能力（六域，实时读 pluginBoard + 静态全量目录）
 *   ③ 最终需要哪些能力（用户决策快照 + 按项目类型的 6 套预设）
 *
 * 硬约束：
 *  - 纯只读，不写盘、不 spawn、不读凭证。所有实时数据由调用方注入（index.js 传已读好的快照），
 *    本模块只做归组与合成，便于单测用假数据覆盖。
 *  - 插件是进程级的（无按区启停钩子），所以这里**不给任何按区开关**——只如实展示。
 *  - 静态清单（内置六组 / 决策 / 全量目录）是 2026-12-12 人工盘点的结果，来源写在 `source`，
 *    不冒充程序探测；实时部分才来自注入数据。
 */

/** ① DSH 内置底座六组（静态盘点：不装插件就有）。 */
export const BUILTIN_GROUPS = [
  { id: 'runtime', label: '推理与会话', modules: ['llm', 'session', 'session-persistence-jsonl', 'compaction', 'spill', 'token-meter'], role: '模型接入、会话持久化、上下文压缩与投影、计量' },
  { id: 'exec', label: '执行与边界', modules: ['tool-bash', 'tool-fs', 'tool-jobs', 'sandbox', 'permission', 'approval', 'working-directory'], role: '工具执行、沙箱隔离、权限与审批、工作目录' },
  { id: 'multi-agent', label: '多 agent', modules: ['subagent', 'agent-team', 'workflow-ptc', 'goal', 'plan-mode', 'schedule'], role: '子代理、团队、工作流编排、目标驱动、计划、定时' },
  { id: 'retrieval', label: '检索与集成', modules: ['web-search', 'web-fetch', 'mcp-manager', 'mcp-resources', 'skill'], role: 'web 通道 seam、MCP 接入、技能系统（联网检索的 sole owner 是 @liustack/modsearch，不在内置底座）' },
  { id: 'storage', label: '存储与投影', modules: ['storage', 'storage-json', 'session-query-sqlite', 'session-projection'], role: '结构化存储、会话索引与投影' },
  { id: 'ui', label: '界面与面板', modules: ['ui-sidebar', 'ui-settings', 'ui-chat', 'plugin-manager'], role: 'Web GUI 各类面板' },
]

/** ② 六大工作流域。role 对齐 lib/plugins.js 的 WORKFLOW_PLUGINS.role。 */
export const PLUGIN_DOMAINS = [
  { id: 'B1', label: '记忆与知识', focus: '经验沉淀与上下文', roles: ['记忆体'] },
  { id: 'B2', label: '任务与项目', focus: '跨轮次派发与过程规划', roles: ['派发', '计划'] },
  { id: 'B3', label: '验证与治理', focus: '方案声明、验证闭环与坏插件隔离', roles: ['约束', '健壮性'] },
  { id: 'B4', label: '凭证与数据', focus: '密钥不进仓库与对话', roles: ['凭证'] },
  // role '检索' 在 lib/plugins.js 的 WORKFLOW_PLUGINS 里，权威归到本域；B1 只留「记忆体」。
  { id: 'B5', label: '检索与工具', focus: '联网检索、页面读取与上下文召回', roles: ['检索'] },
  { id: 'B6', label: '界面与体验', focus: '侧栏、主题、路由与诊断（通用插件）', roles: [] },
]

/** ② 插件全量目录快照（2026-12-12 盘点的 29 个已装第三方，按六域）。 */
export const PLUGIN_CATALOG = [
  { domain: 'B1', items: ['dsh-mnemon', 'dsh-context', 'billion-context', 'dsh-squeeze', 'dsh-streamfold', '@anionex/dsh-turn-rewind'] },
  { domain: 'B2', items: ['dsh-taskboard', 'dsh-planning-with-files', 'dsh-agent-lines', '@linxin666/dsh-session-archive'] },
  { domain: 'B3', items: ['dsh-governance', 'dsh-gate（CLI 非插件）'] },
  { domain: 'B4', items: ['dsh-bws', 'dsh-xdpool'] },
  { domain: 'B5', items: ['@liustack/modsearch', 'dsh-plugin-rea'] },
  { domain: 'B6', items: ['dsh-better-sidebar', 'dsh-claude-style', 'dsh-url-router', 'dsh-fast', 'dsh-housekeeper', 'dsh-composer-history', 'dsh-prompt-enhance', 'dsh-quote-followup', 'dsh-delete-message', '@kenz1117/dsh-ui-usage-billing', '@linxin666/dsh-client-ui-git-graph', 'dsh-plugin-guard'] },
]

/** ③ 用户 2026-12-12 的决策快照（骨架按推荐、域全保留、文档架构作附属、按项目类型预设）。 */
export const DECISIONS = [
  { id: 'A1', topic: '交付前验证闭环', choice: '撤销（全局生效，不按区声明）', meaning: '本区 VERIFY.md + 闸门已在位，无需写任何声明' },
  { id: 'A2', topic: '文档方法', choice: 'diataxis', meaning: '本区已是 diataxis，沿用' },
  { id: 'A3', topic: '任务驱动', choice: 'pwf + taskboard 配合', meaning: '文件规划管过程，看板管验收与可视化' },
  { id: 'A4', topic: '记忆主存储', choice: 'mnemon 单一主存储', meaning: 'mnemon 管经验沉淀与历史检索（配合官方 session-search）；deja 已于 2026-12-14 卸载退役' },
  { id: 'B', topic: '六域', choice: '全保留', meaning: '现有插件已覆盖，不需要新装任何东西' },
  { id: 'C1', topic: '文档架构生成', choice: '治理插件的附属能力', meaning: '不独立成插件，产出落在 docs.method 声明的骨架里' },
  { id: 'C2', topic: '工作流形态', choice: '按项目类型分多套预设', meaning: '已有 6 套预设，只校准 description，不重复造' },
]

export const CAPABILITY_MAP_SOURCE = 'docs/参考/工作流能力地图-三问盘点-2026-12-12.md'

/** 从预设 description 的「【按项目类型选型：…】」锚点抽出适合的项目类型。 */
export function projectTypeOf (preset) {
  const desc = typeof preset?.description === 'string' ? preset.description : ''
  const m = /【按项目类型选型[:：]([^】]+)】/.exec(desc)
  if (m) return m[1].trim()
  // 没有锚点的旧预设：退回 description 第一句，再退回 label。
  const first = desc.split(/[。\n]/)[0].trim()
  return first || (typeof preset?.label === 'string' ? preset.label : '')
}

/**
 * 把注入的实时数据按六域归组。
 * @param {object} plugins pluginBoard() 的返回值（可缺，缺则空组）
 */
function groupPlugins (plugins) {
  const board = plugins && typeof plugins === 'object' ? plugins : {}
  const rows = Array.isArray(board.workflowPlugins) ? board.workflowPlugins : []
  const byRole = new Map()
  for (const row of rows) {
    if (!row || typeof row.role !== 'string') continue
    if (!byRole.has(row.role)) byRole.set(row.role, [])
    byRole.get(row.role).push({
      name: row.name,
      version: row.version || '',
      adjust: row.adjust || '',
      disabled: Boolean(row.disabled),
      note: row.note || '',
    })
  }
  return PLUGIN_DOMAINS.map((d) => ({
    id: d.id,
    label: d.label,
    focus: d.focus,
    installed: d.roles.flatMap((role) => (byRole.get(role) || []).map((r) => ({ ...r, role }))),
  }))
}

/**
 * 实时能力缺口判定（宪法 §2：生态真相 = 在位 × 能力声明 × 冲突判定）。
 *
 * 纯函数：不读盘、不写盘、不 spawn。输入由调用方注入（index.js 传已读好的
 * diagnoses = diagnosePluginAlignment().diagnoses 与 pluginBoard()），本模块只做计算。
 *
 * 三判据：
 *  - 多主人（conflict，declared）：同一能力 key 有 ≥2 个 installed 且 sole 的 owner。
 *  - 能力缺位（missing，declared）：某条 handoff.plugin 目标不在在位全集。
 *  - 孤儿插件（unmodeled，inferred）：在位的 workflowPlugin 无 capability 声明、且不是任何 handoff 目标。
 *
 * 「在位全集」必须含 others（pluginBoard 里非 workflow 插件）：dsh-squeeze /
 * dsh-claude-style / dsh-governance 都是交接目标，只数 workflowPlugins 会把它们误报缺位。
 *
 * @param {{ diagnoses?: object[], plugins?: object }} [input]
 * @returns {{ dataAvailable: boolean, total: number, conflicts: object[], missing: object[], unmodeled: object[] }}
 */
export function analyzeCapabilityGap (input = {}) {
  const diagnoses = Array.isArray(input.diagnoses) ? input.diagnoses : []
  const board = input.plugins && typeof input.plugins === 'object' ? input.plugins : {}
  const workflow = Array.isArray(board.workflowPlugins) ? board.workflowPlugins : []
  const others = Array.isArray(board.others) ? board.others : []

  // 在位全集：diagnoses 里 installed 的 + board 里未 disabled 的（workflow + others）。
  const present = new Set()
  for (const d of diagnoses) {
    if (d && d.installed === true && typeof d.id === 'string' && d.id) present.add(d.id.trim())
  }
  for (const row of [...workflow, ...others]) {
    if (row && row.disabled !== true && typeof row.name === 'string' && row.name) present.add(row.name)
  }

  // handoff 目标全集（所有 diagnoses 声明的交接目标，含未装的）。
  const handoffTargets = new Set()
  for (const d of diagnoses) {
    const target = d && d.handoff && typeof d.handoff.plugin === 'string' ? d.handoff.plugin.trim() : ''
    if (target) handoffTargets.add(target)
  }

  const conflicts = []
  const missing = []
  const unmodeled = []

  // owner → capability：显式 capabilityKey 优先，否则用归一化 capability 串。
  const byCapability = new Map()
  for (const d of diagnoses) {
    if (!d || d.installed !== true || typeof d.id !== 'string' || !d.id) continue
    const id = d.id.trim()
    const capability = typeof d.capabilityKey === 'string' && d.capabilityKey
      ? d.capabilityKey.trim()
      : (typeof d.capability === 'string' ? d.capability.trim() : '')
    const sole = typeof d.sole === 'boolean'
      ? d.sole
      : Boolean(d.cost && typeof d.cost.sole === 'string' && d.cost.sole.trim())
    if (capability) {
      if (!byCapability.has(capability)) byCapability.set(capability, [])
      byCapability.get(capability).push({ id, sole })
    }
    const target = d.handoff && typeof d.handoff.plugin === 'string' ? d.handoff.plugin.trim() : ''
    if (target && !present.has(target)) {
      missing.push({
        from: id,
        missingOwner: target,
        gap: (d.handoff && typeof d.handoff.gap === 'string') ? d.handoff.gap : '',
        targetId: target,
      })
    }
  }

  for (const [capability, owners] of byCapability.entries()) {
    const solos = owners.filter((o) => o.sole).map((o) => o.id)
    if (solos.length >= 2) conflicts.push({ capability, owners: solos.sort() })
  }

  // 孤儿：在位的 workflowPlugin，无 capability 声明，且不是任何 handoff 目标。
  // 必须有 diagnoses 才算「声明集」可读：诊断源失败（diagnoses=[]）时不能把全部在位插件误报成未建模。
  if (diagnoses.length > 0) for (const row of workflow) {
    if (!row || row.disabled === true || typeof row.name !== 'string' || !row.name) continue
    if (handoffTargets.has(row.name)) continue
    const declared = diagnoses.find((d) => d && typeof d.id === 'string' && d.id.trim() === row.name)
    if (declared && typeof declared.capability === 'string' && declared.capability.trim()) continue
    unmodeled.push({ id: row.name, role: row.role || '', inferred: true })
  }

  // 扁平清单按 kind 归一，供面板逐项渲染「定位」按钮；桶数组仍保留供计数/断言。
  const items = [
    ...conflicts.map((c) => ({ kind: 'conflict', title: '多主人：' + c.capability, detail: '同时声明独占：' + c.owners.join('、'), targetId: c.owners[0] })),
    ...missing.map((m) => ({ kind: 'missing', title: '能力缺位：' + m.missingOwner, detail: (m.from ? m.from + ' 交接给 ' : '') + m.missingOwner + (m.gap ? '。' + m.gap : ''), targetId: m.targetId })),
    ...unmodeled.map((u) => ({ kind: 'unmodeled', title: '未建模：' + u.id, detail: '在位但无能力声明（按 role 推断：' + (u.role || '—') + '）', targetId: u.id })),
  ]
  const total = conflicts.length + missing.length + unmodeled.length
  return {
    // 缺口判定是否可信，取决于「能力声明集（diagnoses）」读没读到——不是仅看在位插件。
    // 诊断源失败（diagnoses=[]）时即使 profile 有插件，也不能标 dataAvailable=true。
    dataAvailable: diagnoses.length > 0,
    total,
    conflicts,
    missing,
    unmodeled,
    items,
  }
}

/**
 * 合成三问能力地图。纯函数：不读盘、不写盘、不 spawn。
 * @param {{ plugins?: object, presets?: object[], shared?: object[], diagnoses?: object[] }} [input]
 * @returns {object} 只读快照
 */
export function buildCapabilityMap (input = {}) {
  const presets = Array.isArray(input.presets) ? input.presets : []
  // 单一口径：perWorkspace 跟随权威 pluginBoard()；shared 清单如实透出（index.js 已读好，不白读）。
  const shared = Array.isArray(input.shared) ? input.shared.map((s) => ({ ...s })) : []
  // 方案二：单一口径 hasLive = 注入了 diagnoses 且声明集非空；
  // gaps / gap / gapBasis / conclusion 全部用它，避免字段分叉或误报「实时」。
  const hasDiagnoses = Array.isArray(input.diagnoses)
  const gapAnalysis = analyzeCapabilityGap({ diagnoses: input.diagnoses, plugins: input.plugins })
  const hasLive = hasDiagnoses && gapAnalysis.dataAvailable
  const gaps = hasLive ? gapAnalysis.items : []
  const gap = gaps.length
  const gapBasis = hasLive
    ? '实时判定（宪法 §2：在位 × 能力声明 × 冲突；来自 plugin alignment）'
    : '未探测（未读到 diagnoses 能力声明集，无法判定缺口；按 0 显示仅为占位，不代表已探测）'
  return {
    ok: true,
    builtin: BUILTIN_GROUPS.map((g) => ({ ...g, modules: [...g.modules] })),
    plugins: {
      domains: groupPlugins(input.plugins),
      catalog: PLUGIN_CATALOG.map((d) => ({ domain: d.domain, items: [...d.items] })),
      perWorkspace: Boolean(input.plugins?.perWorkspace),
      perWorkspaceWhy: typeof input.plugins?.perWorkspaceWhy === 'string' ? input.plugins.perWorkspaceWhy : '',
      total: typeof input.plugins?.total === 'number' ? input.plugins.total : 0,
      present: Boolean(input.plugins?.present),
    },
    needed: {
      decisions: DECISIONS.map((d) => ({ ...d })),
      presets: presets.map((p) => ({
        name: p.name,
        label: p.label || p.name,
        projectType: projectTypeOf(p),
        method: p.docs?.method || '',
        entry: p.docs?.entry || '',
        error: p.error || '',
      })),
      // 方案二：gap 从可观测事实实时派生（见 analyzeCapabilityGap），不再硬编码 0。
      // 无 diagnoses 注入时如实标「未探测」，不冒充「无缺口」；与「插件配合」卡同源（同一次 diagnose），避免判断分叉。
      gap,
      gapBasis,
      gaps,
      conclusion: hasLive
        ? (gap === 0
          ? '实时判定：当前在位插件无孤儿/多主人/能力缺位，无需新装插件。'
          : '实时判定：发现 ' + gap + ' 处能力缺口（多主人 ' + gapAnalysis.conflicts.length
            + ' / 能力缺位 ' + gapAnalysis.missing.length + ' / 未建模 ' + gapAnalysis.unmodeled.length
            + '），逐项在下方缺口段定位。')
        : '未探测：未读到 diagnoses 能力声明集，无法判定缺口；按 0 显示仅为占位，并不表示判定为真。'
          + '实时在位状态与漂移以「插件配合」卡为准。',
    },
    shared,
    source: CAPABILITY_MAP_SOURCE,
  }
}
