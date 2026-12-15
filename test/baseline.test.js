/**
 * lib/baseline.js 单元测试：数据驱动的「基线对齐」报告。
 * 纯函数：只吃注入的事实，不读盘、不 spawn、不读凭证。先写测试跑 RED。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildBaselineReport, FIX_ACTIONS } from '../lib/baseline.js'

const ws = (over = {}) => ({
  id: 'w1', title: '区一', present: true,
  arch: { stage: 'S2', label: '成长期', locked: true },
  method: 'diataxis', methodLabel: 'Diátaxis',
  signals: { mismatch: false, pending: 0, red: 0, declared: 'diataxis', inferred: 'diataxis' },
  ...over,
})

test('空事实返回空 drift，summary 全 0', () => {
  const r = buildBaselineReport({})
  assert.equal(r.ok, true)
  assert.deepEqual(r.drift, [])
  assert.equal(r.summary.total, 0)
})

test('S0 未搭建 → setup drift，fix 是 arch-apply 且带 workspaceId', () => {
  const r = buildBaselineReport({ workspaces: [ws({ arch: { stage: 'S0', label: '未搭建', locked: false }, method: null })] })
  const d = r.drift.find((x) => x.kind === 'setup')
  assert.ok(d, '应有 setup drift')
  assert.equal(d.fix.action, 'arch-apply')
  assert.equal(d.fix.workspaceId, 'w1')
  assert.equal(d.severity, 'info')
})

test('声明方法 vs 目录指纹不符 → method drift，fix 是 arch-dispatch', () => {
  const r = buildBaselineReport({ workspaces: [ws({ signals: { mismatch: true, pending: 0, red: 0, declared: 'diataxis', inferred: 'kcs' } })] })
  const d = r.drift.find((x) => x.kind === 'method')
  assert.ok(d)
  assert.equal(d.fix.action, 'arch-dispatch')
  assert.equal(d.baseline, 'diataxis')
  assert.equal(d.actual, 'kcs')
})

test('freeform 声明 + 目录推断出具体方法 → 不算偏移（正常演进，不报噪声）', () => {
  const r = buildBaselineReport({ workspaces: [ws({
    method: 'freeform',
    signals: { mismatch: true, pending: 0, red: 0, declared: 'freeform', inferred: 'code-as-truth' },
  })] })
  assert.equal(r.drift.filter((x) => x.kind === 'method').length, 0, 'freeform 不该报方法偏移')
})

test('待审闸门 → gate drift，fix 是 gate-approve', () => {
  const r = buildBaselineReport({ workspaces: [ws({ signals: { mismatch: false, pending: 2, red: 0 } })] })
  const d = r.drift.find((x) => x.kind === 'gate')
  assert.ok(d)
  assert.equal(d.fix.action, 'gate-approve')
  assert.match(d.title, /2/)
})

test('红灯 verdict → verdict drift，severity=bad，fix 是 gate', () => {
  const r = buildBaselineReport({ workspaces: [ws({ signals: { mismatch: false, pending: 0, red: 1 } })] })
  const d = r.drift.find((x) => x.kind === 'verdict')
  assert.ok(d)
  assert.equal(d.severity, 'bad')
  assert.equal(d.fix.action, 'gate')
})

test('capability 诊断的 hasDrift 行 → owner drift，fix 是 stitch-diagnose', () => {
  const r = buildBaselineReport({ diagnoses: [
    { id: 'memory', title: '记忆体', installed: true, dataReady: true, hasDrift: true },
    { id: 'verdict', title: '验证闭环', installed: true, dataReady: true, hasDrift: false },
  ] })
  const d = r.drift.find((x) => x.kind === 'owner')
  assert.ok(d)
  assert.equal(d.fix.action, 'stitch-diagnose')
  assert.match(d.title, /记忆体/)
  assert.equal(r.drift.filter((x) => x.kind === 'owner').length, 1, '无漂移的行不报')
})

test('每条 drift 字段齐全，fix.action 全在白名单', () => {
  const r = buildBaselineReport({
    workspaces: [
      ws({ id: 'a', arch: { stage: 'S0', label: '未搭建', locked: false }, method: null }),
      ws({ id: 'b', signals: { mismatch: true, pending: 1, red: 1, declared: 'diataxis', inferred: 'kcs' } }),
    ],
    diagnoses: [{ id: 'm', title: '记忆体', hasDrift: true, installed: true, dataReady: true }],
  })
  assert.ok(r.drift.length >= 4)
  for (const d of r.drift) {
    for (const k of ['id', 'kind', 'title', 'baseline', 'actual', 'anchor', 'severity', 'fix']) {
      assert.ok(k in d, '缺字段 ' + k + ' @ ' + d.id)
    }
    assert.ok(FIX_ACTIONS.includes(d.fix.action), '非法 fix.action ' + d.fix.action)
    assert.ok(['info', 'warn', 'bad'].includes(d.severity), '非法 severity')
  }
})

test('id 稳定可去重：同一区同类只一条', () => {
  const r = buildBaselineReport({ workspaces: [ws({ id: 'dup', signals: { mismatch: true, pending: 3, red: 2, declared: 'x', inferred: 'y' } })] })
  const ids = r.drift.map((d) => d.id)
  assert.equal(new Set(ids).size, ids.length, 'id 应唯一')
})

test('summary 按 kind 计数，与 drift 一致', () => {
  const r = buildBaselineReport({ workspaces: [ws({ signals: { mismatch: true, pending: 1, red: 1, declared: 'x', inferred: 'y' } })] })
  assert.equal(r.summary.total, r.drift.length)
  assert.equal(r.summary.method, 1)
  assert.equal(r.summary.gate, 1)
  assert.equal(r.summary.verdict, 1)
})

test('纯函数：不改注入对象', () => {
  const w = ws({ signals: { mismatch: true, pending: 1, red: 0, declared: 'x', inferred: 'y' } })
  const frozen = JSON.stringify(w)
  buildBaselineReport({ workspaces: [w] })
  assert.equal(JSON.stringify(w), frozen)
})
