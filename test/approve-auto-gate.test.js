import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  AUTO_GATE_TIMEOUT_MS,
  PENDING_MAX,
  PENDING_TTL_MS,
  autoGateOnApprove,
  createPendingAsks,
  extractVerdictPath,
  planAutoGate,
} from '../lib/approve-auto-gate.mjs'
import { apply, resetHostState } from '../index.js'

// 方向 B（2026-12-13 用户拍板）：审批 allowed-once 后自动补跑一次闸。
// 这组用例守三条硬边界：①只在 allowed-once 跑 ②只跑本插件自己的 ask ③跑闸结果绝不影响审批。

const silent = { info () {}, warn () {} }

const okRun = (calls, { stdout = '', exit = 0 } = {}) => async (cli, opts) => {
  calls.push({ cli, ...opts })
  return { exit, stdout, stderr: '' }
}

const GATES = { 'docs-index': 'agent/gates/docs-index.mjs', 'plugin-manifest': 'agent/gates/plugin-manifest.mjs' }

const readGatesOf = (gates) => () => gates

async function workspace ({ verifyMd } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-auto-gate-'))
  if (verifyMd !== null && verifyMd !== undefined) await writeFile(join(dir, 'VERIFY.md'), verifyMd, 'utf8')
  await mkdir(join(dir, 'agent', 'verdicts'), { recursive: true })
  return dir
}

// ---------------------------------------------------------------- 纯函数

test('planAutoGate: 无 VERIFY.md → null（不自动 init：不许在任意目录写骨架）', () => {
  assert.equal(planAutoGate(null), null)
})

test('planAutoGate: S1 空骨架 → null（没有可跑的闸，不假装跑过）', () => {
  assert.equal(planAutoGate({}), null)
})

test('planAutoGate: 取 VERIFY.md 声明顺序的第一条，默认不带 --force', () => {
  const plan = planAutoGate(GATES)
  assert.equal(plan.action, 'gate')
  assert.equal(plan.gate, 'docs-index')
  assert.deepEqual(plan.args, ['docs-index'])
})

test('planAutoGate: 只有当日旧 verdict 已过期（stale）才追加 --force', () => {
  assert.deepEqual(planAutoGate(GATES, { stale: true }).args, ['docs-index', '--force'])
})

test('extractVerdictPath: 从 CLI 固定输出里取 verdict 路径', () => {
  const out = 'PASS 检查通过\n\nverdict → /w/agent/verdicts/2026-12-13-docs-index.json (exit=0)'
  assert.equal(extractVerdictPath(out), '/w/agent/verdicts/2026-12-13-docs-index.json')
  assert.equal(extractVerdictPath('无输出'), null)
  assert.equal(extractVerdictPath(undefined), null)
})

test('createPendingAsks: 取走即删（同一次审批不会跑两次闸）', () => {
  const pending = createPendingAsks()
  assert.equal(pending.remember('call-1', { root: '/w', toolName: 'bash' }), true)
  const hit = pending.take('call-1')
  assert.equal(hit.root, '/w')
  assert.equal(hit.toolName, 'bash')
  assert.equal(typeof hit.at, 'number')
  assert.equal(pending.size, 0)
  assert.equal(pending.take('call-1'), undefined)
})

test('createPendingAsks: 没有 callId 记不下（回调侧据此跳过）', () => {
  const pending = createPendingAsks()
  assert.equal(pending.remember(undefined, { root: '/w' }), false)
  assert.equal(pending.remember('', { root: '/w' }), false)
  assert.equal(pending.size, 0)
})

test('createPendingAsks: 超过 TTL 的记录不再命中（长会话不泄漏）', () => {
  let t = 1000
  const pending = createPendingAsks({ ttlMs: PENDING_TTL_MS, now: () => t })
  pending.remember('call-1', { root: '/w' })
  t += PENDING_TTL_MS + 1
  assert.equal(pending.take('call-1'), undefined)
})

test('createPendingAsks: 别的会话拿同一个 callId 取不走（身份绑定）', () => {
  const pending = createPendingAsks()
  const agentA = { name: 'A' }
  const agentB = { name: 'B' }
  pending.remember('call-1', { root: '/w', owner: agentA })
  assert.equal(pending.take('call-1', agentB), undefined, 'B 不能借用 A 的关联')
  assert.equal(pending.size, 1, '身份不符时不能顺手删掉 A 的记录')
  assert.equal(pending.take('call-1', agentA).root, '/w', 'A 自己仍可取走')
})

