/**
 * DSH 整体治理与工作流缝合控制平面 HTTP 路由分发器
 */
import { isAbsolute, normalize } from 'node:path'
import { parse as parseUrl } from 'node:url'
import {
  architectureState,
  scaffoldEntry,
  validateNewWorkspacePath,
} from '../services/architecture.js'
import { fingerprint } from '../fingerprint.js'
import {
  executeGateViaCli,
  listWorkspaceGates,
  removeCustomGate,
  saveCustomGate,
} from '../services/gates.js'
import {
  readGlobalArch,
  writeGlobalArch,
} from '../global-arch.js'
import { injectionBoard } from '../injections.js'
import {
  PROJECT_SCHEME_REL,
  readPresets,
  resolveScheme,
  writeProjectScheme,
} from '../scheme.mjs'
import {
  WORKFLOW_STITCH_BLUEPRINT,
  auditStitchStatus,
} from '../services/stitch-blueprint.js'
import {
  diagnosePluginAlignment,
  generateAlignmentPatchSnippet,
} from '../services/stitch-sync.js'
import {
  buildGovernanceTaskPayload,
  dispatchTaskToStorage,
} from '../services/taskboard.js'
import {
  listKnownWorkspaces,
  resolveWorkspaceRoot,
} from '../services/workspace.js'

export function isLocalhost(addr) {
  if (!addr) return false
  return (
    addr === '127.0.0.1' ||
    addr === '::1' ||
    addr === '::ffff:127.0.0.1' ||
    addr === 'localhost'
  )
}

export function isHostLocalhost(hostHeader) {
  if (typeof hostHeader !== 'string') return false
  const host = hostHeader.trim().toLowerCase()
  const bare = host.replace(/:\d+$/, '')
  return bare === '127.0.0.1' || bare === 'localhost' || bare === '[::1]'
}

export function isAllowedOrigin(origin) {
  if (!origin) return true
  try {
    const u = new URL(origin)
    return isLocalhost(u.hostname)
  } catch {
    return false
  }
}

export function readBody(req, limit = 512 * 1024) {
  return new Promise((resolve, reject) => {
    let bytes = 0
    const chunks = []
    req.on('data', (c) => {
      bytes += c.length
      if (bytes > limit) {
        req.destroy()
        reject(new Error('Payload too large'))
        return
      }
      chunks.push(c)
    })
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8')
        resolve(text ? JSON.parse(text) : {})
      } catch (err) {
        reject(err)
      }
    })
    req.on('error', reject)
  })
}

