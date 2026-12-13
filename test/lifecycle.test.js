/**
 * 治理环生命周期派生状态机（2026-12-13 用户拍板 m00545）。
 *
 * 钉住四件事：
 *  1. S0–S3 从可观测事实派生，而不是存盘的状态位；
 *  2. 推荐流转：init→S0/S1、声明首闸门→S2、首个合格 verdict→S3；
 *  3. verdict 过期不回退 stage，仍由 audit 报欠账；
 *  4. 有 verdict 但无闸门声明（手写/失效判据）不算 S3——判据失效就不配成熟期。
 *
 * 借用 evaluateVerify 的 verdict 判据口径（形状 + 声明 + hash + 人审 + 时间窗），
 * 通过 opts 注入，避免把 verify-md 的读盘细节复制进 lifecycle.js。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  deriveLifecycle,
  STAGE_S0, STAGE_S1, STAGE_S2, STAGE_S3,
} from '../lib/lifecycle.js'

function sandbox () {
  const dir = mkdtempSync(join(tmpdir(), 'gov-lifecycle-'))
  return {
    dir,
    hasScheme: false,
    hasVerify: false,
    sessions: 0,
    gates: {},
    recentVerdict: false,
    cleanup () { rmSync(dir, { recursive: true, force: true }) },
    derive (opts = {}) {
      return deriveLifecycle(dir, {
        hasScheme: this.hasScheme,
        hasVerify: this.hasVerify,
        sessions: this.sessions,
        gates: this.gates,
        recentVerdict: this.recentVerdict,
        ...opts,
      })
    },
  }
}

// ---------------------------------------------------------------- S0 未搭建
test('S0：无骨架无会话（init 之前）→ S0 未搭建、不锁定', () => {
  const s = sandbox()
  try {
    const d = s.derive()
    assert.equal(d.stage, STAGE_S0)
    assert.equal(d.locked, false)
    assert.deepEqual(d.facts, {
      sessions: 0, hasScheme: false, hasVerify: false, gateCount: 0, recentVerdict: false,
    })
  } finally { s.cleanup() }
})

// ---------------------------------------------------------------- S1 空骨架
test('S1：骨架齐（workflow + VERIFY）但零闸门 → S1 空骨架、锁定', () => {
  const s = sandbox()
  try {
    s.hasScheme = true
    s.hasVerify = true
    const d = s.derive()
    assert.equal(d.stage, STAGE_S1)
    assert.equal(d.locked, true)
    assert.equal(d.facts.gateCount, 0)
  } finally { s.cleanup() }
})

test('S1：有会话计数但骨架未齐 → 仍 S0，locked 由会话决定（不误判成 S1）', () => {
  const s = sandbox()
  try {
    s.sessions = 2
    const d = s.derive()
    assert.equal(d.stage, STAGE_S0)
    assert.equal(d.locked, true)
    assert.match(d.reason, /2/)
  } finally { s.cleanup() }
})

// ---------------------------------------------------------------- S2 成长期
test('S2：声明首闸门但还没合格 verdict → S2 成长期', () => {
  const s = sandbox()
  try {
    s.hasScheme = true
    s.hasVerify = true
    s.gates = { docs: 'agent/gates/docs.mjs' }
    const d = s.derive()
    assert.equal(d.stage, STAGE_S2)
    assert.equal(d.locked, true)
    assert.equal(d.facts.gateCount, 1)
  } finally { s.cleanup() }
})

// ---------------------------------------------------------------- S3 成熟期
test('S3：首闸门 + 近期合格 verdict → S3 成熟期', () => {
  const s = sandbox()
  try {
    s.hasScheme = true
    s.hasVerify = true
    s.gates = { docs: 'agent/gates/docs.mjs' }
    s.recentVerdict = true
    const d = s.derive()
    assert.equal(d.stage, STAGE_S3)
    assert.equal(d.locked, true)
  } finally { s.cleanup() }
})

test('S3 不靠空 verdict：有 verdict 但闸门声明被清空 → 退回 S1（判据失效不算成熟）', () => {
  const s = sandbox()
  try {
    s.hasScheme = true
    s.hasVerify = true
    s.recentVerdict = true
    const d = s.derive()
    assert.equal(d.stage, STAGE_S1)
  } finally { s.cleanup() }
})

// ---------------------------------------------------------------- 推荐流转
test('推荐流转：S0→S1→S2→S3，每步只由可观测事实推进', () => {
  const s = sandbox()
  try {
    assert.equal(s.derive().stage, STAGE_S0, '初始 S0')
    s.hasScheme = true; s.hasVerify = true
    assert.equal(s.derive().stage, STAGE_S1, 'init 补齐骨架→S1')
    s.gates = { docs: 'agent/gates/docs.mjs' }
    assert.equal(s.derive().stage, STAGE_S2, '声明首闸门→S2')
    s.recentVerdict = true
    assert.equal(s.derive().stage, STAGE_S3, '首个合格 verdict→S3')
    s.recentVerdict = false
    assert.equal(s.derive().stage, STAGE_S2, 'verdict 过期不回退到 S1，仍 S2 由 audit 报欠账')
  } finally { s.cleanup() }
})

// ---------------------------------------------------------------- 自动读盘（不注入）
test('deriveLifecycle 能自己从工作区读事实（不注入 opts 时）', () => {
  const root = mkdtempSync(join(tmpdir(), 'gov-lifecycle-real-'))
  try {
    assert.equal(deriveLifecycle(root).stage, STAGE_S0)
    mkdirSync(join(root, 'agent'), { recursive: true })
    writeFileSync(join(root, 'agent', 'workflow.json'), '{}')
    writeFileSync(join(root, 'VERIFY.md'), '## 闸门\n')
    const d = deriveLifecycle(root)
    assert.equal(d.stage, STAGE_S1)
    assert.equal(d.facts.hasScheme, true)
    assert.equal(d.facts.hasVerify, true)
  } finally { rmSync(root, { recursive: true, force: true }) }
})
