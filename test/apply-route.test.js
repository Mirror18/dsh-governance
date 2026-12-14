import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { apply, resetHostState } from '../index.js'

// 0.11.0：删掉 `set`（askEnabled 开关）与 state.json 持久化。宿主 approval/policy
// 是唯一人审开关。这些用例改为验收：GET 状态、路由注册/热重载、新动作的守卫。

function makeCtx () {
  const state = { pre: [], approvals: [], warnings: [], info: [], routes: [] }
  return {
    state,
    on (event, fn, options) {
      // 方向 B：另挂 approval/request（prepend）；与 pre 分开记，避免污染 count 断言。
      if (event === 'approval/request') {
        const entry = { fn, options }
        state.approvals.push(entry)
        return () => { state.approvals = state.approvals.filter((p) => p !== entry) }
      }
      if (event !== 'tools/pre-execute') throw new Error('unexpected event ' + event)
      state.pre.push(fn)
      return () => { state.pre = state.pre.filter((p) => p !== fn) }
    },
    webServer: {
      register (route) {
        state.routes.push(route)
        return () => { state.routes = state.routes.filter((r) => r !== route) }
      },
    },
    logger: { info (m) { state.info.push(m) }, warn (m) { state.warnings.push(m) } },
  }
}

const exec = (name, args) => ({ name, arguments: args })
const next = async () => ({ kind: 'allow', marker: 'next' })

const BASE_HEADERS = {
  host: '127.0.0.1:3080',
  origin: 'http://127.0.0.1:3080',
  'content-type': 'application/json',
  'sec-fetch-site': 'same-origin',
}

function makeReq ({ method = 'GET', headers = {}, body = null } = {}) {
  return {
    method,
    headers: { ...BASE_HEADERS, ...headers },
    socket: { remoteAddress: '127.0.0.1' },
    on (event, cb) {
      if (event === 'data' && body !== null) setImmediate(() => cb(Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))))
      if (event === 'end') setImmediate(() => cb())
      return this
    },
    destroy () {},
  }
}

function makeRes () {
  return {
    statusCode: null, headers: {}, body: '',
    writeHead (s, h) { this.statusCode = s; this.headers = h; return this },
    end (c) { if (c !== undefined) this.body += c },
    json () { return this.body ? JSON.parse(this.body) : null },
  }
}

test('apply: 注册面板路由，GET 返回版本与挂载状态（不再有 askEnabled 开关）', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gov-apply-'))
  try {
    resetHostState()
    const ctx = makeCtx()
    const dispose = apply(ctx, {})
    assert.equal(ctx.state.routes.length, 1)
    const res = makeRes()
    await ctx.state.routes[0].handler(makeReq({ method: 'GET' }), res)
    assert.equal(res.statusCode, 200)
    assert.equal(res.json().ok, true)
    assert.equal(res.json().version, '0.13.0')
    assert.equal(res.json().askEnabled, undefined, '插件不再暴露第二个人审开关')
    dispose()
    await rm(dir, { recursive: true, force: true })
  } catch (e) { await rm(dir, { recursive: true, force: true }); throw e }
})

test('apply: 旧的 `set` 动作已删除——面板不能翻转人审开关', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gov-apply-'))
  resetHostState()
  const ctx = makeCtx()
  const dispose = apply(ctx, {})
  try {
    const res = makeRes()
    await ctx.state.routes[0].handler(makeReq({ method: 'POST', body: { action: 'set', askEnabled: true } }), res)
    assert.equal(res.statusCode, 400)
    assert.match(res.json().message, /unsupported action/)
  } finally {
    dispose()
    resetHostState()
    await rm(dir, { recursive: true, force: true })
  }
})

test('apply: 高危命令放行给宿主（不再弹 ask），普通命令透传', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gov-apply-'))
  try {
    resetHostState()
    const ctx = makeCtx()
    const dispose = apply(ctx, {})
    // 2026-12-12：高危命令交给宿主原生审批 + auto-review，治理环钩子直接透传。
    assert.equal((await ctx.state.pre[0](exec('bash', { command: 'systemctl restart x' }), next)).marker, 'next')
    assert.equal((await ctx.state.pre[0](exec('bash', { command: 'ls' }), next)).marker, 'next')
    dispose()
  } finally {
    resetHostState()
    await rm(dir, { recursive: true, force: true })
  }
})

test('apply: 路由注册失败不影响 ask 钩子', async () => {
  resetHostState()
  const ctx = makeCtx()
  ctx.webServer.register = () => { throw new Error('duplicate route') }
  const dispose = apply(ctx, {})
  assert.equal(ctx.state.pre.length, 1)
  assert.equal((await ctx.state.pre[0](exec('bash', { command: 'systemctl restart x' }), next)).marker, 'next')
  assert.ok(ctx.state.warnings.some((w) => /路由注册失败/.test(w)))
  dispose()
})

test('H4: 热重载「新 apply 先于旧 dispose」仍保留唯一钩子（不 fail-open）', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gov-apply-'))
  resetHostState()
  const ctx = makeCtx()
  const disposeNew = apply(ctx, {})
  // 旧 dispose 在新 apply 之后才被调用：不得把钩子拆空
  disposeNew()
  const disposeAfter = apply(ctx, {})
  try {
    assert.equal(ctx.state.pre.length, 1, 'must keep exactly one hook')
    const decision = await ctx.state.pre[0](exec('bash', { command: 'systemctl restart x' }), next)
    assert.equal(decision.marker, 'next', '高危命令放行给宿主；钩子仍唯一存在')
  } finally {
    disposeAfter()
    resetHostState()
    await rm(dir, { recursive: true, force: true })
  }
})

