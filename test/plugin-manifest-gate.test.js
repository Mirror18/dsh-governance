/**
 * plugin-manifest 闸门回归测试。
 *
 * 0.12.0 事故：开源发布时把 package.json 的 dsh.bundle.patch 与 cordis.patch.yml
 * 一起删掉，宿主 dsh-plugin-manager 的 bundleManifest() 因此判 not-bundle、装配回滚，
 * 插件 apply() 从未被调用（GET /dsh-governance 404）。旧闸门只检查「声明了 patch 则
 * 文件在位」，完全漏掉「根本没声明」这种情形 —— 声明缺失时它一声不吭地 PASS。
 *
 * 这组测试用临时 profile 直接跑闸门脚本，钉死判据本身（而不只是 manifest 字段）：
 * ① 列入 profile.bundles 的 link: 插件必须声明 dsh.bundle.patch 且文件在位
 * ② 未列入 bundles 的 link: 插件是纯依赖，不强制声明（避免误伤）
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const gate = join(root, 'agent', 'gates', 'plugin-manifest.mjs')

function runGate (profileDir) {
  const r = spawnSync(process.execPath, [gate, '--profile', profileDir], { encoding: 'utf8' })
  return { status: r.status, out: `${r.stdout || ''}${r.stderr || ''}` }
}

/**
 * 造一个最小 profile：一个 link: 插件 + 可选 bundle 声明 + 可选 patch 文件。
 * 用绝对路径作 link: 目标，避免相对路径解析把 fixture 搞复杂。
 */
// patch 传 null 表示「package.json 里完全不写 dsh.bundle」（0.12.0 事故形态）。
// 不能用 undefined：默认参数会把它填回 './cordis.patch.yml'，fixture 反而声明了 patch。
function makeFixture ({ bundles = ['dsh-governance'], patch = './cordis.patch.yml', patchFile = true } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'govx-manifest-'))
  const profile = join(base, 'profile')
  const pluginDir = join(base, 'plugin')
  mkdirSync(profile, { recursive: true })
  mkdirSync(pluginDir, { recursive: true })

  const dsh = {}
  if (patch !== null) dsh.bundle = { patch }
  writeFileSync(join(pluginDir, 'package.json'), JSON.stringify({
    name: 'dsh-governance', version: '0.12.0', dsh
  }), 'utf8')
  if (patchFile) writeFileSync(join(pluginDir, 'cordis.patch.yml'), '- insert: []\n', 'utf8')

  writeFileSync(join(profile, 'package.json'), JSON.stringify({
    name: 'dsh-profile-web',
    dependencies: { 'dsh-governance': `link:${pluginDir}` },
    dsh: { profile: { bundles } }
  }), 'utf8')

  return { base, profile }
}

test('plugin-manifest: 列入 bundles 且声明 patch 且文件在位 → PASS', () => {
  const { base, profile } = makeFixture()
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 0, out)
    assert.match(out, /PASS/)
    assert.match(out, /bundle patch/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: 列入 bundles 却完全没声明 dsh.bundle → FAIL（0.12.0 漏网之洞）', () => {
  const { base, profile } = makeFixture({ patch: null })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 1, out)
    assert.match(out, /not-bundle/)
    assert.match(out, /未声明 dsh\.bundle\.patch/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: 声明了 patch 但文件缺失 → FAIL', () => {
  const { base, profile } = makeFixture({ patchFile: false })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 1, out)
    assert.match(out, /文件不存在/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: patch 声明为绝对路径 → FAIL', () => {
  const { base, profile } = makeFixture({ patch: '/etc/cordis.patch.yml' })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 1, out)
    assert.match(out, /必须是包内/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: 未列入 bundles 的 link: 纯依赖不强制声明 → PASS', () => {
  const { base, profile } = makeFixture({ bundles: [], patch: null })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 0, out)
    assert.match(out, /PASS/)
    assert.doesNotMatch(out, /not-bundle/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

// 真实 profile 的冒烟：本机 link: 插件都声明了 bundle 时才跑，环境没有就跳过。
test('plugin-manifest: 本机真实 profile 应通过', () => {
  const dshHome = process.env.DSH_HOME || join(homedir(), '.dsh')
  const web = join(dshHome, 'profiles', 'web')
  if (!existsSync(join(web, 'package.json'))) return
  const { status, out } = runGate(web)
  assert.equal(status, 0, out)
  assert.match(out, /bundle patch/)
})
