/**
 * 方案层单测（2026-12-06 纠偏后）。
 *
 * 这一版测的是**两段不能混**的东西：
 *  - 共享层（SHARED）：记忆体 / Wiki 规则 / CLI / 看板 / 联网检索，只读、不可写、不参与合并；
 *  - 项目层（docs）：每个项目自己声明「文档按哪套知识库方法搭、入口在哪」。
 *
 * 上一版把 verification/planning/memory 做成每区可勾选的能力，是错的：
 * 那是共享设施，勾了也关不掉，关了也还在。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  DOC_METHODS,
  PROJECT_SCHEME_REL,
  SHARED,
  checkDocs,
  checkShared,
  isKnownMethod,
  readPresets,
  resolveGates,
  resolveScheme,
  writeProjectScheme,
} from '../lib/scheme.mjs'

let home
let root
const initial = process.env.DSH_HOME

function writeGlobal (body) {
  const dir = join(home, 'dsh-governance', 'schemes')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'default.json'), JSON.stringify(body, null, 2))
}

function writePreset (name, body) {
  const dir = join(home, 'dsh-governance', 'schemes', 'presets')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, name + '.json'), JSON.stringify(body, null, 2))
}

function writeProject (body) {
  mkdirSync(join(root, 'agent'), { recursive: true })
  writeFileSync(join(root, 'agent', 'workflow.json'), JSON.stringify(body, null, 2))
}

function readProject () {
  return JSON.parse(readFileSync(join(root, 'agent', 'workflow.json'), 'utf8'))
}

test.beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'gov-home-'))
  root = mkdtempSync(join(tmpdir(), 'gov-ws-'))
  process.env.DSH_HOME = home
})

test.afterEach(() => {
  if (initial === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = initial
  rmSync(home, { recursive: true, force: true })
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------- 共享层

test('共享层是固定的五项，且都不参与三层合并', () => {
  const ids = SHARED.map((s) => s.id)
  assert.deepEqual(ids, ['memory', 'wiki', 'cli', 'taskboard', 'web-search'])
  writeGlobal({ version: 1, capabilities: { verification: { enabled: true } } })
  const resolved = resolveScheme(root)
  // 旧形状里的 capabilities 不再被认——共享层没有「本区开关」。
  assert.equal(resolved.docs?.method ?? null, null)
  assert.equal('capabilities' in resolved, false)
})

test('checkShared 返回在位/缺失，不写盘', () => {
  const shared = checkShared()
  assert.equal(shared.length, 5)
  for (const item of shared) {
    assert.equal(typeof item.ok, 'boolean')
    assert.equal(typeof item.label, 'string')
  }
  // web-search 是宿主内置工具，恒为在位。
  assert.equal(shared.find((s) => s.id === 'web-search').ok, true)
  assert.equal(existsSync(join(root, PROJECT_SCHEME_REL)), false)
})

// ---------------------------------------------------------------- 项目层：文档方法

test('方法枚举齐备且 isKnownMethod 只认枚举内', () => {
  assert.ok(DOC_METHODS.length >= 5)
  assert.equal(isKnownMethod('diataxis'), true)
  assert.equal(isKnownMethod('nope'), false)
})

test('三层合并：全局方法 ← 预设 ← 项目', () => {
  writeGlobal({ version: 1, docs: { method: 'freeform' } })
  writePreset('kcs-ish', { version: 1, docs: { method: 'kcs' } })

  // 只有全局
  assert.equal(resolveScheme(root).docs.method, 'freeform')
  assert.equal(resolveScheme(root).docsSource, 'global')

  // 项目套用预设 → 预设覆盖全局
  writeProject({ version: 1, scheme: 'kcs-ish' })
  let resolved = resolveScheme(root)
  assert.equal(resolved.docs.method, 'kcs')
  assert.equal(resolved.docsSource, 'preset:kcs-ish')

  // 项目自己写方法 → 覆盖预设
  writeProject({ version: 1, scheme: 'kcs-ish', docs: { method: 'sop', entry: 'README.md' } })
  resolved = resolveScheme(root)
  assert.equal(resolved.docs.method, 'sop')
  assert.equal(resolved.docs.entry, 'README.md')
  assert.equal(resolved.docsSource, 'project')
})

test('没声明方法 → method 为 null，不算欠账但会提示「还没定」', () => {
  const resolved = resolveScheme(root)
  assert.equal(resolved.docs.method, null)
  assert.equal(resolved.docsSource, 'undeclared')
  const check = checkDocs(root, resolved)
  assert.ok(check.issues.some((i) => i.includes('还没声明')))
})

test('入口文件不存在 → 真欠账；存在 → 通过', () => {
  // 这条用例只管「入口」这一路：把默认闸门全移除，免得更下的闸门欠账混进 issues。
  const docs = { method: 'sop', entry: 'docs/README.md', gates: { remove: ['docs-index-sync', 'verdict-reflow'] } }
  writeProject({ version: 1, docs })
  let check = checkDocs(root, resolveScheme(root))
  assert.equal(check.entry.ok, false)
  assert.ok(check.issues.some((i) => i.includes('不存在')))

  mkdirSync(join(root, 'docs'), { recursive: true })
  writeFileSync(join(root, 'docs', 'README.md'), '# hi\n')
  check = checkDocs(root, resolveScheme(root))
  assert.equal(check.entry.ok, true)
  assert.deepEqual(check.issues, [], '入口有效且没有闸门欠账时，不该有欠账')
})

test('入口越出工作区根 → 拒绝（不做「指向区外」的入口）', () => {
  writeProject({ version: 1, docs: { method: 'sop', entry: '/etc/passwd' } })
  const check = checkDocs(root, resolveScheme(root))
  assert.equal(check.entry.ok, false)
  assert.match(check.entry.detail, /本工作区内的相对路径/)
})

test('坏的项目文件退化为全局层并记 problem', () => {
  writeGlobal({ version: 1, docs: { method: 'kcs' } })
  mkdirSync(join(root, 'agent'), { recursive: true })
  writeFileSync(join(root, 'agent', 'workflow.json'), '{not json')
  const resolved = resolveScheme(root)
  assert.equal(resolved.projectBroken, true)
  assert.equal(resolved.docs.method, 'kcs')
  assert.ok(resolved.problems.some((p) => p.includes('不是合法 JSON')))
})

test('指名了不存在的预设 → 忽略并记 problem', () => {
  writeGlobal({ version: 1, docs: { method: 'kcs' } })
  writeProject({ version: 1, scheme: 'ghost' })
  const resolved = resolveScheme(root)
  assert.equal(resolved.docs.method, 'kcs')
  assert.ok(resolved.problems.some((p) => p.includes('ghost')))
})

test('readPresets 跳过坏文件，不拖垮其余预设', () => {
  writePreset('good', { version: 1, docs: { method: 'sop' } })
  mkdirSync(join(home, 'dsh-governance', 'schemes', 'presets'), { recursive: true })
  writeFileSync(join(home, 'dsh-governance', 'schemes', 'presets', 'bad.json'), '{oops')
  const presets = readPresets()
  assert.equal(presets.find((p) => p.name === 'good').docs.method, 'sop')
  assert.match(presets.find((p) => p.name === 'bad').error, /JSON/)
})

// ---------------------------------------------------------------- 写盘围栏

test('写 docs.method：只写枚举内的方法', () => {
  const ok = writeProjectScheme({ root, patch: { docs: { method: 'diataxis' } } })
  assert.equal(ok.ok, true)
  assert.equal(readProject().docs.method, 'diataxis')
})

test('写未知方法 → 拒绝，且盘上不变', () => {
  writeProjectScheme({ root, patch: { docs: { method: 'kcs' } } })
  const before = readFileSync(join(root, 'agent', 'workflow.json'), 'utf8')
  const bad = writeProjectScheme({ root, patch: { docs: { method: 'whatever' } } })
  assert.equal(bad.ok, false)
  assert.match(bad.message, /未知文档方法/)
  assert.equal(readFileSync(join(root, 'agent', 'workflow.json'), 'utf8'), before)
})

test('共享层不可写：patch 里带 capabilities 被忽略', () => {
  writeProjectScheme({ root, patch: { docs: { method: 'kcs' } } })
  writeProjectScheme({ root, patch: { capabilities: { verification: { enabled: false } } } })
  assert.equal('capabilities' in readProject(), false)
})

test('未知 docs 键 → 拒绝', () => {
  const r = writeProjectScheme({ root, patch: { docs: { bogus: 'x' } } })
  assert.equal(r.ok, false)
  assert.match(r.message, /未知 docs 键/)
})

test('method 传 null → 清掉（回到继承全局）', () => {
  writeProjectScheme({ root, patch: { docs: { method: 'kcs' } } })
  writeProjectScheme({ root, patch: { docs: { method: null } } })
  assert.equal('docs' in readProject(), false)
})

test('非绝对路径 / 不存在根 → 拒绝', () => {
  assert.equal(writeProjectScheme({ root: 'agent', patch: {} }).ok, false)
  assert.equal(writeProjectScheme({ root: join(root, 'nope'), patch: {} }).ok, false)
})

test('agent 目录是指向区外的软链接 → 拒绝写入', () => {
  const outside = mkdtempSync(join(tmpdir(), 'gov-out-'))
  try {
    mkdirSync(join(root, 'agent'), { recursive: true })
    rmSync(join(root, 'agent'), { recursive: true, force: true })
    // 造软链接需要先删掉实体目录
    symlinkSync(outside, join(root, 'agent'))
    const r = writeProjectScheme({ root, patch: { docs: { method: 'kcs' } } })
    assert.equal(r.ok, false)
    assert.match(r.message, /越出工作区根/)
    assert.equal(existsSync(join(outside, 'workflow.json')), false)
  } finally {
    rmSync(outside, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------- 方法元数据与默认闸门

test('每种文档方法都带 unit / index / breaks 三把尺子', () => {
  assert.equal(DOC_METHODS.length, 10)
  for (const method of DOC_METHODS) {
    assert.equal(typeof method.unit, 'string', method.id + ' 缺 unit')
    assert.equal(typeof method.index, 'string', method.id + ' 缺 index')
    assert.equal(typeof method.breaks, 'string', method.id + ' 缺 breaks')
    assert.ok(method.unit.length > 0 && method.index.length > 0 && method.breaks.length > 0, method.id + ' 三把尺子不能为空')
  }
})

test('默认闸门来自全局结构，项目只能增删', () => {
  const base = resolveScheme(root)
  const names = base.gates.effective.map((g) => g.name)
  assert.ok(names.includes('docs-index-sync'))
  assert.ok(names.includes('verdict-reflow'))
  assert.equal(base.gates.effective.every((g) => g.source === 'default'), true)

  // 项目移除一个、新增一个
  writeProject({
    docs: {
      method: 'kcs',
      gates: {
        remove: ['verdict-reflow'],
        add: [{ name: 'my-gate', script: 'agent/gates/my-gate.mjs', why: '本区自己的判据' }],
      },
    },
  })
  const after = resolveScheme(root)
  const afterNames = after.gates.effective.map((g) => g.name)
  assert.ok(!afterNames.includes('verdict-reflow'), '移除应生效')
  assert.ok(afterNames.includes('docs-index-sync'), '未动的默认闸门仍在')
  assert.ok(afterNames.includes('my-gate'), '新增应生效')
  assert.equal(after.gates.effective.find((g) => g.name === 'my-gate').source, 'project')
})

test('移除不存在的默认闸门 → 记 problem 但不炸', () => {
  writeProject({ docs: { gates: { remove: ['并没有这个闸'] } } })
  const r = resolveScheme(root)
  assert.ok(r.problems.some((p) => /不在默认清单里/.test(p)))
  assert.equal(r.gates.effective.length, 2)
})

test('写 docs.gates：非法条目被拒、合法条目落盘', () => {
  const bad = writeProjectScheme({ root, patch: { docs: { gates: { add: [{ name: 'x', script: '/etc/passwd.mjs' }] } } } })
  assert.equal(bad.ok, false)
  assert.match(bad.message, /不合法/)

  const bad2 = writeProjectScheme({ root, patch: { docs: { gates: { add: [{ name: 'x', script: 'agent/../../etc/x.mjs' }] } } } })
  assert.equal(bad2.ok, false)

  const ok = writeProjectScheme({
    root,
    patch: { docs: { gates: { add: [{ name: 'mine', script: 'agent/gates/mine.mjs' }] } } },
  })
  assert.equal(ok.ok, true)
  const written = JSON.parse(readFileSync(join(root, 'agent', 'workflow.json'), 'utf8'))
  assert.deepEqual(written.docs.gates.add, [{ name: 'mine', script: 'agent/gates/mine.mjs' }])

  // 清空 → 键消失（回到纯默认结构）
  const cleared = writeProjectScheme({ root, patch: { docs: { gates: { add: [], remove: [] } } } })
  assert.equal(cleared.ok, true)
  const after = JSON.parse(readFileSync(join(root, 'agent', 'workflow.json'), 'utf8'))
  // docs 清空后整段被删掉（不发空壳），等价于「完全回到全局默认结构」。
  assert.equal((after.docs || {}).gates, undefined)
})

// ---------------------------------------------------------------- L3（安全评审）

test('L3：生效闸门清单里的脚本不存在 → 算欠账（docs.gates 不能只是声明）', () => {
  writeGlobal({ docs: { method: 'diataxis' } })
  // 默认结构里的 docs-index-sync 指向 agent/gates/docs-index-sync.mjs，这里故意不建。
  writeProject({ docs: { method: 'diataxis' } })

  const resolved = resolveScheme(root)
  const check = checkDocs(root, resolved)
  assert.equal(resolved.gates.effective.length, 2, '默认结构两条')
  const names = (check.gates || []).map((g) => g.name)
  assert.deepEqual(names.sort(), ['docs-index-sync', 'verdict-reflow'])
  for (const g of check.gates) assert.equal(g.ok, false, `${g.name} 脚本不存在，必须判不通过`)
  assert.ok(check.issues.some((i) => i.includes('脚本不存在')), '欠账里要出现「脚本不存在」')
})

test('L3：脚本存在但 VERIFY.md 没声明 → 仍算欠账（它永远不会被跑）', () => {
  writeGlobal({ docs: { method: 'diataxis' } })
  mkdirSync(join(root, 'agent', 'gates'), { recursive: true })
  writeFileSync(join(root, 'agent', 'gates', 'docs-index-sync.mjs'), 'process.exit(0)\n')
  writeFileSync(join(root, 'agent', 'gates', 'verdict-reflow.mjs'), 'process.exit(0)\n')
  writeFileSync(join(root, 'VERIFY.md'), '# V\n')
  writeProject({ docs: { method: 'diataxis' } })

  const check = checkDocs(root, resolveScheme(root))
  assert.ok(check.issues.some((i) => i.includes('VERIFY.md 里没有声明')), '未声明进 VERIFY.md 要报出来')
})

test('L3：脚本存在且 VERIFY.md 已声明 → 通过（修复不能把所有区都判红）', () => {
  writeGlobal({ docs: { method: 'diataxis' } })
  mkdirSync(join(root, 'agent', 'gates'), { recursive: true })
  writeFileSync(join(root, 'agent', 'gates', 'docs-index-sync.mjs'), 'process.exit(0)\n')
  writeFileSync(join(root, 'agent', 'gates', 'verdict-reflow.mjs'), 'process.exit(0)\n')
  writeFileSync(join(root, 'VERIFY.md'),
    '# V\n\ndocs-index-sync: agent/gates/docs-index-sync.mjs\nverdict-reflow: agent/gates/verdict-reflow.mjs\n')
  writeProject({ docs: { method: 'diataxis' } })

  const check = checkDocs(root, resolveScheme(root))
  assert.equal(check.gates.length, 2)
  for (const g of check.gates) assert.equal(g.ok, true, `${g.name} 应通过：${g.detail}`)
  assert.equal(check.issues.filter((i) => i.includes('闸门')).length, 0)
})

test('L3：VERIFY.md 里的清单外闸门 → 只提示不判欠账', () => {
  writeGlobal({ docs: { method: 'diataxis' } })
  mkdirSync(join(root, 'agent', 'gates'), { recursive: true })
  writeFileSync(join(root, 'agent', 'gates', 'extra.mjs'), 'process.exit(0)\n')
  writeFileSync(join(root, 'VERIFY.md'), '# V\nextra: agent/gates/extra.mjs\n')
  writeProject({ docs: { method: 'diataxis' } })

  const check = checkDocs(root, resolveScheme(root))
  assert.ok(check.gateNotes.some((n) => n.includes('extra')), '清单外闸门要出现在提示里')
})
