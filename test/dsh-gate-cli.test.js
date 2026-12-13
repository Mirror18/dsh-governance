import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installDshGate, planDshGateInstall } from '../lib/install-dsh-gate.mjs'
import { criteriaHashOf } from '../lib/verify-md.mjs'
import { ACTIONS } from '../lib/runner.mjs'
import { GATE_ACTIONS } from '../lib/route.js'

const repo = new URL('..', import.meta.url).pathname
const cli = join(repo, 'bin', 'dsh-gate.mjs')

function run (args, cwd) {
  return spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' })
}

test('外壳提供五个子命令，init 在子进程里写本区骨架', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gate-cli-'))
  try {
    const help = run(['--help'], dir)
    assert.equal(help.status, 2)
    assert.match(help.stderr, /init\|plan\|gate\|verify\|audit\|approve/)
    assert.match(help.stderr, /确认批准/)
    assert.equal(help.stderr.includes('终端'), false)
    const init = run(['init'], dir)
    assert.equal(init.status, 0, init.stderr)
    assert.equal(existsSync(join(dir, 'VERIFY.md')), true)
    assert.equal(existsSync(join(dir, 'agent', 'gate-approvals.json')), false)
    // VERIFY.md init 模板瘦身（2026-12-13 m00545）：闸门声明留下，散文归 AGENTS.md
    const verifyText = readFileSync(join(dir, 'VERIFY.md'), 'utf8')
    assert.match(verifyText, /## 闸门/, '闸门声明必须留在 VERIFY.md')
    assert.doesNotMatch(verifyText, /## 记忆载体/, '记忆载体散文应移到 AGENTS.md')
    assert.doesNotMatch(verifyText, /## 明确不做什么/, '「明确不做什么」散文应移到 AGENTS.md')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('approve 写入已声明闸门的当前脚本哈希并退出 0', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gate-approve-ok-'))
  try {
    mkdirSync(join(dir, 'agent', 'gates'), { recursive: true })
    const script = join(dir, 'agent', 'gates', 'a.mjs')
    writeFileSync(script, 'process.exit(0)\n')
    writeFileSync(join(dir, 'VERIFY.md'), 'a: agent/gates/a.mjs\n')
    const result = run(['approve', 'a', '/tmp/not-a-script.mjs'], dir)
    assert.equal(result.status, 0, result.stderr)
    const saved = JSON.parse(readFileSync(join(dir, 'agent', 'gate-approvals.json'), 'utf8'))
    assert.equal(saved.a.hash, criteriaHashOf(script))
    assert.match(saved.a.hash, /^[0-9a-f]{16}$/)
    assert.equal(typeof saved.a.approvedAt, 'string')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('未声明的闸门名和路径都不写人审文件', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gate-approve-no-'))
  try {
    mkdirSync(join(dir, 'agent', 'gates'), { recursive: true })
    writeFileSync(join(dir, 'agent', 'gates', 'a.mjs'), 'process.exit(0)\n')
    writeFileSync(join(dir, 'VERIFY.md'), 'a: agent/gates/a.mjs\nout: ../outside.mjs\n')
    const missing = run(['approve', 'docs-index-sync'], dir)
    assert.equal(missing.status, 2)
    assert.equal(existsSync(join(dir, 'agent', 'gate-approvals.json')), false)
    const outside = run(['approve', 'out'], dir)
    assert.equal(outside.status, 2)
    const asPath = run(['approve', 'agent/gates/a.mjs'], dir)
    assert.equal(asPath.status, 2)
    assert.equal(existsSync(join(dir, 'agent', 'gate-approvals.json')), false)
    assert.equal(ACTIONS.has('approve'), false)
    assert.equal(GATE_ACTIONS.has('approve'), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('安装程序确认后链接到目标，已有文件不覆盖', () => {
  const home = mkdtempSync(join(tmpdir(), 'gate-home-'))
  const target = join(home, 'bin', 'dsh-gate')
  try {
    const preview = planDshGateInstall({ home, env: {}, root: repo })
    assert.equal(preview.installable, true)
    assert.equal(preview.approve, false)
    assert.deepEqual(preview.commands, ['init', 'plan', 'gate', 'verify', 'audit'])
    assert.equal(existsSync(target), false)
    const denied = installDshGate({ confirm: false, home, env: {}, root: repo })
    assert.equal(denied.installed, false)
    assert.equal(existsSync(target), false)
    const placed = installDshGate({ confirm: true, home, env: {}, root: repo })
    assert.equal(placed.ok, true)
    assert.equal(lstatSync(target).isSymbolicLink(), true)
    assert.equal(readlinkSync(target), join(repo, 'bin', 'dsh-gate.mjs'))
    const again = installDshGate({ confirm: true, home, env: {}, root: repo })
    assert.equal(again.ok, false)
    assert.match(again.message, /不覆盖/)
    const viaLink = spawnSync(target, ['init'], {
      cwd: mkdtempSync(join(tmpdir(), 'gate-via-')),
      encoding: 'utf8',
    })
    assert.equal(viaLink.status, 0, viaLink.stderr)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})
