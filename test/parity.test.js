/**
 * 插件与 CLI 的判定口径一致性（2026-12-06 安全评审的收尾）。
 *
 * 「什么算合格 verdict」有两份实现：插件 `lib/verify-md.mjs`（事前 ask）与
 * CLI `~/src/dsh-gate/verify-md.mjs`（audit / verify）。两份实现一旦漂移，
 * 就会出现「插件认为合格、CLI 认为不合格」这类判断分叉——这正是 0.8.1 修的那个洞的形状。
 *
 * 这里不做文本比对（注释不同、措辞不同是常态），而是**拿同一批 verdict 喂两份实现，
 * 要求判决完全一致**。CLI 不在本机（或没装）时跳过，不把测试变成环境依赖。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { homedir } from 'node:os'
import { join } from 'node:path'

import * as plugin from '../lib/verify-md.mjs'

const CLI_PATH = process.env.DSH_GATE_VERIFY_MD || join(homedir(), 'src', 'dsh-gate', 'verify-md.mjs')

const cases = [
  ['完整合格（gate/exit/hash/startedAt 齐全）', { gate: 'g1', exit: 0, criteriaHash: 'a'.repeat(16), pass: true, startedAt: '2026-12-06T00:00:00.000Z' }, true],
  ['手写只带 pass+startedAt（评审 H1 主洞）', { pass: true, startedAt: '2026-12-06T00:00:00.000Z' }, false],
  ['pass=true 但 exit=1（自相矛盾）', { gate: 'g1', exit: 1, criteriaHash: 'a'.repeat(16), pass: true, startedAt: '2026-12-06T00:00:00.000Z' }, false],
  ['criteriaHash 不是 16 位十六进制', { gate: 'g1', exit: 0, criteriaHash: 'deadbeef', pass: true, startedAt: '2026-12-06T00:00:00.000Z' }, false],
  ['gate 缺失', { exit: 0, criteriaHash: 'a'.repeat(16), pass: true, startedAt: '2026-12-06T00:00:00.000Z' }, false],
  ['startedAt 不可解析', { gate: 'g1', exit: 0, criteriaHash: 'a'.repeat(16), pass: true, startedAt: 'not-a-date' }, false],
  ['null', null, false],
  ['字符串', 'pass', false],
]

test('两份 verify-md 对同一批 verdict 判决一致', async (t) => {
  if (!existsSync(CLI_PATH)) {
    t.skip(`CLI verify-md 不在 ${CLI_PATH}（DSH_GATE_VERIFY_MD 可指定）`)
    return
  }
  const cli = await import(CLI_PATH)
  for (const [label, v, expected] of cases) {
    const a = plugin.isQualifiedVerdict(v)
    const b = cli.isQualifiedVerdict(v)
    assert.equal(a, expected, `插件侧判错：${label}`)
    assert.equal(b, expected, `CLI 侧判错：${label}`)
    assert.equal(a, b, `两侧判决分叉：${label}（插件=${a} CLI=${b}）`)
  }
})

test('两份 verify-md 对同区 verdict 集合给出同样的时间戳', async (t) => {
  if (!existsSync(CLI_PATH)) {
    t.skip(`CLI verify-md 不在 ${CLI_PATH}`)
    return
  }
  const cli = await import(CLI_PATH)
  const root = mkdtempSync(join(tmpdir(), 'gov-parity-'))
  try {
    mkdirSync(join(root, 'agent', 'gates'), { recursive: true })
    mkdirSync(join(root, 'agent', 'verdicts'), { recursive: true })
    writeFileSync(join(root, 'agent', 'gates', 'g1.mjs'), 'process.exit(0)\n')
    writeFileSync(join(root, 'VERIFY.md'), 'g1: agent/gates/g1.mjs\n')
    const hash = plugin.criteriaHashOf(join(root, 'agent', 'gates', 'g1.mjs'))
    assert.equal(hash, cli.criteriaHashOf(join(root, 'agent', 'gates', 'g1.mjs')), '两侧 hash 算法必须一致')

    // 安全评审 H2 之后，「合格 verdict」还要求闸门脚本已人审（gate-approvals.json）。
    writeFileSync(join(root, 'agent', 'gate-approvals.json'),
      JSON.stringify({ g1: { hash, approvedAt: '2026-12-06T00:00:00.000Z' } }))
    const ok = { gate: 'g1', exit: 0, criteriaHash: hash, pass: true, startedAt: '2026-12-06T00:00:00.000Z' }
    writeFileSync(join(root, 'agent', 'verdicts', 'a-ok.json'), JSON.stringify(ok))
    writeFileSync(join(root, 'agent', 'verdicts', 'b-fake.json'), JSON.stringify({ pass: true, startedAt: '2026-12-06T01:00:00.000Z' }))
    writeFileSync(join(root, 'agent', 'verdicts', 'c-undeclared.json'), JSON.stringify({ ...ok, gate: 'nope' }))
    writeFileSync(join(root, 'agent', 'verdicts', 'd-stale-hash.json'), JSON.stringify({ ...ok, criteriaHash: 'b'.repeat(16) }))

    const a = plugin.verdictTimes(root).sort()
    const b = cli.verdictTimes(root).sort()
    assert.deepEqual(a, b, `两侧可用 verdict 集合必须一致（插件=${JSON.stringify(a)} CLI=${JSON.stringify(b)}）`)
    assert.equal(a.length, 1, '只有真跑闸且 hash 未变的那一条可用')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
