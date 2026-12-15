/**
 * lib/posture.js 单元测试：never 审批策略下的三 posture（概念宪法 §1 R1–R3）。
 * 先写测试跑 RED，再实现转 GREEN。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolvePosture, adaptDecisionForPosture, POSTURES, POSTURE_INFO } from '../lib/posture.js'

// ---------------------------------------------------------------- resolvePosture

test('resolvePosture: ask/auto-review 等非 never 策略一律 cooperative', () => {
  for (const policy of ['ask', 'auto-review', undefined, null, '', 'unknown']) {
    assert.equal(resolvePosture({ policy, canAutoGate: true }), 'cooperative', String(policy))
    assert.equal(resolvePosture({ policy, canAutoGate: false }), 'cooperative', String(policy))
  }
})

test('resolvePosture: never + 有可跑闸门 → deterministic', () => {
  assert.equal(resolvePosture({ policy: 'never', canAutoGate: true }), 'deterministic')
})

test('resolvePosture: never + 无可跑闸门 → unsupported', () => {
  assert.equal(resolvePosture({ policy: 'never', canAutoGate: false }), 'unsupported')
  assert.equal(resolvePosture({ policy: 'never' }), 'unsupported')
})

test('POSTURES 常量枚举三态', () => {
  assert.deepEqual([...POSTURES].sort(), ['cooperative', 'deterministic', 'unsupported'])
})

// ---------------------------------------------------------------- adaptDecisionForPosture

const ask = { kind: 'ask', reason: '跑闸', displayReason: '治理环：跑闸' }

test('adaptDecisionForPosture: 非 ask 决策原样返回', () => {
  assert.equal(adaptDecisionForPosture(undefined, 'deterministic'), undefined)
  const allow = { kind: 'allow' }
  assert.equal(adaptDecisionForPosture(allow, 'deterministic'), allow)
})

test('adaptDecisionForPosture: cooperative 下 ask 原样（回归：ask 策略行为不变）', () => {
  assert.equal(adaptDecisionForPosture(ask, 'cooperative'), ask)
  assert.equal(adaptDecisionForPosture(ask, undefined), ask)
  assert.equal(adaptDecisionForPosture(ask, 'unknown'), ask)
})

test('adaptDecisionForPosture: deterministic 下 ask 变 auto-gate，不阻断、无 approve', () => {
  const d = adaptDecisionForPosture(ask, 'deterministic')
  assert.equal(d.kind, 'auto-gate')
  assert.equal(d.approve, undefined, 'R2：绝不调用 approve')
  assert.match(d.reason, /never/)
  assert.match(d.reason, /自动/)
  assert.ok(d.displayReason, '给人看的短文案')
  // 保留原 ask 的理由，红灯上报时原样带出
  assert.match(d.reason, /跑闸/)
})

test('adaptDecisionForPosture: unsupported 下 ask 变 pass-flag，带标记不阻断', () => {
  const d = adaptDecisionForPosture(ask, 'unsupported')
  assert.equal(d.kind, 'pass-flag')
  assert.equal(d.flag, 'verification: unsupported-never')
  assert.match(d.reason, /never/)
  assert.ok(d.displayReason)
})

test('adaptDecisionForPosture: 三种 posture 输出 kind 互不相同', () => {
  const kinds = POSTURES.map((p) => adaptDecisionForPosture(ask, p).kind)
  assert.equal(new Set(kinds).size, 3)
})

test('POSTURE_INFO: 三态齐全，每态带 label/behavior/rule', () => {
  assert.deepEqual(Object.keys(POSTURE_INFO).sort(), [...POSTURES].sort())
  for (const p of POSTURES) {
    const info = POSTURE_INFO[p]
    assert.ok(info && info.label && info.behavior && info.rule, p)
  }
})

test('POSTURE_INFO: deterministic R2 不自签、unsupported R3 不假装验过', () => {
  assert.match(POSTURE_INFO.deterministic.rule, /不自签|不 approve/)
  assert.match(POSTURE_INFO.unsupported.rule, /不假装验过|不假装/)
})
