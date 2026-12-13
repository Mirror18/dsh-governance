/**
 * lib/verdicts.js 单元测试：覆盖「该问 / 不该问」两态与所有误伤面。
 * 全部在 os.tmpdir() 沙盒里造工作区，不读写真实区。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import {
  isFinalizeCall,
  readGates,
  verdictTimes,
  hasRecentPassingVerdict,
  evaluateVerify,
} from '../lib/verdicts.js'

function sandbox () {
  const dir = mkdtempSync(join(tmpdir(), 'gov-verdicts-'))
  return {
    dir,
    writeVerify (text) { writeFileSync(join(dir, 'VERIFY.md'), text) },
    addVerdict (name, body) {
      mkdirSync(join(dir, 'agent', 'verdicts'), { recursive: true })
      writeFileSync(join(dir, 'agent', 'verdicts', name), typeof body === 'string' ? body : JSON.stringify(body))
    },
    cleanup () { rmSync(dir, { recursive: true, force: true }) },
  }
}

const NOW = Date.UTC(2026, 11, 6, 12, 0, 0)

// ---------------------------------------------------------------- 触发判定

test('isFinalizeCall: git commit / push 触发', () => {
  assert.equal(isFinalizeCall('bash', { command: 'git commit -m "x"' }), true)
  assert.equal(isFinalizeCall('bash', { command: 'cd ~/work-flow && git push origin local' }), true)
  assert.equal(isFinalizeCall('bash', { command: 'git commit --amend --no-edit' }), true)
})

test('isFinalizeCall: git 只读命令不触发', () => {
  for (const cmd of ['git status --short', 'git diff', 'git log -3', 'git add -A', 'echo git commit']) {
    assert.equal(isFinalizeCall('bash', { command: cmd }), false, cmd)
  }
})

test('isFinalizeCall: 命令位置才触发（引号/回显/管道左侧不算）', () => {
  assert.equal(isFinalizeCall('bash', { command: 'grep "git commit" x.txt' }), false)
  assert.equal(isFinalizeCall('bash', { command: 'echo git commit' }), false)
  assert.equal(isFinalizeCall('bash', { command: '  git commit -m y' }), true, '行首空白仍是命令位置')
  assert.equal(isFinalizeCall('bash', { command: 'cd x;git commit -m y' }), true, '分隔符后是命令位置')
  assert.equal(isFinalizeCall('bash', { command: 'FOO=1 git commit -m y' }), true, '环境变量前缀')
  assert.equal(isFinalizeCall('bash', { command: 'dsh-gate audit' }), false, '门禁检验不是最终交付动作')
  assert.equal(isFinalizeCall('bash', { command: 'dsh-gate gate my-gate' }), false, '跑闸门不是最终交付动作')
  assert.equal(isFinalizeCall('bash', { command: 'env X=1 git push' }), true)
  assert.equal(isFinalizeCall('bash', { command: 'npm run git-push-helper' }), false, '名字相似不算')
})

test('isFinalizeCall: 非 shell 工具不触发', () => {
  assert.equal(isFinalizeCall('read', { file_path: '/x/y.md' }), false)
  assert.equal(isFinalizeCall('grep', { pattern: 'git commit' }), false)
  assert.equal(isFinalizeCall('taskboard_list', {}), false)
})

test('isFinalizeCall: taskboard_move 只有去 in_review 才算交付', () => {
  assert.equal(isFinalizeCall('taskboard_move', { id: 't-1', status: 'in_review' }), true)
  assert.equal(isFinalizeCall('taskboard_move', { id: 't-1', status: 'in_progress' }), false)
  assert.equal(isFinalizeCall('taskboard_move', { id: 't-1', status: 'done' }), false)
  assert.equal(isFinalizeCall('taskboard_execution_report', { summary: 'x' }), true)
})

test('isFinalizeCall: 参数缺失或非对象不抛错', () => {
  assert.equal(isFinalizeCall('bash', null), false)
  assert.equal(isFinalizeCall('bash', undefined), false)
  assert.equal(isFinalizeCall('bash', 'git commit'), false)
})

// ---------------------------------------------------------------- VERIFY.md 解析

test('readGates: 无 VERIFY.md 返回 null（未初始化）', () => {
  const s = sandbox()
  // 2026-12-06 起 readGates 统一到 lib/verify-md.mjs：默认返回 {}，
  // 「未初始化」用 nullIfAbsent 区分（行为不变，签名显式化）。
  try {
    assert.deepEqual(readGates(s.dir), {})
    assert.equal(readGates(s.dir, { nullIfAbsent: true }), null)
  } finally { s.cleanup() }
})

test('readGates: 解析 name: path 行，忽略标题与说明里的冒号', () => {
  const s = sandbox()
  try {
    s.writeVerify('# 验证\n\n说明: 本区判据见下\n\n## 闸门\n\ndocs-index-sync: scripts/docs-index-sync.mjs\nplugin-manifest: scripts/plugin-manifest.mjs\n')
    assert.deepEqual(readGates(s.dir), {
      'docs-index-sync': 'scripts/docs-index-sync.mjs',
      'plugin-manifest': 'scripts/plugin-manifest.mjs',
    })
  } finally { s.cleanup() }
})

test('readGates: 空文件返回空对象（已初始化但未声明）', () => {
  const s = sandbox()
  try { s.writeVerify(''); assert.deepEqual(readGates(s.dir), {}) } finally { s.cleanup() }
})

// ---------------------------------------------------------------- verdict 读取

/**
 * 造一份**合格** verdict（2026-12-06 加严后：光有 pass + startedAt 不算）。
 * 需要 VERIFY.md 声明闸门 + 闸门脚本真实存在，且 criteriaHash 等于当前脚本 hash。
 */
