/**
 * plugin-manifest 闸门回归测试。
 *
 * 0.12.0 事故：开源发布时把 package.json 的 dsh.bundle.patch 与 cordis.patch.yml
 * 一起删掉，宿主 dsh-plugin-manager 的 bundleManifest() 因此判 not-bundle、装配回滚，
 * 插件 apply() 从未被调用（GET /dsh-governance 404）。旧闸门只检查「声明了 patch 则
 * 文件在位」，完全漏掉「根本没声明」这种情形 —— 声明缺失时它一声不吭地 PASS。
 *
 * 这组测试用临时 profile 直接跑闸门脚本，钉死判据本身（而不只是 manifest 字段）：
 * ① 列入 profile.bundles 的 link: / file: 插件必须声明 dsh.bundle.patch，
 *    路径解析后仍在包内，且目标是普通文件
 * ② 未列入 bundles 的本地插件是纯依赖，不强制声明（避免误伤）
 * ③ 声明路径留在包内、但符号链接指向包外普通文件：放行（宿主 readFileSync 跟随）
 * ④ dsh.profile.bundles 不是字符串数组时 FAIL，不能当成空名单
 * ⑤ profile package.json 不是合法 JSON 对象时 FAIL，不能让 JSON.parse 抛出未捕获异常
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, symlinkSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { localPluginDependencies, profileBundleNames } from '../lib/bundle-patch.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const gate = join(root, 'agent', 'gates', 'plugin-manifest.mjs')

function runGate (profileDir) {
  const r = spawnSync(process.execPath, [gate, '--profile', profileDir], { encoding: 'utf8' })
  return { status: r.status, out: `${r.stdout || ''}${r.stderr || ''}` }
}

/**
 * 造一个最小 profile：一个 link: 或 file: 插件 + 可选 bundle 声明 + 可选 patch 文件。
 * 默认用绝对路径作目标，避免相对路径解析把 fixture 搞复杂。
 * spec 传入时原样写入 dependencies（用来钉 file:../plugin 这种相对规格）。
 */
