/**
 * 注入审计：lib/injections.js 的 auditRepeated 纯函数。
 * 锁住「同主题重复注入」的诚实三态 + 注入体量分档（只给等级，不报 Token 数）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { auditRepeated, injectionBoard } from '../lib/injections.js'

const A = '全局 AGENTS.md'
const B = '项目 AGENTS.md'

test('auditRepeated：同主题落在两个可读源 → verdict=yes，列出重复主题', () => {
  const r = auditRepeated([
    { label: A, present: true, text: '# 全局\n三层分工：插件调 CLI，只调不实现。npm test 全绿。' },
    { label: B, present: true, text: '# 项目\n三层分工：判定层/触发层/执行层。npm test 必须全绿。' },
  ])
  assert.equal(r.verdict, 'yes')
  const ids = r.repeated.map((x) => x.id)
  assert.ok(ids.includes('three-layer'))
  assert.ok(ids.includes('test-green'))
  const three = r.repeated.find((x) => x.id === 'three-layer')
  assert.deepEqual(three.sources, [A, B])
})

test('auditRepeated：可读且无共同主题 → verdict=no，repeated 为空', () => {
  const r = auditRepeated([
    { label: A, present: true, text: '# 全局\n只放跨项目硬约束。' },
    { label: B, present: true, text: '# 项目\n这是 dsh-governance 插件开发仓库。' },
  ])
  assert.equal(r.verdict, 'no')
  assert.deepEqual(r.repeated, [])
})

test('auditRepeated：有源读不到 → verdict=possible，不编造 yes/no', () => {
  const r = auditRepeated([
    { label: A, present: true, text: '# 全局\n三层分工。' },
    { label: B, present: false, text: null },
  ])
  assert.equal(r.verdict, 'possible')
  // 只有一个可读源，够不成重复 → repeated 空，但整体仍是 possible
  assert.deepEqual(r.repeated, [])
})

test('auditRepeated：已确认重复 + 有源读不到 → verdict 仍是 yes（证据足够）', () => {
  const r = auditRepeated([
    { label: A, present: true, text: '三层分工。npm test 全绿。' },
    { label: B, present: true, text: '三层分工。npm test 全绿。' },
    { label: 'C', present: false, text: null },
  ])
  assert.equal(r.verdict, 'yes')
  assert.ok(r.repeated.length >= 2)
})

test('auditRepeated：注入体量按合计字节分档，只给等级不报数字/Token', () => {
  const light = auditRepeated([{ label: A, present: true, text: '短' }])
  assert.equal(light.budget.level, 'light')
  const medium = auditRepeated([{ label: A, present: true, text: 'x'.repeat(20000) }])
  assert.equal(medium.budget.level, 'medium')
  const heavy = auditRepeated([{ label: A, present: true, text: 'x'.repeat(60000) }])
  assert.equal(heavy.budget.level, 'heavy')
  // budget 只暴露等级字段，不给可换算的 Token 数 / 额度 / 百分比
  assert.deepEqual(Object.keys(light.budget), ['level'])
  // readBytes 是内部审计用量，只用于分档，不进 budget 展示面
  assert.equal('token' in light.budget, false)
  assert.equal('pct' in light.budget, false)
})

test('auditRepeated：空输入 → no / light，不崩', () => {
  const r = auditRepeated([])
  assert.equal(r.verdict, 'no')
  assert.deepEqual(r.repeated, [])
  assert.equal(r.budget.level, 'light')
  assert.equal(r.readBytes, 0)
})

test('auditRepeated：正文被截断（只读到开头）→ 不得报确定的 no', () => {
  // 锚点落在 8KB 之后时，截断文本里看不到它。报 no 等于「没读到」冒充「没有」。
  const r = auditRepeated([
    { label: A, present: true, text: 'x'.repeat(8192), truncated: true },
  ])
  assert.equal(r.verdict, 'possible')
  assert.equal(r.partial, 1)
})

test('auditRepeated：截断但有确认重复 → 仍是 yes，并记 partial', () => {
  const r = auditRepeated([
    { label: A, present: true, text: '三层分工。', truncated: true },
    { label: B, present: true, text: '三层分工。' },
  ])
  assert.equal(r.verdict, 'yes')
  assert.equal(r.partial, 1)
})

test('auditRepeated：别的领域同名单词不算重复（执行层 / 交付前 不得误命中）', () => {
  // docs-zmt 有自己的「知识层/执行层/协议层/记忆层」四层，还有「交付前自问」。
  // 这与插件的「判定层/触发层/执行层」三层分工、以及「交付动作需先验证」不是同一件事：
  // 单字词命中会把它们误报成重复注入，进而误导用户去删别人的项目协议。
  const r = auditRepeated([
    { label: '全局 AGENTS.md', present: true, text: '# 全局\n三层分工：判定层/触发层/执行层。交付动作前先验证。' },
    {
      label: '内容仓库 AGENTS.md',
      present: true,
      text: '# 内容仓库\n四层：知识层 / 执行层 / 协议层 / 记忆层。\n交付前自问：有没有不确定但没说的地方？',
    },
  ])
  assert.equal(r.verdict, 'no')
  assert.deepEqual(r.repeated, [])
})

test('auditRepeated：锚点组内关键词必须同现（只有判定层不足以算三层分工）', () => {
  const r = auditRepeated([
    { label: A, present: true, text: '三层分工：判定层/触发层/执行层。' },
    { label: B, present: true, text: '这里的判定层指的是别的意思。' },
  ])
  assert.equal(r.verdict, 'no')
})

test('auditRepeated：组内同现才命中（判定层 + 触发层 同现即可）', () => {
  const r = auditRepeated([
    { label: A, present: true, text: '三层分工：判定层/触发层/执行层。' },
    { label: B, present: true, text: '判定层是 CLI，触发层是插件，两者分工。' },
  ])
  assert.equal(r.verdict, 'yes')
  assert.ok(r.repeated.some((x) => x.id === 'three-layer'))
})

// ---------------------------------------------------------------------------
// injectionBoard：读真实文件（用临时 DSH_HOME 隔离，不碰本机 ~/.dsh）

function withDshHome(fn) {
  const prev = process.env.DSH_HOME
  const home = mkdtempSync(join(tmpdir(), 'inj-audit-'))
  process.env.DSH_HOME = home
  try { return fn(home) } finally {
    if (prev === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prev
    rmSync(home, { recursive: true, force: true })
  }
}

test('injectionBoard：同名工作区各读各的文件，不按 title 串成同一个', () => {
  // 曾用 workspaces.find(x => x.title === w.title) 反查原始路径：title 重名时
  // 永远命中第一条，第二个区的 AGENTS.md 根本没读，第一个被算两次。
  withDshHome((home) => {
    const a = join(home, 'ws-a')
    const b = join(home, 'ws-b')
    mkdirSync(a, { recursive: true })
    mkdirSync(b, { recursive: true })
    // 两个文件都含同一锚点，但字节数不同：readBytes 能分辨「读了几个文件」。
    writeFileSync(join(a, 'AGENTS.md'), '三层分工\n')
    writeFileSync(join(b, 'AGENTS.md'), '三层分工\n' + 'y'.repeat(4000))

    const board = injectionBoard({
      workspaces: [
        { id: 'a', title: '同名区', path: a, present: true },
        { id: 'b', title: '同名区', path: b, present: true },
      ],
    })
    const { readBytes, repeated } = board.audit
    // 两个区各自被读到：合计 = 两个文件字节和（全局 AGENTS.md 在隔离 home 里不存在）
    assert.equal(readBytes, Buffer.byteLength('三层分工\n') + Buffer.byteLength('三层分工\n' + 'y'.repeat(4000)))
    const three = repeated.find((r) => r.id === 'three-layer')
    assert.ok(three, '两个区都含锚点，应判为重复')
    assert.equal(three.sources.length, 2, '两个源都要出现（不能同一文件算两次）')
  })
})

test('injectionBoard：锚点在 8KB 之后的源 → verdict 不报确定的 no', () => {
  withDshHome((home) => {
    const a = join(home, 'ws-long')
    mkdirSync(a, { recursive: true })
    writeFileSync(join(a, 'AGENTS.md'), 'z'.repeat(9000) + '\n三层分工\n')
    const board = injectionBoard({
      workspaces: [{ id: 'a', title: '长文件区', path: a, present: true }],
    })
    assert.equal(board.audit.verdict, 'possible')
    assert.ok(board.audit.partial >= 1)
  })
})
