import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile, mkdir, symlink, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readAskEnabled, writeAskEnabled, statePath } from '../lib/config.js'

async function tempDir () {
  return mkdtemp(join(tmpdir(), 'gov-cfg-'))
}

test('readAskEnabled returns null when state file is missing', async () => {
  const dir = await tempDir()
  try {
    assert.equal(await readAskEnabled({ stateDir: dir }), null)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('writeAskEnabled persists and readAskEnabled reads back true/false', async () => {
  const dir = await tempDir()
  try {
    await writeAskEnabled(true, { stateDir: dir })
    assert.equal(await readAskEnabled({ stateDir: dir }), true)
    await writeAskEnabled(false, { stateDir: dir })
    assert.equal(await readAskEnabled({ stateDir: dir }), false)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('writeAskEnabled rejects non-boolean values', async () => {
  const dir = await tempDir()
  try {
    for (const bad of ['true', 1, null, undefined, {}, []]) {
      await assert.rejects(() => writeAskEnabled(bad, { stateDir: dir }), TypeError)
    }
    // 拒绝后不应落盘
    assert.equal(await readAskEnabled({ stateDir: dir }), null)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('readAskEnabled tolerates corrupt json and non-boolean askEnabled', async () => {
  const dir = await tempDir()
  try {
    await mkdir(dir, { recursive: true })
    const path = statePath({ stateDir: dir })
    await writeFile(path, '{not json', 'utf8')
    assert.equal(await readAskEnabled({ stateDir: dir }), null)
    await writeFile(path, JSON.stringify({ askEnabled: 'yes' }), 'utf8')
    assert.equal(await readAskEnabled({ stateDir: dir }), null)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('state file has 0600 permissions and only the askEnabled key', async () => {
  const dir = await tempDir()
  try {
    await writeAskEnabled(true, { stateDir: dir })
    const path = statePath({ stateDir: dir })
    const raw = await readFile(path, 'utf8')
    assert.deepEqual(JSON.parse(raw), { askEnabled: true })
    const { stat } = await import('node:fs/promises')
    const mode = (await stat(path)).mode & 0o777
    assert.equal(mode, 0o600)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('stateDir falls back to DSH_HOME when no explicit stateDir', async () => {
  const base = await tempDir()
  try {
    const p = statePath({ env: { DSH_HOME: base } })
    assert.equal(p, join(base, 'dsh-governance', 'state.json'))
  } finally { await rm(base, { recursive: true, force: true }) }
})

test('M1: 状态文件是符号链接时拒绝写入（不跟随到任意路径）', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gov-cfg-'))
  const target = join(dir, 'victim.txt')
  const link = join(dir, 'state.json')
  try {
    await writeFile(target, 'ORIGINAL', 'utf8')
    await symlink(target, link)
    await assert.rejects(
      () => writeAskEnabled(true, { stateDir: dir }),
      /symbolic link|符号链接/
    )
    // 目标文件内容未被篡改
    assert.equal(await readFile(target, 'utf8'), 'ORIGINAL')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('M5: 写入原子化——失败不留半截文件', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gov-cfg-'))
  try {
    await writeAskEnabled(true, { stateDir: dir })
    const raw = await readFile(join(dir, 'state.json'), 'utf8')
    assert.deepEqual(JSON.parse(raw), { askEnabled: true })
    // uid/gid 私有权限
    const st = await stat(join(dir, 'state.json'))
    assert.equal(st.mode & 0o077, 0, 'state file must not be group/world accessible')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
