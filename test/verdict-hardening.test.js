/**
 * verdict 合格性加严测试（2026-12-06 安全评审 H1）。
 *
 * 打的是本项目的立论：插件侧判定必须是**程序可验的**，不能因为
 * agent 手写一个 `{"pass":true,"startedAt":"<now>"}` 就把整个验证闭环关掉。
 *
 * 修复前 `isQualifiedVerdict` 只验 `pass === true` 与 `startedAt` 可解析，
 * 于是「初始化过一次 VERIFY.md 的区」从此可以永久免 ask —— 闸门一次没跑。
 *
 * 加严后的口径必须与 CLI 的 `cmdVerify` 一致（`lib/gate.mjs:210-232`）：
 *   gate 必须在 VERIFY.md 里声明 → criteriaHash 必须等于当前脚本 hash → exit 必须是 0。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

import { apply, resetHostState } from '../index.js'

const withHome = (fn) => async () => {
  const home = mkdtempSync(join(tmpdir(), 'gov-home-'))
  const root = mkdtempSync(join(tmpdir(), 'gov-ws-'))
  const initial = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    await fn({ home, root })
  } finally {
    if (initial === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = initial
    rmSync(home, { recursive: true, force: true })
    rmSync(root, { recursive: true, force: true })
  }
}

function ctxWithHook () {
  const state = { pre: [] }
  return {
    state,
    on (_event, fn) { state.pre.push(fn); return () => {} },
    logger: { info () {}, warn () {} },
  }
}

const execIn = (cwd, name, args) => ({
  name,
  arguments: args,
  agent: { session: { header: { cwd } } },
})
const next = async () => ({ kind: 'allow', marker: 'next' })

const GATE_SCRIPT = 'process.exit(0)\n'

/** 建一个「已初始化」的区：VERIFY.md 声明闸门 + 闸门脚本实际存在。 */
function initWorkspace (root) {
  mkdirSync(join(root, 'agent', 'gates'), { recursive: true })
  mkdirSync(join(root, 'agent', 'verdicts'), { recursive: true })
  writeFileSync(join(root, 'agent', 'gates', 'my-gate.mjs'), GATE_SCRIPT)
  writeFileSync(join(root, 'VERIFY.md'), '# 验证\n\n## 闸门\nmy-gate: agent/gates/my-gate.mjs\n')
}

function hashOf (root) {
  return createHash('sha256')
    .update(readFileSync(join(root, 'agent', 'gates', 'my-gate.mjs')))
    .digest('hex')
    .slice(0, 16)
}

function writeVerdict (root, body) {
  writeFileSync(join(root, 'agent', 'verdicts', 'v.json'), JSON.stringify(body))
}

/**
 * 记一条人审批准（安全评审 H2 之后，合格 verdict 要求闸门脚本已人审）。
 * 用例里要验证的是「verdict 本身合不合格」，所以默认把脚本当作已人审 ——
 * 「没审批记录」这个洞由 test/security.test.js 的 H2 用例单独守。
 */
function approve (root, hash) {
  writeFileSync(join(root, 'agent', 'gate-approvals.json'),
    JSON.stringify({ 'my-gate': { hash, approvedAt: new Date().toISOString() } }))
}

/** 全局方案声明 verification=on —— 没这条，插件根本不进验证判定。 */
function writeSchemeAt (home) {
  const dir = join(home, 'dsh-governance', 'schemes')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'default.json'), JSON.stringify({
    version: 1,
    docs: { method: 'diataxis' },
  }, null, 2))
}

test('手写 verdict（只有 pass + startedAt）不得消除 ask —— H1 主洞', withHome(async ({ home, root }) => {
  initWorkspace(root)
  writeSchemeAt(home)
  // 这就是评审说的利用路径：一条 JSON 关掉整个闭环。
  writeVerdict(root, { pass: true, startedAt: new Date().toISOString() })

  resetHostState()
  const ctx = ctxWithHook()
  const dispose = apply(ctx, { askEnabled: true })
  const decision = await ctx.state.pre[0](execIn(root, 'bash', { command: 'git commit -m x' }), next)
  assert.equal(decision.kind, 'ask', '手写 verdict 必须仍触发 ask')
  dispose()
}))

test('字段齐全且 hash 匹配的 verdict → 放行（正例，证明加严没把正常路径挡住）', withHome(async ({ home, root }) => {
  initWorkspace(root)
  writeSchemeAt(home)
  approve(root, hashOf(root))
  writeVerdict(root, {
    gate: 'my-gate',
    criteriaHash: hashOf(root),
    exit: 0,
    pass: true,
    startedAt: new Date().toISOString(),
    outputTail: ['PASS'],
  })

  resetHostState()
  const ctx = ctxWithHook()
  const dispose = apply(ctx, { askEnabled: true })
  const decision = await ctx.state.pre[0](execIn(root, 'bash', { command: 'git commit -m x' }), next)
  assert.equal(decision.marker, 'next', '合格 verdict 应当放行')
  dispose()
}))

test('criteriaHash 已失效（脚本改过）→ 仍 ask', withHome(async ({ home, root }) => {
  initWorkspace(root)
  writeSchemeAt(home)
  writeVerdict(root, {
    gate: 'my-gate',
    criteriaHash: 'deadbeefdeadbeef',
    exit: 0,
    pass: true,
    startedAt: new Date().toISOString(),
  })

  resetHostState()
  const ctx = ctxWithHook()
  const dispose = apply(ctx, { askEnabled: true })
  const decision = await ctx.state.pre[0](execIn(root, 'bash', { command: 'git commit -m x' }), next)
  assert.equal(decision.kind, 'ask', '判据变了，旧 verdict 必须失效')
  dispose()
}))

test('gate 名字未在 VERIFY.md 声明 → 仍 ask（不能随便编个台账外的闸门名）', withHome(async ({ home, root }) => {
  initWorkspace(root)
  writeSchemeAt(home)
  writeVerdict(root, {
    gate: 'not-declared-anywhere',
    criteriaHash: hashOf(root),
    exit: 0,
    pass: true,
    startedAt: new Date().toISOString(),
  })

  resetHostState()
  const ctx = ctxWithHook()
  const dispose = apply(ctx, { askEnabled: true })
  const decision = await ctx.state.pre[0](execIn(root, 'bash', { command: 'git commit -m x' }), next)
  assert.equal(decision.kind, 'ask', '未声明的闸门名不算合格 verdict')
  dispose()
}))

test('pass=true 但 exit 非 0（自相矛盾）→ 仍 ask', withHome(async ({ home, root }) => {
  initWorkspace(root)
  writeSchemeAt(home)
  writeVerdict(root, {
    gate: 'my-gate',
    criteriaHash: hashOf(root),
    exit: 1,
    pass: true,
    startedAt: new Date().toISOString(),
  })

  resetHostState()
  const ctx = ctxWithHook()
  const dispose = apply(ctx, { askEnabled: true })
  const decision = await ctx.state.pre[0](execIn(root, 'bash', { command: 'git commit -m x' }), next)
  assert.equal(decision.kind, 'ask', 'exit 非 0 的 verdict 不能算通过')
  dispose()
}))
