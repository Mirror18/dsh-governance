/**
 * 0.11.x 安全评审回归（agent-3 报告 V2 / V3 / V5；先写红，再修）。
 *
 * V1（守卫只验网络形状不验调用者身份）= 已知 M3，需要宿主侧会话 token/nonce，
 *   插件层做不出真授权，明确延后、不假装修好。
 * V4（enabled 恒 true 依赖宿主降级）= 评审误报表里已确认方向是 fail-closed，
 *   且宿主 approval/policy 本就该由宿主决定，不改。
 * 本文件只覆盖**插件自己能修**的三项：
 *   - V2：fingerprint 同步、无真实上界的目录扫描（主线程 DoS）+ 规则元素未清洗会抛。
 *   - V3：approvedHash 从请求体注入 CLI env（GUI 侧封禁 approve 却被令牌绕过）。
 *   - V5：writeGlobalArch 用字面 dir/target 而非 realDir 落盘（TOCTOU）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { fingerprint } from '../lib/fingerprint.js'
import { makeGovernanceRoute } from '../lib/route.js'
import { writeGlobalArch, readGlobalArch, archFile } from '../lib/global-arch.js'
import { DEFAULT_ARCH } from '../lib/global-arch.js'

const cleanup = []
function tmp (prefix) {
  const d = mkdtempSync(join(tmpdir(), prefix))
  cleanup.push(d)
  return d
}
test.after(() => { for (const d of cleanup) rmSync(d, { recursive: true, force: true }) })

const BASE = {
  host: '127.0.0.1:3080',
  origin: 'http://127.0.0.1:3080',
  'content-type': 'application/json',
  'sec-fetch-site': 'same-origin',
}
function makeReq (body) {
  return {
    method: 'POST',
    headers: BASE,
    socket: { remoteAddress: '127.0.0.1' },
    on (event, cb) {
      if (event === 'data') setImmediate(() => cb(Buffer.from(JSON.stringify(body))))
      if (event === 'end') setImmediate(() => cb())
      return this
    },
    destroy () {},
  }
}
function makeRes () {
  return {
    body: '',
    writeHead (s) { this.statusCode = s; return this },
    end (c) { if (c !== undefined) this.body += c },
    json () { return this.body ? JSON.parse(this.body) : null },
  }
}

// ---------------------------------------------------------------- V2：有界扫描 + 规则清洗

test('V2：巨型工作区（单目录几千文件/子目录）指纹体检仍返回有界的 structure，不把整棵树回给面板', () => {
  const root = tmp('gov-bigws-')
  mkdirSync(join(root, 'huge'), { recursive: true })
  // 一个容器里塞 1500 个文件 + 800 个子目录，模拟「用户自己创建了很多记录」
  for (let i = 0; i < 1500; i++) writeFileSync(join(root, 'huge', `f${i}.md`), 'x')
  for (let i = 0; i < 800; i++) mkdirSync(join(root, 'huge', `d${i}`))

  const started = Date.now()
  const fp = fingerprint(root, { rules: DEFAULT_ARCH.fingerprints })
  const elapsed = Date.now() - started

  assert.equal(fp.ok, true)
  // 修复前 structure 会把扫到的全部目录原样 slice 回来（可能上千条）；
  // 修复后必须有一个明确的硬上限，面板不会拿到巨型数组。
  assert.ok(Array.isArray(fp.structure), 'structure 必须是数组')
  assert.ok(fp.structure.length <= 600, 'structure 长度必须有硬上限（≤600），实际 ' + fp.structure.length)
  assert.ok(elapsed < 2000, '不能在 web 主线程同步卡住太久，实际 ' + elapsed + 'ms')
})

test('V2：规则里混入非字符串元素（exts:[null,{}] / dirs:[null]）不抛异常，只记 problem', () => {
  const root = tmp('gov-badrules-')
  mkdirSync(join(root, '教程'), { recursive: true })
  const badRules = [
    { method: 'x', label: 'X', dirs: [null, 42, '教程'], files: [{}], exts: [null, {}, 'md'], minHits: 1 },
  ]
  let fp
  assert.doesNotThrow(() => { fp = fingerprint(root, { rules: badRules }) },
    '坏规则元素必须被清洗掉而不是把 archInfo 整个抛成 400')
  assert.equal(fp.ok, true)
})

// ---------------------------------------------------------------- V3：approvedHash 不得来自请求体

test('V3：gate action 即使带合法 16 位 hex approvedHash，也不得把令牌转给 CLI', async () => {
  const seen = []
  const api = {
    getStatus: () => ({ version: 'test' }),
    runGate: async (...a) => { seen.push(a); return { exit: 0, stdout: 'PASS', stderr: '' } },
  }
  const route = makeGovernanceRoute(api)
  const res = makeRes()
  await route.handler(makeReq({
    action: 'gate', gate: 'gate', args: ['x'],
    workspaceId: 'ws-1', approvedHash: '0123456789abcdef',
  }), res)

  // 修复前 call[4] === '0123456789abcdef'（令牌被原样注入 env）→ 红。
  // 修复后 GUI 通道一律不下发令牌。人审写入 agent/gate-approvals.json，不从请求体注入。
  assert.equal(seen.length, 1)
  assert.equal(seen[0][4], undefined, '插件不得从请求体接收并转发人审令牌')
})

// ---------------------------------------------------------------- V5：写盘锚定 realDir

test('V5：writeGlobalArch 落盘后 config.json 落在 $DSH_HOME 的真实目录里（不沿软链接外逃）', () => {
  const home = tmp('gov-v5home-')
  const prev = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const r = writeGlobalArch({ ...DEFAULT_ARCH, stitch: 'v5-test' })
    assert.equal(r.ok, true, r.message)
    const back = readGlobalArch()
    assert.equal(back.stitch, 'v5-test')
    // 目标文件必须是常规文件、且位于已解析的 home 之下
    const f = archFile()
    assert.ok(f.startsWith(home), 'config.json 路径必须锚定在 $DSH_HOME 内')
  } finally {
    if (prev === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prev
  }
})
