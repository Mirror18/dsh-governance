/**
 * verdict-reflow 必须把坏掉的 verdict 文件报成 FAIL。
 * 一份非法 JSON 以前会让 JSON.parse 抛栈，后面的缺锚点 FAIL 也就看不到了。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const gate = join(dirname(fileURLToPath(import.meta.url)), '..', 'agent', 'gates', 'verdict-reflow.mjs')

test('verdict-reflow: 坏 JSON 是 FAIL，并且不挡住另一份缺锚点的 FAIL verdict', () => {
  const base = mkdtempSync(join(tmpdir(), 'govx-verdict-'))
  const dir = join(base, 'agent', 'verdicts')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'bad.json'), '{', 'utf8')
  writeFileSync(join(dir, 'fail.json'), JSON.stringify({
    pass: false,
    exit: 1,
    gate: 'demo',
    startedAt: '2026-12-09T00:00:00.000Z',
  }), 'utf8')
  writeFileSync(join(base, 'agent', '记忆回流.md'), '# log\n', 'utf8')
  try {
    const r = spawnSync(process.execPath, [gate], { cwd: base, encoding: 'utf8' })
    const out = `${r.stdout || ''}${r.stderr || ''}`
    assert.equal(r.status, 1, out)
    assert.match(out, /bad\.json 不是合法 JSON/)
    assert.match(out, /demo@2026-12-09T00:00:00\.000Z/)
    assert.doesNotMatch(out, /at JSON\.parse/)
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('verdict-reflow: 记忆回流.md 是目录时 FAIL，不抛 EISDIR，缺锚点仍然报出', () => {
  const base = mkdtempSync(join(tmpdir(), 'govx-verdict-'))
  const dir = join(base, 'agent', 'verdicts')
  mkdirSync(dir, { recursive: true })
  mkdirSync(join(base, 'agent', '记忆回流.md'))
  writeFileSync(join(dir, 'fail.json'), JSON.stringify({
    pass: false,
    exit: 1,
    gate: 'demo',
    startedAt: '2026-12-09T00:00:00.000Z',
  }), 'utf8')
  try {
    const r = spawnSync(process.execPath, [gate], { cwd: base, encoding: 'utf8' })
    const out = `${r.stdout || ''}${r.stderr || ''}`
    assert.equal(r.status, 1, out)
    assert.match(out, /记忆回流\.md 不是普通文件/)
    assert.match(out, /demo@2026-12-09T00:00:00\.000Z/)
    assert.doesNotMatch(out, /EISDIR/)
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test('verdict-reflow: 记忆回流.md 是符号链接时不读区外内容', () => {
  const base = mkdtempSync(join(tmpdir(), 'govx-verdict-'))
  const outside = join(base, 'outside.md')
  mkdirSync(join(base, 'agent', 'verdicts'), { recursive: true })
  writeFileSync(outside, '## demo@2026-12-09T00:00:00.000Z\n症状\n原因\n修正\n', 'utf8')
  symlinkSync(outside, join(base, 'agent', '记忆回流.md'))
  writeFileSync(join(base, 'agent', 'verdicts', 'fail.json'), JSON.stringify({
    pass: false, exit: 1, gate: 'demo', startedAt: '2026-12-09T00:00:00.000Z',
  }), 'utf8')
  try {
    const r = spawnSync(process.execPath, [gate], { cwd: base, encoding: 'utf8' })
    const out = `${r.stdout || ''}${r.stderr || ''}`
    assert.equal(r.status, 1, out)
    assert.match(out, /不是普通文件/)
    assert.doesNotMatch(out, /^PASS /m)
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})