function addQualifiedVerdict (s, name, { startedAt, gate = 'my-gate', script = 'process.exit(0)\n', approved = true } = {}) {
  mkdirSync(join(s.dir, 'agent', 'gates'), { recursive: true })
  writeFileSync(join(s.dir, 'agent', 'gates', `${gate}.mjs`), script)
  writeFileSync(join(s.dir, 'VERIFY.md'), `## 闸门\n${gate}: agent/gates/${gate}.mjs\n`)
  const criteriaHash = createHash('sha256').update(script).digest('hex').slice(0, 16)
  // 安全评审 H2 之后，合格 verdict 还要求闸门脚本已人审（gate-approvals.json）。
  // 默认批准，「没审批记录就不算合格」这个洞由 security.test.js 的 H2 用例守。
  if (approved) {
    mkdirSync(join(s.dir, 'agent'), { recursive: true })
    writeFileSync(join(s.dir, 'agent', 'gate-approvals.json'),
      JSON.stringify({ [gate]: { hash: criteriaHash, approvedAt: startedAt || new Date().toISOString() } }))
  }
  s.addVerdict(name, { gate, criteriaHash, exit: 0, pass: true, startedAt })
}

test('verdictTimes: 只认「形状齐全 + 判据未失效」的合法 verdict', () => {
  const s = sandbox()
  try {
    addQualifiedVerdict(s, 'a.json', { startedAt: '2026-12-06T11:00:00.000Z' })
    s.addVerdict('b.json', { gate: 'my-gate', criteriaHash: 'a'.repeat(16), exit: 0, pass: false, startedAt: '2026-12-06T11:30:00.000Z' })
    s.addVerdict('c.json', { gate: 'my-gate', criteriaHash: 'b'.repeat(16), exit: 0, pass: true, startedAt: 'not-a-date' })
    s.addVerdict('d.json', '{ 坏 json')
    s.addVerdict('notes.txt', { pass: true, startedAt: '2026-12-06T11:00:00.000Z' })
    assert.deepEqual(verdictTimes(s.dir), [Date.parse('2026-12-06T11:00:00.000Z')])
  } finally { s.cleanup() }
})

test('verdictTimes: 手写 pass+startedAt 不再算合格（H1 回归锚点）', () => {
  const s = sandbox()
  try {
    s.writeVerify('## 闸门\nmy-gate: agent/gates/my-gate.mjs\n')
    // 只有这两个字段 —— 修复前就能把整个闭环关掉。
    s.addVerdict('fake.json', { pass: true, startedAt: '2026-12-06T11:00:00.000Z' })
    assert.deepEqual(verdictTimes(s.dir), [])
  } finally { s.cleanup() }
})

test('verdictTimes: 目录不存在返回空数组', () => {
  const s = sandbox()
  try { assert.deepEqual(verdictTimes(s.dir), []) } finally { s.cleanup() }
})

test('hasRecentPassingVerdict: 窗口内真、窗口外假、未来时间戳不算', () => {
  const s = sandbox()
  try {
    addQualifiedVerdict(s, 'old.json', { startedAt: '2026-12-06T05:00:00.000Z' })
    const six = 6 * 3600 * 1000
    assert.equal(hasRecentPassingVerdict(s.dir, NOW, six), false, '7 小时前不算')
    addQualifiedVerdict(s, 'new.json', { startedAt: '2026-12-06T11:50:00.000Z' })
    assert.equal(hasRecentPassingVerdict(s.dir, NOW, six), true, '10 分钟前算')
    const s2 = sandbox()
    try {
      addQualifiedVerdict(s2, 'future.json', { startedAt: '2026-12-06T20:00:00.000Z' })
      assert.equal(hasRecentPassingVerdict(s2.dir, NOW, six), false, '未来时间戳不算')
    } finally { s2.cleanup() }
  } finally { s.cleanup() }
})

