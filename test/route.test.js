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
  const state = { askEnabled: initial }
  return {
    state,
    api: {
      getStatus: () => ({ version: 'test', askEnabled: state.askEnabled, stateLoaded: true }),
      setEnabled: async (v) => { state.askEnabled = v },
    },
  }
}

test('guardRequest 允许回环 + 同源 JSON', () => {
  assert.equal(guardRequest(makeReq({ method: 'GET', headers: BASE })), undefined)
  assert.equal(isLoopbackHostname(BASE.host), true)
})

test('GET returns current status', async () => {
  const { api } = makeApi(true)
  const route = makeGovernanceRoute(api)
  const res = makeRes()
  await route.handler(makeReq({ method: 'GET', headers: BASE }), res)
  assert.equal(res.statusCode, 200)
  assert.equal(res.json().askEnabled, true)
  assert.equal(res.json().ok, true)
})

test('POST set toggles only on boolean', async () => {
  const { api, state } = makeApi(false)
  const route = makeGovernanceRoute(api)
  const res = makeRes()
  await route.handler(makeReq({ method: 'POST', headers: BASE, body: { action: 'set', askEnabled: true } }), res)
  assert.equal(res.statusCode, 200)
  assert.equal(state.askEnabled, true)
  assert.equal(res.json().askEnabled, true)
})

test('POST rejects non-boolean askEnabled', async () => {
  const { api, state } = makeApi(false)
  const route = makeGovernanceRoute(api)
  for (const bad of ['true', 1, null, {}, []]) {
    const res = makeRes()
    await route.handler(makeReq({ method: 'POST', headers: BASE, body: { action: 'set', askEnabled: bad } }), res)
    assert.equal(res.statusCode, 400)
    assert.equal(state.askEnabled, false)
  }
})

test('POST rejects unknown action (no arbitrary method surface)', async () => {
  const { api, state } = makeApi(false)
  const route = makeGovernanceRoute(api)
  const res = makeRes()
  await route.handler(makeReq({ method: 'POST', headers: BASE, body: { action: 'delete-everything' } }), res)
  assert.equal(res.statusCode, 400)
  assert.equal(state.askEnabled, false)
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
    body: { action: 'set', askEnabled: true },
  }), res)
  assert.equal(res.statusCode, 403)
  assert.equal(state.askEnabled, false)
})

test('route path is stable and outside /api', () => {
  assert.equal(GOVERNANCE_ROUTE, '/dsh-governance')
  const route = makeGovernanceRoute({ getStatus: () => ({}), setEnabled: async () => {} })
  assert.equal(route.path, GOVERNANCE_ROUTE)
  assert.equal(route.kind, 'prefix')
})

test('invalid json body yields 400 and does not change state', async () => {
  const { api, state } = makeApi(false)
  const route = makeGovernanceRoute(api)
  const res = makeRes()
  await route.handler(makeReq({ method: 'POST', headers: BASE, body: '{bad json' }), res)
  assert.equal(res.statusCode, 400)
  assert.equal(state.askEnabled, false)
})
