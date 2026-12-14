/**
 * 补齐蓝图里还没装上的插件。只在确认之后调用 `dsh plugin --profile web add`。
 * dsh-gate 是 CLI，不走插件包安装，面板也不做全局 npm install。
 */
import { execFile } from 'node:child_process'
import { WORKFLOW_STITCH_BLUEPRINT, auditStitchStatus } from './stitch-blueprint.js'
import { assessCostOverlap, diagnosePluginAlignment } from './stitch-sync.js'
import { parseIdBlocks, readProfilePatch } from './patch-edit.js'
import { loadBundleConfigs } from './outside-recs.js'
import { installDshGate, planDshGateInstall } from '../install-dsh-gate.mjs'

const INSTALL_TIMEOUT_MS = 120_000

export function resolveDshBin (env = process.env) {
  if (typeof env.DSH_CLI === 'string' && env.DSH_CLI !== '') return env.DSH_CLI
  return 'dsh'
}

function asIds (input) {
  if (typeof input === 'string' && input !== '') return [input]
  if (!Array.isArray(input)) return []
  return input.filter((item) => typeof item === 'string' && item !== '')
}

function blueprintOf (id) {
  return WORKFLOW_STITCH_BLUEPRINT.find((item) => item.id === id) || null
}

function installedNow (id, audit) {
  const item = audit && Array.isArray(audit.items) ? audit.items.find((row) => row.id === id) : null
  return item ? item.installed === true : false
}

export function defaultInstallRun (bin, args) {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout: INSTALL_TIMEOUT_MS, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
      const out = String(stdout || '')
      const err = String(stderr || '')
      if (!error) {
        resolve({ exit: 0, stdout: out, stderr: err })
        return
      }
      if (typeof error.code === 'number') {
        resolve({ exit: error.code, stdout: out, stderr: err })
        return
      }
      resolve({ exit: 2, stdout: out, stderr: err || error.message })
    })
  })
}

function clip (text) {
  const value = String(text || '').trim()
  if (value.length <= 400) return value
  return value.slice(0, 400)
}

function overlapFor (ids, diagnoses) {
  const marked = (diagnoses || []).map((row) => (
    ids.includes(row.id) ? { ...row, installed: true } : row
  ))
  const read = readProfilePatch()
  const parsed = read.ok === true ? parseIdBlocks(read.content || '') : { ok: false, blocks: [] }
  return assessCostOverlap(marked, parsed, loadBundleConfigs())
}

export function previewStitchInstall (input, options = {}) {
  const ids = asIds(input)
  if (ids.length === 0 || ids.length > WORKFLOW_STITCH_BLUEPRINT.length) {
    return { ok: false, message: '没有要安装的插件。' }
  }
  const audit = typeof options.audit === 'function' ? options.audit() : auditStitchStatus()
  const items = []
  for (const id of ids) {
    const plugin = blueprintOf(id)
    if (!plugin) return { ok: false, message: '未知的插件 ID: ' + id }
    const present = installedNow(id, audit)
    if (plugin.probe.type !== 'package') {
      const plan = planDshGateInstall({ env: options.env, home: options.home, root: options.root })
      items.push({
        id,
        title: plugin.title,
        installable: present !== true && plan.installable === true,
        already: present === true,
        command: plan.command || 'node bin/install-dsh-gate.mjs --yes',
        target: plan.target,
        source: plan.source,
        commands: plan.commands,
        approve: false,
        message: present
          ? '已经在位，不会再装。'
          : plan.message,
      })
      continue
    }
    items.push({
      id,
      title: plugin.title,
      package: plugin.probe.pkgName,
      installable: present !== true,
      already: present === true,
      command: 'dsh plugin --profile web add ' + plugin.probe.pkgName,
      cost: plugin.cost || null,
      message: present ? '已经在位，不会再装。' : '将装进 profile web。还没有执行。',
    })
  }
  const adding = items.filter((item) => item.installable === true).map((item) => item.id)
  const diagnoses = options.diagnoses || diagnosePluginAlignment().diagnoses
  const costOverlap = overlapFor(adding, diagnoses)
  return {
    ok: true,
    items,
    costOverlap,
    message: adding.length
      ? '确认后才会执行 dsh plugin --profile web add。这次还没有装。'
      : '没有可以从面板安装的缺失插件。',
  }
}

export async function applyStitchInstall (input, confirm, options = {}) {
  if (confirm !== true) {
    return { ok: false, installed: false, message: '需要确认后才安装。这次没有装。' }
  }
  const preview = previewStitchInstall(input, options)
  if (preview.ok !== true) return preview
  const todo = preview.items.filter((item) => item.installable === true)
  const blocked = preview.items.filter((item) => item.installable !== true && item.already !== true)
  if (todo.length === 0) {
    return {
      ok: false,
      installed: false,
      results: preview.items,
      message: blocked[0] ? blocked[0].message : '没有要安装的插件。这次没有装。',
    }
  }
  const run = typeof options.run === 'function' ? options.run : defaultInstallRun
  const placeGate = typeof options.installGate === 'function' ? options.installGate : installDshGate
  const bin = resolveDshBin(options.env)
  const results = []
  for (const item of todo) {
    const plugin = blueprintOf(item.id)
    let ran = { exit: 0, stdout: '', stderr: '' }
    if (plugin && plugin.probe.type !== 'package') {
      const placed = placeGate({ confirm: true, env: options.env, home: options.home, root: options.root })
      ran = placed && placed.installed === true
        ? { exit: 0, stdout: placed.message || '', stderr: '' }
        : { exit: 1, stdout: '', stderr: (placed && placed.message) || '没有装上' }
    } else {
      ran = await run(bin, ['plugin', '--profile', 'web', 'add', item.package])
    }
    const audit = typeof options.audit === 'function' ? options.audit() : auditStitchStatus()
    const row = audit.items.find((entry) => entry.id === item.id)
    const installed = row ? row.installed === true : false
    results.push({
      id: item.id,
      package: item.package || '',
      exit: ran && typeof ran.exit === 'number' ? ran.exit : 2,
      installed,
      detail: row ? row.detail : '',
      stderr: clip(ran && ran.stderr),
    })
  }
  const diagnose = diagnosePluginAlignment()
  const allThere = results.every((item) => item.installed === true)
  return {
    ok: allThere,
    installed: allThere,
    results,
    diagnose,
    message: allThere
      ? '已安装，并重新核对了在位。'
      : '安装跑完后仍没有全部到位。面板不把这次说成在位。',
  }
}
