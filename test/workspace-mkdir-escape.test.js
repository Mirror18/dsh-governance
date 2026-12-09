/**
 * 祖先目录是指向区外的符号链接时，不能先 mkdir 再检查。
 * 否则缺失的子目录和随后写入的文件会落到区外，调用方还可能拿到 PASS。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { saveCustomGate } from '../lib/services/gates.js'
import { cmdGate, cmdInit } from '../lib/gate.mjs'
import { scaffoldEntry as scaffoldLib } from '../lib/architecture.js'
import { scaffoldEntry as scaffoldSvc } from '../lib/services/architecture.js'

function workspace () {
  const base = mkdtempSync(join(tmpdir(), 'govx-esc-'))
  const root = join(base, 'ws')
  const outside = join(base, 'outside')
  mkdirSync(root)
  mkdirSync(outside)
  return { base, root, outside }
}

test('saveCustomGate: agent 指向区外时不创建 gates 目录', () => {
  const { base, root, outside } = workspace()
  symlinkSync(outside, join(root, 'agent'))
  try {
    const res = saveCustomGate(root, 'my-gate', 'console.log(1)\n')
    assert.equal(res.ok, false, JSON.stringify(res))
    assert.match(res.message, /越出工作区根/)
    assert.deepEqual(readdirSync(outside), [])
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('cmdInit: agent 指向区外时不写记忆回流，也不建子目录', () => {
  const { base, root, outside } = workspace()
  symlinkSync(outside, join(root, 'agent'))
  try {
    const res = cmdInit(root, ['demo'])
    assert.notEqual(res.exit, 0, res.stdout + res.stderr)
    assert.match(res.stderr, /越出工作区根/)
    assert.equal(existsSync(join(outside, '记忆回流.md')), false)
    assert.deepEqual(readdirSync(outside), [])
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('cmdGate: agent 指向区外时不把 verdict 写到区外', () => {
  const { base, root, outside } = workspace()
  symlinkSync(outside, join(root, 'agent'))
  writeFileSync(join(root, 'ok.mjs'), 'console.log("PASS")\n', 'utf8')
  writeFileSync(join(root, 'VERIFY.md'), 'demo: ok.mjs\n', 'utf8')
  try {
    const res = cmdGate(root, ['demo'])
    assert.notEqual(res.exit, 0, res.stdout + res.stderr)
    assert.match(res.stderr, /越出工作区根/)
    assert.deepEqual(readdirSync(outside), [])
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('cmdGate: --force 遇到 verdict 符号链接时不覆盖区外文件', () => {
  const { base, root, outside } = workspace()
  const victim = join(outside, 'victim.json')
  writeFileSync(victim, 'original\n', 'utf8')
  mkdirSync(join(root, 'agent', 'verdicts'), { recursive: true })
  writeFileSync(join(root, 'ok.mjs'), 'console.log("PASS")\n', 'utf8')
  writeFileSync(join(root, 'VERIFY.md'), 'demo: ok.mjs\n', 'utf8')
  const day = new Date()
  const stamp = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
  symlinkSync(victim, join(root, 'agent', 'verdicts', `${stamp}-demo.json`))
  try {
    const res = cmdGate(root, ['demo', '--force'])
    assert.notEqual(res.exit, 0, res.stdout + res.stderr)
    assert.match(res.stderr, /不是普通文件/)
    assert.equal(readFileSync(victim, 'utf8'), 'original\n')
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('scaffoldEntry: 父目录链到区外时不创建缺失子目录', () => {
  const { base, root, outside } = workspace()
  symlinkSync(outside, join(root, 'docs'))
  try {
    const lib = scaffoldLib(root, 'docs/sub/a.md', 'x')
    const svc = scaffoldSvc(root, 'docs/sub/a.md', 'Diátaxis', 'diataxis')
    assert.equal(lib.created, false)
    assert.equal(svc.created, false)
    assert.match(lib.reason, /越出工作区根/)
    assert.match(svc.reason, /越出工作区根/)
    assert.deepEqual(readdirSync(outside), [])
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('cmdInit: VERIFY.md 是坏掉的符号链接时不把内容写到区外', () => {
  const { base, root, outside } = workspace()
  const victim = join(outside, 'missing-verify.md')
  symlinkSync(victim, join(root, 'VERIFY.md'))
  try {
    const res = cmdInit(root, ['demo'])
    assert.notEqual(res.exit, 0, res.stdout + res.stderr)
    assert.match(res.stderr, /不是普通文件/)
    assert.equal(existsSync(victim), false)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('saveCustomGate: 正常工作区仍把脚本写在区内', () => {
  const { base, root } = workspace()
  try {
    const res = saveCustomGate(root, 'my-gate', 'console.log(1)\n')
    assert.equal(res.ok, true, JSON.stringify(res))
    assert.equal(readFileSync(join(root, 'agent', 'gates', 'my-gate.mjs'), 'utf8'), 'console.log(1)\n')
    assert.match(readFileSync(join(root, 'VERIFY.md'), 'utf8'), /`my-gate`/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})
