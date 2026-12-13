/**
 * 回归测试：2026-12-13「派发整理任务失败 Not Found」根因。
 *
 * 现象：面板传工作区**标题**给 arch-dispatch，插件把同一标题原样塞进
 * taskboard POST /tasks，而 taskboard 只认规范 UUID → 404 Not Found。
 * 修法：按已解析根路径反查台账，拿规范 id 再派。
 *
 * 两件事被钉住：
 *  1. resolveTaskboardWorkspace 纯函数：标题/UUID/路径三种入参都能拿到同一条规范记录；
 *     重名标题（路径唯一）不误判；找不到就 null（fail-closed）。
 *  2. DOC_METHODS 的 4 种新 PKM 方法（PARA / Zettelkasten / ADR / Journal）
 *     也带齐 unit / index / breaks 三把尺子。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveTaskboardWorkspace } from '../lib/arch-board.js'
import { DOC_METHODS, isKnownMethod } from '../lib/scheme.mjs'

const RECORDS = [
  { id: '4300d086-c797-438c-b1e4-a8414cd7e106', title: 'work-flow', path: '/home/mirror/work-flow', present: true },
  { id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', title: 'notes', path: '/home/mirror/notes', present: true },
]

// ---------------------------------------------------------------- 规范 id 解析

test('resolveTaskboardWorkspace：传工作区标题 + 已解析路径 → 拿到规范 UUID 记录', () => {
  const rec = resolveTaskboardWorkspace('work-flow', '/home/mirror/work-flow', RECORDS)
  assert.ok(rec)
  assert.equal(rec.id, '4300d086-c797-438c-b1e4-a8414cd7e106')
  assert.equal(rec.title, 'work-flow')
})

test('resolveTaskboardWorkspace：传 UUID + 路径 → 同一条记录（幂等）', () => {
  const rec = resolveTaskboardWorkspace('4300d086-c797-438c-b1e4-a8414cd7e106', '/home/mirror/work-flow', RECORDS)
  assert.ok(rec)
  assert.equal(rec.id, '4300d086-c797-438c-b1e4-a8414cd7e106')
})

test('resolveTaskboardWorkspace：重名标题靠路径唯一消歧，不误判', () => {
  const dup = [...RECORDS, { id: 'ffffffff-0000-1111-2222-333333333333', title: 'work-flow', path: '/home/mirror/work-flow-2', present: true }]
  const rec = resolveTaskboardWorkspace('work-flow', '/home/mirror/work-flow-2', dup)
  assert.ok(rec)
  assert.equal(rec.id, 'ffffffff-0000-1111-2222-333333333333')
})

test('resolveTaskboardWorkspace：路径命中优先于标题，路径对得上就是它', () => {
  // 即使输入标题看起来是别的，只要解析出的路径唯一命中，就以路径为准（最可靠）
  const rec = resolveTaskboardWorkspace('某个标题', '/home/mirror/notes', RECORDS)
  assert.ok(rec)
  assert.equal(rec.id, 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee')
})

test('resolveTaskboardWorkspace：台账里没有 → null（fail-closed，不塞标题给 taskboard）', () => {
  assert.equal(resolveTaskboardWorkspace('不存在的区', '/tmp/none', RECORDS), null)
  assert.equal(resolveTaskboardWorkspace('work-flow', '/home/mirror/work-flow', []), null)
  assert.equal(resolveTaskboardWorkspace('work-flow', null, 'not-an-array'), null)
})

// ---------------------------------------------------------------- 新增 PKM 方法元数据

for (const id of ['para', 'zettelkasten', 'adr', 'journal']) {
  test(`DOC_METHODS 新方法 ${id}：认识且三把尺子齐全`, () => {
    assert.equal(isKnownMethod(id), true)
    const m = DOC_METHODS.find((x) => x.id === id)
    assert.ok(m, id + ' 不在 DOC_METHODS 里')
    assert.equal(typeof m.unit, 'string')
    assert.equal(typeof m.index, 'string')
    assert.equal(typeof m.breaks, 'string')
    assert.ok(m.unit.length > 0 && m.index.length > 0 && m.breaks.length > 0)
    assert.equal(typeof m.label, 'string')
    assert.equal(typeof m.hint, 'string')
  })
}
