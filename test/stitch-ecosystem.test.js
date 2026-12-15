import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  WORKFLOW_STITCH_BLUEPRINT,
  auditStitchStatus,
} from '../lib/services/stitch-blueprint.js'
import {
  assessCostOverlap,
  diagnosePluginAlignment,
  applyAlignment,
  generateAlignmentPatchSnippet,
} from '../lib/services/stitch-sync.js'
import { parseIdBlocks } from '../lib/services/patch-edit.js'
import {
  buildDocScaffoldContent,
  scaffoldEntry,
} from '../lib/services/architecture.js'
import { makeGovernanceRoute } from '../lib/route.js'

const BASE_HEADERS = {
  host: '127.0.0.1:3080',
  origin: 'http://127.0.0.1:3080',
  'content-type': 'application/json',
  'sec-fetch-site': 'same-origin',
}

function makeReq({ method = 'POST', headers = {}, body = null } = {}) {
  return {
    method,
    headers: { ...BASE_HEADERS, ...headers },
    socket: { remoteAddress: '127.0.0.1' },
    on(event, cb) {
      if (event === 'data' && body !== null) {
        setImmediate(() => cb(Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))))
      }
      if (event === 'end') setImmediate(() => cb())
      return this
    },
    destroy() {},
  }
}

function makeRes() {
  return {
    statusCode: null,
    headers: {},
    body: '',
    writeHead(status, headers) {
      this.statusCode = status
      this.headers = headers
      return this
    },
    end(chunk) {
      if (chunk !== undefined) this.body += chunk
    },
    json() {
      return this.body ? JSON.parse(this.body) : null
    },
  }
}

test('WORKFLOW_STITCH_BLUEPRINT: 包含 5 大工作流核心组件且具备完整三段论', () => {
  assert.ok(Array.isArray(WORKFLOW_STITCH_BLUEPRINT))
  assert.ok(WORKFLOW_STITCH_BLUEPRINT.length >= 5)

  const mnemon = WORKFLOW_STITCH_BLUEPRINT.find((p) => p.id === 'dsh-mnemon')
  assert.ok(mnemon, '必须包含长期记忆 mnemon 蓝图')
  assert.ok(mnemon.why && mnemon.why.length > 10, '必须阐述解决什么痛点')
  assert.ok(mnemon.configs.length >= 3, 'mnemon 必须包含多套关键配置')
  for (const cfg of mnemon.configs) {
    assert.ok(cfg.key, '配置必须有 key')
    assert.ok(cfg.why, '配置必须阐明为什么配置')
    assert.ok(cfg.effect, '配置必须阐明产生什么效果')
  }

  const taskboard = WORKFLOW_STITCH_BLUEPRINT.find((p) => p.id === 'dsh-taskboard')
  assert.ok(taskboard, '必须包含看板 taskboard 蓝图')
  assert.ok(taskboard.patches.length >= 1, 'taskboard 必须记录 session-sync 错误提取补丁')
  assert.equal(taskboard.patches[0].id, 'taskboard-session-sync-error')
})

test('WORKFLOW_STITCH_BLUEPRINT: 每项有唯一稳定 capabilityKey，供多主人判据归一', () => {
  const keys = WORKFLOW_STITCH_BLUEPRINT.map((p) => p.capabilityKey)
  assert.equal(keys.length, WORKFLOW_STITCH_BLUEPRINT.length)
  for (const k of keys) {
    assert.equal(typeof k, 'string', 'capabilityKey 必须是字符串: ' + k)
    assert.ok(k.trim().length > 0, 'capabilityKey 不能为空')
  }
  assert.equal(new Set(keys).size, keys.length, 'capabilityKey 必须唯一，否则同域插件会误报多主人')
  const expected = ['memory', 'taskboard', 'verification', 'layout', 'credentials', 'summarization', 'context-compaction', 'usage-display', 'planning', 'web-search']
  assert.deepEqual(keys.sort(), expected.slice().sort())
})

test('capabilityKey 两层透传：audit.items 与 diagnose.diagnoses 一致带出', () => {
  const audit = auditStitchStatus()
  const diag = diagnosePluginAlignment()
  assert.equal(audit.items.length, diag.diagnoses.length)
  for (let i = 0; i < audit.items.length; i++) {
    const a = audit.items[i]
    const d = diag.diagnoses[i]
    assert.equal(typeof a.capabilityKey, 'string', 'audit 项须带 capabilityKey: ' + a.id)
    assert.equal(d.capabilityKey, a.capabilityKey, 'diagnose 须与 audit 同源透传 capabilityKey: ' + a.id)
  }
})

