/**
 * 看板只读标记：红灯、待审、声明不一致、流水线哪一段红。
 * 不碰闸门判定；只检查面板拿来着色的那层事实。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  boardSignalsFromFacts,
  countUnreflowed,
  latestVerdictByGate,
  pipelineLineStages,
  readVerdictRecords,
  verdictOutcome,
} from '../lib/board-view.js'

test('verdictOutcome：认闸门文件的 pass/exit，也认 verdict 字符串', () => {
  assert.equal(verdictOutcome({ pass: true, exit: 0 }), 'PASS')
  assert.equal(verdictOutcome({ pass: false, exit: 1 }), 'FAIL')
  assert.equal(verdictOutcome({ pass: true, exit: 1 }), 'FAIL')
  assert.equal(verdictOutcome({ verdict: 'fail' }), 'FAIL')
  assert.equal(verdictOutcome({ verdict: 'PASS' }), 'PASS')
  assert.equal(verdictOutcome({ pass: true }), 'UNKNOWN')
  assert.equal(verdictOutcome(null), 'UNKNOWN')
})

test('latestVerdictByGate：同一闸门只留最新一份', () => {
  const latest = latestVerdictByGate([
    { gate: 'docs-index-sync', outcome: 'FAIL', startedAt: '2026-12-01T00:00:00.000Z', ageHours: 40 },
    { gate: 'docs-index-sync', outcome: 'PASS', startedAt: '2026-12-08T00:00:00.000Z', ageHours: 2 },
    { gate: 'plugin-manifest', verdict: 'FAIL', startedAt: '2026-12-08T01:00:00.000Z', ageHours: 1 },
  ])
  assert.equal(latest['docs-index-sync'].verdict, 'PASS')
  assert.equal(latest['plugin-manifest'].verdict, 'FAIL')
})

test('boardSignalsFromFacts：不一致、待审、当前红灯', () => {
  const clean = boardSignalsFromFacts({
    fp: { mismatch: false, declared: 'diataxis', inferred: 'diataxis' },
    pending: [],
    verdicts: [{ gate: 'a', outcome: 'PASS', ageHours: 1 }],
  })
  assert.deepEqual(clean, { mismatch: false, pending: 0, red: 0, declared: 'diataxis', inferred: 'diataxis' })

  const bad = boardSignalsFromFacts({
    fp: { mismatch: true, declared: 'kcs', inferred: 'diataxis' },
    pending: [{ gate: 'a' }, { gate: 'b' }],
    verdicts: [
      { gate: 'a', outcome: 'FAIL', ageHours: 30 },
      { gate: 'a', outcome: 'PASS', ageHours: 1 },
      { gate: 'b', outcome: 'FAIL', ageHours: 2 },
    ],
  })
  assert.equal(bad.mismatch, true)
  assert.equal(bad.pending, 2)
  assert.equal(bad.red, 1)
  assert.equal(bad.declared, 'kcs')
  assert.equal(bad.inferred, 'diataxis')
})

test('countUnreflowed：## 与 ### 锚点都算已沉淀', () => {
  const fails = [
    { gate: 'docs-index-sync', outcome: 'FAIL', startedAt: '2026-12-08T00:00:00.000Z' },
    { gate: 'plugin-manifest', outcome: 'FAIL', startedAt: '2026-12-08T01:00:00.000Z' },
  ]
  assert.equal(countUnreflowed(fails, ''), 2)
  assert.equal(countUnreflowed(fails, '## docs-index-sync@2026-12-08T00:00:00.000Z\n症状\n'), 1)
  assert.equal(countUnreflowed(fails, '### plugin-manifest@2026-12-08T01:00:00.000Z\n## docs-index-sync@2026-12-08T00:00:00.000Z\n'), 0)
})

test('pipelineLineStages：红灯把裁决段标红，沉淀后回流段恢复', () => {
  const records = [
    { gate: 'docs-index-sync', outcome: 'FAIL', startedAt: '2026-12-08T00:00:00.000Z', ageHours: 1 },
  ]
  const pipeline = {
    rulesPresent: true,
    gates: { declared: ['docs-index-sync'], validPassCount: 0, failCount: 0 },
    health: { score: 80, unreflowedFailures: 0, gaps: [] },
    reflow: { totalAnchors: 0 },
  }
  const open = pipelineLineStages(pipeline, records, '')
  assert.equal(open.stages.find((s) => s.id === 'gate').state, 'bad')
  assert.equal(open.stages.find((s) => s.id === 'reflow').state, 'bad')
  assert.equal(open.stages.find((s) => s.id === 'memory').state, 'ok')
  assert.equal(open.pendingReflow, 1)
  assert.equal(open.unreflowedFailures, 0)

  const closed = pipelineLineStages(
    pipeline,
    records,
    '## docs-index-sync@2026-12-08T00:00:00.000Z\n',
  )
  assert.equal(closed.stages.find((s) => s.id === 'gate').state, 'bad')
  assert.equal(closed.stages.find((s) => s.id === 'reflow').state, 'idle')
  assert.equal(closed.pendingReflow, 0)
})

test('pipelineLineStages：没有红灯时，缺合格判定只是警告', () => {
  const view = pipelineLineStages({
    rulesPresent: false,
    gates: { declared: ['docs-index-sync'], validPassCount: 0 },
    health: { score: 50, unreflowedFailures: 0 },
    reflow: { totalAnchors: 0 },
  }, [], '')
  assert.equal(view.stages.find((s) => s.id === 'memory').state, 'warn')
  assert.equal(view.stages.find((s) => s.id === 'gate').state, 'warn')
  assert.notEqual(view.stages.find((s) => s.id === 'gate').state, 'bad')
  assert.equal(view.score, 50)
})

test('readVerdictRecords：读真实 pass/exit 文件，坏文件跳过', () => {
  const root = mkdtempSync(join(tmpdir(), 'gov-board-'))
  try {
    mkdirSync(join(root, 'agent', 'verdicts'), { recursive: true })
    writeFileSync(join(root, 'agent', 'verdicts', '2026-12-08-docs-index-sync.json'), JSON.stringify({
      gate: 'docs-index-sync',
      pass: false,
      exit: 1,
      startedAt: '2026-12-08T00:00:00.000Z',
    }))
    writeFileSync(join(root, 'agent', 'verdicts', 'broken.json'), '{')
    const records = readVerdictRecords(root)
    assert.equal(records.length, 1)
    assert.equal(records[0].gate, 'docs-index-sync')
    assert.equal(records[0].outcome, 'FAIL')
    const signals = boardSignalsFromFacts({ fp: { mismatch: false, declared: 'diataxis', inferred: 'diataxis' }, pending: [], verdicts: records })
    assert.equal(signals.red, 1)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
