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
 * 合成三问能力地图。纯函数：不读盘、不写盘、不 spawn。
 * @param {{ plugins?: object, presets?: object[], shared?: object[] }} [input]
 * @returns {object} 只读快照
 */
export function buildCapabilityMap (input = {}) {
  const presets = Array.isArray(input.presets) ? input.presets : []
  // 单一口径：perWorkspace 跟随权威 pluginBoard()；shared 清单如实透出（index.js 已读好，不白读）。
  const shared = Array.isArray(input.shared) ? input.shared.map((s) => ({ ...s })) : []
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
      // gap/conclusion 是 2026-12-12 的盘点快照，不是实时探测：如实标注口径，
      // 真实「在不在位/有没有漂移」由面板「插件配合」卡（stitch-diagnose）给出，避免判断分叉。
      gap: 0,
      gapBasis: '2026-12-12 人工盘点快照（非实时探测）',
      conclusion: '盘点快照（2026-12-12）：按当时盘点六域已覆盖、无需新装插件；'
        + '实时在位状态与漂移以「插件配合」卡为准。工作 = 配置对齐 + 预设校准 + 消灭判断分叉。',
    },
    shared,
    source: CAPABILITY_MAP_SOURCE,
  }
}
