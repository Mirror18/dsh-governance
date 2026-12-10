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
  diagnosePluginAlignment,
  generateAlignmentPatchSnippet,
} from '../lib/services/stitch-sync.js'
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
})