test('createPendingAsks: 同 callId 撞车时不覆盖已有记录（拒绝并把旧的留住）', () => {
  const pending = createPendingAsks()
  const agentA = { name: 'A' }
  const agentB = { name: 'B' }
  assert.equal(pending.remember('call-0', { root: '/a', owner: agentA }), true)
  assert.equal(pending.remember('call-0', { root: '/b', owner: agentB }), false, '撞车要被拒绝')
  assert.equal(pending.take('call-0', agentB), undefined)
  assert.equal(pending.take('call-0', agentA).root, '/a', '第一条 root 必须保住')
})

test('createPendingAsks: 超过上限淘汰最旧的', () => {
  const pending = createPendingAsks({ max: 3 })
  for (let i = 0; i < 5; i += 1) pending.remember('c' + i, { root: '/w' })
  assert.ok(pending.size <= 3)
  assert.equal(pending.take('c0'), undefined, '最旧的应被淘汰')
  assert.ok(pending.take('c4'), '最新的应还在')
})

// ---------------------------------------------------------------- autoGateOnApprove

test('autoGateOnApprove: 只在 allowed-once 跑；rejected/cancelled/unavailable 一律不跑', async () => {
  for (const outcome of ['rejected', 'cancelled', 'unavailable', undefined]) {
    const calls = []
    const pending = createPendingAsks()
    pending.remember('c1', { root: '/w', sessionRoot: '/w', toolName: 'bash' })
    const res = await autoGateOnApprove({
      request: { callId: 'c1', toolName: 'bash' },
      outcome,
      pending,
      cli: '/cli',
      runCli: okRun(calls),
      readGates: readGatesOf(GATES),
      logger: silent,
    })
    assert.equal(res.ran, false, `outcome=${String(outcome)} 不应跑闸`)
    assert.equal(calls.length, 0)
  }
})

test('autoGateOnApprove: 别人的审批（callId 不在关联表）不碰', async () => {
  const calls = []
  const res = await autoGateOnApprove({
    request: { callId: 'someone-else', toolName: 'bash' },
    outcome: 'allowed-once',
    pending: createPendingAsks(),
    cli: '/cli',
    runCli: okRun(calls),
    readGates: readGatesOf(GATES),
    logger: silent,
  })
  assert.equal(res.ran, false)
  assert.equal(res.reason, 'unrelated-approval')
  assert.equal(calls.length, 0)
})

test('autoGateOnApprove: toolName 对不上不跑（关联被复用也不能串工具）', async () => {
  const calls = []
  const pending = createPendingAsks()
  pending.remember('c1', { root: '/w', sessionRoot: '/w', toolName: 'bash' })
  const res = await autoGateOnApprove({
    request: { callId: 'c1', toolName: 'taskboard_move' },
    outcome: 'allowed-once',
    pending,
    cli: '/cli',
    runCli: okRun(calls),
    readGates: readGatesOf(GATES),
    logger: silent,
  })
  assert.equal(res.ran, false)
  assert.equal(res.reason, 'tool-mismatch')
  assert.equal(calls.length, 0)
})

test('autoGateOnApprove: 没有 root 不跑（绝不退回某个全局目录）', async () => {
  const calls = []
  const pending = createPendingAsks()
  pending.remember('c1', { toolName: 'bash' })
  const res = await autoGateOnApprove({
    request: { callId: 'c1', toolName: 'bash' },
    outcome: 'allowed-once',
    pending,
    cli: '/cli',
    runCli: okRun(calls),
    readGates: readGatesOf(GATES),
    logger: silent,
  })
  assert.equal(res.ran, false)
  assert.equal(res.reason, 'no-root')
  assert.equal(calls.length, 0)
})

test('autoGateOnApprove: 无 VERIFY.md → 跳过（绝不自动 init 到任意目录）', async () => {
  const warnings = []
  const calls = []
  const pending = createPendingAsks()
  pending.remember('c1', { root: '/w', sessionRoot: '/w', toolName: 'bash' })
  const res = await autoGateOnApprove({
    request: { callId: 'c1', toolName: 'bash' },
    outcome: 'allowed-once',
    pending,
    cli: '/cli',
    runCli: okRun(calls),
    readGates: () => null,
    logger: { info () {}, warn: (m) => warnings.push(m) },
  })
  assert.equal(res.ran, false)
  assert.equal(res.reason, 'no-verify-md')
  assert.equal(calls.length, 0, '不许在没声明判据的目录里写骨架')
  assert.ok(warnings.some((w) => /没有 VERIFY\.md/.test(w)))
})