// patch 传 null 表示「package.json 里完全不写 dsh.bundle」（0.12.0 事故形态）。
// 不能用 undefined：默认参数会把它填回 './cordis.patch.yml'，fixture 反而声明了 patch。
function makeFixture ({
  bundles = ['dsh-governance'],
  patch = './cordis.patch.yml',
  patchFile = true,
  layout,
  protocol = 'link',
  spec,
  omitBundles = false,
  rawManifest,
  exportsField,
  clientPlatform,
} = {}) {
  const base = mkdtempSync(join(tmpdir(), 'govx-manifest-'))
  const profile = join(base, 'profile')
  const pluginDir = join(base, 'plugin')
  mkdirSync(profile, { recursive: true })
  mkdirSync(pluginDir, { recursive: true })

  const dsh = {}
  if (patch !== null) dsh.bundle = { patch }
  if (clientPlatform) dsh.client = { platform: clientPlatform }
  const manifest = { name: 'dsh-governance', version: '0.12.0', dsh }
  if (exportsField) manifest.exports = exportsField
  writeFileSync(join(pluginDir, 'package.json'), rawManifest ?? JSON.stringify(manifest), 'utf8')
  if (patchFile) writeFileSync(join(pluginDir, 'cordis.patch.yml'), '- insert: []\n', 'utf8')
  if (layout) layout({ base, pluginDir })

  const profilePkg = {
    name: 'dsh-profile-web',
    dependencies: { 'dsh-governance': spec ?? `${protocol}:${pluginDir}` },
  }
  if (!omitBundles) profilePkg.dsh = { profile: { bundles } }
  writeFileSync(join(profile, 'package.json'), JSON.stringify(profilePkg), 'utf8')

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

test('plugin-manifest: 列入 bundles 的 file: 插件未声明 dsh.bundle.patch → FAIL', () => {
  const { base, profile } = makeFixture({ protocol: 'file', patch: null })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 1, out)
    assert.match(out, /未声明 dsh\.bundle\.patch/)
    assert.match(out, /not-bundle/)
    assert.doesNotMatch(out, /^PASS /m)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: file: 相对路径同样解析到插件目录并检查 patch 声明', () => {
  const { base, profile } = makeFixture({ spec: 'file:../plugin', patch: null })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 1, out)
    assert.match(out, /未声明 dsh\.bundle\.patch/)
    assert.doesNotMatch(out, /没有 package\.json/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: 列入 bundles 的 file: 插件声明 patch 且文件在位 → PASS', () => {
  const { base, profile } = makeFixture({ protocol: 'file' })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 0, out)
    assert.match(out, /PASS/)
    assert.match(out, /bundle patch/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: 未列入 bundles 的 file: 纯依赖不强制声明 → PASS', () => {
  const { base, profile } = makeFixture({ protocol: 'file', bundles: [], patch: null })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 0, out)
    assert.match(out, /PASS/)
    assert.doesNotMatch(out, /not-bundle/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: file: 插件的 ./../ patch 即使文件存在也 FAIL', () => {
  const { base, profile } = makeFixture({
    protocol: 'file',
    patch: './../outside/secret.yml',
    patchFile: false,
    layout: ({ base: rootDir }) => {
      mkdirSync(join(rootDir, 'outside'), { recursive: true })
      writeFileSync(join(rootDir, 'outside', 'secret.yml'), '- insert: []\n', 'utf8')
    }
  })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 1, out)
    assert.match(out, /落在插件包外/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: dsh.profile.bundles 是对象时不能当成空名单 → FAIL', () => {
  const { base, profile } = makeFixture({ bundles: { 'dsh-governance': true }, patch: null })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 1, out)
    assert.match(out, /必须是字符串数组/)
    assert.match(out, /实际为 object/)
    assert.doesNotMatch(out, /^PASS /m)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: dsh.profile.bundles 是字符串时不能当成空名单 → FAIL', () => {
  const { base, profile } = makeFixture({ bundles: 'dsh-governance', patch: null })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 1, out)
    assert.match(out, /必须是字符串数组/)
    assert.match(out, /实际为 string/)
    assert.doesNotMatch(out, /^PASS /m)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: bundles 里混进非字符串 → FAIL', () => {
  const { base, profile } = makeFixture({ bundles: [{ name: 'dsh-governance' }], patch: null })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 1, out)
    assert.match(out, /bundles\[0\] 必须是字符串/)
    assert.doesNotMatch(out, /^PASS /m)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: 没有 bundles 字段时按空名单，不强制 patch → PASS', () => {
  const { base, profile } = makeFixture({ omitBundles: true, patch: null })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 0, out)
    assert.match(out, /PASS/)
    assert.doesNotMatch(out, /not-bundle/)
    assert.doesNotMatch(out, /必须是字符串数组/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: profile package.json 不是合法 JSON → FAIL，不抛栈', () => {
  const { base, profile } = makeFixture()
  try {
    writeFileSync(join(profile, 'package.json'), '{ not json', 'utf8')
    const { status, out } = runGate(profile)
    assert.equal(status, 1, out)
    assert.match(out, /FAIL profile 的 package\.json 不是合法 JSON/)
    assert.doesNotMatch(out, /at JSON\.parse/)
    assert.doesNotMatch(out, /^PASS /m)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: 插件 package.json 是 JSON null 时 FAIL，不抛 TypeError', () => {
  const { base, profile } = makeFixture({ rawManifest: 'null' })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 1, out)
    assert.match(out, /package\.json 必须是 JSON 对象/)
    assert.doesNotMatch(out, /Cannot read properties/)
    assert.doesNotMatch(out, /^PASS /m)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: 一个插件 package.json 为 null 时仍继续检查后面的插件', () => {
  const base = mkdtempSync(join(tmpdir(), 'govx-manifest-'))
  const profile = join(base, 'profile')
  const bad = join(base, 'bad')
  const good = join(base, 'good')
  mkdirSync(profile, { recursive: true })
  mkdirSync(bad, { recursive: true })
  mkdirSync(good, { recursive: true })
  writeFileSync(join(bad, 'package.json'), 'null', 'utf8')
  writeFileSync(join(good, 'package.json'), JSON.stringify({ name: 'good-plugin', version: '1.0.0' }), 'utf8')
  writeFileSync(join(profile, 'package.json'), JSON.stringify({
    dependencies: {
      'bad-plugin': `link:${bad}`,
      'good-plugin': `link:${good}`,
    },
    dsh: { profile: { bundles: ['bad-plugin', 'good-plugin'] } },
  }), 'utf8')
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 1, out)
    assert.match(out, /bad-plugin: package\.json 必须是 JSON 对象/)
    assert.match(out, /good-plugin@1\.0\.0: 已列入 profile\.bundles/)
    assert.doesNotMatch(out, /Cannot read properties/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: web client 入口是目录 → FAIL', () => {
  const { base, profile } = makeFixture({
    clientPlatform: 'web',
    exportsField: { './client': './clientdir' },
    layout: ({ pluginDir }) => mkdirSync(join(pluginDir, 'clientdir')),
  })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 1, out)
    assert.match(out, /exports\["\.\/client"\] 指向 \.\/clientdir，必须是普通文件/)
    assert.doesNotMatch(out, /^PASS /m)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: web client 入口不可读 → FAIL', () => {
  const { base, profile } = makeFixture({
    clientPlatform: 'web',
    exportsField: { './client': './client.js' },
    layout: ({ pluginDir }) => {
      writeFileSync(join(pluginDir, 'client.js'), 'export default 1\n', 'utf8')
      chmodSync(join(pluginDir, 'client.js'), 0)
    },
  })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 1, out)
    assert.match(out, /无法读取/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: web client 入口是可读普通文件 → PASS', () => {
  const { base, profile } = makeFixture({
    clientPlatform: 'web',
    exportsField: { './client': './client.js' },
    layout: ({ pluginDir }) => writeFileSync(join(pluginDir, 'client.js'), 'export default 1\n', 'utf8'),
  })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 0, out)
    assert.match(out, /client 入口 \.\/client\.js/)
    assert.match(out, /bundle patch/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: client 符号链接指向包外普通文件 → PASS', () => {
  const { base, profile } = makeFixture({
    clientPlatform: 'web',
    exportsField: { './client': './client.js' },
    layout: ({ base: rootDir, pluginDir }) => {
      const outside = join(rootDir, 'outside-client.js')
      writeFileSync(outside, 'export default 1\n', 'utf8')
      symlinkSync(outside, join(pluginDir, 'client.js'))
    },
  })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 0, out)
    assert.match(out, /client 入口 \.\/client\.js/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: 未列入 bundles 的 file: 压缩包不当成缺 package.json → PASS', () => {
  const { base, profile } = makeFixture({
    bundles: [],
    patch: null,
    spec: 'file:../pkg.tgz',
    layout: ({ base: rootDir }) => writeFileSync(join(rootDir, 'pkg.tgz'), 'packed', 'utf8'),
  })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 0, out)
    assert.match(out, /检查 0 个/)
    assert.doesNotMatch(out, /没有 package\.json/)
    assert.doesNotMatch(out, /不是插件目录/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: 列入 bundles 的 file: 压缩包无法核对 patch → FAIL', () => {
  const { base, profile } = makeFixture({
    spec: 'file:../pkg.tgz',
    layout: ({ base: rootDir }) => writeFileSync(join(rootDir, 'pkg.tgz'), 'packed', 'utf8'),
  })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 1, out)
    assert.match(out, /指向文件而不是插件目录/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: link: 指向普通文件仍按目录插件检查 → FAIL', () => {
  const { base, profile, pluginDir } = makeFixture({
    layout: ({ base: rootDir }) => writeFileSync(join(rootDir, 'pkg.tgz'), 'packed', 'utf8'),
  })
  try {
    writeFileSync(join(profile, 'package.json'), JSON.stringify({
      dependencies: { 'dsh-governance': `link:${join(pluginDir, '..', 'pkg.tgz')}` },
      dsh: { profile: { bundles: [] } },
    }), 'utf8')
    const { status, out } = runGate(profile)
    assert.equal(status, 1, out)
    assert.match(out, /没有 package\.json/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: file: 规格没有路径 → FAIL，不把 profile 自己当成插件', () => {
  const { base, profile } = makeFixture({ spec: 'file:', bundles: [], patch: null })
  try {
    const { status, out } = runGate(profile)
    assert.equal(status, 1, out)
    assert.match(out, /规格没有路径/)
    assert.doesNotMatch(out, /^PASS /m)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('plugin-manifest: profile package.json 是 JSON null 或数组 → FAIL，不抛 TypeError', () => {
  for (const body of ['null', '[]']) {
    const { base, profile } = makeFixture()
    try {
      writeFileSync(join(profile, 'package.json'), body, 'utf8')
      const { status, out } = runGate(profile)
      assert.equal(status, 1, out)
      assert.match(out, /FAIL profile 的 package\.json 必须是 JSON 对象/)
      assert.doesNotMatch(out, /Cannot read properties/)
      assert.doesNotMatch(out, /at JSON\.parse/)
    } finally { rmSync(base, { recursive: true, force: true }) }
  }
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

test('compat-audit 与 plugin-manifest 闸门共用本地依赖与 bundles 判据', () => {
  const audit = readFileSync(join(root, 'scripts', 'compat-audit.mjs'), 'utf8')
  const gateSrc = readFileSync(gate, 'utf8')
  for (const src of [audit, gateSrc]) {
    assert.match(src, /linkPluginBundleIssues\(/)
    assert.match(src, /localPluginDependencies\(/)
    assert.match(src, /profileBundleNames\(/)
    assert.match(src, /lib\/bundle-patch\.mjs/)
    assert.doesNotMatch(src, /startsWith\(["']link:["']\)/)
  }
  assert.doesNotMatch(gateSrc, /\bstatSync\b/)
})

test('localPluginDependencies 同时认 link: 与 file:，不认版本号和 workspace:', () => {
  assert.deepEqual(localPluginDependencies({
    a: 'link:/tmp/a',
    b: 'file:../b',
    c: '^1.2.3',
    d: 'workspace:../d',
    e: null,
  }), [
    { name: 'a', protocol: 'link', rawPath: '/tmp/a' },
    { name: 'b', protocol: 'file', rawPath: '../b' },
  ])
  assert.deepEqual(localPluginDependencies(null), [])
  assert.deepEqual(localPluginDependencies(['link:/tmp/a']), [])
})

test('compat-audit: 插件 package.json 为 null 时记 NEEDS，不抛 TypeError', () => {
  const base = mkdtempSync(join(tmpdir(), 'govx-audit-'))
  const profile = join(base, 'profile')
  const pluginDir = join(base, 'plugin')
  mkdirSync(profile, { recursive: true })
  mkdirSync(pluginDir, { recursive: true })
  writeFileSync(join(pluginDir, 'package.json'), 'null', 'utf8')
  writeFileSync(join(profile, 'package.json'), JSON.stringify({
    dependencies: { 'dsh-governance': `link:${pluginDir}` },
    dsh: { profile: { bundles: ['dsh-governance'] } },
  }), 'utf8')
  try {
    const r = spawnSync(process.execPath, [join(root, 'scripts', 'compat-audit.mjs'), '--profile', profile], {
      encoding: 'utf8',
      env: { ...process.env, DSH_HOME: base },
    })
    const out = `${r.stdout || ''}${r.stderr || ''}`
    assert.equal(r.status, 1, out)
    assert.match(out, /package\.json 必须是 JSON 对象/)
    assert.doesNotMatch(out, /Cannot read properties/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('compat-audit: 未列入 bundles 的 file: 压缩包不报缺 package.json', () => {
  const base = mkdtempSync(join(tmpdir(), 'govx-audit-'))
  const profile = join(base, 'profile')
  mkdirSync(profile, { recursive: true })
  writeFileSync(join(base, 'pkg.tgz'), 'packed', 'utf8')
  writeFileSync(join(profile, 'package.json'), JSON.stringify({
    dependencies: { 'some-pkg': 'file:../pkg.tgz' },
    dsh: { profile: { bundles: [] } },
  }), 'utf8')
  try {
    const r = spawnSync(process.execPath, [join(root, 'scripts', 'compat-audit.mjs'), '--profile', profile], {
      encoding: 'utf8',
      env: { ...process.env, DSH_HOME: base },
    })
    const out = `${r.stdout || ''}${r.stderr || ''}`
    assert.doesNotMatch(out, /没有 package\.json|不是插件目录|Cannot read properties/)
    assert.doesNotMatch(out, /声明自洽/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('compat-audit: 列入 bundles 的 file: 插件未声明 patch → 不报自洽', () => {
  const base = mkdtempSync(join(tmpdir(), 'govx-audit-'))
  const profile = join(base, 'profile')
  const pluginDir = join(base, 'plugin')
  mkdirSync(profile, { recursive: true })
  mkdirSync(pluginDir, { recursive: true })
  writeFileSync(join(pluginDir, 'package.json'), JSON.stringify({
    name: 'dsh-governance', version: '0.12.0'
  }), 'utf8')
  writeFileSync(join(profile, 'package.json'), JSON.stringify({
    name: 'dsh-profile-web',
    dependencies: { 'dsh-governance': `file:${pluginDir}` },
    dsh: { profile: { bundles: ['dsh-governance'] } }
  }), 'utf8')
  try {
    const r = spawnSync(process.execPath, [join(root, 'scripts', 'compat-audit.mjs'), '--profile', profile], {
      encoding: 'utf8',
      env: { ...process.env, DSH_HOME: base }
    })
    const out = `${r.stdout || ''}${r.stderr || ''}`
    assert.equal(r.status, 1, out)
    assert.match(out, /未声明 dsh\.bundle\.patch/)
    assert.match(out, /not-bundle/)
    assert.doesNotMatch(out, /声明自洽/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('compat-audit: bundles 是对象时不把 file: 漏声明报成自洽', () => {
  const base = mkdtempSync(join(tmpdir(), 'govx-audit-'))
  const profile = join(base, 'profile')
  const pluginDir = join(base, 'plugin')
  mkdirSync(profile, { recursive: true })
  mkdirSync(pluginDir, { recursive: true })
  writeFileSync(join(pluginDir, 'package.json'), JSON.stringify({
    name: 'dsh-governance', version: '0.12.0'
  }), 'utf8')
  writeFileSync(join(profile, 'package.json'), JSON.stringify({
    name: 'dsh-profile-web',
    dependencies: { 'dsh-governance': `file:${pluginDir}` },
    dsh: { profile: { bundles: { 'dsh-governance': true } } }
  }), 'utf8')
  try {
    const r = spawnSync(process.execPath, [join(root, 'scripts', 'compat-audit.mjs'), '--profile', profile], {
      encoding: 'utf8',
      env: { ...process.env, DSH_HOME: base }
    })
    const out = `${r.stdout || ''}${r.stderr || ''}`
    assert.equal(r.status, 1, out)
    assert.match(out, /必须是字符串数组/)
    assert.match(out, /实际为 object/)
    assert.doesNotMatch(out, /声明自洽/)
    assert.doesNotMatch(out, /is not a function/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('compat-audit: profile package.json 不是合法 JSON 时退出 1，不抛栈', () => {
  const base = mkdtempSync(join(tmpdir(), 'govx-audit-'))
  const profile = join(base, 'profile')
  mkdirSync(profile, { recursive: true })
  writeFileSync(join(profile, 'package.json'), '{ not json', 'utf8')
  try {
    const r = spawnSync(process.execPath, [join(root, 'scripts', 'compat-audit.mjs'), '--profile', profile], {
      encoding: 'utf8',
      env: { ...process.env, DSH_HOME: base }
    })
    const out = `${r.stdout || ''}${r.stderr || ''}`
    assert.equal(r.status, 1, out)
    assert.match(out, /profile 的 package\.json 不是合法 JSON/)
    assert.doesNotMatch(out, /at JSON\.parse/)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('profileBundleNames: 缺省是空名单，非字符串数组不是', () => {
  assert.deepEqual(profileBundleNames(undefined), { ok: true, names: [] })
  assert.deepEqual(profileBundleNames(['dsh-governance']), { ok: true, names: ['dsh-governance'] })
  for (const bad of [{ 'dsh-governance': true }, 'dsh-governance', null, 1]) {
    const parsed = profileBundleNames(bad)
    assert.equal(parsed.ok, false)
    assert.deepEqual(parsed.names, [])
    assert.match(parsed.error, /必须是字符串数组/)
  }
  const mixed = profileBundleNames(['dsh-governance', { name: 'other' }])
  assert.equal(mixed.ok, false)
  assert.match(mixed.error, /bundles\[1\]/)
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
