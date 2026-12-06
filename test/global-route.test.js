/**
 * 0.11.0 四个新 route action 的入参校验（全局架构层 / 验收条件 / 目录指纹）。
 *
 * 与安全评审同源的约束：
 *  - global / global-set / gate-set / fingerprint 都**不接受请求体给路径**：
 *    全局层 root 固定在 $DSH_HOME/dsh-governance/architecture，
 *    本区闸门 root 由 workspaceId → 宿主台账解析，绝不退回 process.cwd()；
 *  - global-set 的 content 必须是对象（数组/标量/null 拒）；
 *  - gate-set 需要 workspaceId + gate 对象；gate 内容由 cleanGateEntry 白名单再校验；
 *  - 能力缺位 503，不假装成功；失败不触发写动作。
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
      getStatus: () => ({ version: 'test' }),
      globalArch: async () => { calls.push(['global']); return { ok: true, present: false, arch: { cooperation: [] } } },
      setGlobalArch: async (content) => { calls.push(['global-set', content]); return { ok: true, file: 'config.json' } },
      setGatePass: async (wsId, gate) => { calls.push(['gate-set', wsId, gate]); return { ok: true } },
      archFingerprint: async (wsId) => { calls.push(['fingerprint', wsId]); return { ok: true, inferred: 'diataxis' } },
      ...overrides,
    },
  }
}

// ---------------------------------------------------------------- global（只读）

test('POST global → 200，调 api.globalArch()，不收请求体路径', async () => {
  const { api, calls } = stubApi()
  const res = await run(api, { action: 'global', path: '/etc', root: '/tmp' })
  assert.equal(res.statusCode, 200)
  assert.deepEqual(calls, [['global']])
})

test('POST global 能力缺位 → 503，不假装成功', async () => {
  const { api } = stubApi({ globalArch: undefined })
  const res = await run(api, { action: 'global' })
  assert.equal(res.statusCode, 503)
  assert.match(res.json().message, /unavailable/)
})

test('POST global 返回 ok:false → 409', async () => {
  const { api } = stubApi({ globalArch: async () => ({ ok: false, message: 'bad' }) })
  const res = await run(api, { action: 'global' })
  assert.equal(res.statusCode, 409)
})

// ---------------------------------------------------------------- global-set（可写）

test('POST global-set 合法对象 → 200 且原样交给 api.setGlobalArch', async () => {
  const { api, calls } = stubApi()
  const content = { stitch: '缝合说明', cooperation: [{ id: 'memory' }], note: '自由增删顶层键' }
  const res = await run(api, { action: 'global-set', content, path: '/etc/passwd', root: '/tmp' })
  assert.equal(res.statusCode, 200)
  assert.deepEqual(calls, [['global-set', content]])
  assert.equal(calls[0][1].path, undefined, '请求体里的 path 不能混进落盘内容')
})

test('POST global-set 拒绝非对象 / 数组 / 缺失 content，且不触发写动作', async () => {
  const { api, calls } = stubApi()
  for (const content of [null, undefined, 'text', 1, true, [], [1, 2]]) {
    const body = content === undefined ? { action: 'global-set' } : { action: 'global-set', content }
    const res = await run(api, body)
    assert.equal(res.statusCode, 400, `content=${JSON.stringify(content)}`)
    assert.match(res.json().message, /content must be object/)
  }
  assert.equal(calls.length, 0)
})

test('POST global-set 能力缺位 → 503，不写盘', async () => {
  const { api, calls } = stubApi({ setGlobalArch: undefined })
  const res = await run(api, { action: 'global-set', content: { stitch: 'x' } })
  assert.equal(res.statusCode, 503)
  assert.equal(calls.length, 0)
})

test('POST global-set 写盘失败 → 409 带 message', async () => {
  const { api } = stubApi({ setGlobalArch: async () => ({ ok: false, message: '越界' }) })
  const res = await run(api, { action: 'global-set', content: { stitch: 'x' } })
  assert.equal(res.statusCode, 409)
  assert.match(res.json().message, /越界/)
})

// ---------------------------------------------------------------- gate-set（验收通过条件编辑）

test('POST gate-set 合法 → 200，只传 workspaceId + gate', async () => {
  const { api, calls } = stubApi()
  const gate = { name: 'docs-index-sync', script: 'agent/gates/docs-index-sync.mjs', pass: '两处索引都同步' }
  const res = await run(api, { action: 'gate-set', workspaceId: 'ws-1', gate, root: '/tmp', path: '/etc' })
  assert.equal(res.statusCode, 200)
  assert.deepEqual(calls, [['gate-set', 'ws-1', gate]])
})

test('POST gate-set 缺 workspaceId 或 gate → 400，不写盘', async () => {
  const { api, calls } = stubApi()
  const bad = [
    { action: 'gate-set', gate: { name: 'x' } },
    { action: 'gate-set', workspaceId: 'ws-1' },
    { action: 'gate-set', workspaceId: '', gate: { name: 'x' } },
    { action: 'gate-set', workspaceId: 'ws-1', gate: 'text' },
    { action: 'gate-set', workspaceId: 'ws-1', gate: [] },
    { action: 'gate-set', workspaceId: 'ws-1', gate: null },
  ]
  for (const body of bad) {
    const res = await run(api, body)
    assert.equal(res.statusCode, 400)
    assert.match(res.json().message, /workspaceId and gate required/)
  }
  assert.equal(calls.length, 0)
})

test('POST gate-set 能力缺位 → 503', async () => {
  const { api } = stubApi({ setGatePass: undefined })
  const res = await run(api, { action: 'gate-set', workspaceId: 'ws-1', gate: { name: 'x' } })
  assert.equal(res.statusCode, 503)
})

// ---------------------------------------------------------------- fingerprint（只读体检）

test('POST fingerprint → 200，workspaceId 原样交给 api，不收路径', async () => {
  const { api, calls } = stubApi()
  const res = await run(api, { action: 'fingerprint', workspaceId: 'ws-1', path: '/etc', root: '/tmp' })
  assert.equal(res.statusCode, 200)
  assert.deepEqual(calls, [['fingerprint', 'ws-1']])
})

test('POST fingerprint 未带 workspaceId → 传 undefined（api 侧兜底）', async () => {
  const { api, calls } = stubApi()
  const res = await run(api, { action: 'fingerprint' })
  assert.equal(res.statusCode, 200)
  assert.deepEqual(calls, [['fingerprint', undefined]])
})

test('POST fingerprint 能力缺位 → 503', async () => {
  const { api } = stubApi({ archFingerprint: undefined })
  const res = await run(api, { action: 'fingerprint' })
  assert.equal(res.statusCode, 503)
})

// ---------------------------------------------------------------- 已删除的 set

test('POST set（旧人审开关）→ 400 unsupported action，绝不触发任何写动作', async () => {
  const { api, calls } = stubApi()
  const res = await run(api, { action: 'set', askEnabled: true })
  assert.equal(res.statusCode, 400)
  assert.match(res.json().message, /unsupported action/)
  assert.equal(calls.length, 0)
})
