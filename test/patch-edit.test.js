import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync, readFileSync, lstatSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  editProfileText,
  parseIdBlocks,
  readPath,
  recommendationMet,
  previewProfileApply,
  applyProfileRecommendation,
} from '../lib/services/patch-edit.js'

const NESTED = `# 保留这段说明
- id: other
  enabled: true
  # 别动我
  note: stay

- id: mnemon
  storageScope: global
  runtimeMemory:
    bm25Recall: false
    extra: keep
  # 块尾注释
`

test('嵌套键按值比对，注释里的键名不算已配置', () => {
  const parsed = parseIdBlocks(NESTED + '\n# storageScope: workspaces\n')
  assert.equal(parsed.ok, true)
  const block = parsed.blocks.find((item) => item.id === 'mnemon')
  const recall = readPath(block.tree, 'runtimeMemory.bm25Recall')
  assert.equal(recall.found, true)
  assert.equal(recall.value, false)
  assert.equal(readPath(block.tree, 'storageScope').value, 'global')
  assert.equal(readPath(block.tree, 'memoryView').found, false)
  assert.equal(recommendationMet(false, true), false)
  assert.equal(recommendationMet({ mode: 'silent', trigger: 'spawn', extra: 1 }, { mode: 'silent', trigger: 'spawn' }), true)
})

test('写入只改推荐键，保留其它插件、注释和未点名的键', () => {
  const edited = editProfileText(NESTED, 'dsh-mnemon')
  assert.equal(edited.ok, true)
  assert.equal(edited.writable, true)
  assert.ok(edited.changes.some((change) => change.key === 'runtimeMemory.bm25Recall'))
  assert.match(edited.text, /# 保留这段说明/)
  assert.match(edited.text, /# 别动我/)
  assert.match(edited.text, /# 块尾注释/)
  assert.match(edited.text, /id: other/)
  assert.match(edited.text, /note: stay/)
  assert.match(edited.text, /extra: keep/)
  const again = parseIdBlocks(edited.text)
  const block = again.blocks.find((item) => item.id === 'mnemon')
  assert.equal(readPath(block.tree, 'runtimeMemory.bm25Recall').value, true)
  assert.equal(readPath(block.tree, 'runtimeMemory.inheritToSubagents').value, true)
  assert.equal(readPath(block.tree, 'storageScope').value, 'workspaces')
  assert.equal(readPath(block.tree, 'memoryView').value, 'default-three-tier')
  assert.equal(readPath(block.tree, 'idleReview.mode').value, 'silent')
  assert.equal(readPath(block.tree, 'runtimeMemory.extra').value, 'keep')
  const second = editProfileText(edited.text, 'dsh-mnemon')
  assert.equal(second.changes.length, 0)
})

test('不是 - id: 分段时拒绝整文件重写', () => {
  const edited = editProfileText('storageScope: workspaces\n', 'dsh-mnemon')
  assert.equal(edited.writable, false)
  assert.match(edited.message, /不会整文件重写/)
})

test('patch 里已有的看板键可以改，没有的键不会被造出来', () => {
  const text = '- id: taskboard\n  allowClaimFromLinkedRoots: false\n  note: keep\n'
  const edited = editProfileText(text, 'dsh-taskboard')
  assert.equal(edited.writable, true)
  assert.deepEqual(edited.changes.map((change) => change.key), ['allowClaimFromLinkedRoots'])
  assert.match(edited.text, /allowClaimFromLinkedRoots: true/)
  assert.match(edited.text, /note: keep/)
  assert.equal(edited.text.includes('isolation'), false)
  const absent = editProfileText('- id: other\n  keep: yes\n', 'dsh-taskboard')
  assert.equal(absent.writable, false)
  assert.match(absent.message, /不会为看板新造/)
})

test('推荐项不在 cordis.patch.yml 的插件不写 profile', () => {
  const edited = editProfileText('- id: gate\n  architecture: out-of-process\n', 'dsh-gate')
  assert.equal(edited.writable, false)
  assert.match(edited.message, /不会改 profile/)
})

test('profile 缺失、或目标是符号链接时不写入', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gov-patch-'))
  const prevHome = process.env.DSH_HOME
  const prevProfile = process.env.DSH_PROFILE_DIR
  process.env.DSH_HOME = dir
  delete process.env.DSH_PROFILE_DIR
  try {
    const missing = previewProfileApply('dsh-mnemon')
    assert.equal(missing.writable, false)
    assert.match(missing.message, /不会新建/)
    const profile = join(dir, 'profiles', 'web')
    mkdirSync(profile, { recursive: true })
    const real = join(profile, 'real.yml')
    writeFileSync(real, '- id: mnemon\n  storageScope: global\n')
    symlinkSync(real, join(profile, 'cordis.patch.yml'))
    assert.equal(lstatSync(join(profile, 'cordis.patch.yml')).isSymbolicLink(), true)
    const linked = applyProfileRecommendation('dsh-mnemon')
    assert.equal(linked.ok, false)
    assert.match(linked.message, /不是普通文件/)
    assert.equal(readFileSync(real, 'utf8').includes('storageScope: global'), true)
  } finally {
    if (prevHome == null) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    if (prevProfile == null) delete process.env.DSH_PROFILE_DIR
    else process.env.DSH_PROFILE_DIR = prevProfile
  }
})

test('确认后的写入落在普通文件上，并保留文件末尾换行', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gov-patch-ok-'))
  const prevProfile = process.env.DSH_PROFILE_DIR
  const profile = join(dir, 'web')
  mkdirSync(profile, { recursive: true })
  const file = join(profile, 'cordis.patch.yml')
  writeFileSync(file, '- id: streamfold\n  pinPrompt: false\n- id: other\n  keep: yes\n')
  process.env.DSH_PROFILE_DIR = profile
  try {
    const preview = previewProfileApply('dsh-streamfold')
    assert.equal(preview.writable, true)
    assert.equal(preview.changes.length, 1)
    assert.equal(preview.changes[0].before, false)
    assert.equal(preview.changes[0].after, true)
    const applied = applyProfileRecommendation('dsh-streamfold')
    assert.equal(applied.ok, true)
    assert.equal(applied.wrote, true)
    const text = readFileSync(file, 'utf8')
    assert.match(text, /pinPrompt: true/)
    assert.match(text, /keep: yes/)
    assert.equal(text.endsWith('\n'), true)
  } finally {
    if (prevProfile == null) delete process.env.DSH_PROFILE_DIR
    else process.env.DSH_PROFILE_DIR = prevProfile
  }
})
