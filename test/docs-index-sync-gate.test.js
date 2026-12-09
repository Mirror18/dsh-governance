/**
 * docs-index-sync 读 README 时必须把「不是普通文件」报成 FAIL。
 * 目录或符号链接以前会让 readFileSync 抛错，后面的缺索引也就看不到了。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const gate = join(dirname(fileURLToPath(import.meta.url)), '..', 'agent', 'gates', 'docs-index-sync.mjs')

test('docs-index-sync: 层 README 是目录时 FAIL，不抛 EISDIR', () => {
  const base = mkdtempSync(join(tmpdir(), 'govx-docs-'))
  mkdirSync(join(base, 'docs', '解释'), { recursive: true })
  mkdirSync(join(base, 'docs', '参考'), { recursive: true })
  mkdirSync(join(base, 'docs', '操作指南'), { recursive: true })
  mkdirSync(join(base, 'docs', '解释', 'README.md'))
  writeFileSync(join(base, 'docs', '解释', '一篇.md'), '# x\n', 'utf8')
  writeFileSync(join(base, 'docs', '参考', 'README.md'), '一篇.md\n', 'utf8')
  writeFileSync(join(base, 'docs', '操作指南', 'README.md'), '\n', 'utf8')
  writeFileSync(join(base, 'README.md'), '一篇.md\n', 'utf8')
  try {
    const r = spawnSync(process.execPath, [gate], { cwd: base, encoding: 'utf8' })
    const out = `${r.stdout || ''}${r.stderr || ''}`
    assert.equal(r.status, 1, out)
    assert.match(out, /docs\/解释\/README\.md 不是普通文件/)
    assert.doesNotMatch(out, /EISDIR/)
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})
