/**
 * gateInfo（面板数据源）回归测试。
 *
 * 2026-12-06 实测踩到的坑：`index.js` 里 `gateInfo` 从 `cli-status.mjs` 解构
 * `readGates`，但那个模块只 rec-export 了 `readApprovals` / `pendingApprovals`，
 * 于是线上接口返回 `{ok:false, message:"readGates is not a function"}`——
 * 单元测试全绿、面板却是空的。这就是「模块解构」类错误只能靠接口层测试抓到。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildGateInfo } from '../index.js'

function makeWorkspace (verifyBody) {
  const dir = mkdtempSync(join(tmpdir(), 'govx-info-'))
  mkdirSync(join(dir, 'agent', 'gates'), { recursive: true })
  if (verifyBody !== undefined) {
    writeFileSync(join(dir, 'VERIFY.md'), verifyBody, 'utf8')
    writeFileSync(join(dir, 'agent', 'gates', 'a.mjs'), 'process.exit(0)\n', 'utf8')
    writeFileSync(join(dir, 'agent', 'gates', 'b.mjs'), 'process.exit(1)\n', 'utf8')
  }
  return dir
}

// VERIFY.md 的闸门声明格式（与真实工作区一致）：行首 `name: path`，前面可有 `- ` 列表记号，
// 解析正则是 `^\s*([A-Za-z][\w-]*):\s*(\S+\.mjs|\S+\.js)\s*$`——**`- name: path` 不会被解析**。
const GATES_A_B = '## 闸门\na: agent/gates/a.mjs\nb: agent/gates/b.mjs\n'

test('gateInfo：有 VERIFY.md 时列出闸门并算出待审 hash', async () => {
  const dir = makeWorkspace(GATES_A_B)
  try {
    const info = await buildGateInfo({ root: dir, cli: '/bin/cli' })
    assert.equal(info.ok, true)
    assert.equal(info.root, dir)
    assert.equal(info.cli, '/bin/cli')
    assert.equal(info.initialized, true)
    assert.deepEqual(info.gates.sort(), ['a', 'b'])
    assert.equal(info.pending.length, 2)
    for (const p of info.pending) {
      assert.equal(p.reason, 'new')
      assert.match(p.hash, /^[0-9a-f]{16}$/)
    }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('gateInfo：没有 VERIFY.md 时 initialized=false 且不抛错', async () => {
  const dir = makeWorkspace(undefined)
  try {
    const info = await buildGateInfo({ root: dir, cli: '/bin/cli' })
    assert.equal(info.ok, true)
    assert.equal(info.initialized, false)
    assert.deepEqual(info.gates, [])
    assert.deepEqual(info.pending, [])
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('gateInfo：已有批准记录时输出 hash 映射、不再算待审', async () => {
  const dir = makeWorkspace(GATES_A_B.split('\n')[0] + '\n' + GATES_A_B.split('\n')[1] + '\n')
  try {
    // 先算出真实 hash，再写入批准记录（模拟人执行过 dsh-gate approve）
    const first = await buildGateInfo({ root: dir, cli: '/bin/cli' })
    const hash = first.pending[0].hash
    mkdirSync(join(dir, 'agent'), { recursive: true })
    writeFileSync(join(dir, 'agent', 'gate-approvals.json'),
      JSON.stringify({ a: { hash, approvedAt: new Date().toISOString() } }), 'utf8')
    const info = await buildGateInfo({ root: dir, cli: '/bin/cli' })
    assert.equal(info.pending.length, 0)
    assert.equal(info.approved.a, hash)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('gateInfo：工作区不存在时给出明确原因而不是抛异常', async () => {
  const info = await buildGateInfo({ root: '/tmp/definitely-not-a-workspace-xyz', cli: '/bin/cli' })
  assert.equal(info.ok, true)
  assert.equal(info.initialized, false)
  assert.deepEqual(info.gates, [])
})