export function json(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

export async function handleGovernanceRoute(req, res, options = {}) {
  const { pathname, query } = parseUrl(req.url, true)
  if (!pathname || !pathname.startsWith('/api/governance')) {
    return false
  }

  // 1. 安全校验：严格仅限回环本地与合法 Origin
  const remote = req.socket?.remoteAddress
  if (!isLocalhost(remote)) {
    json(res, 403, { ok: false, error: 'Forbidden: local only' })
    return true
  }
  if (!isHostLocalhost(req.headers?.host)) {
    json(res, 403, { ok: false, error: 'Forbidden: invalid host header' })
    return true
  }
  const origin = req.headers?.origin
  if (origin && !isAllowedOrigin(origin)) {
    json(res, 403, { ok: false, error: 'Forbidden: cross-origin not allowed' })
    return true
  }

  // CSRF 防御
  const method = req.method?.toUpperCase()
  if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(method)) {
    const fetchSite = req.headers?.['sec-fetch-site']
    if (fetchSite && !['same-origin', 'none'].includes(fetchSite)) {
      json(res, 403, { ok: false, error: 'Forbidden: sec-fetch-site rejected' })
      return true
    }
  }

  const sub = pathname.replace('/api/governance', '') || '/'

  // 路由分发
  try {
    // ----------------------------------------------------
    // 工作流生态插件与缝合蓝图 API (Stitch Ecosystem)
    // ----------------------------------------------------
    if (sub === '/stitch-blueprint' && method === 'GET') {
      const status = auditStitchStatus()
      json(res, 200, status)
      return true
    }

    if (sub === '/stitch-diagnose' && method === 'GET') {
      const pluginId = query.id || null
      const resData = diagnosePluginAlignment(pluginId)
      json(res, 200, resData)
      return true
    }

    if (sub === '/stitch-snippet' && method === 'GET') {
      const pluginId = query.id
      if (!pluginId) {
        json(res, 400, { ok: false, message: '缺少 pluginId 参数' })
        return true
      }
      const snippet = generateAlignmentPatchSnippet(pluginId)
      json(res, 200, snippet)
      return true
    }

    // ----------------------------------------------------
    // 全局与架构配置 API
    // ----------------------------------------------------
    if (sub === '/global' && method === 'GET') {
      const data = readGlobalArch()
      json(res, 200, { ok: true, data })
      return true
    }

    if (sub === '/global' && method === 'POST') {
      const body = await readBody(req)
      const r = writeGlobalArch(body)
      json(res, r.ok ? 200 : 400, r)
      return true
    }

    // ----------------------------------------------------
    // 工作区与方案 API
    // ----------------------------------------------------
    if (sub === '/workspaces' && method === 'GET') {
      const list = listKnownWorkspaces()
      json(res, 200, { ok: true, workspaces: list })
      return true
    }

    if (sub === '/scheme' && method === 'GET') {
      const root = resolveWorkspaceRoot(query.workspace)
      if (!root) {
        json(res, 400, { ok: false, error: '缺少或无效的 workspace 参数' })
        return true
      }
      const state = architectureState(root)
      const effective = resolveScheme(root)
      const presets = readPresets()
      const gates = listWorkspaceGates(root)
      json(res, 200, {
        ok: true,
        root,
        state,
        effective,
        presets,
        gates,
      })
      return true
    }

    if (sub === '/apply' && method === 'POST') {
      const body = await readBody(req)
      const root = resolveWorkspaceRoot(body.workspace)
      if (!root) {
        json(res, 400, { ok: false, error: '无效的工作区路径' })
        return true
      }
      const state = architectureState(root)
      if (state.locked) {
        json(res, 409, {
          ok: false,
          error: '工作区架构已锁定，不可直接覆写；请通过任务看板派发治理任务。',
          reason: state.reason,
        })
        return true
      }

      const presetId = body.presetId || 'diataxis'
      const presets = readPresets()
      const preset = presets.find((p) => p.name === presetId)
      if (!preset) {
        json(res, 400, { ok: false, error: `未找到预设方案: ${presetId}` })
        return true
      }

      // 1. 写入工作区 agent/workflow.json
      const writeSchemeRes = writeProjectScheme(root, preset)
      if (!writeSchemeRes.ok) {
        json(res, 500, { ok: false, error: '写入方案配置失败: ' + writeSchemeRes.message })
        return true
      }

      // 2. 写入/健全文档入口与四象限骨架
      const entryPath = preset?.docs?.entry || 'README.md'
      const scaffoldRes = scaffoldEntry(root, entryPath, preset?.title, presetId)

      json(res, 200, {
        ok: true,
        message: '工作区架构骨架已成功初始化',
        scaffold: scaffoldRes,
      })
      return true
    }

    // ----------------------------------------------------
    // 派发 Taskboard 治理任务 API
    // ----------------------------------------------------
    if (sub === '/dispatch-reorg' && method === 'POST') {
      const body = await readBody(req)
      const root = resolveWorkspaceRoot(body.workspace)
      if (!root) {
        json(res, 400, { ok: false, error: '无效的工作区路径' })
        return true
      }
      const resTask = dispatchTaskToStorage(root, body)
      json(res, 200, resTask)
      return true
    }

    // ----------------------------------------------------
    // 闸门管理与外部 CLI 执行 API
    // ----------------------------------------------------
    if (sub === '/gates' && method === 'GET') {
      const root = resolveWorkspaceRoot(query.workspace)
      if (!root) {
        json(res, 400, { ok: false, error: '缺少 workspace 参数' })
        return true
      }
      const gates = listWorkspaceGates(root)
      json(res, 200, { ok: true, ...gates })
      return true
    }

    if (sub === '/gates' && method === 'POST') {
      const body = await readBody(req)
      const root = resolveWorkspaceRoot(body.workspace)
      if (!root) {
        json(res, 400, { ok: false, error: '缺少 workspace 参数' })
        return true
      }
      const resSave = saveCustomGate(root, body.name, body.code)
      json(res, resSave.ok ? 200 : 400, resSave)
      return true
    }

    if (sub === '/gates' && method === 'DELETE') {
      const body = await readBody(req)
      const root = resolveWorkspaceRoot(body.workspace)
      if (!root) {
        json(res, 400, { ok: false, error: '缺少 workspace 参数' })
        return true
      }
      const resDel = removeCustomGate(root, body.name)
      json(res, resDel.ok ? 200 : 400, resDel)
      return true
    }

    if (sub === '/run-gate' && method === 'POST') {
      const body = await readBody(req)
      const root = resolveWorkspaceRoot(body.workspace)
      if (!root) {
        json(res, 400, { ok: false, error: '缺少 workspace 参数' })
        return true
      }
      const runRes = await executeGateViaCli(root, body.gateName)
      json(res, 200, runRes)
      return true
    }

    // ----------------------------------------------------
    // 指纹与全局记忆注入 API
    // ----------------------------------------------------
    if (sub === '/fingerprint' && method === 'GET') {
      const root = resolveWorkspaceRoot(query.workspace)
      if (!root) {
        json(res, 400, { ok: false, error: '缺少 workspace 参数' })
        return true
      }
      const fp = fingerprint(root)
      json(res, 200, { ok: true, fingerprint: fp })
      return true
    }

    if (sub === '/injections' && method === 'GET') {
      const inj = injectionBoard()
      json(res, 200, { ok: true, injections: inj })
      return true
    }

    // 未匹配子路径
    json(res, 404, { ok: false, error: 'Not found in governance api: ' + sub })
    return true
  } catch (err) {
    json(res, 500, { ok: false, error: err.message })
    return true
  }
}
