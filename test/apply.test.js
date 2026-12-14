import { test } from 'node:test'
import assert from 'node:assert/strict'

import { apply, resetHostState } from '../index.js'

function makeCtx () {
  const state = { pre: [], approvals: [], warnings: [], info: [] }
  return {
    state,
    on (event, fn, options) {
      // 方向 B：插件除 tools/pre-execute 外还挂 approval/request（prepend）。
      // 两个事件分开记，pre 的条数断言才不会被审批钩子污染。
      if (event === 'approval/request') {
        const entry = { fn, options }
        state.approvals.push(entry)
        return () => { state.approvals = state.approvals.filter((p) => p !== entry) }
      }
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

// 0.11.0：插件不再有自己的 askEnabled 开关。宿主 DSH 的 approval/policy 是唯一
// 人审开关。2026-12-12：高危命令 / 写全局配置放行给宿主原生审批 + auto-review，
// 插件只做一件宿主没有的事：验证闭环（verdicts.js）。

test('apply: 普通命令一律 next() 透传', async () => {
  resetHostState()
  const ctx = makeCtx()
  const dispose = apply(ctx, {})
  assert.equal(ctx.state.pre.length, 1)
  for (const e of [
    exec('bash', { command: 'ls -la' }),
    exec('bash', { command: 'git status' }),
    exec('read', { file_path: 'docs/a.md' }),
  ]) {
    const out = await ctx.state.pre[0](e, next)
    assert.equal(out.marker, 'next')
  }
  dispose()
})

test('apply: 高危/改全局配置放行给宿主（治理环不弹 ask）', async () => {
  resetHostState()
  const ctx = makeCtx()
  const dispose = apply(ctx, {})
  // 2026-12-12：交给宿主原生审批 + auto-review；治理环钩子不再重复拦截。
  assert.equal((await ctx.state.pre[0](exec('bash', { command: 'sudo systemctl restart dsh-web' }), next)).marker, 'next')
  assert.equal((await ctx.state.pre[0](exec('edit', { file_path: '~/.dsh/profiles/web/cordis.patch.yml' }), next)).marker, 'next')
  const out = await ctx.state.pre[0](exec('bash', { command: 'ls' }), next)
  assert.equal(out.marker, 'next')
  dispose()
})

test('apply: 收尾三件死代码已删——git commit 不再因「事件簿缺失」被插件单独弹 ask', async () => {
  resetHostState()
  const ctx = makeCtx()
  const dispose = apply(ctx, {})
  // 没有 root（本测试 ctx 不提供工作区）→ 验证闭环也不判 → next() 透传。
  // 关键断言：不再出现任何 /事件簿|收尾缺/ 的提醒。
  const asked = await ctx.state.pre[0](exec('bash', { command: 'git commit' }), next)
  assert.ok(asked.kind !== 'ask' || !/事件簿|收尾缺|dsh-audit/.test(asked.reason || ''),
    '收尾三件属于本机死代码，0.11.0 已删除，不应再单独触发 ask')
  dispose()
})

test('apply: 只有 ask 钩子，无 guard；dispose 后可重新 apply', async () => {
  resetHostState()
  const ctx = makeCtx()
  const dispose = apply(ctx, {})
  assert.equal(ctx.state.pre.length, 1)
  assert.equal(ctx.state.guards, undefined, '不应有 guard 钩子')
  dispose()
  assert.equal(ctx.state.pre.length, 0)

  const ctx2 = makeCtx()
  const dispose2 = apply(ctx2, {})
  assert.equal(ctx2.state.pre.length, 1)
  // 该 ctx 没有 webServer，插件应提示面板不可用——这是预期告警，不是「重复挂载」错误
  assert.ok(!ctx2.state.warnings.some((w) => /重复|已在本进程/.test(w)), 'no duplicate-mount warning')
  assert.ok(ctx2.state.warnings.every((w) => /webServer/.test(w)), 'only the documented webServer notice')
  const out = await ctx2.state.pre[0](exec('bash', { command: 'ls' }), next)
  assert.equal(out.marker, 'next')
  dispose2()
})
