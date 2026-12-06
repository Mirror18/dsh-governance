import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile, symlink, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readGlobalArch, writeGlobalArch, archFile, DEFAULT_ARCH } from '../lib/global-arch.js'

// 0.11.0：旧的 state.json（askEnabled 开关）控制面已删除——宿主 DSH 的
// approval/policy 才是唯一人审开关。这里改为验收「全局架构层」的写盘围栏，
// 与 lib/scheme.mjs 的 H1 修复同口径：目标文件级 lstat、同目录临时文件 + rename。
async function tempHome () {
  return mkdtemp(join(tmpdir(), 'gov-arch-'))
}

function isolatedHome (home) {
  return { DSH_HOME: home }
}

test('readGlobalArch: 文件不存在时给内置默认（cooperation/stitch/验收条件/指纹规则）', async () => {
  const home = await tempHome()
  try {
    const prev = process.env.DSH_HOME
    process.env.DSH_HOME = home
    try {
      const arch = readGlobalArch()
      assert.equal(arch.present, false)
      assert.equal(arch.cooperation.length, DEFAULT_ARCH.cooperation.length)
      assert.equal(typeof arch.stitch, 'string')
      assert.ok(arch.gatePasses['docs-index-sync'])
      assert.equal(arch.fingerprints.length, 6)
    } finally { if (prev === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = prev }
  } finally { await rm(home, { recursive: true, force: true }) }
})

test('writeGlobalArch: 落盘后读回，且自由增删顶层键不被抹掉（描述可不固定）', async () => {
  const home = await tempHome()
  try {
    const prev = process.env.DSH_HOME
    process.env.DSH_HOME = home
    try {
      const custom = { ...DEFAULT_ARCH, myExtraField: '用户自己加的说明', stitch: '改过的缝合描述' }
      const w = writeGlobalArch(custom)
      assert.equal(w.ok, true)
      const arch = readGlobalArch()
      assert.equal(arch.present, true)
      assert.equal(arch.myExtraField, '用户自己加的说明')
      assert.equal(arch.stitch, '改过的缝合描述')
      const file = archFile()
      assert.ok(file.startsWith(home))
      const st = await stat(file)
      assert.equal(st.mode & 0o077, 0, '全局架构文件不能对组/其他人可写')
    } finally { if (prev === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = prev }
  } finally { await rm(home, { recursive: true, force: true }) }
})

test('writeGlobalArch: 非对象 / 数组一律拒绝', async () => {
  const home = await tempHome()
  try {
    const prev = process.env.DSH_HOME
    process.env.DSH_HOME = home
    try {
      for (const bad of [null, 'x', 1, [], true]) {
        const w = writeGlobalArch(bad)
        assert.equal(w.ok, false, `应拒：${String(bad)}`)
      }
    } finally { if (prev === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = prev }
  } finally { await rm(home, { recursive: true, force: true }) }
})

test('readGlobalArch: 损坏 JSON 退回默认不抛', async () => {
  const home = await tempHome()
  try {
    const prev = process.env.DSH_HOME
    process.env.DSH_HOME = home
    try {
      const dir = join(home, 'dsh-governance', 'architecture')
      const { mkdir } = await import('node:fs/promises')
      await mkdir(dir, { recursive: true })
      await writeFile(join(dir, 'config.json'), '{not json', 'utf8')
      const arch = readGlobalArch()
      assert.equal(arch.cooperation.length, DEFAULT_ARCH.cooperation.length)
    } finally { if (prev === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = prev }
  } finally { await rm(home, { recursive: true, force: true }) }
})

test('H1: config.json 是符号链接时拒绝写入（不跟随到任意路径）', async () => {
  const home = await tempHome()
  try {
    const prev = process.env.DSH_HOME
    process.env.DSH_HOME = home
    try {
      const { mkdir } = await import('node:fs/promises')
      const dir = join(home, 'dsh-governance', 'architecture')
      await mkdir(dir, { recursive: true })
      const victim = join(home, 'victim.json')
      await writeFile(victim, 'ORIGINAL', 'utf8')
      const link = join(dir, 'config.json')
      await symlink(victim, link)
      const w = writeGlobalArch({ ...DEFAULT_ARCH })
      assert.equal(w.ok, false)
      assert.match(w.message, /符号链接|特殊文件|常规文件/)
      assert.equal(await readFile(victim, 'utf8'), 'ORIGINAL')
    } finally { if (prev === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = prev }
  } finally { await rm(home, { recursive: true, force: true }) }
})

// D-39（用户 m02544）：识别规则是「用我们自己的知识库架构创建的」，改识别条件没用。
// 面板不给改 → 服务端也必须不给改：先写失败测试，再强制回填内置值。
test('D-39: fingerprints 是只读识别规则——写盘时被强制回填内置值', async () => {
  const home = await tempHome()
  try {
    const prev = process.env.DSH_HOME
    process.env.DSH_HOME = home
    try {
      const tampered = {
        ...DEFAULT_ARCH,
        fingerprints: [{ method: 'evil', label: '假的', dirs: ['/etc'], files: [], exts: [], minHits: 1, note: 'x' }],
      }
      const w = writeGlobalArch(tampered)
      assert.equal(w.ok, true)
      const arch = readGlobalArch()
      assert.deepEqual(arch.fingerprints, DEFAULT_ARCH.fingerprints, '外部改识别规则必须无效')
      // 直接手写一份带假规则的 config.json，读出来也必须被回填
      const { mkdir } = await import('node:fs/promises')
      const dir = join(home, 'dsh-governance', 'architecture')
      await mkdir(dir, { recursive: true })
      await writeFile(join(dir, 'config.json'), JSON.stringify(tampered), 'utf8')
      const again = readGlobalArch()
      assert.deepEqual(again.fingerprints, DEFAULT_ARCH.fingerprints, '盘上假规则也不能生效')
      assert.ok(!again.fingerprints.some((r) => r.method === 'evil'))
    } finally { if (prev === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = prev }
  } finally { await rm(home, { recursive: true, force: true }) }
})

test('archFile 落在 DSH_HOME 的 dsh-governance/architecture/config.json', async () => {
  const home = await tempHome()
  try {
    const prev = process.env.DSH_HOME
    process.env.DSH_HOME = home
    try {
      assert.equal(archFile(), join(home, 'dsh-governance', 'architecture', 'config.json'))
    } finally { if (prev === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = prev }
  } finally { await rm(home, { recursive: true, force: true }) }
})