// ---------------------------------------------------------------- 总闸：evaluateVerify

const base = { toolName: 'bash', args: { command: 'git commit -m x' }, now: NOW, verifyEnabled: true }

test('开关关闭时不判定任何情形', () => {
  const s = sandbox()
  try {
    assert.equal(evaluateVerify({ ...base, root: s.dir, verifyEnabled: false }), undefined)
  } finally { s.cleanup() }
})

test('非交付动作不问（只读工具不该被打扰）', () => {
  const s = sandbox()
  try {
    const d = evaluateVerify({ ...base, args: { command: 'git status' }, root: s.dir })
    assert.equal(d, undefined)
  } finally { s.cleanup() }
})

test('拿不到工作区路径时不判定（宁漏勿误伤）', () => {
  const s = sandbox()
  try {
    assert.equal(evaluateVerify({ ...base, root: undefined }), undefined)
    assert.equal(evaluateVerify({ ...base, root: '' }), undefined)
    assert.equal(evaluateVerify({ ...base, root: join(s.dir, '不存在') }), undefined)
  } finally { s.cleanup() }
})

test('未初始化：有交付动作 + 无 VERIFY.md → ask 并提示 dsh-gate init', () => {
  const s = sandbox()
  try {
    const d = evaluateVerify({ ...base, root: s.dir })
    assert.equal(d.kind, 'ask')
    assert.match(d.reason, /VERIFY\.md/)
    assert.match(d.reason, /dsh-gate init/)
  } finally { s.cleanup() }
})

test('已初始化且近期有合格 verdict → 不问', () => {
  const s = sandbox()
  try {
    addQualifiedVerdict(s, 'v.json', { startedAt: '2026-12-06T11:30:00.000Z' })
    assert.equal(evaluateVerify({ ...base, root: s.dir }), undefined)
  } finally { s.cleanup() }
})

test('已初始化但只有手写 verdict（形状不全）→ 仍 ask（H1 在总闸上的回归锚点）', () => {
  const s = sandbox()
  try {
    s.writeVerify('## 闸门\nmy-gate: agent/gates/my-gate.mjs\n')
    s.addVerdict('fake.json', { pass: true, startedAt: '2026-12-06T11:30:00.000Z' })
    const d = evaluateVerify({ ...base, root: s.dir })
    assert.equal(d.kind, 'ask')
  } finally { s.cleanup() }
})

test('已初始化但无近期 verdict（含只有 FAIL）→ ask 并提示跑闸', () => {
  const s = sandbox()
  try {
    s.writeVerify('## 闸门\nmy-gate: agent/gates/my-gate.mjs\n')
    s.addVerdict('fail.json', { gate: 'my-gate', criteriaHash: 'c'.repeat(16), exit: 1, pass: false, startedAt: '2026-12-06T11:30:00.000Z' })
    const d = evaluateVerify({ ...base, root: s.dir })
    assert.equal(d.kind, 'ask')
    assert.match(d.reason, /dsh-gate gate/)
    assert.match(d.displayReason, /verdict/)
  } finally { s.cleanup() }
})

test('S1 空骨架：有 VERIFY.md 但零真实闸门 → ask 提示补闸门声明，而非去跑闸', () => {
  const s = sandbox()
  try {
    // 只有标题/说明，没有任何 name: path.mjs 闸门行
    s.writeVerify('# 本区验证契约\n\n（闸门尚未声明）\n')
    const d = evaluateVerify({ ...base, root: s.dir })
    assert.equal(d.kind, 'ask')
    assert.match(d.reason, /闸门/)
    // 关键：不再发「去跑闸」的无解 ask——零闸门时根本无闸可跑
    assert.doesNotMatch(d.reason, /dsh-gate gate <name>/)
    assert.match(d.reason, /VERIFY\.md/)
  } finally { s.cleanup() }
})

test('verdictMaxAgeMs 可调：把窗口设为 0 则永远视为过期', () => {
  const s = sandbox()
  try {
    addQualifiedVerdict(s, 'v.json', { startedAt: '2026-12-06T11:59:59.000Z' })
    assert.notEqual(evaluateVerify({ ...base, root: s.dir, verdictMaxAgeMs: 0 }), undefined)
  } finally { s.cleanup() }
})

test('ask 决策形状与既有 policy 一致（kind/reason/displayReason）', () => {
  const s = sandbox()
  try {
    const d = evaluateVerify({ ...base, root: s.dir })
    assert.deepEqual(Object.keys(d).sort(), ['displayReason', 'kind', 'reason'])
  } finally { s.cleanup() }
})