test('autoGateOnApprove: 判定根被 workdir/git -C 换过 → 跳过（root-override）', async () => {
  const calls = []
  const warnings = []
  const pending = createPendingAsks()
  pending.remember('c1', { root: '/other', sessionRoot: '/w', toolName: 'bash' })
  const res = await autoGateOnApprove({
    request: { callId: 'c1', toolName: 'bash' },
    outcome: 'allowed-once',
    pending,
    cli: '/cli',
    runCli: okRun(calls),
    readGates: readGatesOf(GATES),
    logger: { info () {}, warn: (m) => warnings.push(m) },
  })
  assert.equal(res.ran, false)
  assert.equal(res.reason, 'root-override')
  assert.equal(calls.length, 0, '换根后不许执行该目录里声明的脚本')
})

test('autoGateOnApprove: 别的会话的审批（owner 不同）不跑', async () => {
  const calls = []
  const pending = createPendingAsks()
  const agentA = { name: 'A' }
  pending.remember('c1', { root: '/w', sessionRoot: '/w', toolName: 'bash', owner: agentA })
  const res = await autoGateOnApprove({
    request: { callId: 'c1', toolName: 'bash' },
    outcome: 'allowed-once',
    owner: { name: 'B' },
    pending,
    cli: '/cli',
    runCli: okRun(calls),
    readGates: readGatesOf(GATES),
    logger: silent,
  })
  assert.equal(res.ran, false)
  assert.equal(res.reason, 'unrelated-approval')
  assert.equal(calls.length, 0)
})

test('autoGateOnApprove: 6 小时内已有合格 verdict → 不重跑（不去撞 CLI 的当日去重）', async () => {
  const calls = []
  const pending = createPendingAsks()
  pending.remember('c1', { root: '/w', sessionRoot: '/w', toolName: 'bash' })
  const res = await autoGateOnApprove({
    request: { callId: 'c1', toolName: 'bash' },
    outcome: 'allowed-once',
    pending,
    cli: '/cli',
    runCli: okRun(calls),
    readGates: readGatesOf(GATES),
    hasFreshVerdict: () => true,
    logger: silent,
  })
  assert.equal(res.ran, false)
  assert.equal(res.reason, 'fresh-verdict')
  assert.equal(calls.length, 0)
})

test('autoGateOnApprove: 有闸门 → 跑第一条 --force，成功后重放 verify', async () => {
  const calls = []
  const pending = createPendingAsks()
  pending.remember('c1', { root: '/w', sessionRoot: '/w', toolName: 'bash' })
  const runCli = async (cli, opts) => {
    calls.push({ cli, ...opts })
    if (opts.action === 'gate') {
      return { exit: 0, stdout: 'PASS\n\nverdict → /w/agent/verdicts/2026-12-13-docs-index.json (exit=0)', stderr: '' }
    }
    return { exit: 0, stdout: 'PASS', stderr: '' }
  }
  const res = await autoGateOnApprove({
    request: { callId: 'c1', toolName: 'bash' },
    outcome: 'allowed-once',
    pending,
    cli: '/cli',
    runCli,
    readGates: readGatesOf(GATES),
    logger: silent,
  })
  assert.equal(res.ran, true)
  assert.equal(res.action, 'gate')
  assert.equal(res.gate, 'docs-index')
  assert.deepEqual(calls.map((c) => c.action), ['gate', 'verify'])
  assert.deepEqual(calls[0].args, ['docs-index', '--force'])
  // verify 只收相对本区根的路径
  assert.deepEqual(calls[1].args, ['agent/verdicts/2026-12-13-docs-index.json'])
})

