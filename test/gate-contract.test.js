/**
 * 0.12.1：协同层与闸门声明/回流/写盘围栏对齐到同一份判据。
 *
 * 这些用例对着真实产物写：CLI verdict 是 pass+exit，VERIFY.md 是 `name: script.mjs`，
 * verdict-reflow 的锚点是行首 `## <gate>@<startedAt>`。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { isRegularFile, safeWriteInRoot } from '../lib/core/safety.js'
import {
  executeGateViaCli,
  listWorkspaceGates,
  removeCustomGate,
  saveCustomGate,
} from '../lib/services/gates.js'
import { autoReflowFailure } from '../lib/services/synergy-hub.js'
import { readGates } from '../lib/verify-md.mjs'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const cleanup = []
function tmp (prefix) {
  const d = mkdtempSync(join(tmpdir(), prefix))
  cleanup.push(d)
  return d
}
test.after(() => {
  for (const d of cleanup) rmSync(d, { recursive: true, force: true })
})

test('safeWriteInRoot：普通文件可写，软链接与逃逸父目录拒绝且不改区外', () => {
  const root = tmp('gov-write-')
  const outside = tmp('gov-out-')
  const victim = join(outside, 'victim.txt')
  writeFileSync(victim, 'orig')

  const ok = safeWriteInRoot(root, 'agent/note.txt', 'hello')
  assert.equal(ok.ok, true)
  assert.equal(readFileSync(join(root, 'agent', 'note.txt'), 'utf8'), 'hello')
  const again = safeWriteInRoot(root, 'agent/note.txt', 'hello2')
  assert.equal(again.ok, true)
  assert.equal(readFileSync(join(root, 'agent', 'note.txt'), 'utf8'), 'hello2')

  symlinkSync(victim, join(root, 'link.txt'))
  const viaLink = safeWriteInRoot(root, 'link.txt', 'hacked')
  assert.equal(viaLink.ok, false)
  assert.match(viaLink.message, /符号链接/)
  assert.equal(readFileSync(victim, 'utf8'), 'orig')

  symlinkSync(outside, join(root, 'escape'))
  const viaParent = safeWriteInRoot(root, 'escape/pwn.txt', 'x')
  assert.equal(viaParent.ok, false)
  assert.equal(existsOutside(outside, 'pwn.txt'), false)
})

test('safeWriteInRoot：FIFO 不覆盖、不阻塞', () => {
  const root = tmp('gov-fifo-')
  const fifo = join(root, 'pipe')
  try {
    execFileSync('mkfifo', [fifo], { timeout: 3000 })
  } catch {
    return
  }
  const r = safeWriteInRoot(root, 'pipe', 'nope')
  assert.equal(r.ok, false)
  assert.match(r.message, /非常规文件/)
  assert.equal(lstatSync(fifo).isFIFO(), true)
  assert.equal(isRegularFile(fifo), false)
})

function existsOutside (dir, name) {
  try {
    lstatSync(join(dir, name))
    return true
  } catch {
    return false
  }
}

test('saveCustomGate：声明写成 readGates 能读的行，软链接 VERIFY.md 不跟随', () => {
  const root = tmp('gov-gate-')
  const saved = saveCustomGate(root, 'my-gate', 'console.log("PASS")\n')
  assert.equal(saved.ok, true)
  assert.equal(readGates(root)['my-gate'], 'agent/gates/my-gate.mjs')

  const again = saveCustomGate(root, 'my-gate', 'console.log("PASS2")\n')
  assert.equal(again.ok, true)
  const verify = readFileSync(join(root, 'VERIFY.md'), 'utf8')
  assert.equal(verify.split('\n').filter((l) => l.startsWith('my-gate:')).length, 1)
  assert.equal(readFileSync(join(root, 'agent', 'gates', 'my-gate.mjs'), 'utf8'), 'console.log("PASS2")\n')

  const listed = listWorkspaceGates(root)
  assert.ok(listed.declaredGates.includes('my-gate'))
  assert.equal(listed.customGates.find((g) => g.name === 'my-gate').declared, true)

  const removed = removeCustomGate(root, 'my-gate')
  assert.equal(removed.ok, true)
  assert.equal(readGates(root)['my-gate'], undefined)

  const outside = tmp('gov-verify-out-')
  const secret = join(outside, 'secret.md')
  writeFileSync(secret, 'SECRET')
  const hijack = tmp('gov-hijack-')
  symlinkSync(secret, join(hijack, 'VERIFY.md'))
  const refused = saveCustomGate(hijack, 'my-gate', 'console.log(1)\n')
  assert.equal(refused.ok, false)
  assert.match(refused.message, /普通文件/)
  assert.equal(readFileSync(secret, 'utf8'), 'SECRET')
})

test('verdict-reflow：CLI 形状的 FAIL 在未回流时红灯', () => {
  const root = tmp('gov-reflow-')
  mkdirSync(join(root, 'agent', 'verdicts'), { recursive: true })
  const startedAt = '2026-12-08T01:02:03.000Z'
  writeFileSync(join(root, 'agent', 'verdicts', 'docs-index-sync.json'), JSON.stringify({
    gate: 'docs-index-sync',
    pass: false,
    exit: 1,
    startedAt,
    outputTail: ['FAIL 未收录进根 README'],
  }))

  assert.throws(() => {
    execFileSync(process.execPath, [join(repoRoot, 'agent', 'gates', 'verdict-reflow.mjs')], {
      cwd: root,
      encoding: 'utf8',
    })
  }, (err) => {
    assert.equal(err.status, 1)
    const text = `${err.stdout || ''}\n${err.stderr || ''}`
    assert.match(text, /FAIL/)
    assert.match(text, /docs-index-sync@2026-12-08T01:02:03.000Z/)
    return true
  })
})

test('autoReflowFailure：回流之后 verdict-reflow PASS，锚点是 ##', () => {
  const root = tmp('gov-reflow-ok-')
  mkdirSync(join(root, 'agent', 'verdicts'), { recursive: true })
  const startedAt = '2026-12-08T01:02:03.000Z'
  writeFileSync(join(root, 'agent', 'verdicts', 'docs-index-sync.json'), JSON.stringify({
    gate: 'docs-index-sync',
    pass: false,
    exit: 1,
    startedAt,
    outputTail: ['FAIL 未收录进根 README'],
  }))

  const wrote = autoReflowFailure(root, { gateName: 'docs-index-sync' })
  assert.equal(wrote.ok, true)
  const log = readFileSync(join(root, 'agent', '记忆回流.md'), 'utf8')
  assert.match(log, /^## docs-index-sync@2026-12-08T01:02:03.000Z$/m)
  assert.doesNotMatch(log, /^### docs-index-sync@/m)
  assert.match(log, /症状/)
  assert.match(log, /原因/)
  assert.match(log, /修正/)

  const out = execFileSync(process.execPath, [join(repoRoot, 'agent', 'gates', 'verdict-reflow.mjs')], {
    cwd: root,
    encoding: 'utf8',
  })
  assert.match(out, /PASS/)
})

test('executeGateViaCli：卡住的子进程会被杀掉，成功的脚本能返回', async () => {
  const root = tmp('gov-cli-')
  const hang = join(root, 'hang.sh')
  writeFileSync(hang, '#!/bin/sh\nsleep 30\n')
  chmodSync(hang, 0o755)
  const started = Date.now()
  const killed = await executeGateViaCli(root, 'demo', 200, hang)
  const elapsed = Date.now() - started
  assert.equal(killed.ok, false)
  assert.ok(elapsed < 3000, `超时未生效，耗时 ${elapsed}ms`)
  assert.match(killed.stderr, /SIGKILL/)

  const oksh = join(root, 'ok.sh')
  writeFileSync(oksh, '#!/bin/sh\necho ready\nexit 0\n')
  chmodSync(oksh, 0o755)
  const passed = await executeGateViaCli(root, 'demo', 2000, oksh)
  assert.equal(passed.ok, true)
  assert.match(passed.stdout, /ready/)

  const bad = await executeGateViaCli(root, '../etc', 1000, oksh)
  assert.equal(bad.ok, false)
  assert.equal(bad.exitCode, 2)
})
