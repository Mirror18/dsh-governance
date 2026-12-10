import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, symlinkSync, rmSync, lstatSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { approveDeclaredGate } from '../lib/gate-approve.mjs'
import { criteriaHashOf, isVerdictUsableAt } from '../lib/verify-md.mjs'
import { pendingApprovals } from '../lib/cli-status.mjs'
import { architectureState } from '../lib/architecture.js'
import { makeGovernanceRoute } from '../lib/route.js'

function workspace () {
  const dir = mkdtempSync(join(tmpdir(), 'gate-approve-'))
  mkdirSync(join(dir, 'agent', 'gates'), { recursive: true })
  writeFileSync(join(dir, 'agent', 'workflow.json'), '{"scheme":"lite"}\n')
  writeFileSync(join(dir, 'agent', 'gates', 'a.mjs'), 'process.exit(0)\n')
  writeFileSync(join(dir, 'agent', 'gates', 'b.mjs'), 'process.exit(0)\n')
  writeFileSync(join(dir, 'VERIFY.md'), 'a: agent/gates/a.mjs\nb: agent/gates/b.mjs\n')
  return dir
}

test('没有 confirm 不写人审文件', () => {
  const dir = workspace()
  try {
    const result = approveDeclaredGate(dir, 'a', { confirm: false, script: '/tmp/evil.mjs' })
    assert.equal(result.ok, false)
    assert.equal(result.written, false)
    assert.equal(lstatSync(join(dir, 'agent', 'gates', 'a.mjs')).isFile(), true)
    assert.throws(() => lstatSync(join(dir, 'agent', 'gate-approvals.json')))
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('确认后写入当前脚本的 16 位哈希，并保留其它闸门', () => {
  const dir = workspace()
  try {
    const hash = criteriaHashOf(join(dir, 'agent', 'gates', 'a.mjs'))
    writeFileSync(join(dir, 'agent', 'gate-approvals.json'), JSON.stringify({
      b: { hash: '0123456789abcdef', approvedAt: '2020-01-01T00:00:00.000Z' },
    }))
    const result = approveDeclaredGate(dir, 'a', { confirm: true })
    assert.equal(result.ok, true)
    assert.equal(result.hash, hash)
    assert.match(result.hash, /^[0-9a-f]{16}$/)
    const saved = JSON.parse(readFileSync(join(dir, 'agent', 'gate-approvals.json'), 'utf8'))
    assert.deepEqual(Object.keys(saved).sort(), ['a', 'b'])
    assert.equal(saved.a.hash, hash)
    assert.equal(typeof saved.a.approvedAt, 'string')
    assert.equal(saved.b.hash, '0123456789abcdef')
    assert.equal(pendingApprovals(dir).some((item) => item.gate === 'a'), false)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('不在 VERIFY.md 里的名字、以及区外脚本，都不写', () => {
  const dir = workspace()
  try {
    writeFileSync(join(dir, 'VERIFY.md'), 'a: agent/gates/a.mjs\nout: ../outside.mjs\ncjs: agent/gates/a.cjs\n')
    const missing = approveDeclaredGate(dir, 'nope', { confirm: true })
    const outside = approveDeclaredGate(dir, 'out', { confirm: true })
    const cjs = approveDeclaredGate(dir, 'cjs', { confirm: true })
    assert.equal(missing.written, false)
    assert.equal(outside.written, false)
    assert.equal(cjs.written, false)
    assert.throws(() => lstatSync(join(dir, 'agent', 'gate-approvals.json')))
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('脚本改了之后旧哈希不再合格，这一行重新待审', () => {
  const dir = workspace()
  try {
    const first = approveDeclaredGate(dir, 'a', { confirm: true })
    const verdict = {
      pass: true,
      exit: 0,
      gate: 'a',
      criteriaHash: first.hash,
      startedAt: new Date().toISOString(),
    }
    assert.equal(isVerdictUsableAt(dir, verdict), true)
    writeFileSync(join(dir, 'agent', 'gates', 'a.mjs'), 'process.exit(1)\n')
    assert.equal(isVerdictUsableAt(dir, verdict), false)
    const pending = pendingApprovals(dir).find((item) => item.gate === 'a')
    assert.equal(pending.reason, 'changed')
    assert.notEqual(pending.hash, first.hash)
    const again = approveDeclaredGate(dir, 'a', { confirm: true })
    assert.equal(again.hash, pending.hash)
    assert.equal(isVerdictUsableAt(dir, { ...verdict, criteriaHash: again.hash }), true)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('已锁定的工作区仍可确认批准，不改架构锁定规则', () => {
  const dir = workspace()
  try {
    const arch = architectureState(dir)
    assert.equal(arch.locked, true)
    const result = approveDeclaredGate(dir, 'a', { confirm: true })
    assert.equal(result.ok, true)
    assert.equal(architectureState(dir).locked, true)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('人审文件是符号链接时不跟随写出', () => {
  const dir = workspace()
  const outside = join(tmpdir(), 'approvals-outside-' + process.pid + '.json')
  try {
    writeFileSync(outside, '{"stolen":true}\n')
    symlinkSync(outside, join(dir, 'agent', 'gate-approvals.json'))
    const result = approveDeclaredGate(dir, 'a', { confirm: true })
    assert.equal(result.ok, false)
    assert.equal(readFileSync(outside, 'utf8'), '{"stolen":true}\n')
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(outside, { force: true })
  }
})

test('路由没有 confirm 不调用写入，请求体里的路径不往下传', async () => {
  const calls = []
  const route = makeGovernanceRoute({
    getStatus: () => ({ version: 'test' }),
    approveGate: async (workspaceId, gate, confirm) => {
      calls.push([workspaceId, gate, confirm])
      return { ok: true, written: true }
    },
  })
  const headers = {
    host: '127.0.0.1:3080',
    origin: 'http://127.0.0.1:3080',
    'content-type': 'application/json',
    'sec-fetch-site': 'same-origin',
  }
  async function post (body) {
    const res = {
      statusCode: null,
      body: '',
      writeHead (status) { this.statusCode = status },
      end (chunk) { if (chunk) this.body += chunk },
    }
    const req = {
      method: 'POST',
      headers,
      socket: { remoteAddress: '127.0.0.1' },
      on (event, cb) {
        if (event === 'data') setImmediate(() => cb(Buffer.from(JSON.stringify(body))))
        if (event === 'end') setImmediate(() => cb())
        return this
      },
      destroy () {},
    }
    await route.handler(req, res)
    return { status: res.statusCode, json: JSON.parse(res.body) }
  }
  const denied = await post({
    action: 'gate-approve', workspaceId: 'ws-1', gate: 'a',
    script: '/etc/passwd', path: '/tmp/x.mjs', hash: '0123456789abcdef',
  })
  assert.equal(denied.status, 400)
  assert.equal(calls.length, 0)
  const allowed = await post({
    action: 'gate-approve', workspaceId: 'ws-1', gate: 'a', confirm: true,
    script: '/etc/passwd', path: '/tmp/x.mjs', hash: '0123456789abcdef',
  })
  assert.equal(allowed.status, 200)
  assert.deepEqual(calls, [['ws-1', 'a', true]])
})
