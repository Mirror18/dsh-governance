import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeGovernanceRoute, guardRequest, isLoopbackHostname, GOVERNANCE_ROUTE } from '../lib/route.js'

const BASE = {
  host: '127.0.0.1:3080',
  origin: 'http://127.0.0.1:3080',
  'content-type': 'application/json',
  'sec-fetch-site': 'same-origin',
}

function makeReq ({ method = 'GET', headers = {}, body = null } = {}) {
  return {
    method,
    headers,
    socket: { remoteAddress: '127.0.0.1' },
    on (event, cb) {
      if (event === 'data' && body !== null) {
        setImmediate(() => cb(Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))))
      }
      if (event === 'end') setImmediate(() => cb())
      return this
    },
    destroy () {},
  }
}

function makeRes () {
  return {
    statusCode: null,
    headers: {},
    body: '',
    writeHead (status, headers) { this.statusCode = status; this.headers = headers; return this },
    end (chunk) { if (chunk !== undefined) this.body += chunk },
    json () { return this.body ? JSON.parse(this.body) : null },
  }
}

function makeApi (initial = false) {
  // 0.11.0：插件不再有 askEnabled 开关（宿主 approval/policy 唯一）。
  // state.writes 只用于验证「被守卫拒绝的请求没有触发任何写动作」。
  const state = { writes: 0, initial }
  return {
    state,
    api: {
      getStatus: () => ({ version: 'test', routeMounted: true }),
      setGlobalArch: async () => { state.writes++; return { ok: true } },
    },
  }
}

test('guardRequest 允许回环 + 同源 JSON', () => {
  assert.equal(guardRequest(makeReq({ method: 'GET', headers: BASE })), undefined)
  assert.equal(isLoopbackHostname(BASE.host), true)
})

test('guardRequest 缺 socket 地址时拒绝（L2 fail-closed 回归锚点）', () => {
  const req = makeReq({ method: 'GET', headers: BASE })
  delete req.socket
  assert.equal(guardRequest(req), 403)
  req.socket = { remoteAddress: undefined }
  assert.equal(guardRequest(req), 403)
  req.socket = { remoteAddress: '10.0.0.7' }
  assert.equal(guardRequest(req), 403, '非回环对端一律拒绝')
})

test('GET returns current status', async () => {
  const { api } = makeApi(true)
  const route = makeGovernanceRoute(api)
  const res = makeRes()
  await route.handler(makeReq({ method: 'GET', headers: BASE }), res)
  assert.equal(res.statusCode, 200)
  assert.equal(res.json().version, 'test')
  assert.equal(res.json().askEnabled, undefined, '插件不再暴露第二个人审开关')
  assert.equal(res.json().ok, true)
})

test('POST set 已删除——任何翻转人审开关的尝试都 400，且不触发写动作', async () => {
  const { api, state } = makeApi(false)
  const route = makeGovernanceRoute(api)
  for (const value of [true, false, 'true', 1, null, {}, []]) {
    const res = makeRes()
    await route.handler(makeReq({ method: 'POST', headers: BASE, body: { action: 'set', askEnabled: value } }), res)
    assert.equal(res.statusCode, 400)
    assert.match(res.json().message, /unsupported action/)
  }
  assert.equal(state.writes, 0)
})

test('POST global-set 是合法的写动作（面板可改全局架构层）', async () => {
  const { api, state } = makeApi(false)
  const route = makeGovernanceRoute(api)
  const res = makeRes()
  await route.handler(makeReq({ method: 'POST', headers: BASE, body: { action: 'global-set', content: { stitch: 'x' } } }), res)
  assert.equal(res.statusCode, 200)
  assert.ok(state.writes >= 1)
})

test('POST rejects unknown action (no arbitrary method surface)', async () => {
  const { api, state } = makeApi(false)
  const route = makeGovernanceRoute(api)
  const res = makeRes()
  await route.handler(makeReq({ method: 'POST', headers: BASE, body: { action: 'delete-everything' } }), res)
  assert.equal(res.statusCode, 400)
  assert.equal(state.writes, 0)
})

test('DELETE/PUT not allowed', async () => {
  const { api } = makeApi(false)
  const route = makeGovernanceRoute(api)
  for (const method of ['DELETE', 'PUT', 'PATCH']) {
    const res = makeRes()
    await route.handler(makeReq({ method, headers: BASE }), res)
    assert.equal(res.statusCode, 405)
  }
})

test('cross-site POST is rejected before touching state', async () => {
  const { api, state } = makeApi(false)
  const route = makeGovernanceRoute(api)
  const res = makeRes()
  await route.handler(makeReq({
    method: 'POST',
    headers: { ...BASE, 'sec-fetch-site': 'cross-site', origin: 'https://evil.example', host: '127.0.0.1:3080' },
    body: { action: 'global-set', content: { stitch: 'evil' } },
  }), res)
  assert.equal(res.statusCode, 403)
  assert.equal(state.writes, 0)
})

