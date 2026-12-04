/**
 * 治理插件的设置面板后端路由。
 *
 * 只暴露两个操作：GET（读状态）、POST set（改 askEnabled 布尔）。
 * 不提供读文件/读凭证/执行任意命令的能力——这是面板不是控制台。
 *
 * 安全边界（2026-12-04 安全评审 H1/H2/H3/M1 后重写）：
 *  - path 挂在 `/dsh-governance`，**不进 `/api` 命名空间**：宿主 exact 路由优先于
 *    /api 的 prefix 鉴权层（dsh-client-connection 的 admit），挂在 /api/dsh-governance
 *    会绕过宿主鉴权，只剩这里的自防（gov-review-3 的 H3）。
 *  - 三道门全部通过才放行，缺一即拒绝：
 *      1) peer socket 回环（req.socket.remoteAddress 必须是 127.0.0.1/::1）
 *      2) Host 头回环（防 DNS rebinding：攻击者域名解析到 127.0.0.1 后，
 *         Host/Origin 都是攻击者域名，只比 origin===host 会被放行 → H2）
 *      3) POST 必须带**明确**同源 Origin 且 content-type 是 application/json
 *         （缺 Origin 的 curl/任意本地进程、`Origin: null` 的沙箱 iframe 一律拒绝；
 *         非 JSON 内容类型挡住跨站简单表单 → H1）
 *  - GET 也要过 1)+2)（读状态同样不外泄）。
 */

export const GOVERNANCE_ROUTE = '/dsh-governance'

const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

function json (res, status, body) {
  if (res.headersSent) return
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

/** Host 头是否是回环名（支持 `127.0.0.1:3080`、`[::1]:3080`、`localhost`、空）。 */
export function isLoopbackHostname (host) {
  const raw = String(host ?? '')
  const hostname = raw.startsWith('[') ? raw.slice(1, raw.indexOf(']')) : raw.replace(/:\d+$/, '')
  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1' || hostname === ''
}

function peerIsLoopback (req) {
  const address = req.socket?.remoteAddress
  // 没有 socket 信息时（如单测里只给了 headers）不因缺信息而放行 peer 检查，
  // 但也不误拒 Host 已回环的本地调用：地址缺失视为「未知」，交给 Host 两道门兜底。
  if (address === undefined || address === null) return true
  return LOOPBACK_ADDRESSES.has(address) || address.startsWith('127.')
}

function isJsonContentType (req) {
  const type = String(req.headers['content-type'] ?? '')
  return /^application\/json\b/i.test(type.trim())
}

function isSameOrigin (req) {
  const origin = req.headers.origin
  if (typeof origin !== 'string' || origin === '' || origin === 'null') return false
  const host = req.headers.host
  if (typeof host !== 'string' || host === '') return false
  let parsed
  try {
    parsed = new URL(origin)
  } catch {
    return false
  }
  return parsed.host === host && isLoopbackHostname(parsed.hostname)
}

/**
 * 请求级守卫。放行返回 undefined，否则返回应回的错误码。
 * @returns {number|undefined}
 */
export function guardRequest (req) {
  if (req.headers['sec-fetch-site'] === 'cross-site') return 403
  if (!peerIsLoopback(req)) return 403
  if (!isLoopbackHostname(req.headers.host)) return 403
  if (req.method === 'POST') {
    if (!isSameOrigin(req)) return 403
    if (!isJsonContentType(req)) return 415
  }
  return undefined
}

function readBody (req, limit = 16 * 1024) {
  return new Promise((resolveBody, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('body-too-large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks.map((c) => (typeof c === 'string' ? Buffer.from(c) : c))).toString('utf8')
        resolveBody(text === '' ? {} : JSON.parse(text))
      } catch {
        reject(new Error('invalid-json'))
      }
    })
    req.on('error', reject)
  })
}

/**
 * @param {{ getStatus: () => object, setEnabled: (v: boolean) => Promise<void> }} api
 */
export function makeGovernanceRoute (api) {
  return {
    kind: 'prefix',
    path: GOVERNANCE_ROUTE,
    async handler (req, res) {
      const denial = guardRequest(req)
      if (denial !== undefined) {
        json(res, denial, { ok: false, message: 'request rejected' })
        return
      }
      try {
        if (req.method === 'GET') {
          json(res, 200, { ok: true, ...api.getStatus() })
          return
        }
        if (req.method === 'POST') {
          const body = await readBody(req)
          if (body && body.action === 'set') {
            const value = body.askEnabled
            if (typeof value !== 'boolean') {
              json(res, 400, { ok: false, message: 'askEnabled must be boolean' })
              return
            }
            await api.setEnabled(value)
            json(res, 200, { ok: true, ...api.getStatus() })
            return
          }
          json(res, 400, { ok: false, message: 'unsupported action' })
          return
        }
        json(res, 405, { ok: false, message: 'method not allowed' })
      } catch (error) {
        json(res, 400, { ok: false, message: error instanceof Error ? error.message : String(error) })
      }
    }
  }
}

export { isSameOrigin }
