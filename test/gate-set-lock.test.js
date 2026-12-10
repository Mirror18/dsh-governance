/**
 * 「保存验收条件」和「添加自定义闸门」都走 gate-set → setGatePass。
 * 写入前用 lib/architecture.js 的 architectureState 判断锁定：
 * locked = sessions > 0 || skeleton.ready。
 * skeleton ready 是 agent/workflow.json 和 VERIFY.md 都在。
 * 锁定就拒绝，不写盘。确认批准不看这把锁。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply, resetHostState } from '../index.js'
import { architectureState, projectKey } from '../lib/architecture.js'

const HEADERS = {
  host: '127.0.0.1:3080',
  origin: 'http://127.0.0.1:3080',
  'content-type': 'application/json',
  'sec-fetch-site': 'same-origin',
}

const SCHEME = '{\n  "version": 1,\n  "docs": {\n    "method": "diataxis"\n  }\n}\n'

function ctxWithRoute () {
  const state = { routes: [] }
  return {
    state,
    on () { return () => {} },
    webServer: {
      register (route) {
        state.routes.push(route)
        return () => {}
      },
    },
    logger: { info () {}, warn () {} },
  }
}

function post (route, body) {
  const res = {
    statusCode: null,
    body: '',
    writeHead (status) { this.statusCode = status },
    end (chunk) { if (chunk) this.body += chunk },
  }
  const req = {
    method: 'POST',
    headers: HEADERS,
    socket: { remoteAddress: '127.0.0.1' },
    on (event, cb) {
      if (event === 'data') setImmediate(() => cb(Buffer.from(JSON.stringify(body))))
      if (event === 'end') setImmediate(() => cb())
      return this
    },
    destroy () {},
  }
  return route.handler(req, res).then(() => ({ status: res.statusCode, json: JSON.parse(res.body) }))
}

function withHome (fn) {
  const home = mkdtempSync(join(tmpdir(), 'gov-lock-home-'))
  const root = mkdtempSync(join(tmpdir(), 'gov-lock-ws-'))
  const prev = process.env.DSH_HOME
  process.env.DSH_HOME = home
  mkdirSync(join(home, 'storages'), { recursive: true })
  writeFileSync(join(home, 'storages', 'workspace.json'), JSON.stringify({
    tables: { workspaces: { 'ws-1': { title: 'ws-1', path: root } } },
  }))
  mkdirSync(join(root, 'agent'), { recursive: true })
  writeFileSync(join(root, 'agent', 'workflow.json'), SCHEME)
  resetHostState()
  const ctx = ctxWithRoute()
  const dispose = apply(ctx, {})
  return Promise.resolve(fn({ home, root, route: ctx.state.routes[0] })).finally(() => {
    dispose()
    resetHostState()
    if (prev === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prev
    rmSync(home, { recursive: true, force: true })
    rmSync(root, { recursive: true, force: true })
  })
}

test('骨架已齐时，保存验收条件和添加自定义闸门都不写盘；确认批准仍写入', () => withHome(async ({ root, route }) => {
  mkdirSync(join(root, 'agent', 'gates'), { recursive: true })
  writeFileSync(join(root, 'agent', 'gates', 'mine.mjs'), 'process.exit(0)\n')
  writeFileSync(join(root, 'VERIFY.md'), 'mine: agent/gates/mine.mjs\n')
  const arch = architectureState(root)
  assert.equal(arch.skeleton.ready, true)
  assert.equal(arch.sessions, 0)
  assert.equal(arch.locked, true)
  const save = await post(route, {
    action: 'gate-set',
    workspaceId: 'ws-1',
    gate: { name: 'extra', script: 'agent/gates/extra.mjs', pass: '看得到输出', why: '给人看' },
  })
  assert.equal(save.status, 409)
  assert.equal(save.json.ok, false)
  assert.equal(save.json.written, false)
  assert.equal(save.json.locked, true)
  assert.match(save.json.message, /没有写盘/)
  assert.equal(readFileSync(join(root, 'agent', 'workflow.json'), 'utf8'), SCHEME)
  const add = await post(route, {
    action: 'gate-set',
    workspaceId: 'ws-1',
    gate: { name: 'extra', script: 'agent/gates/extra.mjs', pass: '新增' },
  })
  assert.equal(add.status, 409)
  assert.equal(add.json.written, false)
  assert.equal(readFileSync(join(root, 'agent', 'workflow.json'), 'utf8'), SCHEME)
  const approved = await post(route, {
    action: 'gate-approve',
    workspaceId: 'ws-1',
    gate: 'mine',
    confirm: true,
  })
  assert.equal(approved.status, 200)
  assert.equal(approved.json.ok, true)
  assert.equal(approved.json.written, true)
  const record = JSON.parse(readFileSync(join(root, 'agent', 'gate-approvals.json'), 'utf8'))
  assert.match(record.mine.hash, /^[0-9a-f]{16}$/)
  assert.equal(typeof record.mine.approvedAt, 'string')
  assert.equal(readFileSync(join(root, 'agent', 'workflow.json'), 'utf8'), SCHEME)
}))

test('有会话但骨架未齐时，添加自定义闸门也不写盘', () => withHome(async ({ home, root, route }) => {
  const sessionDir = join(home, 'sessions', projectKey(root), 's1')
  mkdirSync(sessionDir, { recursive: true })
  const arch = architectureState(root)
  assert.equal(arch.skeleton.ready, false)
  assert.equal(arch.sessions > 0, true)
  assert.equal(arch.locked, true)
  const add = await post(route, {
    action: 'gate-set',
    workspaceId: 'ws-1',
    gate: { name: 'extra', script: 'agent/gates/extra.mjs', pass: '新增' },
  })
  assert.equal(add.status, 409)
  assert.equal(add.json.written, false)
  assert.equal(add.json.locked, true)
  assert.equal(readFileSync(join(root, 'agent', 'workflow.json'), 'utf8'), SCHEME)
}))

test('未锁定时保存验收条件会写入 docs.gates.add', () => withHome(async ({ root, route }) => {
  const arch = architectureState(root)
  assert.equal(arch.locked, false)
  const save = await post(route, {
    action: 'gate-set',
    workspaceId: 'ws-1',
    gate: { name: 'extra', script: 'agent/gates/extra.mjs', pass: '看得到输出', why: '给人看' },
  })
  assert.equal(save.status, 200)
  assert.equal(save.json.ok, true)
  const written = JSON.parse(readFileSync(join(root, 'agent', 'workflow.json'), 'utf8'))
  assert.equal(written.docs.method, 'diataxis')
  assert.deepEqual(written.docs.gates.add, [{
    name: 'extra',
    script: 'agent/gates/extra.mjs',
    why: '给人看',
    pass: '看得到输出',
  }])
  assert.equal(architectureState(root).locked, false)
}))