test('route path is stable and outside /api', () => {
  assert.equal(GOVERNANCE_ROUTE, '/dsh-governance')
  const route = makeGovernanceRoute({ getStatus: () => ({}) })
  assert.equal(route.path, GOVERNANCE_ROUTE)
  assert.equal(route.kind, 'prefix')
})

test('invalid json body yields 400 and does not change state', async () => {
  const { api, state } = makeApi(false)
  const route = makeGovernanceRoute(api)
  const res = makeRes()
  await route.handler(makeReq({ method: 'POST', headers: BASE, body: '{bad json' }), res)
  assert.equal(res.statusCode, 400)
  assert.equal(state.writes, 0)
})

// ---------------- POST gate（0.4.1：能力归插件）----------------

function fakeRes () {
  const r = { statusCode: 0, body: null, headersSent: false, writeHead (s) { r.statusCode = s }, end (b) { r.body = JSON.parse(b) ; r.headersSent = true } }
  return r
}

function jsonReq (body) {
  const chunks = [Buffer.from(JSON.stringify(body))]
  const listeners = {}
  return {
    method: 'POST',
    headers: {
      host: '127.0.0.1:3080',
      origin: 'http://127.0.0.1:3080',
      'content-type': 'application/json',
    },
    socket: { remoteAddress: '127.0.0.1' },
    on (evt, cb) { (listeners[evt] ??= []).push(cb) },
    async dispatch () { for (const c of listeners.data || []) c(chunks[0]); for (const c of listeners.end || []) c() },
  }
}

test('POST gate 白名单动作可执行，返回 exit 与输出', async () => {
  const calls = []
  const api = { getStatus: () => ({}), runGate: (a, args) => { calls.push([a, args]); return { exit: 0, stdout: 'ok', stderr: '' } } }
  const route = makeGovernanceRoute(api)
  const req = jsonReq({ action: 'gate', gate: 'audit', args: ['--all'] })
  const res = fakeRes()
  const p = route.handler(req, res); await req.dispatch(); await p
  assert.equal(res.statusCode, 200)
  assert.deepEqual(calls, [['audit', ['--all']]])
  assert.equal(res.body.ok, true)
})

test('POST gate 不能触发 approve（两层白名单都不放，L5 回归锚点）', async () => {
  let called = false
  const api = { getStatus: () => ({}), runGate: () => { called = true; return { exit: 0 } } }
  const route = makeGovernanceRoute(api)
  const req = jsonReq({ action: 'gate', gate: 'approve', args: ['foo'] })
  const res = fakeRes()
  const p = route.handler(req, res); await req.dispatch(); await p
  assert.equal(res.statusCode, 400)
  assert.equal(called, false)
})

test('POST gate 非白名单动作被拒（不转发给 runGate）', async () => {
  let called = false
  const api = { getStatus: () => ({}), runGate: () => { called = true; return { exit: 0 } } }
  const route = makeGovernanceRoute(api)
  for (const bad of ['shell', 'exec', 'rm', '', null, 123]) {
    const req = jsonReq({ action: 'gate', gate: bad, args: [] })
    const res = fakeRes()
    const p = route.handler(req, res); await req.dispatch(); await p
    assert.equal(res.statusCode, 400, String(bad))
  }
  assert.equal(called, false)
})

test('POST gate 红灯返回 409 且 ok=false', async () => {
  const api = { getStatus: () => ({}), runGate: () => ({ exit: 1, stdout: '', stderr: '红' }) }
  const route = makeGovernanceRoute(api)
  const req = jsonReq({ action: 'gate', gate: 'verify', args: [] })
  const res = fakeRes()
  const p = route.handler(req, res); await req.dispatch(); await p
  assert.equal(res.statusCode, 409)
  assert.equal(res.body.ok, false)
})

test('POST gate 未实现能力时 503（不假装成功）', async () => {
  const api = { getStatus: () => ({}) }
  const route = makeGovernanceRoute(api)
  const req = jsonReq({ action: 'gate', gate: 'init', args: [] })
  const res = fakeRes()
  const p = route.handler(req, res); await req.dispatch(); await p
  assert.equal(res.statusCode, 503)
})

test('POST gate 的 args 非字符串元素被过滤（不接受对象注入）', async () => {
  let seen = null
  const api = { getStatus: () => ({}), runGate: (a, args) => { seen = args; return { exit: 0 } } }
  const route = makeGovernanceRoute(api)
  const req = jsonReq({ action: 'gate', gate: 'plan', args: ['a', { evil: 1 }, 'b', 5] })
  const res = fakeRes()
  const p = route.handler(req, res); await req.dispatch(); await p
  assert.deepEqual(seen, ['a', 'b'])
})

