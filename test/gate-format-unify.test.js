/**
 * 闸门声明格式统一（B 卡 checklist 第4项，2026-12-14）。
 * 面板 saveCustomGate 写入的声明，必须能被判据 readGates 读到——
 * 否则面板新增的闸门在免 ask 判定里根本不可见（三套格式分叉）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { saveCustomGate, listWorkspaceGates, removeCustomGate } from '../lib/services/gates.js'
import { readGates } from '../lib/verify-md.mjs'

function sandbox () {
  const dir = mkdtempSync(join(tmpdir(), 'gov-gatefmt-'))
  return { dir, cleanup () { rmSync(dir, { recursive: true, force: true }) } }
}

test('saveCustomGate 写入的闸门声明能被判据 readGates 读到', () => {
  const s = sandbox()
  try {
    const res = saveCustomGate(s.dir, 'my-gate', 'process.exit(0)\n')
    assert.equal(res.ok, true)
    const gates = readGates(s.dir, { nullIfAbsent: true })
    assert.ok(gates && typeof gates === 'object', 'readGates 应返回闸门表')
    assert.ok(gates['my-gate'], '面板写的 my-gate 必须出现在判据读到的表里')
    assert.match(gates['my-gate'], /agent\/gates\/my-gate\.mjs/)
  } finally { s.cleanup() }
})

test('saveCustomGate 声明仍可被 listWorkspaceGates 标为 declared', () => {
  const s = sandbox()
  try {
    saveCustomGate(s.dir, 'my-gate', 'process.exit(0)\n')
    const list = listWorkspaceGates(s.dir)
    const custom = list.customGates.find((g) => g.name === 'my-gate')
    assert.ok(custom, '自定义闸门应在列表里')
    assert.equal(custom.declared, true, '应被标为已声明')
  } finally { s.cleanup() }
})

test('removeCustomGate 后判据也读不到该闸门', () => {
  const s = sandbox()
  try {
    saveCustomGate(s.dir, 'my-gate', 'process.exit(0)\n')
    assert.ok(readGates(s.dir)['my-gate'])
    const removed = removeCustomGate(s.dir, 'my-gate')
    assert.equal(removed.ok, true)
    assert.equal(readGates(s.dir)['my-gate'], undefined)
  } finally { s.cleanup() }
})

test('VERIFY.md 保留反引号名字供人读（兼容既有 UI 断言）', () => {
  const s = sandbox()
  try {
    saveCustomGate(s.dir, 'my-gate', 'process.exit(0)\n')
    assert.match(readFileSync(join(s.dir, 'VERIFY.md'), 'utf8'), /`my-gate`/)
  } finally { s.cleanup() }
})
