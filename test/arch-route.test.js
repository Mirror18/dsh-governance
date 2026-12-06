/**
 * 项目整体架构看板：四个新 route action 的入参校验（2026-12-06 D-37）。
 *
 * 关键约束（与安全评审同源）：
 *  - 四个 action **不接受请求体给路径**（arch-new 只收 path 字符串交 api 侧围栏；
 *    arch-apply / arch-dispatch 只收 workspaceId + preset，根一律由 api 按台账解析）；
 *  - workspaceId / preset 必填且非空；
 *  - 能力缺位时 503，不假装成功（沿用 gate 的口径）；
 *  - 失败一律不能动到 api 之外（这里全用桩，记录调用即可）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeGovernanceRoute } from '../lib/route.js'

const BASE = {
  host: '127.0.0.1:3080',
  origin: 'http://127.0.0.1:3080',
  'content-type': 'application/json',
  'sec-fetch-site': 'same-origin',
}

function makeReq ({ method = 'POST', headers = BASE, body = null } = {}) {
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

async function run (api, body) {
  const route = makeGovernanceRoute(api)
  const res = makeRes()
  await route.handler(makeReq({ body }), res)
  return res
}

function stubApi (overrides = {}) {
  const calls = []
  return {
    calls,
    api: {
      getStatus: () => ({ version: 'test', askEnabled: true }),
      setEnabled: async () => {},
      archInfo: async (wsId) => { calls.push(['arch', wsId]); return { ok: true, workspaces: [{ id: 'ws-1', title: 'notes', arch: { locked: false } }] } },
      createWorkspace: async (path, title) => { calls.push(['arch-new', path, title]); return { ok: true, root: path, title } },
      applyArchitecture: async (wsId, preset) => { calls.push(['arch-apply', wsId, preset]); return { ok: true, steps: ['agent/workflow.json'] } },
      dispatchReorg: async (wsId, preset) => { calls.push(['arch-dispatch', wsId, preset]); return { ok: true, taskId: 't-1' } },
      ...overrides,
    },
  }
}

// ---------------------------------------------------------------- arch（只读主数据源）

test('POST arch → 200，把 workspaceId 原样交给 api.archInfo', async () => {
  const { api, calls } = stubApi()
  const res = await run(api, { action: 'arch', workspaceId: 'notes' })
  assert.equal(res.statusCode, 200)
  assert.equal(res.json().ok, true)
  assert.deepEqual(calls, [['arch', 'notes']])
})

test('POST arch 没带 workspaceId → 传 undefined 而不是硬塞一个根', async () => {
  const { api, calls } = stubApi()
  const res = await run(api, { action: 'arch' })
  assert.equal(res.statusCode, 200)
  assert.equal(calls[0][1], undefined)
})

test('POST arch 返回体没有 workspaces 数组 → 409（不把坏响应当成功）', async () => {
  const { api } = stubApi({ archInfo: async () => ({ ok: true }) })
  const res = await run(api, { action: 'arch' })
  assert.equal(res.statusCode, 409)
})

test('POST arch 能力缺位 → 503', async () => {
  const { api } = stubApi({ archInfo: undefined })
  const res = await run(api, { action: 'arch' })
  assert.equal(res.statusCode, 503)
})

// ---------------------------------------------------------------- arch-new（新建工作区）

test('POST arch-new：path 是字符串、title 被截到 120', async () => {
  const { api, calls } = stubApi()
  const res = await run(api, { action: 'arch-new', path: '/home/mirror/notes', title: 'x'.repeat(300) })
  assert.equal(res.statusCode, 200)
  assert.equal(calls[0][1], '/home/mirror/notes')
  assert.equal(calls[0][2].length, 120)
})

test('POST arch-new：path 缺失/非字符串/过长一律 400，不调 api', async () => {
  const { api, calls } = stubApi()
  for (const bad of [{ action: 'arch-new' }, { action: 'arch-new', path: 123 }, { action: 'arch-new', path: '/x'.repeat(3000) }]) {
    const res = await run(api, bad)
    assert.equal(res.statusCode, 400)
  }
  assert.equal(calls.length, 0)
})

test('POST arch-new：api 侧围栏拒了 → 400 且带 message', async () => {
  const { api } = stubApi({ createWorkspace: async () => ({ ok: false, message: '家目录外的目录不许注册' }) })
  const res = await run(api, { action: 'arch-new', path: '/etc' })
  assert.equal(res.statusCode, 400)
  assert.match(res.json().message, /家目录外/)
})

// ------------------------------------------------- arch-apply / arch-dispatch（都只收 workspaceId+preset）

for (const action of ['arch-apply', 'arch-dispatch']) {
  test(`POST ${action}：workspaceId + preset 必填且非空`, async () => {
    const { api, calls } = stubApi()
    const bad = [
      { action },
      { action, workspaceId: 'notes' },
      { action, preset: 'kcs' },
      { action, workspaceId: '', preset: 'kcs' },
      { action, workspaceId: 'notes', preset: '' },
      { action, workspaceId: 5, preset: 'kcs' },
    ]
    for (const b of bad) {
      const res = await run(api, b)
      assert.equal(res.statusCode, 400, JSON.stringify(b))
    }
    assert.equal(calls.length, 0, '一个都不该转发给 api')
  })

  test(`POST ${action}：合法入参交给对应 api，不额外塞路径`, async () => {
    const { api, calls } = stubApi()
    const res = await run(api, { action, workspaceId: 'notes', preset: 'kcs' })
    assert.equal(res.statusCode, 200)
    assert.deepEqual(calls, [[action, 'notes', 'kcs']])
  })

  test(`POST ${action}：api 返回 ok:false（含锁定/派发失败）→ 409`, async () => {
    const key = action === 'arch-apply' ? 'applyArchitecture' : 'dispatchReorg'
    const { api } = stubApi({ [key]: async () => ({ ok: false, message: '架构已锁定', locked: true }) })
    const res = await run(api, { action, workspaceId: 'notes', preset: 'kcs' })
    assert.equal(res.statusCode, 409)
    assert.equal(res.json().ok, false)
  })

  test(`POST ${action}：能力缺位 → 503`, async () => {
    const key = action === 'arch-apply' ? 'applyArchitecture' : 'dispatchReorg'
    const { api } = stubApi({ [key]: undefined })
    const res = await run(api, { action, workspaceId: 'notes', preset: 'kcs' })
    assert.equal(res.statusCode, 503)
  })
}

test('四个新 action 都不接受请求体里的 root/path（除 arch-new 的 path 外）', async () => {
  const { api, calls } = stubApi()
  // arch / arch-apply / arch-dispatch 哪怕带了 root 也只给 api 传约定字段
  await run(api, { action: 'arch', workspaceId: 'notes', root: '/etc' })
  await run(api, { action: 'arch-apply', workspaceId: 'notes', preset: 'kcs', root: '/etc', path: '/etc' })
  await run(api, { action: 'arch-dispatch', workspaceId: 'notes', preset: 'kcs', root: '/etc', path: '/etc' })
  for (const call of calls) {
    for (const arg of call) {
      assert.notEqual(arg, '/etc', '根/路径绝不能从请求体透传给 api')
    }
  }
})
