/**
 * 判定根漂移测试（2026-12-06 安全评审 H2）。
 *
 * `exec.agent.session.header.cwd` 是**会话创建时**的冻结元数据；宿主里真正可变的是
 * workingDirectory 投影（`dsh-working-directory` 的 `get(session)`/`ensure(agent)`）：
 * `working_directory` 工具 `cd` 之后、或 bash 带 `workdir` 参数时，实际执行目录会与
 * `header.cwd` 不同。若插件仍按 `header.cwd` 找 VERIFY.md，就会出现
 * 「在已验证的 A 区里，把交付动作执行到未验证的 B 区，却判成 A 区合格」——静默放行。
 *
 * 修复口径：
 *  1. 判定根优先取 `ctx.workingDirectory.get(session)`（活投影），取不到才回落 `header.cwd`；
 *  2. bash 类工具若自带 `workdir`，按宿主同口径换算（相对路径相对活的 cwd），以它为准。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

import { apply, resetHostState } from '../index.js'

const withDirs = (fn) => async () => {
  const home = mkdtempSync(join(tmpdir(), 'gov-home-'))
  const good = mkdtempSync(join(tmpdir(), 'gov-good-'))
  const bad = mkdtempSync(join(tmpdir(), 'gov-bad-'))
  const initial = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    await fn({ home, good, bad })
  } finally {
    if (initial === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = initial
    for (const d of [home, good, bad]) rmSync(d, { recursive: true, force: true })
  }
}

const GATE_SCRIPT = 'process.exit(0)\n'

/** 已初始化 + 有合格 verdict 的「已验证区」。 */
function makeVerified (root) {
  mkdirSync(join(root, 'agent', 'gates'), { recursive: true })
  mkdirSync(join(root, 'agent', 'verdicts'), { recursive: true })
  writeFileSync(join(root, 'agent', 'gates', 'my-gate.mjs'), GATE_SCRIPT)
  writeFileSync(join(root, 'VERIFY.md'), '# 验证\n\n## 闸门\nmy-gate: agent/gates/my-gate.mjs\n')
  const hash = createHash('sha256').update(GATE_SCRIPT).digest('hex').slice(0, 16)
  // 安全评审 H2：verdict 要用，闸门必须先人审。
  writeFileSync(join(root, 'agent', 'gate-approvals.json'),
    JSON.stringify({ 'my-gate': { hash, approvedAt: new Date().toISOString() } }))
  writeFileSync(join(root, 'agent', 'verdicts', 'v.json'), JSON.stringify({
    gate: 'my-gate',
    criteriaHash: hash,
    exit: 0,
    pass: true,
    startedAt: new Date().toISOString(),
    outputTail: ['PASS'],
  }))
}

function writeSchemeAt (home) {
  const dir = join(home, 'dsh-governance', 'schemes')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'default.json'), JSON.stringify({
    version: 1,
    docs: { method: 'diataxis' },
  }, null, 2))
}

/** ctx 带 workingDirectory 服务（模拟宿主投影）。 */
function ctxWithHook (liveCwd) {
  const state = { pre: [] }
  const ctx = {
    state,
    on (_event, fn) { state.pre.push(fn); return () => {} },
    logger: { info () {}, warn () {} },
  }
  if (liveCwd !== undefined) {
    ctx.workingDirectory = { get: () => liveCwd, ensure: async () => liveCwd }
    ctx.reflect = { get: (name) => (name === 'workingDirectory' ? ctx.workingDirectory : undefined) }
  }
  return ctx
}

const session = (headerCwd) => ({ header: { cwd: headerCwd } })
const next = async () => ({ kind: 'allow', marker: 'next' })

test('活投影已 cd 到未初始化区 → 即使 header.cwd 是已验证区也必须 ask', withDirs(async ({ home, good, bad }) => {
  makeVerified(good)
  writeSchemeAt(home)

  resetHostState()
  // header.cwd 说 good（有合格 verdict），但会话实际已经 cd 到 bad。
  const ctx = ctxWithHook(bad)
  const dispose = apply(ctx, { askEnabled: true })
  const exec = { name: 'bash', arguments: { command: 'git commit -m x' }, agent: { session: session(good) } }
  const decision = await ctx.state.pre[0](exec, next)
  assert.equal(decision.kind, 'ask', '判定必须跟随活投影，不能跟冻住的 header.cwd')
  dispose()
}))

