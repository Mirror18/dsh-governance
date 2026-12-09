/**
 * 自定义闸门的删除和 VERIFY.md 改写必须停在工作区里。
 * agent/gates 若是指向区外的目录符号链接，按字面路径 unlink 会删掉区外的真实文件。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { removeCustomGate, saveCustomGate } from '../lib/services/gates.js'

test('removeCustomGate: 父目录指向区外时不删区外文件', () => {
  const base = mkdtempSync(join(tmpdir(), 'govx-gate-'))
  const root = join(base, 'ws')
  const outside = join(base, 'outside')
  mkdirSync(join(root, 'agent'), { recursive: true })
  mkdirSync(outside, { recursive: true })
  const victim = join(outside, 'secret.mjs')
  writeFileSync(victim, 'export const secret = 1\n', 'utf8')
  symlinkSync(outside, join(root, 'agent', 'gates'))
  try {
    const res = removeCustomGate(root, 'secret')
    assert.equal(res.ok, false)
    assert.match(res.message, /逃逸/)
    assert.equal(readFileSync(victim, 'utf8'), 'export const secret = 1\n')
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('removeCustomGate: 闸门文件本身是符号链接时只删链接', () => {
  const base = mkdtempSync(join(tmpdir(), 'govx-gate-'))
  const root = join(base, 'ws')
  const outside = join(base, 'victim.mjs')
  const link = join(root, 'agent', 'gates', 'victim.mjs')
  mkdirSync(join(root, 'agent', 'gates'), { recursive: true })
  writeFileSync(outside, 'export const v = 1\n', 'utf8')
  symlinkSync(outside, link)
  try {
    const res = removeCustomGate(root, 'victim')
    assert.equal(res.ok, true, JSON.stringify(res))
    assert.equal(existsSync(outside), true)
    assert.equal(existsSync(link), false)
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('saveCustomGate: VERIFY.md 是符号链接时不跟随写到区外', () => {
  const base = mkdtempSync(join(tmpdir(), 'govx-gate-'))
  const root = join(base, 'ws')
  const victim = join(base, 'VERIFY-victim.md')
  mkdirSync(join(root, 'agent', 'gates'), { recursive: true })
  writeFileSync(victim, 'outside\n', 'utf8')
  symlinkSync(victim, join(root, 'VERIFY.md'))
  try {
    const res = saveCustomGate(root, 'my-gate', 'console.log(1)\n')
    assert.equal(res.ok, false, JSON.stringify(res))
    assert.match(res.message, /符号链接/)
    assert.equal(readFileSync(victim, 'utf8'), 'outside\n')
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})