test('auditStitchStatus: 扫描当前环境生态插件与就绪状态', () => {
  const res = auditStitchStatus()
  assert.equal(res.ok, true)
  assert.ok(res.summary.total >= 5)
  assert.ok(Array.isArray(res.items))
  assert.equal(res.items.length, res.summary.total)
})

test('配合字段：能力、交接、成本口径随诊断返回，成本文案不含数字', () => {
  const diag = diagnosePluginAlignment()
  assert.equal(typeof diag.driftCount, 'number')
  assert.ok(diag.summary)
  assert.equal(typeof diag.summary.ready, 'number')
  assert.equal(diag.summary.total, diag.diagnoses.length)
  assert.equal(diag.driftCount, diag.diagnoses.filter((d) => d.hasDrift).length)
  const axes = new Set()
  for (const d of diag.diagnoses) {
    assert.equal(typeof d.installed, 'boolean')
    assert.equal(typeof d.hasDrift, 'boolean')
    assert.equal(typeof d.capability, 'string')
    assert.ok(d.capability.length > 0)
    assert.equal(typeof d.handoff.plugin, 'string')
    assert.equal(typeof d.handoff.gap, 'string')
    assert.ok(Array.isArray(d.cost.axes) && d.cost.axes.length > 0)
    for (const axis of d.cost.axes) {
      assert.ok(['context', 'token', 'quota'].includes(axis), axis)
      axes.add(axis)
    }
    assert.equal(/\d/.test(d.cost.posture + d.cost.sole), false, d.id)
  }
  assert.ok(axes.has('context'))
  assert.ok(axes.has('token'))
  assert.ok(axes.has('quota'))
  const audit = auditStitchStatus()
  assert.equal(audit.items.length, diag.diagnoses.length)
  assert.equal(audit.items[0].capability, diag.diagnoses[0].capability)
})

test('diagnose 按嵌套值判断漂移，注释和未装上都不造成假漂移', () => {
  const sourceText = [
    '# runtimeMemory.bm25Recall: true',
    '- id: mnemon',
    '  storageScope: global',
    '  runtimeMemory:',
    '    bm25Recall: true',
    '    inheritToSubagents: true',
    '  idleReview:',
    '    mode: silent',
    '    trigger: spawn',
    '  memoryView: default-three-tier',
    '',
  ].join('\n')
  const diag = diagnosePluginAlignment('dsh-mnemon', { sourceText })
  const byKey = Object.fromEntries(diag.diagnoses[0].configs.map((cfg) => [cfg.key, cfg]))
  assert.equal(byKey['runtimeMemory.bm25Recall'].matches, true)
  assert.equal(byKey['runtimeMemory.bm25Recall'].actual, true)
  assert.equal(byKey.storageScope.matches, false)
  assert.equal(byKey.storageScope.actual, 'global')
  assert.equal(byKey.memoryView.matches, true)
  assert.equal(diag.diagnoses[0].hasDrift, true)
  const gate = diagnosePluginAlignment('dsh-gate', { sourceText, ledger: { ok: false, missing: true, reason: '没有台账' }, sitePatches: {} })
  const arch = gate.diagnoses[0].configs.find((cfg) => cfg.key === 'architecture')
  const token = gate.diagnoses[0].configs.find((cfg) => cfg.key === 'approvalToken')
  assert.equal(arch.writable, false)
  assert.match(arch.writeBlock, /不改 AGENTS.md/)
  assert.match(arch.navigate.text, /准备安装/)
  assert.equal(token.matches, null)
  assert.match(token.writeBlock, /这张卡不写人审记录/)
  assert.match(token.navigate.text, /gate-approvals\.json/)
  assert.match(token.navigate.text, /确认批准/)
})