// ---------------------------------------------------------------- H1 回归：根不能是全局目录

test('H1：runGate 未给 root 且没有配置 gateRoot → 一律拒绝，不跑脚本', async () => {
  const { api } = makeApi(true)
  const calls = []
  // 模拟 index.js 的 runGate：没有会话 cwd 就没有根。
  api.runGate = (action, args, root) => {
    calls.push({ action, root })
    if (typeof root !== 'string' || root === '') return { exit: 2, stdout: '', stderr: 'FAIL 没有工作区根' }
    return { exit: 0, stdout: 'PASS', stderr: '' }
  }
  const route = makeGovernanceRoute(api)
  const res = makeRes()
  await route.handler(makeReq({ method: 'POST', headers: BASE, body: { action: 'gate', gate: 'gate', args: ['x'] } }), res)
  assert.equal(res.statusCode, 409, '没有根时不得 200')
  assert.equal(res.json().ok, false)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].root, undefined, '路由绝不能自己塞一个根进去')
})

// ---------------------------------------------------------------- 人审令牌转发

test('人审：approvedHash 一律不从请求体接收（含合法 16 位 hex），令牌只由人在终端带（V3）', async () => {
  const { api } = makeApi(true)
  const seen = []
  api.runGate = (...a) => { seen.push(a); return { exit: 0, stdout: 'PASS', stderr: '' } }
  const route = makeGovernanceRoute(api)
  for (const bad of ['', 'abc', 'ZZZZZZZZZZZZZZZZ', 123, null, '../../../etc', '0123456789abcdef']) {
    const res = makeRes()
    await route.handler(makeReq({ method: 'POST', headers: BASE, body: { action: 'gate', gate: 'gate', args: ['x'], approvedHash: bad } }), res)
  }
  assert.equal(seen.length, 7)
  for (const call of seen) assert.equal(call[4], undefined, '任何形状的人审令牌都不得被转发给 CLI')
})

test('人审：路由不暴露 approve（不能自己批准自己）', async () => {
  const { api } = makeApi(true)
  const route = makeGovernanceRoute(api)
  const res = makeRes()
  await route.handler(makeReq({ method: 'POST', headers: BASE, body: { action: 'gate', gate: 'approve', args: ['g'] } }), res)
  assert.equal(res.statusCode, 400)
})

// ---------------------------------------------------------------- info：未选区不算错误
// 2026-12-06 浏览器实测：面板是全局入口（`#/panel/dsh-governance`，路由里没有工作区段），
// 一进来必然「未选择工作区」。如果这时回 409，前端会把整块当错误，选择器永远出不来——
// 面板就变成一块死界面。所以未选区必须 200 且带可选列表；只有「选了个解析不了的区」才 409。

test('info 未选择工作区 → 200 + workspaces 列表（面板要能据此渲染选择器）', async () => {
  const { api } = makeApi(true)
  api.gateInfo = async () => ({ ok: false, root: null, workspaces: [{ id: 'a', title: 'work-flow', present: true }], message: '未选择工作区' })
  const route = makeGovernanceRoute(api)
  const res = makeRes()
  await route.handler(makeReq({ method: 'POST', headers: BASE, body: { action: 'info' } }), res)
  assert.equal(res.statusCode, 200, '未选区不得回 409，否则面板渲染不出选择器')
  const body = res.json()
  assert.equal(body.ok, false)
  assert.equal(body.workspaces.length, 1)
})

test('info 选了不存在的区 → 409 且不带 workspaces', async () => {
  const { api } = makeApi(true)
  api.gateInfo = async () => ({ ok: false, root: null, message: '工作区不存在' })
  const route = makeGovernanceRoute(api)
  const res = makeRes()
  await route.handler(makeReq({ method: 'POST', headers: BASE, body: { action: 'info', workspaceId: 'nope' } }), res)
  assert.equal(res.statusCode, 409)
})

test('info 正常解析 → 200 且快照含 gates', async () => {
  const { api } = makeApi(true)
  api.gateInfo = async () => ({ ok: true, root: '/x', cli: '/bin/x', initialized: true, gates: ['a'], pending: [], approved: {}, workspaces: [] })
  const route = makeGovernanceRoute(api)
  const res = makeRes()
  await route.handler(makeReq({ method: 'POST', headers: BASE, body: { action: 'info', workspaceId: 'w' } }), res)
  assert.equal(res.statusCode, 200)
  assert.deepEqual(res.json().gates, ['a'])
})