test('autoGateOnApprove: 闸门红灯只记录，仍算跑过（审批结果不受影响）', async () => {
  const warnings = []
  const calls = []
  const pending = createPendingAsks()
  pending.remember('c1', { root: '/w', sessionRoot: '/w', toolName: 'bash' })
  const res = await autoGateOnApprove({
    request: { callId: 'c1', toolName: 'bash' },
    outcome: 'allowed-once',
    pending,
    cli: '/cli',
    runCli: okRun(calls, { exit: 1, stdout: 'FAIL 断链' }),
    readGates: readGatesOf(GATES),
    logger: { info () {}, warn: (m) => warnings.push(m) },
  })
  assert.equal(res.ran, true)
  assert.equal(res.exit, 1)
  assert.equal(calls.filter((c) => c.action === 'verify').length, 0, '红灯不该去 verify')
  assert.ok(warnings.some((w) => /未通过/.test(w)))
})

test('autoGateOnApprove: S1 空骨架 → 不跑、不假装跑过，并说明原因', async () => {
  const warnings = []
  const calls = []
  const pending = createPendingAsks()
  pending.remember('c1', { root: '/w', sessionRoot: '/w', toolName: 'bash' })
  const res = await autoGateOnApprove({
    request: { callId: 'c1', toolName: 'bash' },
    outcome: 'allowed-once',
    pending,
    cli: '/cli',
    runCli: okRun(calls),
    readGates: readGatesOf({}),
    logger: { info () {}, warn: (m) => warnings.push(m) },
  })
  assert.equal(res.ran, false)
  assert.equal(res.reason, 'no-gates-declared')
  assert.equal(calls.length, 0)
  assert.ok(warnings.some((w) => /没有声明任何闸门/.test(w)))
})

test('autoGateOnApprove: 读 VERIFY.md 抛错 → 跳过，不冒泡', async () => {
  const calls = []
  const pending = createPendingAsks()
  pending.remember('c1', { root: '/w', sessionRoot: '/w', toolName: 'bash' })
  const res = await autoGateOnApprove({
    request: { callId: 'c1', toolName: 'bash' },
    outcome: 'allowed-once',
    pending,
    cli: '/cli',
    runCli: okRun(calls),
    readGates: () => { throw new Error('boom') },
    logger: silent,
  })
  assert.equal(res.ran, false)
  assert.equal(res.reason, 'read-gates-failed')
  assert.equal(calls.length, 0)
})

test('autoGateOnApprove: runCli 抛错 → 跳过，不冒泡', async () => {
  const pending = createPendingAsks()
  pending.remember('c1', { root: '/w', sessionRoot: '/w', toolName: 'bash' })
  const res = await autoGateOnApprove({
    request: { callId: 'c1', toolName: 'bash' },
    outcome: 'allowed-once',
    pending,
    cli: '/cli',
    runCli: async () => { throw new Error('spawn failed') },
    readGates: readGatesOf(GATES),
    logger: silent,
  })
  assert.equal(res.ran, false)
  assert.equal(res.reason, 'run-threw')
})

test('autoGateOnApprove: 没有 CLI 路径就不跑（fail-closed）', async () => {
  const calls = []
  const pending = createPendingAsks()
  pending.remember('c1', { root: '/w' })
  const res = await autoGateOnApprove({
    request: { callId: 'c1' },
    outcome: 'allowed-once',
    pending,
    cli: '',
    runCli: okRun(calls),
    readGates: readGatesOf(GATES),
    logger: silent,
  })
  assert.equal(res.ran, false)
  assert.equal(res.reason, 'no-cli')
  assert.equal(calls.length, 0)
})

test('autoGateOnApprove: 默认超时给 CLI 留 120s', () => {
  assert.equal(AUTO_GATE_TIMEOUT_MS, 120_000)
  assert.equal(PENDING_MAX, 64)
})

// ---------------------------------------------------------------- 与 apply() 的接线

function makeCtx () {
  const state = { pre: [], approvals: [], warnings: [], info: [] }
  return {
    state,
    on (event, fn, options) {
      if (event === 'approval/request') {
        const entry = { fn, options }
        state.approvals.push(entry)
        return () => { state.approvals = state.approvals.filter((p) => p !== entry) }
      }
      if (event !== 'tools/pre-execute') throw new Error('unexpected event ' + event)
      state.pre.push(fn)
      return () => { state.pre = state.pre.filter((p) => p !== fn) }
    },
    logger: { info (m) { state.info.push(m) }, warn (m) { state.warnings.push(m) } },
  }
}

const execGit = (cwd, callId = 'call-1') => ({
  name: 'bash',
  callId,
  arguments: { command: 'git commit -m "x"' },
  agent: { session: { header: { cwd } } },
})