test('看板台账、补丁和前后缀按真实位置核对，面板不写台账和补丁', () => {
  const sourceText = [
    '- id: taskboard',
    '  allowClaimFromLinkedRoots: false',
    '- id: dsh-context',
    '  systemPromptPrefix: ""',
    '  systemPromptSuffix: ""',
    '',
  ].join('\n')
  // 真实台账把隔离键写成 defaultIsolation，值为 worktree。
  const ledgerText = JSON.stringify({ settings: { defaultIsolation: 'worktree', allowClaimFromLinkedRoots: true } })
  const sitePatches = {
    rows: [{ pkg: 'dsh-taskboard@0.10.4', file: 'patches/dsh-taskboard@0.10.4.patch' }],
    'patches/dsh-taskboard@0.10.4.patch': { present: false, registered: true },
    'patches/dsh-streamfold@0.7.15.patch': { present: true, registered: true },
  }
  const board = diagnosePluginAlignment('dsh-taskboard', { sourceText, ledgerText, sitePatches })
  const claim = board.diagnoses[0].configs.find((cfg) => cfg.key === 'allowClaimFromLinkedRoots')
  const isolation = board.diagnoses[0].configs.find((cfg) => cfg.key === 'isolation')
  const capture = board.diagnoses[0].configs.find((cfg) => cfg.key === 'turnErrorCapture')
  assert.equal(claim.matches, false)
  assert.equal(claim.actual, false)
  assert.equal(claim.writable, true)
  assert.match(claim.livesAt, /cordis.patch.yml/)
  // defaultIsolation 是真实台账键，必须识别为 match；不再只认 isolation。
  assert.equal(isolation.matches, true)
  assert.equal(isolation.actual, 'worktree')
  assert.equal(isolation.writable, false)
  assert.match(isolation.writeBlock, /不写/)
  // 只读项必须带精确导航：去任务看板的设置面板改，不再只丢一句技术说明。
  assert.equal(typeof claim.navigate, 'object')
  assert.match(claim.navigate.text, /看板设置/)
  assert.match(claim.navigate.text, /通用设置/)
  assert.match(claim.navigate.text, /从关联工作区根目录认领/)
  assert.equal(typeof isolation.navigate, 'object')
  assert.match(isolation.navigate.text, /默认执行隔离/)
  assert.match(isolation.navigate.text, /保存设置/)
  assert.equal(capture.matches, false)
  assert.match(capture.writeBlock, /不会生成或覆盖补丁/)
  assert.match(capture.navigate.text, /升级/)
  assert.match(board.diagnoses[0].patches[0].navigate.text, /升级/)
  const fold = diagnosePluginAlignment('dsh-streamfold', { sourceText, ledgerText, sitePatches })
  assert.equal(fold.diagnoses[0].patches[0].matches, true)
  const overlap = assessCostOverlap([
    { id: 'dsh-context', installed: true, configs: [] },
  ], parseIdBlocks(sourceText))
  const prefix = overlap.findings.find((item) => item.id === 'dsh-context-prefix')
  assert.equal(prefix.stacked, 'no')
  const filled = assessCostOverlap([
    { id: 'dsh-context', installed: true, configs: [] },
  ], parseIdBlocks('- id: dsh-context\n  systemPromptPrefix: SECRETTEXT\n'))
  const yes = filled.findings.find((item) => item.id === 'dsh-context-prefix')
  assert.equal(yes.stacked, 'yes')
  assert.equal(yes.detail.includes('SECRETTEXT'), false)
})

test('真实 profile 结构：config: 嵌套 + 形状归一 + advisory 键不造成假漂移', () => {
  // 复刻本机 ~/.dsh/profiles/web/cordis.patch.yml 的 mnemon 块真实形状。
  const sourceText = [
    '- id: mnemon',
    '  config:',
    '    storageScope: workspaces',
    '    runtimeMemory:',
    '      bm25Recall: true',
    '      inheritToSubagents: true',
    '    memoryView:',
    '      strategyTypeId: default-three-tier',
    '    idleReview:',
    '      enabled: true',
    '      silent: true',
    '      provider: spawn',
    '',
  ].join('\n')
  const diag = diagnosePluginAlignment('dsh-mnemon', { sourceText })
  const byKey = Object.fromEntries(diag.diagnoses[0].configs.map((cfg) => [cfg.key, cfg]))
  // config: 下的键必须被读到（不是 missing）。
  assert.equal(byKey.storageScope.matches, true)
  assert.equal(byKey.storageScope.actual, 'workspaces')
  assert.equal(byKey['runtimeMemory.bm25Recall'].matches, true)
  assert.equal(byKey['runtimeMemory.inheritToSubagents'].matches, true)
  // memoryView 对象形状归一到标量；idleReview {silent,provider} 归一到 {mode,trigger}。
  assert.equal(byKey.memoryView.matches, true)
  assert.equal(byKey.idleReview.matches, true)
  assert.equal(diag.diagnoses[0].hasDrift, false)

  // 虚构键（streamfold.pinPrompt / bws.injectionMode）标为 advisory：不可比、不计漂移。
  // streamfold 的补丁要登记在位，才能把漂移判定隔离到 advisory 配置上。
  const foldPatches = {
    rows: [{ pkg: 'dsh-streamfold@0.7.15', file: 'patches/dsh-streamfold@0.7.15.patch' }],
    'patches/dsh-streamfold@0.7.15.patch': { present: true, registered: true },
  }
  const fold = diagnosePluginAlignment('dsh-streamfold', { sourceText, sitePatches: foldPatches })
  const pin = fold.diagnoses[0].configs.find((cfg) => cfg.key === 'pinPrompt')
  assert.equal(pin.matches, null)
  assert.equal(pin.valueStatus, 'advisory')
  assert.equal(pin.navigate.label, '无需改')
  assert.match(pin.navigate.text, /内建行为/)
  assert.equal(fold.diagnoses[0].hasDrift, false)
  const bws = diagnosePluginAlignment('dsh-bws', { sourceText, sitePatches: {} })
  const inj = bws.diagnoses[0].configs.find((cfg) => cfg.key === 'injectionMode')
  assert.equal(inj.matches, null)
  assert.equal(inj.valueStatus, 'advisory')
  assert.match(inj.navigate.text, /内建行为/)
  assert.equal(bws.diagnoses[0].hasDrift, false)
})

