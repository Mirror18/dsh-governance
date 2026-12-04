/**
 * 治理插件的运行时开关持久化。
 *
 * 为什么不写 cordis.patch.yml：那是 profile 的补丁层文件，由 dsh profile 管理，
 * 运行时覆盖会在下次安装/升级时丢失，也可能被 profile 同步回滚。用插件自己的
 * 状态文件（仿 dsh-bws 的 config 持久化），目录由 DSH_HOME 决定，权限 0600。
 *
 * 启动优先级：状态文件 > cordis config 的 askEnabled 默认值。
 *
 * 安全（2026-12-04 评审 M1/M5）：
 *  - 写入前 lstat 目标，若是符号链接则拒绝——否则本地任一进程可先把 state.json
 *    换成指向任意文件的链接，让面板的开关写入覆盖那个文件（writeFile 默认跟随链接）。
 *  - 原子写：先写同目录临时文件再 rename，避免半截 JSON 让下次启动读不到值。
 *  - 权限 0600，目录 0700。
 */
import { readFile, writeFile, mkdir, lstat, rename, unlink } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { randomBytes } from 'node:crypto'

/** 状态目录：显式 stateDir 优先，否则 $DSH_HOME/dsh-governance，再否则 ~/.dsh/dsh-governance。 */
export function stateDir (options = {}) {
  if (typeof options.stateDir === 'string' && options.stateDir !== '') return resolve(options.stateDir)
  const env = options.env ?? process.env
  const home = env.DSH_HOME ? resolve(env.DSH_HOME) : join(homedir(), '.dsh')
  return join(home, 'dsh-governance')
}

export function statePath (options = {}) {
  return join(stateDir(options), 'state.json')
}

/** 读取持久化开关；文件不存在/损坏时返回 null（表示「未设置，用默认值」）。 */
export async function readAskEnabled (options = {}) {
  try {
    const path = statePath(options)
    const info = await lstat(path)
    // 符号链接一律不读：内容来源不可信。
    if (info.isSymbolicLink()) return null
    const raw = await readFile(path, 'utf8')
    const data = JSON.parse(raw)
    return typeof data.askEnabled === 'boolean' ? data.askEnabled : null
  } catch {
    return null
  }
}

/** 写入持久化开关；只接受布尔，拒绝其他类型。 */
export async function writeAskEnabled (value, options = {}) {
  if (typeof value !== 'boolean') throw new TypeError('askEnabled must be boolean')
  const path = statePath(options)

  // 已有目标若是符号链接，拒绝写入（不跟随）。
  try {
    const info = await lstat(path)
    if (info.isSymbolicLink()) {
      throw new Error('refusing to write state.json: path is a symbolic link（符号链接）')
    }
  } catch (error) {
    if (error && error.code !== 'ENOENT') throw error
  }

  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  const tmp = join(dirname(path), `.state.${process.pid}.${randomBytes(6).toString('hex')}.tmp`)
  try {
    await writeFile(tmp, JSON.stringify({ askEnabled: value }, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
    await rename(tmp, path)
  } catch (error) {
    try { await unlink(tmp) } catch {}
    throw error
  }
  return value
}
