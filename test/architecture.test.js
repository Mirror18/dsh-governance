/**
 * 项目整体架构看板的测试（2026-12-06 D-37）。
 *
 * 钉住四件事：
 *  1. projectKey 与宿主同规则（会话目录对得上，锁定判定才准）；
 *  2. architectureState 的「首次搭建只一次、有会话/有骨架即锁定」；
 *  3. validateNewWorkspacePath / scaffoldEntry 的写盘围栏（含安全评审同源的软链接/越界）；
 *  4. 派发整理任务：只有锁定区能派、请求体严格照 taskboard POST 口径、正文不碰全局。
 *
 * 另在 test/arch-route.test.js 里测四个新 route action 的入参校验。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { createHash } from 'node:crypto'

import {
  architectureState,
  countSessions,
  projectKey,
  scaffoldEntry,
  skeletonState,
  validateNewWorkspacePath,
} from '../lib/architecture.js'
import { buildReorgTask, canApplyArchitecture, canDispatch } from '../lib/arch-board.js'

let home
let root
const initialHome = process.env.DSH_HOME

function writeProject () {
  mkdirSync(join(root, 'agent'), { recursive: true })
  writeFileSync(join(root, 'agent', 'workflow.json'), JSON.stringify({ docs: { method: 'diataxis' } }, null, 2))
}

function makeSession (n = 1) {
  const dir = join(home, 'sessions', projectKey(root))
  mkdirSync(dir, { recursive: true })
  for (let i = 0; i < n; i++) mkdirSync(join(dir, 'session-' + i), { recursive: true })
}

test.beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'gov-arch-home-'))
  root = mkdtempSync(join(tmpdir(), 'gov-arch-ws-'))
  process.env.DSH_HOME = home
})

test.afterEach(() => {
  if (initialHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = initialHome
  rmSync(home, { recursive: true, force: true })
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------- projectKey（与宿主同尺子）

test('projectKey：普通绝对路径、分隔符折叠、非 ASCII 转 ~XXXX', () => {
  assert.equal(projectKey('/home/mirror/work-flow'), '--home-mirror-work-flow--')
  assert.equal(projectKey('/home/mirror//work:flow'), '--home-mirror-work-flow--')
  // '中' = U+4E2D → ~4E2D
  assert.equal(projectKey('/home/中文'), '--home-~4E2D~6587--')
})

test('countSessions：没有会话目录=0；有 N 个子目录=N', () => {
  assert.equal(countSessions(root), 0)
  makeSession(3)
  assert.equal(countSessions(root), 3)
})

test('countSessions：非绝对路径/读不到一律 0（不抛）', () => {
  assert.equal(countSessions('relative'), 0)
  assert.equal(countSessions(null), 0)
})

// ---------------------------------------------------------------- 锁定判定（首次搭建只一次）

test('空区：未锁定，可以首次搭建', () => {
  const arch = architectureState(root)
  assert.equal(arch.locked, false)
  assert.equal(arch.sessions, 0)
  assert.equal(arch.skeleton.ready, false)
  assert.equal(arch.stage, 'S0')
  assert.equal(arch.label, '未搭建')
  assert.match(arch.reason, /还没跑过会话/)
})

test('architectureState 透出派生阶段的 label（面板徽标要用，不能只给 stage）', () => {
  // 单一真源在 deriveLifecycle 返回 {stage,label}；architectureState 曾漏掉 label，
  // 导致面板 archLabel 读不到、徽标只显示「S2」不显示「成长期」。
  makeSession(1)
  writeProject()
  // readGateCount 认 `key: script.mjs` 行（见 lib/lifecycle.js 的 GATE_LINE）。
  writeFileSync(join(root, 'VERIFY.md'), '## 闸门\ndocs-index-sync: agent/gates/docs-index-sync.mjs\n', 'utf8')
  const arch = architectureState(root)
  assert.equal(arch.stage, 'S2')
  assert.equal(arch.label, '成长期')
})

test('architectureState：有近期合格 verdict 时阶段到 S3（生产调用方必须注入 recentVerdict）', () => {
  // 回归锚点：deriveLifecycle 的 S3 只认 opts.recentVerdict，两个生产调用方
  // （architectureState / services/architecture）若不注入，面板永远停在 S2，S3 成僵尸阶段。
  makeSession(1)
  writeProject()
  const script = 'process.exit(0)\n'
  mkdirSync(join(root, 'agent', 'gates'), { recursive: true })
  writeFileSync(join(root, 'agent', 'gates', 'my-gate.mjs'), script, 'utf8')
  writeFileSync(join(root, 'VERIFY.md'), '## 闸门\nmy-gate: agent/gates/my-gate.mjs\n', 'utf8')
  const criteriaHash = createHash('sha256').update(script).digest('hex').slice(0, 16)
  writeFileSync(join(root, 'agent', 'gate-approvals.json'),
    JSON.stringify({ 'my-gate': { hash: criteriaHash, approvedAt: new Date().toISOString() } }))
  mkdirSync(join(root, 'agent', 'verdicts'), { recursive: true })
  writeFileSync(join(root, 'agent', 'verdicts', 'v.json'),
    JSON.stringify({ gate: 'my-gate', criteriaHash, exit: 0, pass: true, startedAt: new Date().toISOString() }))
  const arch = architectureState(root)
  assert.equal(arch.stage, 'S3', '有近期合格 verdict 应到成熟期，不能停在 S2')
  assert.equal(arch.label, '成熟期')
})

test('跑过一次会话即锁定（用户：进行第一次会话之后就无法更改）', () => {
  makeSession(1)
  const arch = architectureState(root)
  assert.equal(arch.locked, true)
  assert.match(arch.reason, /已经跑过 1 次会话/)
})

test('没跑会话但骨架已搭完也锁定（选择只影响第一次搭建）', () => {
  writeProject()
  writeFileSync(join(root, 'VERIFY.md'), '## 闸门\n')
  const arch = architectureState(root)
  assert.equal(arch.locked, true)
  assert.match(arch.reason, /首次骨架已搭建/)
})

test('只搭了一半骨架（只有 workflow.json）不算锁定：可补齐首次搭建', () => {
  writeProject()
  const arch = architectureState(root)
  assert.equal(arch.locked, false)
  assert.equal(arch.skeleton.hasScheme, true)
  assert.equal(arch.skeleton.hasVerify, false)
})

test('canApplyArchitecture：未锁定可搭、锁定被拒并给出理由', () => {
  assert.equal(canApplyArchitecture(root).ok, true)
  makeSession(1)
  const denied = canApplyArchitecture(root)
  assert.equal(denied.ok, false)
  assert.match(denied.reason, /架构已锁定/)
})

// ---------------------------------------------------------------- 新建工作区路径围栏

test('validateNewWorkspacePath：家目录内真实目录通过，title 缺省用目录名', () => {
  const fakeHome = mkdtempSync(join(tmpdir(), 'gov-fake-home-'))
  const dir = mkdtempSync(join(fakeHome, 'gov-new-ws-'))
  try {
    const r = validateNewWorkspacePath(dir, '  ', fakeHome)
    assert.equal(r.ok, true)
    assert.equal(r.root, dir)
    assert.equal(r.title, dir.split(sep).pop())
  } finally {
    rmSync(fakeHome, { recursive: true, force: true })
  }
})

test('validateNewWorkspacePath：相对路径 / .. / 不存在 / 家目录外 / 家目录自身全拒', () => {
  const fakeHome = mkdtempSync(join(tmpdir(), 'gov-fake-home-'))
  try {
    assert.equal(validateNewWorkspacePath('relative', '', fakeHome).ok, false)
    assert.equal(validateNewWorkspacePath(join(fakeHome, '..', 'etc'), '', fakeHome).ok, false)
    assert.equal(validateNewWorkspacePath(join(fakeHome, 'no-such-dir-xyz'), '', fakeHome).ok, false)
    assert.equal(validateNewWorkspacePath('/etc', '', fakeHome).ok, false)
    assert.equal(validateNewWorkspacePath(fakeHome, '', fakeHome).ok, false)
  } finally {
    rmSync(fakeHome, { recursive: true, force: true })
  }
})

test('validateNewWorkspacePath：软链接指向家目录外的真实目录也被拒（realpath 围栏）', () => {
  const fakeHome = mkdtempSync(join(tmpdir(), 'gov-fake-home-'))
  const outside = mkdtempSync(join(tmpdir(), 'gov-outside-'))
  const link = join(fakeHome, 'gov-link-' + process.pid)
  try {
    symlinkSync(outside, link)
    const r = validateNewWorkspacePath(link, '', fakeHome)
    assert.equal(r.ok, false)
  } finally {
    rmSync(fakeHome, { recursive: true, force: true })
    rmSync(outside, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------- 入口桩写盘围栏

test('scaffoldEntry：首次生成、二次保留不覆盖、越界/绝对路径拒', () => {
  const first = scaffoldEntry(root, 'docs/README.md', 'Diátaxis + 时效轴')
  assert.equal(first.created, true)
  assert.equal(first.path, 'docs/README.md')
  const body = readFileSync(join(root, 'docs', 'README.md'), 'utf8')
  assert.match(body, /Diátaxis/)
  writeFileSync(join(root, 'docs', 'README.md'), '# 人已经写好的\n')
  const second = scaffoldEntry(root, 'docs/README.md', 'KCS')
  assert.equal(second.created, false)
  assert.match(second.reason, /入口已存在/)
  assert.equal(readFileSync(join(root, 'docs', 'README.md'), 'utf8'), '# 人已经写好的\n')
  assert.equal(scaffoldEntry(root, '../../evil.md', 'x').created, false)
  assert.equal(scaffoldEntry(root, '/etc/evil.md', 'x').created, false)
})

test('scaffoldEntry：目标是软链接时不跟随写入（H1 同源），区外文件原封不动', () => {
  const outside = join(tmpdir(), 'gov-outside-file-' + process.pid + '.md')
  writeFileSync(outside, '# untouched\n')
  try {
    symlinkSync(outside, join(root, 'docs.md'))
    const r = scaffoldEntry(root, 'docs.md', 'x')
    // lstat 发现已存在（不论软链接还是文件），一律保留、不覆盖、不跟随。
    assert.equal(r.created, false)
    assert.equal(readFileSync(outside, 'utf8'), '# untouched\n')
  } finally {
    try { rmSync(join(root, 'docs.md')) } catch {}
    rmSync(outside, { force: true })
  }
})

// ---------------------------------------------------------------- 派发整理任务

test('canDispatch：只有锁定区能派，未锁定区提示先做首次搭建', () => {
  assert.equal(canDispatch({ locked: false }).ok, false)
  assert.match(canDispatch({ locked: false }).reason, /还没锁定/)
  assert.equal(canDispatch({ locked: true }).ok, true)
})

test('buildReorgTask：字段照 taskboard POST 口径，正文只碰本区、不改全局', () => {
  const body = buildReorgTask({
    workspaceId: 'ws-1',
    workspaceTitle: 'notes',
    presetName: 'kcs',
    presetLabel: 'KCS 问题知识库',
    method: 'kcs',
    entry: 'docs/README.md',
    description: '适合问题-答案型知识',
    currentMethod: 'freeform',
  })
  assert.equal(typeof body.title, 'string')
  assert.ok(body.title.length <= 200)
  assert.equal(body.workspaceId, 'ws-1')
  assert.equal(body.urgency, 'normal')
  assert.equal(body.status, 'todo') // 派发即可认领：todo 才能 claim→in_progress，backlog 认领不了
  assert.ok(Array.isArray(body.checklist))
  assert.ok(body.checklist.every((x) => typeof x === 'string'))
  assert.match(body.prompt, /目标方法：kcs/)
  assert.match(body.prompt, /当前方法：freeform/)
  assert.match(body.prompt, /不要跨区写/)
  assert.match(body.prompt, /不做成开关/)
  // 正文里那句「不要改全局配置」是**禁令**（正好是我们要的），不是指令；
  // 所以断言改成「必须出现这条禁令」，而不是粗暴地禁掉这几个字。
  assert.match(body.prompt, /不要改全局配置/)
  // 真正不能出现的是「去改/去重启」这类肯定式指令
  assert.doesNotMatch(body.prompt, /请(?:去)?改全局配置|请重启服务|请全局安装/)
})
