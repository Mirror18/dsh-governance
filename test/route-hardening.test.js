import { test } from 'node:test'
import assert from 'node:assert/strict'

import { makeGovernanceRoute, guardRequest, isLoopbackHostname } from '../lib/route.js'

function makeReq ({ method = 'GET', headers = {}, body = null, peer = '127.0.0.1', encrypted = false } = {}) {
  return {
    method,
    headers,
    socket: { remoteAddress: peer, encrypted },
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
    statusCode: null, headers: {}, body: '', ended: false,
    writeHead (s, h) { this.statusCode = s; this.headers = h; return this },
    end (c) { this.ended = true; if (c !== undefined) this.body += c },
    json () { return this.body ? JSON.parse(this.body) : null },
  }
}

const LOOPBACK_HEADERS = { host: '127.0.0.1:3080' }

// ---------- H3: 不能挂在 /api（exact 路由会绕过宿主 /api 鉴权） ----------
test('H3: 路由路径不在 /api 命名空间下（避免绕过宿主 /api 鉴权门）', () => {
  const route = makeGovernanceRoute({ getStatus: () => ({}), setEnabled: async () => {} })
  assert.ok(!route.path.startsWith('/api/'), `route path must not be under /api, got ${route.path}`)
  assert.equal(route.path, '/dsh-governance')
  assert.equal(route.kind, 'prefix')
})

// ---------- H1: 无 Origin 的跨站/本地任意进程不能改状态 ----------
test('H1: POST 缺少 Origin 时拒绝（浏览器 CSRF / 任意本地进程）', async () => {
  const state = { enabled: false }
  const route = makeGovernanceRoute({
    getStatus: () => ({ askEnabled: state.enabled }),
    setEnabled: async (v) => { state.enabled = v },
  })
  const res = makeRes()
  await route.handler(makeReq({
    method: 'POST', headers: { ...LOOPBACK_HEADERS, 'content-type': 'application/json' },
    body: { action: 'set', askEnabled: true },
  }), res)
  assert.equal(res.statusCode, 403)
  assert.equal(state.enabled, false, 'state must not change')
})

test('H1: POST Origin: null（沙箱 iframe）拒绝', async () => {
  const state = { enabled: false }
  const route = makeGovernanceRoute({
    getStatus: () => ({ askEnabled: state.enabled }),
    setEnabled: async (v) => { state.enabled = v },
  })
  const res = makeRes()
  await route.handler(makeReq({
    method: 'POST',
    headers: { ...LOOPBACK_HEADERS, origin: 'null', 'content-type': 'application/json' },
    body: { action: 'set', askEnabled: true },
  }), res)
  assert.equal(res.statusCode, 403)
  assert.equal(state.enabled, false)
})

test('H1: POST 跨站 Origin 拒绝', async () => {
  const route = makeGovernanceRoute({ getStatus: () => ({}), setEnabled: async () => {} })
  const res = makeRes()
  await route.handler(makeReq({
    method: 'POST',
    headers: { ...LOOPBACK_HEADERS, origin: 'https://evil.example', 'content-type': 'application/json' },
    body: { action: 'set', askEnabled: true },
  }), res)
  assert.equal(res.statusCode, 403)
})

test('H1: POST 必须是 application/json（强制浏览器预检，阻断跨站表单）', async () => {
  const route = makeGovernanceRoute({ getStatus: () => ({}), setEnabled: async () => {} })
  const res = makeRes()
  await route.handler(makeReq({
    method: 'POST',
    headers: { ...LOOPBACK_HEADERS, origin: 'http://127.0.0.1:3080', 'content-type': 'text/plain' },
    body: JSON.stringify({ action: 'set', askEnabled: true }),
  }), res)
  assert.equal(res.statusCode, 415)
})

test('H1: 同源 JSON POST 正常通过', async () => {
  const state = { enabled: false }
  const route = makeGovernanceRoute({
    getStatus: () => ({ askEnabled: state.enabled }),
    setEnabled: async (v) => { state.enabled = v },
  })
  const res = makeRes()
  await route.handler(makeReq({
    method: 'POST',
    headers: { ...LOOPBACK_HEADERS, origin: 'http://127.0.0.1:3080', 'content-type': 'application/json' },
    body: { action: 'set', askEnabled: true },
  }), res)
  assert.equal(res.statusCode, 200)
  assert.equal(state.enabled, true)
})

// ---------- H2: Host 头必须是回环（防 DNS rebinding） ----------
test('H2: 非回环 Host 拒绝（DNS rebinding）', async () => {
  const route = makeGovernanceRoute({ getStatus: () => ({}), setEnabled: async () => {} })
  for (const host of ['evil.example:3080', 'evil.example', '192.168.1.5:3080']) {
    for (const method of ['GET', 'POST']) {
      const res = makeRes()
      await route.handler(makeReq({
        method,
        headers: { host, origin: `http://${host}`, 'content-type': 'application/json' },
        body: method === 'POST' ? { action: 'set', askEnabled: true } : null,
      }), res)
      assert.equal(res.statusCode, 403, `host ${host} ${method} must be rejected`)
    }
  }
})

test('H2: 回环 Host 变体都接受', () => {
  for (const h of ['127.0.0.1', '127.0.0.1:3080', 'localhost', 'localhost:3080', '[::1]:3080', '']) {
    assert.equal(isLoopbackHostname(h), true, `expected loopback: ${h}`)
  }
  for (const h of ['evil.example', '0.0.0.0', '10.0.0.1', '127.0.0.1.evil.com']) {
    assert.equal(isLoopbackHostname(h), false, `expected non-loopback: ${h}`)
  }
})

// ---------- 非回环 peer socket 拒绝 ----------
test('非回环 peer socket 拒绝', async () => {
  const route = makeGovernanceRoute({ getStatus: () => ({}), setEnabled: async () => {} })
  const res = makeRes()
  await route.handler(makeReq({ method: 'GET', headers: LOOPBACK_HEADERS, peer: '192.168.1.7' }), res)
  assert.equal(res.statusCode, 403)
})

// ---------- guardRequest 单元 ----------
test('guardRequest 返回 undefined 表示放行，否则返回拒绝状态码', () => {
  assert.equal(guardRequest(makeReq({ headers: { ...LOOPBACK_HEADERS, 'sec-fetch-site': 'same-origin' } })), undefined)
  assert.equal(guardRequest(makeReq({ method: 'POST', headers: LOOPBACK_HEADERS, body: '{}' })), 403)
  assert.equal(guardRequest(makeReq({ headers: { host: 'evil.example' } })), 403)
})

test('GET 也要求回环 Host（读状态也不外泄）', async () => {
  const route = makeGovernanceRoute({ getStatus: () => ({ askEnabled: true }), setEnabled: async () => {} })
  const res = makeRes()
  await route.handler(makeReq({ method: 'GET', headers: { host: 'evil.example' } }), res)
  assert.equal(res.statusCode, 403)
  assert.equal(res.json().askEnabled, undefined)
})

test('OPTIONS 不被当作写入口', async () => {
  const state = { enabled: false }
  const route = makeGovernanceRoute({ getStatus: () => ({}), setEnabled: async (v) => { state.enabled = v } })
  const res = makeRes()
  await route.handler(makeReq({
    method: 'OPTIONS',
    headers: { ...LOOPBACK_HEADERS, origin: 'http://127.0.0.1:3080', 'content-type': 'application/json' },
  }), res)
  assert.equal(res.statusCode, 405)
  assert.equal(state.enabled, false)
})
