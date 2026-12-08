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
  } finally {
    rmSync(fakeWs, { recursive: true, force: true })
  }
})

test('synergy-hub: 认 CLI 的 pass/exit，认 name: path 声明，## 锚点算已回流', () => {
  const fakeWs = mkdtempSync(join(tmpdir(), 'gov-synergy-cli-'))
  try {
    mkdirSync(join(fakeWs, 'agent', 'verdicts'), { recursive: true })
    writeFileSync(join(fakeWs, 'VERIFY.md'), '## 闸门\ndocs-index-sync: agent/gates/docs-index-sync.mjs\n')
    writeFileSync(join(fakeWs, 'agent', '记忆回流.md'), [
      '## docs-index-sync@2026-12-08T00:00:00.000Z',
      '- 症状：缺索引',
      '- 原因：README 未收录',
      '- 修正：补入口后再跑闸',
      '',
    ].join('\n'))
    writeFileSync(join(fakeWs, 'agent', 'verdicts', 'fail.json'), JSON.stringify({
      gate: 'docs-index-sync',
      pass: false,
      exit: 1,
      startedAt: '2026-12-08T00:00:00.000Z',
      outputTail: ['FAIL 未收录进根 README'],
    }))
    writeFileSync(join(fakeWs, 'agent', 'verdicts', 'pass.json'), JSON.stringify({
      gate: 'docs-index-sync',
      pass: true,
      exit: 0,
      startedAt: new Date().toISOString(),
      criteriaHash: '0123456789abcdef',
    }))

    const summary = getReflowSummary(fakeWs)
    assert.equal(summary.count, 1)
    assert.ok(summary.anchors[0].includes('docs-index-sync@'))

    const verdicts = getWorkspaceVerdicts(fakeWs)
    const byFile = Object.fromEntries(verdicts.map((v) => [v.file, v.verdict]))
    assert.equal(byFile['fail.json'], 'FAIL')
    assert.equal(byFile['pass.json'], 'PASS')
    assert.match(verdicts.find((v) => v.file === 'fail.json').stderr, /FAIL/)

    const status = getPipelineStatus(fakeWs)
    assert.deepEqual(status.gates.declared, ['docs-index-sync'])
    assert.equal(status.gates.validPassCount, 1)
    assert.equal(status.gates.failCount, 1)
    assert.ok(!status.health.gaps.some((g) => g.includes('未回流')))
    assert.ok(!status.health.gaps.some((g) => g.includes('未声明任何有效门禁')))

    const matched = matchTaskGates(fakeWs, { title: '更新说明文档' })
    assert.ok(matched.recommendedGates.includes('docs-index-sync'))
  } finally {
    rmSync(fakeWs, { recursive: true, force: true })
  }
})