test('H4: 重复 apply 不会叠加钩子', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gov-apply-'))
  resetHostState()
  const ctx = makeCtx()
  const d1 = apply(ctx, {})
  const d2 = apply(ctx, {})
  try {
    assert.equal(ctx.state.pre.length, 1, 'repeated apply must not stack hooks')
    assert.equal(ctx.state.routes.length, 1, 'repeated apply must not stack routes')
  } finally {
    d1(); d2()
    resetHostState()
    await rm(dir, { recursive: true, force: true })
  }
})

test('H4: 钩子挂载失败时抛出且不留半成品', () => {
  resetHostState()
  const ctx = makeCtx()
  ctx.on = () => { throw new Error('event bus unavailable') }
  assert.throws(() => apply(ctx, {}), /event bus unavailable/)
  // 失败后仍可正常 apply（不卡死）
  const good = makeCtx()
  const dispose = apply(good, {})
  assert.equal(good.state.pre.length, 1)
  dispose()
  resetHostState()
})

test('webServer 缺失时 ask 钩子仍工作', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gov-apply-'))
  resetHostState()
  const ctx = makeCtx()
  delete ctx.webServer
  const dispose = apply(ctx, {})
  try {
    assert.equal(ctx.state.pre.length, 1)
    assert.ok(ctx.state.warnings.some((w) => /webServer/.test(w)))
    assert.equal((await ctx.state.pre[0](exec('bash', { command: 'systemctl restart x' }), next)).marker, 'next')
  } finally {
    dispose()
    resetHostState()
    await rm(dir, { recursive: true, force: true })
  }
})

test('H3/H4: 宿主直读 ctx.webServer 抛 inject 错误时，改走 reflect.get 仍能挂路由', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gov-apply-'))
  resetHostState()
  const registered = []
  const webServer = { register (route) { registered.push(route); return () => {} } }
  const ctx = {
    state: { pre: [], warnings: [], info: [] },
    on (event, fn, options) {
      // 方向 B：approval/request 与 pre-execute 分开记，count 断言只数 pre。
      const bucket = event === 'approval/request' ? (this.state.approvals ??= []) : this.state.pre
      const entry = event === 'approval/request' ? { fn, options } : fn
      bucket.push(entry)
      return () => { const i = bucket.indexOf(entry); if (i >= 0) bucket.splice(i, 1) }
    },
    reflect: { get (name, strict) { return name === 'webServer' ? webServer : undefined } },
    logger: { info (m) { ctx.state.info.push(m) }, warn (m) { ctx.state.warnings.push(m) } },
  }
  // 模拟宿主：未声明 inject 时直读属性抛错
  Object.defineProperty(ctx, 'webServer', {
    get () { throw new Error('cannot get property "webServer" without inject') },
  })
  const dispose = apply(ctx, {})
  try {
    assert.equal(registered.length, 1, 'route must be registered via reflect.get')
    assert.equal(registered[0].path, '/dsh-governance')
    assert.equal(ctx.state.pre.length, 1)
  } finally {
    dispose()
    resetHostState()
    await rm(dir, { recursive: true, force: true })
  }
})

test('I-37: webServer 在 apply 之后才提供时，延迟注入仍挂上面板路由', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gov-apply-'))
  resetHostState()
  const deferred = []
  const registered = []
  const webServer = {
    register (route) { registered.push(route); return () => {} },
  }
  const ctx = {
    state: { pre: [], warnings: [], info: [] },
    on (event, fn, options) {
      // 方向 B：approval/request 与 pre-execute 分开记，count 断言只数 pre。
      const bucket = event === 'approval/request' ? (this.state.approvals ??= []) : this.state.pre
      const entry = event === 'approval/request' ? { fn, options } : fn
      bucket.push(entry)
      return () => { const i = bucket.indexOf(entry); if (i >= 0) bucket.splice(i, 1) }
    },
    reflect: { get () { return undefined } }, // 服务此时还不存在
    inject (deps, cb) {
      deferred.push({ deps, cb })
      return { dispose () {} }
    },
    logger: { info (m) { ctx.state.info.push(m) }, warn (m) { ctx.state.warnings.push(m) } },
  }
  const dispose = apply(ctx, {})
  try {
    assert.equal(registered.length, 0, '服务未就绪时不该挂上')
    assert.equal(deferred.length, 1, '应登记一次延迟注入')
    assert.deepEqual(deferred[0].deps, ['webServer'])

    // 服务随后就绪
    deferred[0].cb({ webServer })
    assert.equal(registered.length, 1, '服务就绪后应挂上路由')
    assert.equal(registered[0].path, '/dsh-governance')

    const res = makeRes()
    await registered[0].handler(makeReq({ method: 'GET' }), res)
    assert.equal(res.statusCode, 200)
    assert.equal(res.json().version, '0.13.0')
  } finally {
    dispose()
    resetHostState()
    await rm(dir, { recursive: true, force: true })
  }
})
