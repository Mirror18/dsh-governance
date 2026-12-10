import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, mkdtempSync, readlinkSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installDshGate, planDshGateInstall } from '../lib/install-dsh-gate.mjs'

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
    assert.match(help.stderr, /init\|plan\|gate\|verify\|audit/)
    assert.match(help.stderr, /确认批准/)
    assert.equal(help.stderr.includes('终端'), false)
    const init = run(['init'], dir)
    assert.equal(init.status, 0, init.stderr)
    assert.equal(existsSync(join(dir, 'VERIFY.md')), true)
    assert.equal(existsSync(join(dir, 'agent', 'gate-approvals.json')), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('approve 不存在，也不写人审文件', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gate-approve-'))
  try {
    const result = run(['approve', 'docs-index-sync'], dir)
    assert.equal(result.status, 2)
    assert.match(result.stderr, /不执行 approve/)
    assert.match(result.stderr, /确认批准/)
    assert.equal(result.stderr.includes('终端'), false)
    assert.equal(existsSync(join(dir, 'agent', 'gate-approvals.json')), false)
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
