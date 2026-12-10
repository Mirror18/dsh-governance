/**
 * 把随插件提供的 dsh-gate 装到探测路径。
 * 不覆盖已有文件，不写 gate-approvals.json，不执行 npm install -g。
 */
import { lstatSync, mkdirSync, symlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const GATE_COMMANDS = ['init', 'plan', 'gate', 'verify', 'audit']

export function pluginPackageRoot () {
  return fileURLToPath(new URL('..', import.meta.url))
}

export function bundledCliPath (root = pluginPackageRoot()) {
  return join(root, 'bin', 'dsh-gate.mjs')
}

export function gateInstallTarget (env = process.env, home = homedir()) {
  if (typeof env.DSH_GATE_CLI === 'string' && env.DSH_GATE_CLI !== '') return env.DSH_GATE_CLI
  return join(home, 'bin', 'dsh-gate')
}

function targetState (target) {
  try {
    const st = lstatSync(target)
    return { exists: true, symlink: st.isSymbolicLink(), file: st.isFile() }
  } catch (error) {
    if (error && error.code === 'ENOENT') return { exists: false }
    return { exists: true, error: error.message }
  }
}

export function planDshGateInstall (options = {}) {
  const env = options.env || process.env
  const home = options.home || homedir()
  const root = options.root || pluginPackageRoot()
  const source = bundledCliPath(root)
  const target = options.target || gateInstallTarget(env, home)
  const state = targetState(source)
  if (!state.exists || state.symlink || !state.file) {
    return {
      ok: true,
      installable: false,
      source,
      target,
      commands: GATE_COMMANDS,
      approve: false,
      message: '插件包里没有可执行的 bin/dsh-gate.mjs，不能安装。',
    }
  }
  if (!isAbsolute(target)) {
    return {
      ok: true,
      installable: false,
      source,
      target,
      commands: GATE_COMMANDS,
      approve: false,
      message: '安装目标必须是绝对路径。面板不把 CLI 装到相对路径上。',
    }
  }
  const dest = targetState(target)
  if (dest.error) {
    return {
      ok: true,
      installable: false,
      source,
      target,
      commands: GATE_COMMANDS,
      approve: false,
      message: '无法检查 ' + target + '：' + dest.error,
    }
  }
  if (dest.exists) {
    return {
      ok: true,
      installable: false,
      source,
      target,
      commands: GATE_COMMANDS,
      approve: false,
      overwrite: false,
      message: '已有 ' + target + '，不覆盖。',
    }
  }
  const parent = dirname(target)
  const homeBin = join(home, 'bin')
  let parentState
  try {
    parentState = lstatSync(parent)
  } catch (error) {
    if (!error || error.code !== 'ENOENT') {
      return {
        ok: true,
        installable: false,
        source,
        target,
        commands: GATE_COMMANDS,
        approve: false,
        message: '无法检查安装目录：' + error.message,
      }
    }
    if (parent !== homeBin) {
      return {
        ok: true,
        installable: false,
        source,
        target,
        commands: GATE_COMMANDS,
        approve: false,
        message: '安装目录不存在：' + parent + '。面板只在缺失时创建 ~/bin，不新建其它目录。',
      }
    }
    parentState = null
  }
  if (parentState && parentState.isSymbolicLink()) {
    return {
      ok: true,
      installable: false,
      source,
      target,
      commands: GATE_COMMANDS,
      approve: false,
      message: parent + ' 是符号链接，面板不往里面装。',
    }
  }
  return {
    ok: true,
    installable: true,
    source,
    target,
    createBin: parentState == null,
    commands: GATE_COMMANDS,
    approve: false,
    overwrite: false,
    command: 'node bin/install-dsh-gate.mjs --yes',
    message:
      '将把随插件提供的 dsh-gate 链接到 ' + target +
      '。判定是 lib/gate.mjs 的 init、plan、gate、verify、audit。外壳另有 approve <闸门名>，与面板「确认批准」写同一份人审记录。插件不转发 approve。不执行 npm install -g。已有文件不覆盖。还没有装。',
  }
}

export function installDshGate (options = {}) {
  const plan = planDshGateInstall(options)
  if (options.confirm !== true) {
    return { ...plan, installed: false, message: plan.installable ? plan.message : plan.message }
  }
  if (!plan.installable) return { ...plan, ok: false, installed: false }
  if (plan.createBin) {
    mkdirSync(dirname(plan.target), { recursive: false, mode: 0o755 })
  }
  const again = targetState(plan.target)
  if (again.exists) {
    return { ok: false, installed: false, installable: false, target: plan.target, source: plan.source, message: '已有 ' + plan.target + '，不覆盖。' }
  }
  symlinkSync(plan.source, plan.target)
  return {
    ok: true,
    installed: true,
    installable: false,
    target: plan.target,
    source: plan.source,
    commands: GATE_COMMANDS,
    approve: false,
    message: '已链接到 ' + plan.target + '。没有写入人审哈希。',
  }
}
