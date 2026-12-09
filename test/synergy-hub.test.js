// test/synergy-hub.test.js
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  getWorkspaceVerdicts,
  getReflowSummary,
  getPipelineStatus,
  autoReflowFailure,
  matchTaskGates,
  generateFullStitchConfig,
} from '../lib/services/synergy-hub.js'

test('synergy-hub: generateFullStitchConfig returns valid YAML string', () => {
  const yaml = generateFullStitchConfig()
  assert.ok(typeof yaml === 'string')
  assert.ok(yaml.includes('- id: mnemon'))
  assert.ok(yaml.includes('bm25Recall: true'))
  assert.ok(yaml.includes('- id: taskboard'))
  assert.ok(yaml.includes('allowClaimFromLinkedRoots: true'))
  assert.ok(yaml.includes('- id: streamfold'))
  assert.ok(yaml.includes('- id: dsh-bws'))
})

test('synergy-hub: pipeline status, verdicts and auto-reflow', () => {
  const fakeWs = mkdtempSync(join(tmpdir(), 'gov-synergy-'))

  try {
    // 1. 初始化空工作区
    const statusEmpty = getPipelineStatus(fakeWs)
    assert.equal(statusEmpty.gates.declared.length, 0)
    assert.ok(statusEmpty.health.score < 100)
    assert.ok(statusEmpty.health.gaps.length > 0)

    // 2. 建立 VERIFY.md 与 agent/workflow.json
    mkdirSync(join(fakeWs, 'agent'), { recursive: true })
    writeFileSync(join(fakeWs, 'agent', 'workflow.json'), JSON.stringify({
      docs: { method: 'diataxis', entry: 'docs/README.md' }
    }))
    writeFileSync(join(fakeWs, 'VERIFY.md'), [
      '# VERIFY.md',
      '- gate 1: `dsh-gate gate docs-index-sync`',
      '- gate 2: `dsh-gate gate verdict-reflow`',
    ].join('\n'))

    // 3. 产生一个 FAIL verdict
    mkdirSync(join(fakeWs, 'agent', 'verdicts'), { recursive: true })
    writeFileSync(join(fakeWs, 'agent', 'verdicts', 'docs-index-sync.json'), JSON.stringify({
      gate: 'docs-index-sync',
      verdict: 'FAIL',
      startedAt: '2026-12-07T00:00:00.000Z',
      command: 'node check.mjs',
      stderr: 'Missing index entry in README.md',
    }))

    const verdicts = getWorkspaceVerdicts(fakeWs)
    assert.equal(verdicts.length, 1)
    assert.equal(verdicts[0].verdict, 'FAIL')

    const beforeReflow = getPipelineStatus(fakeWs)
    assert.equal(beforeReflow.gates.failCount, 1)
    assert.equal(beforeReflow.health.unreflowedFailures, 1)
    assert.equal(beforeReflow.rulesPresent, false)
    assert.ok(beforeReflow.health.score <= 70)

    // 4. 执行 autoReflowFailure
    const reflowResult = autoReflowFailure(fakeWs, { gateName: 'docs-index-sync' })
    assert.equal(reflowResult.ok, true)
    assert.ok(reflowResult.anchor.includes('docs-index-sync@'))

    // 再次回流应当幂等
    const repeatResult = autoReflowFailure(fakeWs, { gateName: 'docs-index-sync' })
    assert.equal(repeatResult.ok, true)
    assert.equal(repeatResult.alreadyExists, true)

    // 检查记忆回流统计
    const summary = getReflowSummary(fakeWs)
    assert.equal(summary.count, 1)
    const afterReflow = getPipelineStatus(fakeWs)
    assert.equal(afterReflow.health.unreflowedFailures, 0)
    assert.equal(afterReflow.gates.failCount, 1)

    // 5. 测试任务闸门匹配
    const matchedDocs = matchTaskGates(fakeWs, { title: '更新使用说明文档' })
    assert.ok(matchedDocs.recommendedGates.includes('docs-index-sync'))
    assert.ok(matchedDocs.checklist.length > 0)

    const matchedPlugin = matchTaskGates(fakeWs, { title: '修复 client.js 渲染问题' })
    assert.ok(matchedPlugin.recommendedGates.includes('verdict-reflow'))

    // 6. 产生一个 PASS verdict 验证状态变迁
    writeFileSync(join(fakeWs, 'agent', 'verdicts', 'docs-index-sync.json'), JSON.stringify({
      gate: 'docs-index-sync',
      verdict: 'PASS',
      startedAt: new Date().toISOString(),
      command: 'node check.mjs',
    }))

    const updatedStatus = getPipelineStatus(fakeWs)
    assert.equal(updatedStatus.gates.validPassCount, 1)
    assert.equal(updatedStatus.gates.failCount, 0)
    assert.equal(updatedStatus.health.readyForDelivery, true)
    writeFileSync(join(fakeWs, 'AGENTS.md'), '# rules\n')
    assert.equal(getPipelineStatus(fakeWs).rulesPresent, true)
  } finally {
    rmSync(fakeWs, { recursive: true, force: true })
  }
})