test('成本叠注入只写口径，不写数字', () => {
  const parsed = parseIdBlocks([
    '- id: compaction-basic',
    '  auto: true',
    '- id: command-compact',
    '  disabled: false',
    '- id: modsearch',
    '  fetchProvider: cloud',
  ].join('\n'))
  const overlap = assessCostOverlap([
    { id: 'dsh-context', installed: true, configs: [] },
    { id: 'dsh-mnemon', installed: true, configs: [{ key: 'memoryView', matches: false }] },
    { id: 'billion-context', installed: true, configs: [] },
    { id: 'dsh-planning-with-files', installed: true, configs: [] },
    { id: 'dsh-squeeze', installed: true, configs: [] },
    { id: '@liustack/modsearch', installed: true, configs: [] },
  ], parsed)
  assert.ok(overlap.findings.length >= 4)
  const blob = overlap.findings.map((item) => item.detail + item.change).join('\n')
  assert.equal(/\d/.test(blob), false)
  assert.equal(overlap.findings.find((item) => item.id === 'billion-context-stack').stacked, 'yes')
  assert.equal(overlap.findings.find((item) => item.id === 'modsearch-quota').stacked, 'yes')
  // 前后缀的生效值有确定落盘位置（settings 配置编辑器写回 cordis.patch.yml）：
  // patch 可读但没有 dsh-context/context 前后缀键 → 默认空串 → 确定未叠上。
  assert.equal(overlap.findings.find((item) => item.id === 'dsh-context-prefix').stacked, 'no')
  assert.match(overlap.findings.find((item) => item.id === 'dsh-context-prefix').detail, /dsh-context/)
})

test('成本叠注入：读热记忆把「计划+热记忆」「长材料+热记忆」转成确定', () => {
  const diagnoses = [
    { id: 'dsh-planning-with-files', installed: true, configs: [] },
    { id: 'dsh-squeeze', installed: true, configs: [] },
    { id: 'dsh-mnemon', installed: true, configs: [] },
  ]
  const parsed = parseIdBlocks('- id: mnemon\n  storageScope: workspaces\n')
  const pick = (overlap, id) => overlap.findings.find((item) => item.id === id)

  // 热记忆干净（只有结论和事实，没有计划全文/原文）→ 两项都确定未叠上。
  const clean = assessCostOverlap(diagnoses, parsed, undefined, {
    hotMemory: { ok: true, text: 'WSL 写文件坑：用 python 原地覆写。§\n服务器出口归拢在 ~/server-keys。' },
  })
  assert.equal(pick(clean, 'plan-and-memory').stacked, 'no')
  assert.equal(pick(clean, 'squeeze-memory').stacked, 'no')

  // 热记忆里写了计划全文（planning-with-files 结构标记）→ plan 判会叠上。
  const planDirty = assessCostOverlap(diagnoses, parsed, undefined, {
    hotMemory: { ok: true, text: '项目计划：## 目标文件 task_plan.md、findings.md、progress.md。\n## 验证 npm test。' },
  })
  assert.equal(pick(planDirty, 'plan-and-memory').stacked, 'yes')
  // 热记忆里写了长材料原文（原文/摘录标记）→ squeeze 判会叠上。
  const rawDirty = assessCostOverlap(diagnoses, parsed, undefined, {
    hotMemory: { ok: true, text: '备忘：<原始材料>……整段原文粘贴于此……</原始材料>' },
  })
  assert.equal(pick(rawDirty, 'squeeze-memory').stacked, 'yes')

  // 热记忆读不到 → 两项都保留 possible（诚实三态）。
  const unknown = assessCostOverlap(diagnoses, parsed, undefined, {
    hotMemory: { ok: false, text: '', unreadable: true },
  })
  assert.equal(pick(unknown, 'plan-and-memory').stacked, 'possible')
  assert.equal(pick(unknown, 'squeeze-memory').stacked, 'possible')

  // 三项判定都不能写数字。
  const blob = [clean, planDirty, rawDirty, unknown].map((o) => o.findings.map((f) => f.detail + f.change).join('\n')).join('\n')
  assert.equal(/\d/.test(blob), false)
})

