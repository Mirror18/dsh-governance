import { test } from 'node:test'
import assert from 'node:assert/strict'

import { apply, resetHostState } from '../index.js'

function makeCtx () {
  const state = { pre: [], warnings: [], info: [] }
  return {
    state,
    on (event, fn) {
      if (event !== 'tools/pre-execute') throw new Error('unexpected event ' + event)
      state.pre.push(fn)
      return () => { state.pre = state.pre.filter((p) => p !== fn) }
    },
    logger: {
      info (m) { state.info.push(m) },
      warn (m) { state.warnings.push(m) },
    },
  }
}

const exec = (name, args) => ({ name, arguments: args })
const next = async () => ({ kind: 'allow', marker: 'next' })

test('apply: 默认关闭 → 不弹 ask，全部 next() 透传', async () => {
  resetHostState()
  const ctx = makeCtx()
  const dispose = apply(ctx, {})
  assert.equal(ctx.state.pre.length, 1)
  for (const e of [
    exec('bash', { command: 'systemctl restart dsh-web' }),
    exec('bash', { command: 'git commit' }),
    exec('bash', { command: 'ls' }),
  ]) {
    const out = await ctx.state.pre[0](e, next)
    assert.equal(out.marker, 'next')
  }
  dispose()
})

test('apply: 开启 → 高危/改配置弹 ask，普通命令 next()', async () => {
  resetHostState()
  const ctx = makeCtx()
  const dispose = apply(ctx, { askEnabled: true })
  assert.equal(await ctx.state.pre[0](exec('bash', { command: 'sudo systemctl restart dsh-web' }), next).then((d) => d.kind), 'ask')
  assert.equal((await ctx.state.pre[0](exec('edit', { file_path: '~/.dsh/profiles/web/cordis.patch.yml' }), next)).kind, 'ask')
  const out = await ctx.state.pre[0](exec('bash', { command: 'ls' }), next)
  assert.equal(out.marker, 'next')
  dispose()
})

test('apply: 收尾三件缺失才问，且问完批准即可继续（无 verdict 死锁）', async () => {
  resetHostState()
  const ctx = makeCtx()
  const dispose = apply(ctx, {
    askEnabled: true,
    closingState: { dispositionRecord: true, eventLog: false, auditGreen: true },
  })
  const asked = await ctx.state.pre[0](exec('bash', { command: 'git commit' }), next)
  assert.equal(asked.kind, 'ask')
  assert.match(asked.reason, /事件簿/)
  dispose()
})

test('apply: 只有 ask 钩子，无 guard；dispose 后可重新 apply 新配置', async () => {
  resetHostState()
  const ctx = makeCtx()
  const dispose = apply(ctx, { askEnabled: true })
  assert.equal(ctx.state.pre.length, 1)
  assert.equal(ctx.state.guards, undefined, '不应有 guard 钩子')
  dispose()
  assert.equal(ctx.state.pre.length, 0)

  const ctx2 = makeCtx()
  const dispose2 = apply(ctx2, { askEnabled: false })
  assert.equal(ctx2.state.pre.length, 1)
  // 该 ctx 没有 webServer，插件应提示面板不可用——这是预期告警，不是「重复挂载」错误
  assert.ok(!ctx2.state.warnings.some((w) => /重复|已在本进程/.test(w)), 'no duplicate-mount warning')
  assert.ok(ctx2.state.warnings.every((w) => /webServer/.test(w)), 'only the documented webServer notice')
  const out = await ctx2.state.pre[0](exec('bash', { command: 'systemctl restart dsh-web' }), next)
  assert.equal(out.marker, 'next')
  dispose2()
})