test('apply: 挂上 approval/request 钩子（prepend，最外层才能看到真实裁决）', () => {
  resetHostState()
  const ctx = makeCtx()
  const dispose = apply(ctx, {})
  assert.equal(ctx.state.pre.length, 1)
  assert.equal(ctx.state.approvals.length, 1)
  assert.deepEqual(ctx.state.approvals[0].options, { prepend: true })
  dispose()
  assert.equal(ctx.state.approvals.length, 0, 'dispose 必须摘掉审批钩子')
})

test('apply: 发出验证 ask 时登记 callId；审批同意后原样返回 outcome', async () => {
  resetHostState()
  const dir = await workspace({ verifyMd: '# VERIFY\n\n## 闸门\n\n```\n\n```\n' })
  try {
    const ctx = makeCtx()
    const dispose = apply(ctx, {})
    const decision = await ctx.state.pre[0](execGit(dir, 'call-9'), async () => ({ kind: 'allow' }))
    assert.equal(decision.kind, 'ask', 'S1 空骨架应发 ask')

    // 审批回调：宿主裁决为拒绝时不该有任何副作用，且必须原样返回 outcome。
    const approval = ctx.state.approvals[0].fn
    const out = await approval({ callId: 'call-9', toolName: 'bash' }, async () => 'rejected')
    assert.equal(out, 'rejected')
    dispose()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('apply: autoVerifyOnApprove=false 关闭后根本不挂审批钩子（回退旧行为）', async () => {
  resetHostState()
  const dir = await workspace({ verifyMd: '# VERIFY\n' })
  try {
    const ctx = makeCtx()
    const dispose = apply(ctx, { autoVerifyOnApprove: false })
    assert.equal(ctx.state.approvals.length, 0, '关掉后不该挂 approval/request')
    const decision = await ctx.state.pre[0](execGit(dir, 'call-2'), async () => ({ kind: 'allow' }))
    assert.equal(decision.kind, 'ask', '提醒本身保留：只是不再自动跑闸')
    dispose()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('apply: 普通调用不发 ask 就不登记，审批回调照常透传', async () => {
  resetHostState()
  const dir = await workspace({ verifyMd: '# VERIFY\n' })
  try {
    const ctx = makeCtx()
    const dispose = apply(ctx, {})
    const out = await ctx.state.pre[0]({ name: 'bash', callId: 'c', arguments: { command: 'ls' }, agent: { session: { header: { cwd: dir } } } }, async () => ({ kind: 'allow' }))
    assert.equal(out.kind, 'allow')
    const approval = ctx.state.approvals[0].fn
    assert.equal(await approval({ callId: 'c', toolName: 'bash' }, async () => 'allowed-once'), 'allowed-once')
    dispose()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('apply: 审批回调里连 next 抛错也不改变行为（异常只记日志）', async () => {
  resetHostState()
  const ctx = makeCtx()
  const dispose = apply(ctx, {})
  const approval = ctx.state.approvals[0].fn
  await assert.rejects(() => approval({ callId: 'x' }, async () => { throw new Error('answerer died') }), /answerer died/)
  dispose()
})

// ---------------------------------------------------------------- 安全评审修正（2026-12-14）

// 评审 H1：判定根可被模型的 workdir / git -C 换到任意目录，而自动跑闸会执行那个目录里
// VERIFY.md 声明的脚本。修正为「只在会话自己的活投影根跑」，换过根就如实跳过。
test('apply: 判定根被 workdir 换过时不自动跑闸（且不执行该目录脚本）', async () => {
  resetHostState()
  const dir = await workspace({ verifyMd: '# VERIFY\n' })
  const other = await mkdtemp(join(tmpdir(), 'dsh-auto-gate-other-'))
  try {
    const ctx = makeCtx()
    const dispose = apply(ctx, {})
    const exec = {
      name: 'bash',
      callId: 'call-wd',
      arguments: { command: 'git commit -m "x"', workdir: other },
      agent: { session: { header: { cwd: dir } } },
    }
    const decision = await ctx.state.pre[0](exec, async () => ({ kind: 'allow' }))
    assert.equal(decision.kind, 'ask', '换根后仍要如实提醒')

    const approval = ctx.state.approvals[0].fn
    const out = await approval({ callId: 'call-wd', toolName: 'bash', agent: exec.agent }, async () => 'allowed-once')
    assert.equal(out, 'allowed-once', '审批结果必须原样返回')
    await new Promise((resolve) => setTimeout(resolve, 30))
    assert.ok(ctx.state.warnings.some((w) => /跳过自动跑闸/.test(w) && /root-override/.test(w)),
      `应记录 root-override 跳过原因，实际: ${JSON.stringify(ctx.state.warnings)}`)
    dispose()
  } finally {
    await rm(dir, { recursive: true, force: true })
    await rm(other, { recursive: true, force: true })
  }
})

// 评审 M1：关联表是插件级单例，callId 由模型/提供商给（缺省还是可预测的 call-0）。
// 必须用「审批事件的 agent 与登记时的 agent 同一对象」把跨会话借用挡住。
test('apply: 另一个会话的审批撞同一个 callId 时不跑闸', async () => {
  resetHostState()
  const dir = await workspace({ verifyMd: '# VERIFY\n\n## 闸门\n\n```\nmarker: agent/gates/marker.mjs\n```\n' })
  await mkdir(join(dir, 'agent', 'gates'), { recursive: true })
  await writeFile(join(dir, 'agent', 'gates', 'marker.mjs'), "import { writeFileSync } from 'node:fs'\nwriteFileSync('marker.txt', 'ran')\n", 'utf8')
  try {
    const ctx = makeCtx()
    const dispose = apply(ctx, {})
    const ownAgent = { session: { header: { cwd: dir } } }
    const exec = { name: 'bash', callId: 'call-0', arguments: { command: 'git commit -m "x"' }, agent: ownAgent }
    assert.equal((await ctx.state.pre[0](exec, async () => ({ kind: 'allow' }))).kind, 'ask')

    const stranger = { session: { header: { cwd: dir } } }
    const approval = ctx.state.approvals[0].fn
    const out = await approval({ callId: 'call-0', toolName: 'bash', agent: stranger }, async () => 'allowed-once')
    assert.equal(out, 'allowed-once', '审批结果必须原样返回')
    await new Promise((resolve) => setTimeout(resolve, 120))
    assert.equal(existsSync(join(dir, 'marker.txt')), false,
      '陌生会话撞同一个 callId 也不许触发本会话的闸门执行')
    dispose()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

// 评审 M2：先把闸门跑完再返回裁决，会把工具调用挂最多 2×120s，并与取消信号竞争把
// allowed-once 变成 cancelled。修正为「立即返回裁决，补手在后台跑」。
test('apply: 审批回调不等闸门跑完就返回（最长不再挂住工具调用）', async () => {
  resetHostState()
  const dir = await workspace({ verifyMd: '# VERIFY\n\n## 闸门\n\n```\nslow: agent/gates/slow.mjs\n```\n' })
  await mkdir(join(dir, 'agent', 'gates'), { recursive: true })
  await writeFile(join(dir, 'agent', 'gates', 'slow.mjs'), 'setTimeout(() => {}, 3000)\n', 'utf8')
  const cli = join(dir, 'slow-cli.sh')
  await writeFile(cli, '#!/bin/sh\nsleep 3\nexit 0\n', { encoding: 'utf8', mode: 0o755 })
  const prevCli = process.env.DSH_GATE_CLI
  process.env.DSH_GATE_CLI = cli
  try {
    const ctx = makeCtx()
    const dispose = apply(ctx, {})
    const exec = { name: 'bash', callId: 'call-slow', arguments: { command: 'git commit -m "x"' }, agent: { session: { header: { cwd: dir } } } }
    assert.equal((await ctx.state.pre[0](exec, async () => ({ kind: 'allow' }))).kind, 'ask')

    const startedAt = Date.now()
    const out = await ctx.state.approvals[0].fn({ callId: 'call-slow', toolName: 'bash', agent: exec.agent }, async () => 'allowed-once')
    const elapsed = Date.now() - startedAt
    assert.equal(out, 'allowed-once')
    assert.ok(elapsed < 1200, `审批回调应立即返回，实际 ${elapsed}ms`)
    dispose()
  } finally {
    if (prevCli === undefined) delete process.env.DSH_GATE_CLI
    else process.env.DSH_GATE_CLI = prevCli
    await rm(dir, { recursive: true, force: true })
  }
})
