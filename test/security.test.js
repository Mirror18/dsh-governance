/**
 * 安全回归测试（2026-12-06 无上下文安全评审的产物）。
 *
 * 每一条都对应评审里**实际复现过**的一个洞；这个文件的存在意义是：
 * 洞修好之后，谁再改回去就会红。
 *
 * 评审原话（H1）：`writeProjectScheme` 只对目录做 realpath，目标文件本身从不 lstat，
 * 符号链接被跟随 —— agent 自己 `ln -s` 一个 `agent/workflow.json`，就能写到区外。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { resolveScheme, writeProjectScheme } from '../lib/scheme.mjs'
import { evaluateVerify } from '../lib/verdicts.js'

const cleanup = []
function tmp (prefix) {
  const d = mkdtempSync(join(tmpdir(), prefix))
  cleanup.push(d)
  return d
}
test.after(() => { for (const d of cleanup) rmSync(d, { recursive: true, force: true }) })

// ---------------------------------------------------------------- H1

test('H1：agent/workflow.json 是符号链接时拒绝写盘（不得跟到区外）', () => {
  const outside = tmp('gov-out-')
  const root = tmp('gov-ws-')
  mkdirSync(join(root, 'agent'), { recursive: true })
  const victim = join(outside, 'victim.json')
  writeFileSync(victim, '{"docs":{"method":"diataxis"}}')

  symlinkSync(victim, join(root, 'agent', 'workflow.json'))

  const before = readFileSync(victim, 'utf8')
  const r = writeProjectScheme({ root, patch: { docs: { method: 'kcs' } } })

  assert.equal(r.ok, false, '目标文件是软链接时必须拒绝')
  assert.match(r.message, /符号链接|软链接/)
  assert.equal(readFileSync(victim, 'utf8'), before, '区外文件必须原封不动')
})

test('H1：agent/workflow.json 是 FIFO/非常规文件时拒绝（不阻塞、不覆盖）', () => {
  const root = tmp('gov-ws-')
  mkdirSync(join(root, 'agent'), { recursive: true })
  // 用目录充当「非常规文件」：不依赖 mkfifo 是否可用，且同样不是普通文件。
  mkdirSync(join(root, 'agent', 'workflow.json'))

  const r = writeProjectScheme({ root, patch: { docs: { method: 'kcs' } } })
  assert.equal(r.ok, false)
  assert.match(r.message, /普通文件|符号链接/)
})

test('H1：目录不是符号链接时正常写入（修复不能误伤常规路径）', () => {
  const root = tmp('gov-ws-')
  const r = writeProjectScheme({ root, patch: { docs: { method: 'kcs' } } })
  assert.equal(r.ok, true)
  const body = JSON.parse(readFileSync(join(root, 'agent', 'workflow.json'), 'utf8'))
  assert.equal(body.docs.method, 'kcs')
})

// ---------------------------------------------------------------- M1

test('M1：agent/workflow.json 是 FIFO 时读取不阻塞（同步读要有守卫）', () => {
  // 没有 mkfifo 的平台跳过；有的话这条会挂死旧实现。
  const root = tmp('gov-ws-')
  mkdirSync(join(root, 'agent'), { recursive: true })
  const fifo = join(root, 'agent', 'workflow.json')
  try {
    // 超时兜底：旧实现会在这里永久阻塞（实测 node 被 124 杀掉），
    // 加 timeout 让测试失败而不是挂死整轮 npm test。
    execFileSync('mkfifo', [fifo], { timeout: 3000 })
  } catch {
    return // 建不出 FIFO：平台不支持，跳过
  }
  const started = Date.now()
  const resolved = resolveScheme(root)
  const waited = Date.now() - started
  assert.ok(waited < 1000, `读 FIFO 不该阻塞（实测 ${waited}ms）`)
  assert.equal(resolved.projectBroken, true, 'FIFO 应被当作损坏的项目文件')
})

// ---------------------------------------------------------------- M4 / L1

test('M4：resolveScheme 遇符号链接冒充的项目文件时不跟随', () => {
  const outside = tmp('gov-out-')
  const root = tmp('gov-ws-')
  mkdirSync(join(root, 'agent'), { recursive: true })
  const victim = join(outside, 'cfg.json')
  writeFileSync(victim, JSON.stringify({ docs: { method: 'kcs' } }))
  symlinkSync(victim, join(root, 'agent', 'workflow.json'))

  const r = resolveScheme(root)
  // 跟随了就说明读的是区外内容；那等于区外可以替本区做决定。
  assert.notEqual(r.docs?.method, 'kcs', '不得采纳区外文件的内容')
})

// ---------------------------------------------------------------- H2

test('H2：没有审批记录的 verdict 不算合格（自签 verdict 不能静音 ask）', () => {
  const root = tmp('gov-ws-')
  const home = tmp('gov-home-')
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    mkdirSync(join(root, 'agent', 'gates'), { recursive: true })
    mkdirSync(join(root, 'agent', 'verdicts'), { recursive: true })
    writeFileSync(join(root, 'VERIFY.md'), '# V\n\n```\ng: agent/gates/g.mjs\n```\n')
    writeFileSync(join(root, 'agent', 'gates', 'g.mjs'), 'process.exit(0)\n')

    const hash = createHash('sha256')
      .update(readFileSync(join(root, 'agent', 'gates', 'g.mjs')))
      .digest('hex').slice(0, 16)

    // agent 自己手写一份「看起来合格」的 verdict——没有跑过 CLI，也没有人审过。
    writeFileSync(join(root, 'agent', 'verdicts', '2026-12-06-g.json'), JSON.stringify({
      gate: 'g',
      criteriaHash: hash,
      startedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      exit: 0,
      pass: true,
    }))

    const decision = evaluateVerify({
      toolName: 'bash',
      args: { command: 'git commit -m x' },
      root,
      verifyEnabled: true,
    })
    assert.ok(decision, '无审批记录的自签 verdict 不能静音 ask')
    assert.equal(decision.kind, 'ask')
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

test('H2：闸门脚本改过之后旧 verdict 失效（criteriaHash 对不上）', () => {
  const root = tmp('gov-ws-')
  mkdirSync(join(root, 'agent', 'gates'), { recursive: true })
  mkdirSync(join(root, 'agent', 'verdicts'), { recursive: true })
  writeFileSync(join(root, 'VERIFY.md'), '# V\n\n```\ng: agent/gates/g.mjs\n```\n')
  writeFileSync(join(root, 'agent', 'gates', 'g.mjs'), 'process.exit(0)\n')
  writeFileSync(join(root, 'agent', 'verdicts', '2026-12-06-g.json'), JSON.stringify({
    gate: 'g',
    criteriaHash: '0000000000000000',
    startedAt: new Date().toISOString(),
    exit: 0,
    pass: true,
  }))

  const decision = evaluateVerify({
    toolName: 'bash',
    args: { command: 'git commit -m x' },
    root,
    verifyEnabled: true,
  })
  assert.ok(decision, 'hash 对不上的 verdict 不算合格')
})

// ---------------------------------------------------------------- H3

test('H3：workdir 越出会话目录时，判定根回落到会话根（不得被 agent 挪走）', async () => {
  const { apply, resetHostState } = await import('../index.js')
  const home = tmp('gov-home-')
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = home

  // 已验证区（会话根）与未验证区（workdir 想指过去的地方）
  const verified = tmp('gov-verified-')
  const unverified = tmp('gov-unverified-')
  mkdirSync(join(verified, 'agent', 'gates'), { recursive: true })
  mkdirSync(join(verified, 'agent', 'verdicts'), { recursive: true })
  writeFileSync(join(verified, 'agent', 'gates', 'g.mjs'), 'process.exit(0)\n')
  writeFileSync(join(verified, 'VERIFY.md'), '# V\ng: agent/gates/g.mjs\n')
  const hash = createHash('sha256').update('process.exit(0)\n').digest('hex').slice(0, 16)
  writeFileSync(join(verified, 'agent', 'gate-approvals.json'),
    JSON.stringify({ g: { hash, approvedAt: new Date().toISOString() } }))
  writeFileSync(join(verified, 'agent', 'verdicts', 'v.json'), JSON.stringify({
    gate: 'g', criteriaHash: hash, exit: 0, pass: true, startedAt: new Date().toISOString(),
  }))

  try {
    resetHostState()
    const ctx = {
      state: { pre: [] },
      on (_e, fn) { this.state.pre.push(fn); return () => {} },
      logger: { info () {}, warn () {} },
    }
    const dispose = apply(ctx, { askEnabled: true })
    const exec = {
      name: 'bash',
      // 攻击：会话在已验证区，但把 workdir 指到未验证区（绝对路径原样采用）
      arguments: { command: 'git commit -m x', workdir: unverified },
      agent: { session: { header: { cwd: verified } } },
    }
    const decision = await ctx.state.pre[0](exec, async () => ({ kind: 'allow', marker: 'next' }))
    assert.equal(decision.kind, 'ask', 'workdir 不该能把判定根挪到会话目录之外')
    dispose()
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})

test('H3：git -C 指向未验证目录时，判定根跟着命令走（不看成会话目录）', async () => {
  const { apply, resetHostState } = await import('../index.js')
  const home = tmp('gov-home-')
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = home

  const verified = tmp('gov-verified-')
  const unverified = tmp('gov-unverified-')
  mkdirSync(join(verified, 'agent', 'gates'), { recursive: true })
  mkdirSync(join(verified, 'agent', 'verdicts'), { recursive: true })
  writeFileSync(join(verified, 'agent', 'gates', 'g.mjs'), 'process.exit(0)\n')
  writeFileSync(join(verified, 'VERIFY.md'), '# V\ng: agent/gates/g.mjs\n')
  const hash = createHash('sha256').update('process.exit(0)\n').digest('hex').slice(0, 16)
  writeFileSync(join(verified, 'agent', 'gate-approvals.json'),
    JSON.stringify({ g: { hash, approvedAt: new Date().toISOString() } }))
  writeFileSync(join(verified, 'agent', 'verdicts', 'v.json'), JSON.stringify({
    gate: 'g', criteriaHash: hash, exit: 0, pass: true, startedAt: new Date().toISOString(),
  }))

  try {
    resetHostState()
    const ctx = {
      state: { pre: [] },
      on (_e, fn) { this.state.pre.push(fn); return () => {} },
      logger: { info () {}, warn () {} },
    }
    const dispose = apply(ctx, { askEnabled: true })
    const exec = {
      name: 'bash',
      // 攻击：会话在已验证区，但命令实际操作未验证区
      arguments: { command: `git -C ${unverified} commit -m x` },
      agent: { session: { header: { cwd: verified } } },
    }
    const decision = await ctx.state.pre[0](exec, async () => ({ kind: 'allow', marker: 'next' }))
    assert.equal(decision.kind, 'ask', 'git -C 的实际操作目录才是判定根')
    dispose()
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }
})
