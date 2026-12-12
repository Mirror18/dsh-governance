import test from 'node:test'
import assert from 'node:assert/strict'
import { applyStitchInstall, previewStitchInstall } from '../lib/services/stitch-install.js'

function auditOf (installed) {
  return {
    items: [{ id: 'dsh-mnemon', installed, detail: installed ? '已安装' : '未在 profile web 中找到该插件包' }],
  }
}

test('没有确认不安装', async () => {
  let called = false
  const result = await applyStitchInstall('dsh-mnemon', false, {
    run: async () => { called = true; return { exit: 0, stdout: '', stderr: '' } },
    audit: () => auditOf(false),
    diagnoses: [],
  })
  assert.equal(result.ok, false)
  assert.equal(called, false)
  assert.match(result.message, /没有装/)
})

test('dsh-gate 安装后探测仍不在位，就不算装上', async () => {
  const applied = await applyStitchInstall('dsh-gate', true, {
    run: async () => { throw new Error('不应调用 dsh') },
    installGate: () => ({ installed: false, message: '已有目标，不覆盖' }),
    audit: () => ({ items: [{ id: 'dsh-gate', installed: false, detail: '没有' }] }),
    diagnoses: [],
    // 隔离安装路径：否则 preview 会探测真实 ~/bin/dsh-gate（本机已存在），
    // 判 installable:false → applyStitchInstall 早退 → 结果项没有 installed 字段。
    home: '/tmp/dsh-install-test-home-missing',
    env: {},
    root: new URL('..', import.meta.url).pathname,
  })
  assert.equal(applied.ok, false)
  assert.equal(applied.results[0].installed, false)
  assert.match(applied.message, /仍没有全部/)
})

test('dsh-gate 确认后走随插件的安装程序，不调用 dsh plugin add', async () => {
  let pluginAdd = false
  let placed = false
  let present = false
  const preview = previewStitchInstall('dsh-gate', {
    audit: () => ({ items: [{ id: 'dsh-gate', installed: false }] }),
    diagnoses: [],
    home: '/tmp/does-not-matter-home',
    env: {},
    root: new URL('..', import.meta.url).pathname,
  })
  assert.equal(preview.items[0].approve, false)
  assert.equal(preview.items[0].installable, true)
  assert.match(preview.items[0].message, /不转发 approve/)
  const applied = await applyStitchInstall('dsh-gate', true, {
    run: async () => { pluginAdd = true; return { exit: 0, stdout: '', stderr: '' } },
    installGate: () => { placed = true; present = true; return { installed: true, message: '已链接' } },
    audit: () => ({ items: [{ id: 'dsh-gate', installed: present, detail: present ? '执行文件在位' : '没有' }] }),
    diagnoses: [],
    home: '/tmp/does-not-matter-home',
    env: {},
  })
  assert.equal(pluginAdd, false)
  assert.equal(placed, true)
  assert.equal(applied.ok, true)
  assert.equal(applied.results[0].installed, true)
})

test('确认后按蓝图包名调用 dsh plugin add，在位以安装后的探测为准', async () => {
  let phase = false
  const calls = []
  const result = await applyStitchInstall(['dsh-mnemon'], true, {
    env: { DSH_CLI: '/tmp/dsh-test-bin' },
    audit: () => auditOf(phase),
    diagnoses: [{ id: 'dsh-mnemon', installed: false, configs: [] }],
    run: async (bin, args) => {
      calls.push([bin, args])
      phase = true
      return { exit: 0, stdout: '', stderr: '' }
    },
  })
  assert.deepEqual(calls, [['/tmp/dsh-test-bin', ['plugin', '--profile', 'web', 'add', 'dsh-mnemon']]])
  assert.equal(result.ok, true)
  assert.equal(result.results[0].installed, true)
})

test('命令结束但包仍不在，不算在位', async () => {
  const result = await applyStitchInstall('dsh-squeeze', true, {
    audit: () => ({ items: [{ id: 'dsh-squeeze', installed: false, detail: '未在 profile web 中找到该插件包' }] }),
    diagnoses: [],
    run: async () => ({ exit: 0, stdout: '', stderr: 'registry down' }),
  })
  assert.equal(result.ok, false)
  assert.equal(result.results[0].installed, false)
  assert.match(result.message, /不把这次说成在位/)
})

test('未知 id 不执行安装', async () => {
  let called = false
  const result = await applyStitchInstall('not-a-plugin', true, {
    run: async () => { called = true; return { exit: 0, stdout: '', stderr: '' } },
    diagnoses: [],
  })
  assert.equal(result.ok, false)
  assert.equal(called, false)
})

test('安装预览带上成本叠注入，不写数字', () => {
  const preview = previewStitchInstall(['dsh-context'], {
    audit: () => ({ items: [{ id: 'dsh-context', installed: false }] }),
    diagnoses: [
      { id: 'dsh-mnemon', installed: true, configs: [{ key: 'memoryView', matches: true }] },
      { id: 'dsh-context', installed: false, configs: [] },
    ],
  })
  assert.equal(preview.items[0].installable, true)
  assert.equal(preview.items[0].package, 'dsh-context')
  const finding = preview.costOverlap.findings.find((item) => item.id === 'dsh-context-prefix')
  assert.ok(finding)
  const blob = JSON.stringify(preview)
  assert.equal(/\d/.test(finding.detail + finding.change + preview.message), false)
  assert.equal(blob.includes('systemPromptPrefix'), true)
})
