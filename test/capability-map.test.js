/**
 * 能力地图（附属能力）：三问数据合成的只读契约。
 * ① DSH 内置六组 ② 插件六域（实时归组 + 静态目录）③ 最终需要与预设选型。
 * 纯函数、不读盘、不写盘——用注入的假数据覆盖，确保面板拿到的是结构化常量。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BUILTIN_GROUPS,
  PLUGIN_DOMAINS,
  PLUGIN_CATALOG,
  DECISIONS,
  CAPABILITY_MAP_SOURCE,
  buildCapabilityMap,
  projectTypeOf,
  analyzeCapabilityGap,
} from '../lib/capability-map.js'

test('内置六组是稳定的静态盘点，含模块与作用', () => {
  assert.equal(BUILTIN_GROUPS.length, 6)
  for (const g of BUILTIN_GROUPS) {
    assert.ok(g.id && g.label && g.role, g.id)
    assert.ok(Array.isArray(g.modules) && g.modules.length > 0, g.id)
  }
  assert.equal(BUILTIN_GROUPS.filter((g) => g.id === 'runtime').length, 1)
})

test('插件六大工作流域齐全，每域有归组线索或 focus', () => {
  assert.deepEqual(PLUGIN_DOMAINS.map((d) => d.id), ['B1', 'B2', 'B3', 'B4', 'B5', 'B6'])
  assert.deepEqual(PLUGIN_CATALOG.map((d) => d.domain), ['B1', 'B2', 'B3', 'B4', 'B5', 'B6'])
})

test('能力地图不再收录已卸载的 dsh-deja（2026-12-14 已删）', () => {
  const allItems = PLUGIN_CATALOG.flatMap((d) => d.items)
  assert.ok(!allItems.some((s) => /deja/i.test(s)), '目录里不应再有 dsh-deja')
  const a4 = DECISIONS.find((d) => d.id === 'A4')
  assert.ok(a4)
  assert.ok(!/按需启用|deja 管历史检索/.test(a4.choice + a4.meaning), 'A4 决策不应再写 deja 分工/按需启用的误导')
  assert.match(a4.meaning, /卸载退役|已删/, 'A4 应如实记录 deja 已退役')
})

test('联网 owner 单一：内置检索组不再自称联网检索 owner，指向 modsearch', () => {
  const retrieval = BUILTIN_GROUPS.find((g) => g.id === 'retrieval')
  assert.ok(retrieval)
  // role 不应再以「联网检索」起头自称 owner；提到 modsearch 是 owner 是必要说明，保留。
  assert.ok(!/^联网检索/.test(retrieval.role), '内置底座不该以「联网检索」起头自称 owner')
  assert.match(retrieval.role, /modsearch/, '应指向真正的 sole owner')
})

test('projectTypeOf：认「【按项目类型选型：…】」锚点，退回 description 首句/label', () => {
  assert.equal(projectTypeOf({ description: '【按项目类型选型：领域问答 / 排障手册】以一个问题为单元。' }), '领域问答 / 排障手册')
  assert.equal(projectTypeOf({ description: '【按项目类型选型:资料仓】x' }), '资料仓')
  assert.equal(projectTypeOf({ description: '照着做的操作手册。分三段。' }), '照着做的操作手册')
  assert.equal(projectTypeOf({ label: '自由记录' }), '自由记录')
  assert.equal(projectTypeOf({}), '')
})

test('buildCapabilityMap：产出三问完整结构 + gap=0 + 来源', () => {
  const map = buildCapabilityMap()
  assert.equal(map.ok, true)
  assert.equal(map.builtin.length, 6)
  assert.equal(map.plugins.domains.length, 6)
  assert.equal(map.plugins.catalog.length, 6)
  assert.equal(map.plugins.perWorkspace, false)
  assert.equal(map.needed.gap, 0)
  assert.equal(map.needed.decisions.length, DECISIONS.length)
  assert.equal(map.source, CAPABILITY_MAP_SOURCE)
})

test('buildCapabilityMap：把实时插件快照按 role 归到对应域，缺数据不崩', () => {
  const plugins = {
    present: true,
    total: 3,
    perWorkspace: false,
    perWorkspaceWhy: '进程级',
    workflowPlugins: [
      { name: 'dsh-mnemon', version: '0.5.65', role: '记忆体', adjust: '原样', note: '记忆容器', disabled: false },
      { name: 'dsh-bws', version: '0.4.3', role: '凭证', adjust: '本地源码（link:）', note: '凭证金库', disabled: false },
      { name: 'dsh-planning-with-files', version: '1.0.4', role: '计划', adjust: '原样', note: '计划', disabled: false },
      { name: 'no-role', role: null },
    ],
  }
  const map = buildCapabilityMap({ plugins })
  const b1 = map.plugins.domains.find((d) => d.id === 'B1')
  const b4 = map.plugins.domains.find((d) => d.id === 'B4')
  const b2 = map.plugins.domains.find((d) => d.id === 'B2')
  assert.equal(b1.installed.length, 1)
  assert.equal(b1.installed[0].name, 'dsh-mnemon')
  assert.equal(b1.installed[0].role, '记忆体')
  assert.equal(b4.installed[0].name, 'dsh-bws')
  assert.equal(b4.installed[0].adjust, '本地源码（link:）')
  assert.equal(b2.installed.some((r) => r.name === 'dsh-planning-with-files'), true)
  assert.equal(map.plugins.total, 3)
  assert.equal(map.plugins.present, true)
  assert.equal(map.plugins.perWorkspaceWhy, '进程级')
  // 没注入插件数据时六域仍齐全，只是空组
  const empty = buildCapabilityMap({ plugins: {} })
  assert.ok(empty.plugins.domains.every((d) => d.installed.length === 0))
})

test('buildCapabilityMap：预设按 projectType 合成，锚点优先', () => {
  const presets = [
    { name: 'kcs', label: 'KCS', description: '【按项目类型选型：领域问答 / 排障手册】x', docs: { method: 'kcs', entry: 'docs/README.md' } },
    { name: 'minimal', label: 'Minimal', description: '脚本 / 调研工具。', docs: { method: 'code-as-truth' } },
  ]
  const map = buildCapabilityMap({ presets })
  assert.equal(map.needed.presets.length, 2)
  assert.equal(map.needed.presets[0].projectType, '领域问答 / 排障手册')
  assert.equal(map.needed.presets[0].method, 'kcs')
  assert.equal(map.needed.presets[0].entry, 'docs/README.md')
  assert.equal(map.needed.presets[1].projectType, '脚本 / 调研工具')
  assert.equal(map.needed.presets[1].method, 'code-as-truth')
})

// ---- 方案二无上下文安全评审回归锚点：先红后绿 ----
test('S1：diagnoses 为空但 plugins 非空（诊断源失败）不得把在位插件误报成未建模，也不得标实时判定', () => {
  // 触发：index.js catch 把 diagnoses 置 []，但 profile 仍有工作流插件。
  // 期望：缺诊断数据时保守不判（unmodeled 空、dataAvailable 依赖 diagnoses），不制造"10 处缺口"假象。
  const plugins = { workflowPlugins: [
    { name: 'dsh-bws', role: '凭证', disabled: false },
    { name: 'dsh-taskboard', role: '派发', disabled: false },
  ], others: [] }
  const g = analyzeCapabilityGap({ diagnoses: [], plugins })
  assert.deepEqual(g.unmodeled, [], '无 diagnoses 时不得把所有在位插件误报成未建模')
  assert.equal(g.dataAvailable, false, '诊断源失败时 dataAvailable 应为 false，不冒充有数据')
  // buildCapabilityMap 同口径：gapBasis/conclusion 都不能说"实时判定"
  const map = buildCapabilityMap({ diagnoses: [], plugins })
  assert.equal(map.needed.gap, 0)
  assert.doesNotMatch(map.needed.gapBasis, /实时判定/)
  assert.doesNotMatch(map.needed.conclusion, /实时判定/)
})

test('S2：hasDiagnoses 但 dataAvailable=false 时 gapBasis 与 conclusion 口径一致（不冒出"无需新装"肯定判断）', () => {
  const map = buildCapabilityMap({ diagnoses: [], plugins: {} })
  assert.match(map.needed.gapBasis, /未探测/)
  assert.doesNotMatch(map.needed.conclusion, /无需新装|已覆盖/)
  assert.match(map.needed.conclusion, /未探测|未注入/)
})

test('S3：多主人判据认 capabilityKey / 归一 capability，同能力不同自然句也能归并', () => {
  // 真实 blueprint 的 capability 是各不相同的自然句：靠显式 capabilityKey 归一，不能只按字节分组。
  const diagnoses = [
    diag('plug-a', { capability: '跨会话记忆：热记忆注入', capabilityKey: 'memory' }),
    diag('plug-b', { capability: '记忆容器与检索（另一种表述）', capabilityKey: 'memory' }),
  ]
  const g = analyzeCapabilityGap({ diagnoses, plugins: {} })
  assert.equal(g.conflicts.length, 1, '同 capabilityKey 的多个 sole 应归为多主人')
  assert.deepEqual(g.conflicts[0].owners.sort(), ['plug-a', 'plug-b'])
})

test('端到端：真实 blueprint diagnoses 仍 0 conflict；注入第二同 key owner 检出 conflict', async () => {
  const { diagnosePluginAlignment } = await import('../lib/services/stitch-sync.js')
  const diagnoses = diagnosePluginAlignment().diagnoses || []
  // 现状：每个 key 唯一，无误报
  const g1 = analyzeCapabilityGap({ diagnoses, plugins: {} })
  assert.equal(g1.conflicts.length, 0, '真实数据每 key 唯一，不应误报多主人')
  assert.ok(diagnoses.every((d) => typeof d.capabilityKey === 'string' && d.capabilityKey), '真实 diagnoses 须带 capabilityKey')
  // 管道打通：复制一个同 key + sole 的 owner 注入 → 应检出 1 conflict
  const dupe = { ...diagnoses[0], id: diagnoses[0].id + '-clone' }
  const g2 = analyzeCapabilityGap({ diagnoses: [...diagnoses, dupe], plugins: {} })
  assert.equal(g2.conflicts.length, 1, '同 capabilityKey 的两个 sole owner 应被检出为多主人')
  assert.deepEqual(g2.conflicts[0].owners.sort(), [diagnoses[0].id, dupe.id].sort())
})

// ---- 无上下文安全评审 F1/F2/F3 的回归锚点：先红后绿 ----
test('F1：未注入 diagnoses 时结论如实标未探测，不冒充实时缺口、明确以插件配合卡为准', () => {
  const map = buildCapabilityMap()
  assert.match(map.needed.conclusion, /未探测/)
  assert.match(map.needed.conclusion, /插件配合/)
  assert.doesNotMatch(map.needed.conclusion, /实时判定|无需新装/)
  assert.match(map.needed.gapBasis || '', /未探测|快照/)
})

test('F2：perWorkspace 跟随注入的权威值，不硬编码', () => {
  assert.equal(buildCapabilityMap({ plugins: { perWorkspace: true } }).plugins.perWorkspace, true)
  assert.equal(buildCapabilityMap({ plugins: { perWorkspace: false } }).plugins.perWorkspace, false)
  assert.equal(buildCapabilityMap().plugins.perWorkspace, false)
})

test('F2：注入的共享设施清单被如实暴露（含 ok 状态），不是白读', () => {
  const map = buildCapabilityMap({ shared: [
    { id: 'taskboard', label: '看板', ok: true, detail: '' },
    { id: 'bws', label: '凭证', ok: false, detail: '缺' },
  ] })
  assert.equal(map.shared.length, 2)
  assert.equal(map.shared[0].id, 'taskboard')
  assert.equal(map.shared[0].ok, true)
  assert.equal(map.shared[1].ok, false)
  assert.equal(buildCapabilityMap().shared.length, 0)
})

test('F3：检索角色的插件归到 B5 检索与工具，不是 B1', () => {
  const map = buildCapabilityMap({ plugins: { workflowPlugins: [
    { name: 'dsh-plugin-rea', role: '检索' },
    { name: 'dsh-mnemon', role: '记忆体' },
  ] } })
  const b1 = map.plugins.domains.find((d) => d.id === 'B1')
  const b5 = map.plugins.domains.find((d) => d.id === 'B5')
  assert.equal(b1.installed.some((r) => r.name === 'dsh-plugin-rea'), false)
  assert.equal(b5.installed.some((r) => r.name === 'dsh-plugin-rea'), true)
  assert.equal(b1.installed.some((r) => r.name === 'dsh-mnemon'), true)
})

// ---- 方案二：实时缺口判定（宪法 §2）——测试先行 ----
// diagnoses 项形状：{ id, installed, capability, handoff:{plugin,gap}, cost:{sole}, role }
const diag = (id, extra = {}) => ({
  id,
  installed: true,
  capability: 'cap:' + id,
  handoff: { plugin: 'dsh-governance', gap: '' },
  cost: { sole: id + ' 独占' },
  role: '',
  ...extra,
})

test('analyzeCapabilityGap：无数据时 dataAvailable=false，不冒充 0 缺口', () => {
  const g = analyzeCapabilityGap({ diagnoses: [], plugins: {} })
  assert.equal(g.dataAvailable, false)
  assert.equal(g.total, 0)
  assert.deepEqual(g.conflicts, [])
  assert.deepEqual(g.missing, [])
  assert.deepEqual(g.unmodeled, [])
})

test('analyzeCapabilityGap：多主人——同一能力两个 sole 在位 → conflict（declared）', () => {
  const diagnoses = [
    diag(' plug-a', { capability: '联网检索', cost: { sole: '联网只由 A 做' } }),
    diag('plug-b', { capability: '联网检索', cost: { sole: '联网只由 B 做' } }),
  ].map((d) => ({ ...d, id: d.id.trim() }))
  const g = analyzeCapabilityGap({ diagnoses, plugins: {} })
  assert.equal(g.dataAvailable, true)
  assert.equal(g.conflicts.length, 1)
  assert.deepEqual(g.conflicts[0].owners.sort(), ['plug-a', 'plug-b'])
  assert.equal(g.conflicts[0].inferred, undefined, 'conflict 是 declared 事实，不标 inferred')
})

test('analyzeCapabilityGap：能力缺位——handoff 目标不在位 → missing（declared）', () => {
  const diagnoses = [
    diag('modsearch', { capability: '联网取证', handoff: { plugin: 'dsh-squeeze', gap: '长文交出去' } }),
  ]
  // 在位全集只给 modsearch：squeeze 不在位
  const g = analyzeCapabilityGap({ diagnoses, plugins: { workflowPlugins: [], others: [] } })
  assert.equal(g.missing.length, 1)
  assert.equal(g.missing[0].from, 'modsearch')
  assert.equal(g.missing[0].missingOwner, 'dsh-squeeze')
  assert.equal(g.missing[0].gap, '长文交出去')
})

test('analyzeCapabilityGap：handoff 目标在 others 里也算在位（不误报缺位）', () => {
  const diagnoses = [
    diag('modsearch', { handoff: { plugin: 'dsh-squeeze', gap: '' } }),
  ]
  const plugins = { workflowPlugins: [], others: [{ name: 'dsh-squeeze', disabled: false, role: null }] }
  const g = analyzeCapabilityGap({ diagnoses, plugins })
  assert.equal(g.missing.length, 0, 'squeeze 在 others 里已装，不算缺位')
})

test('analyzeCapabilityGap：孤儿——在位 workflowPlugin 无能力声明且非交接目标 → unmodeled（inferred）', () => {
  // mnemon 声明了 handoff→dsh-governance，所以 governance 是交接目标、不是孤儿；bws 两者都不是 → 孤儿。
  const diagnoses = [diag('dsh-mnemon', { handoff: { plugin: 'dsh-governance', gap: '' } })]
  const plugins = { workflowPlugins: [{ name: 'dsh-bws', role: '凭证', disabled: false }, { name: 'dsh-governance', role: '约束', disabled: false }], others: [] }
  const g = analyzeCapabilityGap({ diagnoses, plugins })
  const names = g.unmodeled.map((u) => u.id)
  assert.ok(names.includes('dsh-bws'))
  // dsh-governance 是多条 handoff 的目标，不该当孤儿
  assert.ok(!names.includes('dsh-governance'))
  assert.equal(g.unmodeled.find((u) => u.id === 'dsh-bws').inferred, true)
})

test('analyzeCapabilityGap：停用的 workflowPlugin 不算在位、不算孤儿', () => {
  const plugins = { workflowPlugins: [{ name: 'dsh-plugin-rea', role: '检索', disabled: true }], others: [] }
  const g = analyzeCapabilityGap({ diagnoses: [], plugins })
  assert.ok(!g.unmodeled.some((u) => u.id === 'dsh-plugin-rea'))
})

test('analyzeCapabilityGap：纯函数，不改注入对象', () => {
  const diagnoses = [diag('a')]
  const plugins = { workflowPlugins: [{ name: 'x', role: '凭证', disabled: false }], others: [] }
  const a = JSON.stringify({ diagnoses, plugins })
  analyzeCapabilityGap({ diagnoses, plugins })
  assert.equal(JSON.stringify({ diagnoses, plugins }), a)
})

test('buildCapabilityMap：注入 diagnoses 时 needed 带实时 gap，未声明回退快照口径', () => {
  const diagnoses = [diag('modsearch', { handoff: { plugin: 'dsh-squeeze', gap: '长文' } })]
  const map = buildCapabilityMap({ diagnoses, plugins: { workflowPlugins: [], others: [] } })
  assert.ok(map.needed.gap > 0)
  assert.match(map.needed.gapBasis, /实时/)
  assert.ok(Array.isArray(map.needed.gaps))
  const bare = buildCapabilityMap()
  assert.equal(bare.needed.gap, 0)
  assert.match(bare.needed.gapBasis, /未探测|快照/)
})

test('buildCapabilityMap：纯函数，不改注入对象', () => {
  const input = {
    plugins: { workflowPlugins: [{ name: 'x', role: '记忆体' }] },
    presets: [{ name: 'kcs', docs: { method: 'kcs' } }],
  }
  const snapshot = JSON.stringify(input)
  buildCapabilityMap(input)
  assert.equal(JSON.stringify(input), snapshot)
  // 返回结构与入参不共享引用：改返回值不反过来污染下一轮
  const a = buildCapabilityMap(input)
  a.builtin[0].modules.push('mutated')
  const b = buildCapabilityMap(input)
  assert.equal(b.builtin[0].modules.includes('mutated'), false)
})
