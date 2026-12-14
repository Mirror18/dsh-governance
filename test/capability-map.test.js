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

// ---- 无上下文安全评审 F1/F2/F3 的回归锚点：先红后绿 ----
test('F1：结论是带日期的盘点快照，不冒充实时缺口、明确以插件配合卡为准', () => {
  const map = buildCapabilityMap()
  assert.match(map.needed.conclusion, /盘点快照/)
  assert.match(map.needed.conclusion, /插件配合/)
  assert.doesNotMatch(map.needed.conclusion, /^缺口 = 0/)
  assert.match(map.needed.gapBasis || '', /快照/)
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