test('成本叠注入：bundle 层嵌套 config 的 auto/fetchProvider 也要读到，避免误报 possible', () => {
  // 真机形状：插件 bundle 层把值写进 config: 嵌套里，profile 层没有这两个键。
  // 这是上一轮 synergy-detector「只读一层配置源」误报的同类回归。
  const profileParsed = parseIdBlocks([
    '- id: command-compact',
    '  disabled: true',
    '',
  ].join('\n'))
  const bundleParsed = parseIdBlocks([
    '- id: compaction-basic',
    '  config:',
    '    auto: false',
    '- id: web',
    '  config:',
    '    fetchProvider: http',
    '',
  ].join('\n'))
  const diagnoses = [
    { id: 'billion-context', installed: true, configs: [] },
    { id: '@liustack/modsearch', installed: true, configs: [] },
  ]
  const overlap = assessCostOverlap(diagnoses, profileParsed, [bundleParsed])
  const fold = overlap.findings.find((item) => item.id === 'billion-context-stack')
  const quota = overlap.findings.find((item) => item.id === 'modsearch-quota')
  assert.equal(fold.stacked, 'no')
  assert.match(fold.detail, /auto 为 false/)
  assert.equal(quota.stacked, 'no')
  assert.match(quota.detail, /fetchProvider 为 http/)
})

test('没有 confirm 不写入 profile', () => {
  const denied = applyAlignment('dsh-mnemon', false)
  assert.equal(denied.ok, false)
  assert.match(denied.message, /没有写 profile/)
})

test('diagnosePluginAlignment: 精确识别插件配置对齐与配置漂移', () => {
  const diagAll = diagnosePluginAlignment()
  assert.equal(diagAll.ok, true)
  assert.ok(diagAll.diagnoses.length >= 5)

  const diagMnemon = diagnosePluginAlignment('dsh-mnemon')
  assert.equal(diagMnemon.ok, true)
  assert.equal(diagMnemon.diagnoses.length, 1)
  assert.equal(diagMnemon.diagnoses[0].id, 'dsh-mnemon')
})

test('generateAlignmentPatchSnippet: 为指定插件生成推荐配置代码片段', () => {
  const snippetRes = generateAlignmentPatchSnippet('dsh-mnemon')
  assert.equal(snippetRes.ok, true)
  assert.ok(snippetRes.snippet.includes('storageScope'))
  assert.ok(snippetRes.snippet.includes('runtimeMemory.bm25Recall'))

  const invalid = generateAlignmentPatchSnippet('non-existent-plugin')
  assert.equal(invalid.ok, false)
})

test('dsh-gate 的 approvalToken 推荐值是人审记录形状，看推荐片段会打出来', () => {
  const gate = WORKFLOW_STITCH_BLUEPRINT.find((p) => p.id === 'dsh-gate')
  const token = gate.configs.find((cfg) => cfg.key === 'approvalToken')
  assert.equal(token.file, 'agent/gate-approvals.json')
  assert.deepEqual(token.recommended, {
    '<gate>': { hash: '<16位哈希>', approvedAt: '<ISO时间>' },
  })
  assert.equal(JSON.stringify(token.recommended).includes('DSH_GATE_APPROVED'), false)
  const snippet = generateAlignmentPatchSnippet('dsh-gate')
  assert.equal(snippet.ok, true)
  assert.match(snippet.snippet, /approvalToken: \{"<gate>":\{"hash":"<16位哈希>","approvedAt":"<ISO时间>"\}\}/)
  assert.equal(snippet.snippet.includes('DSH_GATE_APPROVED'), false)
  const diag = diagnosePluginAlignment('dsh-gate', {
    sourceText: '',
    ledger: { ok: false, missing: true, reason: '没有台账' },
    sitePatches: {},
  })
  const row = diag.diagnoses[0].configs.find((cfg) => cfg.key === 'approvalToken')
  assert.equal(row.matches, null)
  assert.deepEqual(row.recommended, token.recommended)
  assert.match(row.note, /gate-approvals\.json/)
})

