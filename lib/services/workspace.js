/**
 * 工作区路径解析与宿主会话关联管理服务
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, resolve } from 'node:path'

function dshHome() {
  return process.env.DSH_HOME || join(homedir(), '.dsh')
}

/**
 * 将传入的工作区标识解析为唯一的磁盘真实绝对路径
 */
export function resolveWorkspaceRoot(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') return null
  let p = raw.trim()
  if (p === '~' || p === '~/' || p.startsWith('~/')) {
    p = join(homedir(), p.slice(2))
  }
  if (!isAbsolute(p)) {
    p = resolve(homedir(), p)
  }
  try {
    return realpathSync(p)
  } catch {
    return null
  }
}

/**
 * 扫描系统中记录的所有有效工作区（包含会话来源与注册项）
 */
export function listKnownWorkspaces() {
  const map = new Map()

  // 1. 从当前进程环境补充
  try {
    const cwd = realpathSync(process.cwd())
    map.set(cwd, { id: basename(cwd), path: cwd, title: basename(cwd), active: true })
  } catch {}

  // 2. 从 ~/.dsh/sessions/ 提取活跃过的工作区
  const sessionsDir = join(dshHome(), 'sessions')
  if (existsSync(sessionsDir)) {
    try {
      const entries = readdirSync(sessionsDir, { withFileTypes: true })
      for (const ent of entries) {
        if (!ent.isDirectory()) continue
        const metaFile = join(sessionsDir, ent.name, 'session.json')
        if (existsSync(metaFile)) {
          try {
            const meta = JSON.parse(readFileSync(metaFile, 'utf8'))
            const wsPath = meta?.workspace?.path || meta?.cwd || meta?.workspacePath
            if (typeof wsPath === 'string') {
              const real = resolveWorkspaceRoot(wsPath)
              if (real && !map.has(real)) {
                map.set(real, {
                  id: basename(real),
                  path: real,
                  title: meta?.workspace?.title || basename(real),
                  active: false,
                })
              }
            }
          } catch {}
        }
      }
    } catch {}
  }

  return Array.from(map.values())
}