// ---------------------------------------------------------------- scheme：工作流方案矩阵
// 面板主体从「验证门禁」改成「工作区 × 方案」后，这两条 action 是唯一的数据通道。
// 三条必须守住的边界：未选区也要 200（否则矩阵渲染不出来）、
// 只接受 workspaceId 不接受路径、写盘失败要如实 400。

test('scheme 未选择工作区 → 200 + 全量 matrix（矩阵要先能画出来）', async () => {
  const { api } = makeApi(true)
  api.schemeInfo = async () => ({ ok: false, workspaceId: undefined, matrix: [{ id: 'a', title: 'work-flow' }], message: '未选择工作区' })
  const route = makeGovernanceRoute(api)
  const res = makeRes()
  await route.handler(makeReq({ method: 'POST', headers: BASE, body: { action: 'scheme' } }), res)
  assert.equal(res.statusCode, 200, '未选区不得 409，否则矩阵渲染不出来')
  assert.equal(res.json().matrix.length, 1)
})

test('scheme 正常解析 → 200 且含 scheme.check', async () => {
  const { api } = makeApi(true)
  api.schemeInfo = async () => ({
    ok: true, root: '/x', matrix: [],
    scheme: { docs: { method: 'sop' }, check: { entry: { ok: true } }, methods: [] },
  })
  const route = makeGovernanceRoute(api)
  const res = makeRes()
  await route.handler(makeReq({ method: 'POST', headers: BASE, body: { action: 'scheme', workspaceId: 'w' } }), res)
  assert.equal(res.statusCode, 200)
  assert.equal(res.json().scheme.check.entry.ok, true)
})

test('scheme-set 缺 workspaceId → 400', async () => {
  const { api } = makeApi(true)
  let called = 0
  api.setProjectScheme = async () => { called++; return { ok: true } }
  const route = makeGovernanceRoute(api)
  const res = makeRes()
  await route.handler(makeReq({ method: 'POST', headers: BASE, body: { action: 'scheme-set', patch: { docs: { method: 'kcs' } } } }), res)
  assert.equal(res.statusCode, 400)
  assert.equal(called, 0, '缺 workspaceId 时不得调用写盘')
})

test('scheme-set 只把 workspaceId+patch 交给插件，请求体里的路径不被透传', async () => {
  const { api } = makeApi(true)
  let seen = null
  api.setProjectScheme = async (workspaceId, patch) => { seen = { workspaceId, patch }; return { ok: true, file: 'agent/workflow.json' } }
  const route = makeGovernanceRoute(api)
  const res = makeRes()
  await route.handler(makeReq({
    method: 'POST',
    headers: BASE,
    body: { action: 'scheme-set', workspaceId: 'w-1', root: '/etc', path: '/etc/passwd', patch: { docs: { method: 'kcs' } } },
  }), res)
  assert.equal(res.statusCode, 200)
  assert.deepEqual(seen, { workspaceId: 'w-1', patch: { docs: { method: 'kcs' } } })
})

test('scheme-set 写盘失败 → 400 且带原因', async () => {
  const { api } = makeApi(true)
  api.setProjectScheme = async () => ({ ok: false, message: '未知能力键：evil' })
  const route = makeGovernanceRoute(api)
  const res = makeRes()
  await route.handler(makeReq({ method: 'POST', headers: BASE, body: { action: 'scheme-set', workspaceId: 'w', patch: {} } }), res)
  assert.equal(res.statusCode, 400)
  assert.match(res.json().message, /未知能力键/)
})

test('capability-map 只读动作：无写动作、不收路径、ok=true 返回 200', async () => {
  const { api, state } = makeApi(true)
  let called = 0
  api.capabilityInfo = async () => { called++; return { ok: true, builtin: [], plugins: {}, needed: {} } }
  const route = makeGovernanceRoute(api)
  const res = makeRes()
  await route.handler(makeReq({ method: 'POST', headers: BASE, body: { action: 'capability-map', root: '/etc', path: '/etc/passwd', workspaceId: 'w' } }), res)
  assert.equal(res.statusCode, 200)
  assert.equal(called, 1)
  assert.equal(state.writes, 0)
  assert.equal(res.json().ok, true)
})

test('capability-map 未实现能力 → 503，不假装成功；ok=false → 409', async () => {
  const { api } = makeApi()
  const route = makeGovernanceRoute(api)
  let res = makeRes()
  await route.handler(makeReq({ method: 'POST', headers: BASE, body: { action: 'capability-map' } }), res)
  assert.equal(res.statusCode, 503)
  api.capabilityInfo = async () => ({ ok: false, message: 'no data' })
  res = makeRes()
  await route.handler(makeReq({ method: 'POST', headers: BASE, body: { action: 'capability-map' } }), res)
  assert.equal(res.statusCode, 409)
})
