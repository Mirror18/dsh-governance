import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fingerprint, fingerprintLine } from '../lib/fingerprint.js'
import { DEFAULT_ARCH } from '../lib/global-arch.js'

// m02023：知识库都有目录分级，模板改成「各知识库认同的通用型架构」，
// 只要排查到符合的目录信息即可识别，要求不必严格；用户会自己继续创建记录。
// 这里验收：①纯只读零写盘 ②声明永远优先 ③宽松 best guess ④边界与反证。

function tempRoot () {
  return mkdtempSync(join(tmpdir(), 'gov-fp-'))
}

const RULES = DEFAULT_ARCH.fingerprints

test('fingerprint: Diátaxis 四象限目录 → 识别 diataxis（strong）', () => {
  const root = tempRoot()
  try {
    for (const d of ['教程', '操作指南', '参考', '解释']) mkdirSync(join(root, 'docs', d), { recursive: true })
    writeFileSync(join(root, 'docs', 'README.md'), '# x')
    const fp = fingerprint(root, { rules: RULES, declared: 'diataxis' })
    assert.equal(fp.ok, true)
    assert.equal(fp.inferred, 'diataxis')
    assert.equal(fp.confidence, 'strong')
    assert.equal(fp.mismatch, false)
    assert.ok(fp.evidence.some((e) => e.kind === 'dir' && e.method === 'diataxis'))
    assert.ok(fp.structure.some((d) => d.includes('教程')))
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('fingerprint: KCS 工作台/契约/脚本 → 识别 kcs', () => {
  const root = tempRoot()
  try {
    mkdirSync(join(root, '工作台', '契约'), { recursive: true })
    mkdirSync(join(root, '工作台', '脚本'), { recursive: true })
    writeFileSync(join(root, '工作台', '契约', 'quality-gates.json'), '{}')
    writeFileSync(join(root, '工作台', '脚本', 'check.mjs'), '')
    const fp = fingerprint(root, { rules: RULES })
    assert.equal(fp.inferred, 'kcs')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('fingerprint: 故事圣经/伏笔/状态/章节 → 识别 story-bible', () => {
  const root = tempRoot()
  try {
    for (const d of ['00-故事圣经', '02-正文', '03-状态', '05-素材']) mkdirSync(join(root, d), { recursive: true })
    writeFileSync(join(root, '00-故事圣经', '伏笔总表.md'), '# x')
    const fp = fingerprint(root, { rules: RULES })
    assert.equal(fp.inferred, 'story-bible')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('fingerprint: 只排查到少量目录也给 best guess（weak，不返回 null）', () => {
  const root = tempRoot()
  try {
    mkdirSync(join(root, 'scripts'), { recursive: true })
    writeFileSync(join(root, 'deploy.sh'), '')
    const fp = fingerprint(root, { rules: RULES })
    assert.equal(fp.ok, true)
    assert.equal(typeof fp.inferred, 'string', '放宽后必须给一个 best guess')
    assert.ok(['sop', 'freeform', 'code-as-truth'].includes(fp.inferred))
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('fingerprint: 声明与识别不一致 → mismatch=true，但绝不改写声明', () => {
  const root = tempRoot()
  try {
    for (const d of ['教程', '操作指南', '参考', '解释']) mkdirSync(join(root, 'docs', d), { recursive: true })
    const before = { declared: 'kcs' }
    const fp = fingerprint(root, { rules: RULES, declared: 'kcs' })
    assert.equal(fp.inferred, 'diataxis')
    assert.equal(fp.mismatch, true)
    assert.equal(fp.declared, 'kcs', '声明必须原样保留，指纹不改写')
    assert.deepEqual(before, { declared: 'kcs' })
    // 不写盘：工作区里不应多出任何文件
    assert.equal(existsSync(join(root, 'agent')), false)
    assert.equal(existsSync(join(root, 'fingerprint.json')), false)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('fingerprint: 英文别名（how-to/reference/explanation）同样命中 diataxis', () => {
  const root = tempRoot()
  try {
    for (const d of ['tutorial', 'how-to', 'reference', 'explanation']) mkdirSync(join(root, 'docs', d), { recursive: true })
    const fp = fingerprint(root, { rules: RULES })
    assert.equal(fp.inferred, 'diataxis')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('fingerprint: 目录只归给「最具体关键字」的方法，避免 操作指南 双计', () => {
  const root = tempRoot()
  try {
    mkdirSync(join(root, 'docs', '操作指南'), { recursive: true })
    const fp = fingerprint(root, { rules: RULES })
    const diataxis = fp.candidates.find((c) => c.method === 'diataxis')
    const sop = fp.candidates.find((c) => c.method === 'sop')
    assert.ok(diataxis && diataxis.hitDirs.some((d) => d.endsWith('操作指南')))
    assert.ok(!sop || !sop.hitDirs.some((d) => d.endsWith('操作指南')), '不能被 sop 的「操作」重复命中')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('fingerprint: 规则越界特征被忽略并记 problem，不崩、不影响其它规则', () => {
  const root = tempRoot()
  try {
    mkdirSync(join(root, 'docs', '教程'), { recursive: true })
    const badRules = [{ method: 'diataxis', label: 'D', dirs: ['教程'], files: ['../../etc/passwd'], minHits: 1 }]
    const fp = fingerprint(root, { rules: badRules })
    assert.equal(fp.inferred, 'diataxis')
    assert.ok(fp.problems.some((p) => /越界/.test(p)))
    assert.equal(fp.evidence.some((e) => e.path && e.path.includes('etc/passwd')), false)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('fingerprint: 工作区根无效 / 无规则 → 安全跳过，不抛', () => {
  assert.equal(fingerprint('/definitely/not/here', { rules: RULES }).ok, false)
  const root = tempRoot()
  try {
    const fp = fingerprint(root, { rules: [] })
    assert.equal(fp.ok, true)
    assert.equal(fp.inferred, null)
    assert.match(fp.note, /没有配置|跳过体检/)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('fingerprintLine: mismatch 文案提示核对，正常文案提示一致', () => {
  assert.match(fingerprintLine({ ok: true, mismatch: true, declared: 'kcs', inferred: 'diataxis' }), /建议核对/)
  assert.match(fingerprintLine({ ok: true, mismatch: false, inferred: 'diataxis' }), /与声明一致/)
})