test('活投影就在已验证区 → 放行（证明改根没把正常路径挡住）', withDirs(async ({ home, good }) => {
  makeVerified(good)
  writeSchemeAt(home)

  resetHostState()
  const ctx = ctxWithHook(good)
  const dispose = apply(ctx, { askEnabled: true })
  const exec = { name: 'bash', arguments: { command: 'git commit -m x' }, agent: { session: session(good) } }
  const decision = await ctx.state.pre[0](exec, next)
  assert.equal(decision.marker, 'next')
  dispose()
}))

test('bash 的 workdir 指向未验证区 → 必须 ask（别只看会话根）', withDirs(async ({ home, good, bad }) => {
  makeVerified(good)
  writeSchemeAt(home)

  resetHostState()
  const ctx = ctxWithHook(good)
  const dispose = apply(ctx, { askEnabled: true })
  const exec = {
    name: 'bash',
    arguments: { command: 'git commit -m x', workdir: bad },
    agent: { session: session(good) },
  }
  const decision = await ctx.state.pre[0](exec, next)
  assert.equal(decision.kind, 'ask', '交付动作落在 workdir 指定的区，就得按那个区判定')
  dispose()
}))

test('没有 workingDirectory 服务时回落 header.cwd（向后兼容）', withDirs(async ({ home, bad }) => {
  writeSchemeAt(home) // bad 区未初始化 → 应 ask

  resetHostState()
  const ctx = ctxWithHook(undefined)
  const dispose = apply(ctx, { askEnabled: true })
  const exec = { name: 'bash', arguments: { command: 'git commit -m x' }, agent: { session: session(bad) } }
  const decision = await ctx.state.pre[0](exec, next)
  assert.equal(decision.kind, 'ask')
  dispose()
}))

/**
 * 生产形状回归：cordis 的 `ctx` 是 Proxy，**未在 `inject` 里声明的服务读一次就抛**
 * `cannot get property "<name>" without inject`（cordis/lib/index.js:1257）。
 *
 * 上面的用例用普通对象喂 `ctx.workingDirectory`，所以「读不到就回落 header.cwd」的
 * try/catch 永远不触发 —— 那正是假绿的形状：拿 droppable 的对象测一个会抛的代理。
 * 这条用例把 ctx 换成「按 cordis 语义会抛」的 Proxy，验证真实宿主下 H2 是否仍生效。
 */
function ctxWithHostProxy (liveCwd, { declared = [] } = {}) {
  const state = { pre: [] }
  const base = {
    state,
    on (_event, fn) { state.pre.push(fn); return () => {} },
    logger: { info () {}, warn () {} },
    reflect: { get: (name) => (name === 'workingDirectory' ? { get: () => liveCwd } : undefined) },
  }
  // 宿主语义：未声明 inject 的属性，get 直接抛。
  return new Proxy(base, {
    get (target, prop) {
      if (typeof prop === 'string' && prop === 'workingDirectory' && !declared.includes(prop)) {
        throw new Error(`cannot get property "${prop}" without inject`)
      }
      return Reflect.get(target, prop)
    },
  })
}

test('宿主 Proxy 下未声明 inject → 仍必须跟随活投影（否则 H2 修复在生产里是空的）', withDirs(async ({ home, good, bad }) => {
  makeVerified(good)
  writeSchemeAt(home)

  resetHostState()
  const ctx = ctxWithHostProxy(bad)
  const dispose = apply(ctx, { askEnabled: true })
  const exec = { name: 'bash', arguments: { command: 'git commit -m x' }, agent: { session: session(good) } }
  const decision = await ctx.state.pre[0](exec, next)
  assert.equal(decision.kind, 'ask', '读 workingDirectory 抛错时不能静默回落冻住的 header.cwd；应经 ctx.reflect 或声明 inject')
  dispose()
}))
