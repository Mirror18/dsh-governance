/**
 * plugin-manifest 闸门回归测试。
 *
 * 0.12.0 事故：开源发布时把 package.json 的 dsh.bundle.patch 与 cordis.patch.yml
 * 一起删掉，宿主 dsh-plugin-manager 的 bundleManifest() 因此判 not-bundle、装配回滚，
 * 插件 apply() 从未被调用（GET /dsh-governance 404）。旧闸门只检查「声明了 patch 则
 * 文件在位」，完全漏掉「根本没声明」这种情形 —— 声明缺失时它一声不吭地 PASS。
 *
 * 这组测试用临时 profile 直接跑闸门脚本，钉死判据本身（而不只是 manifest 字段）：
 * ① 列入 profile.bundles 的 link: 插件必须声明 dsh.bundle.patch，
 *    路径解析后仍在包内，且目标是普通文件
 * ② 未列入 bundles 的 link: 插件是纯依赖，不强制声明（避免误伤）
 * ③ 声明路径留在包内、但符号链接指向包外普通文件：放行（宿主 readFileSync 跟随）
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, symlinkSync } from 'node:fs'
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
function makeFixture ({ bundles = ['dsh-governance'], patch = './cordis.patch.yml', patchFile = true, layout } = {}) {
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
  if (layout) layout({ base, pluginDir })

  writeFileSync(join(profile, 'package.json'), JSON.stringify({
    name: 'dsh-profile-web',
    dependencies: { 'dsh-governance': `link:${pluginDir}` },
    dsh: { profile: { bundles } }
  }), 'utf8')

  return { base, profile, pluginDir }
}

/** 本机 profile 冒烟的跳过/失败决策。直接 return 在 node:test 里算通过，所以缺环境必须走 skip。 */
export function profileSmokeDecision ({ profileExists, status, out }) {
  if (!profileExists) return { action: 'skip', reason: '找不到 profile 的 package.json' }
  if (status !== 0) return { action: 'fail' }
  if (!String(out).includes('bundle patch')) {
    return { action: 'skip', reason: '本机 profile 没有可冒烟的 bundle patch 声明' }
  }
  return { action: 'pass' }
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

test('plugin-manifest: ./../ 解析到包外的 patch 即使文件存在也 FAIL', () => {
  const { base, profile } = makeFixture({
    patch: './../outside/secret.yml',
    patchFile: false,
    layout: ({ base: root }) => {
      mkdirSync(join(root, 'outside'), { recursive: true })
      writeFileSync(join(root, 'outside', 'secret.yml'), '- insert: []\n', 'utf8')
    }
  })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 1, out)
    assert.match(out, /落在插件包外/)
    assert.doesNotMatch(out, /bundle patch/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: 绕回包内的 .. 仍 PASS', () => {
  const { base, profile } = makeFixture({ patch: './nested/../cordis.patch.yml' })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 0, out)
    assert.match(out, /bundle patch/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: patch 声明为 ./（包目录本身）→ FAIL，必须是普通文件', () => {
  const { base, profile } = makeFixture({ patch: './', patchFile: false })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 1, out)
    assert.match(out, /必须是普通文件/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: patch 指向包内目录 → FAIL', () => {
  const { base, profile } = makeFixture({
    patch: './patches',
    patchFile: false,
    layout: ({ pluginDir }) => mkdirSync(join(pluginDir, 'patches'))
  })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 1, out)
    assert.match(out, /必须是普通文件/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: 末尾斜杠让 join 路径不可读 → FAIL（宿主 readFileSync 抛 ENOTDIR）', () => {
  const { base, profile } = makeFixture({ patch: './cordis.patch.yml/' })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 1, out)
    assert.match(out, /必须是普通文件/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: 普通文件但当前进程不可读 → FAIL', () => {
  const { base, profile } = makeFixture({
    layout: ({ pluginDir }) => chmodSync(join(pluginDir, 'cordis.patch.yml'), 0)
  })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 1, out)
    assert.match(out, /无法读取/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: 包内符号链接指向包外普通文件 → PASS（宿主 readFileSync 跟随）', () => {
  const { base, profile } = makeFixture({
    patchFile: false,
    layout: ({ base: root, pluginDir }) => {
      const outside = join(root, 'secret.yml')
      writeFileSync(outside, '- insert: []\n', 'utf8')
      symlinkSync(outside, join(pluginDir, 'cordis.patch.yml'))
    }
  })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 0, out)
    assert.match(out, /bundle patch \.\/cordis\.patch\.yml/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: 符号链接指向目录 → FAIL', () => {
  const { base, profile } = makeFixture({
    patchFile: false,
    layout: ({ base: root, pluginDir }) => {
      const dir = join(root, 'not-a-file')
      mkdirSync(dir)
      symlinkSync(dir, join(pluginDir, 'cordis.patch.yml'))
    }
  })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 1, out)
    assert.match(out, /必须是普通文件/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: 包内符号链接指向包内普通文件 → PASS', () => {
  const { base, profile } = makeFixture({
    patchFile: false,
    layout: ({ pluginDir }) => {
      const real = join(pluginDir, 'real.patch.yml')
      writeFileSync(real, '- insert: []\n', 'utf8')
      symlinkSync(real, join(pluginDir, 'cordis.patch.yml'))
    }
  })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 0, out)
    assert.match(out, /bundle patch/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('compat-audit 与 plugin-manifest 闸门共用 linkPluginBundleIssues', () => {
  const audit = readFileSync(join(root, 'scripts', 'compat-audit.mjs'), 'utf8')
  const gateSrc = readFileSync(gate, 'utf8')
  assert.match(audit, /linkPluginBundleIssues\(/)
  assert.match(gateSrc, /linkPluginBundleIssues\(/)
  assert.match(audit, /lib\/bundle-patch\.mjs/)
  assert.match(gateSrc, /lib\/bundle-patch\.mjs/)
})

test('plugin-manifest 冒烟：没有 profile 是跳过，不是通过', () => {
  assert.equal(profileSmokeDecision({ profileExists: false, status: 0, out: 'PASS' }).action, 'skip')
})

test('plugin-manifest 冒烟：profile 在但输出没有 bundle patch 且闸门通过 → 跳过', () => {
  const d = profileSmokeDecision({ profileExists: true, status: 0, out: 'PASS link: 插件的 client 入口与 bundle 注册均自洽' })
  assert.equal(d.action, 'skip')
})

test('plugin-manifest 冒烟：闸门失败不能当成跳过', () => {
  const d = profileSmokeDecision({ profileExists: true, status: 1, out: 'FAIL 未声明 dsh.bundle.patch' })
  assert.equal(d.action, 'fail')
})

// 真实 profile 的冒烟：本机没有 profile、或没有可冒烟的 bundle patch 声明时 t.skip。
// 直接 return 在 node:test 里算通过，不能用来表示「环境没有」。
test('plugin-manifest: 本机真实 profile 应通过', (t) => {
  const dshHome = process.env.DSH_HOME || join(homedir(), '.dsh')
  const web = join(dshHome, 'profiles', 'web')
  const profileExists = existsSync(join(web, 'package.json'))
  const ran = profileExists ? runGate(web) : { status: 0, out: '' }
  const decision = profileSmokeDecision({ profileExists, status: ran.status, out: ran.out })
  if (decision.action === 'skip') {
    t.skip(decision.reason)
    return
  }
  assert.equal(ran.status, 0, ran.out)
  assert.match(ran.out, /bundle patch/)
})
