/**
 * 「方案声明 → 插件判定」的接线测试（2026-12-06 纠偏后）。
 *
 * 这一版要证明的是**纠偏真的生效了**：
 *  1. 共享层（记忆体 / Wiki / CLI / 看板）不可按区声明，也不影响 pre-execute 判定；
 *  2. 验证闭环不再被「本区声明 verification=off」静音——那是错的设计：
 *     共享设施关不掉，要验证就该有 VERIFY.md，没有就是欠账；
 *  3. 项目层仍然可以声明**文档方法**，但那不影响闸门判定（文档方法不是开关）。
 *
 * 判据必须是这套流程真在跑：同一个会话 root，只改方案文件就换行为。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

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

/** 会话上下文：插件只从 header.cwd 取本区根。 */
const execIn = (cwd, name, args) => ({
  name,
  arguments: args,
  agent: { session: { header: { cwd } } },
})
const next = async () => ({ kind: 'allow', marker: 'next' })

function writeSchemeAt (home, body) {
  const dir = join(home, 'dsh-governance', 'schemes')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'default.json'), JSON.stringify(body, null, 2))
}

function writeProjectScheme (root, body) {
  mkdirSync(join(root, 'agent'), { recursive: true })
  writeFileSync(join(root, 'agent', 'workflow.json'), JSON.stringify(body, null, 2))
}

test('本区没有 VERIFY.md → git commit 要 ask（不再看方案里有没有开验证）', withHome(async ({ home, root }) => {
  // 全局默认里既没有 capabilities，也没有 docs——旧形状的 verification 开关已不认。
  writeSchemeAt(home, { version: 1, docs: { method: 'diataxis' } })
  resetHostState()
  const ctx = ctxWithHook()
  const dispose = apply(ctx, { askEnabled: true })
  const decision = await ctx.state.pre[0](execIn(root, 'bash', { command: 'git commit -m x' }), next)
  assert.equal(decision.kind, 'ask')
  assert.match(decision.displayReason, /验证|init|verdict/)
  dispose()
}))

test('旧形状的 verification=off 不再能静音验证（纠偏核心）', withHome(async ({ home, root }) => {
  // 这正是上一版的写法：把共享设施当成每区开关。现在它应当完全无效。
  writeSchemeAt(home, { version: 1, capabilities: { verification: { enabled: false } } })
  writeProjectScheme(root, { version: 1, capabilities: { verification: { enabled: false } } })
  resetHostState()
  const ctx = ctxWithHook()
  const dispose = apply(ctx, { askEnabled: true })
  const decision = await ctx.state.pre[0](execIn(root, 'bash', { command: 'git commit -m x' }), next)
  assert.equal(decision.kind, 'ask', '共享设施不能被某个区「关掉」')
  dispose()
}))

test('本区有 VERIFY.md 且闸门未跑 → 仍要 ask（提示跑闸）', withHome(async ({ home, root }) => {
  writeSchemeAt(home, { version: 1, docs: { method: 'sop' } })
  mkdirSync(join(root, 'agent', 'gates'), { recursive: true })
  writeFileSync(join(root, 'VERIFY.md'), [
    '# 验证',
    '',
    '## 闸门',
    '',
    '- demo：`agent/gates/demo.mjs`',
    '',
  ].join('\n'))
  resetHostState()
  const ctx = ctxWithHook()
  const dispose = apply(ctx, { askEnabled: true })
  const decision = await ctx.state.pre[0](execIn(root, 'taskboard_move', { status: 'in_review' }), next)
  assert.equal(decision.kind, 'ask')
  assert.match(decision.displayReason, /verdict/)
  dispose()
}))

test('文档方法（项目层）不影响闸门判定：有 VERIFY.md 就走验证逻辑', withHome(async ({ home, root }) => {
  writeSchemeAt(home, { version: 1, docs: { method: 'kcs' } })
  writeProjectScheme(root, { version: 1, docs: { method: 'code-as-truth', entry: 'README.md' } })
  resetHostState()
  const ctx = ctxWithHook()
  const dispose = apply(ctx, { askEnabled: true })
  const decision = await ctx.state.pre[0](execIn(root, 'taskboard_execution_report', {}), next)
  assert.equal(decision.kind, 'ask')
  dispose()
}))

test('0.11.0：插件不再有自己的总开关——传 askEnabled:false 也照常判定', withHome(async ({ home, root }) => {
  // 人审开关只归宿主 DSH 的 approval/policy；插件被传旧配置也不该自我静音。
  // 无 VERIFY.md 的交付动作仍要 ask（验证闭环没被任何人「关掉」）。
  writeSchemeAt(home, { version: 1, docs: { method: 'sop' } })
  resetHostState()
  const ctx = ctxWithHook()
  const dispose = apply(ctx, { askEnabled: false })
  const decision = await ctx.state.pre[0](execIn(root, 'bash', { command: 'git commit -m x' }), next)
  assert.equal(decision.kind, 'ask', '旧开关已被删除，插件不该因它而失效')
  dispose()
}))