test('buildDocScaffoldContent: 针对 diataxis / kcs / sop / code-as-truth 生成完备文档桩', () => {
  const diataxis = buildDocScaffoldContent('README.md', 'diataxis', 'Diátaxis')
  assert.ok(diataxis.includes('Diátaxis 四象限架构'))
  assert.ok(diataxis.includes('教程 (Tutorials)'))
  assert.ok(diataxis.includes('操作指南 (How-to Guides)'))
  assert.ok(diataxis.includes('参考 (Reference)'))
  assert.ok(diataxis.includes('解释 (Explanation)'))

  const kcs = buildDocScaffoldContent('README.md', 'kcs', 'KCS 问题库')
  assert.ok(kcs.includes('KCS (Knowledge-Centered Service)'))
  assert.ok(kcs.includes('问题现象 (Problem)'))
  assert.ok(kcs.includes('解决对策 (Resolution)'))

  const sop = buildDocScaffoldContent('README.md', 'sop', 'SOP 手册')
  assert.ok(sop.includes('标准作业程序 (SOP 操作手册)'))
  assert.ok(sop.includes('作业执行铁律'))
})

test('scaffoldEntry: 首次搭建为 diataxis 时自动创建四象限子目录', () => {
  const tempDir = mkdtempSync(join(tmpdir(), 'scaffold-test-'))
  try {
    const res = scaffoldEntry(tempDir, 'docs/README.md', 'Diátaxis 架构', 'diataxis')
    assert.equal(res.created, true)
    assert.ok(existsSync(join(tempDir, 'docs', 'README.md')))
    assert.ok(existsSync(join(tempDir, 'docs', '教程')))
    assert.ok(existsSync(join(tempDir, 'docs', '操作指南')))
    assert.ok(existsSync(join(tempDir, 'docs', '参考')))
    assert.ok(existsSync(join(tempDir, 'docs', '解释')))

    // 二次执行不覆盖
    const res2 = scaffoldEntry(tempDir, 'docs/README.md', 'Diátaxis 架构', 'diataxis')
    assert.equal(res2.created, false)
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
})

test('route: stitch-blueprint / stitch-diagnose / stitch-snippet API 路由', async () => {
  const api = {
    getStatus: () => ({ version: '0.12.0' }),
    stitchBlueprint: async () => auditStitchStatus(),
    stitchDiagnose: async (pluginId) => diagnosePluginAlignment(pluginId),
    stitchSnippet: async (pluginId) => generateAlignmentPatchSnippet(pluginId),
    stitchApplyPreview: async () => ({ ok: true, writable: false, changes: [] }),
    stitchApply: async () => ({ ok: true, wrote: false }),
  }

  const route = makeGovernanceRoute(api)

  // 1. stitch-blueprint
  const res1 = makeRes()
  await route.handler(makeReq({ body: { action: 'stitch-blueprint' } }), res1)
  assert.equal(res1.statusCode, 200)
  assert.equal(res1.json().ok, true)
  assert.ok(res1.json().summary.total >= 5)

  // 2. stitch-diagnose
  const res2 = makeRes()
  await route.handler(makeReq({ body: { action: 'stitch-diagnose', pluginId: 'dsh-mnemon' } }), res2)
  assert.equal(res2.statusCode, 200)
  assert.equal(res2.json().ok, true)

  // 3. stitch-snippet
  const res3 = makeRes()
  await route.handler(makeReq({ body: { action: 'stitch-snippet', pluginId: 'dsh-mnemon' } }), res3)
  assert.equal(res3.statusCode, 200)
  assert.equal(res3.json().ok, true)
  assert.ok(res3.json().snippet.includes('dsh-mnemon'))

  // 4. stitch-snippet 缺少 pluginId
  const res4 = makeRes()
  await route.handler(makeReq({ body: { action: 'stitch-snippet' } }), res4)
  assert.equal(res4.statusCode, 400)

  const res5 = makeRes()
  await route.handler(makeReq({ body: { action: 'stitch-apply', pluginId: 'dsh-mnemon' } }), res5)
  assert.equal(res5.statusCode, 400)
})
