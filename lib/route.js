/**
 * 治理插件的后端路由。
 *
 * GET（读状态）；POST 动作：info/scheme/scheme-set/arch/arch-new/arch-apply/
 * arch-dispatch/global/global-set/gate-set/fingerprint/gate。
 * 0.11.0 删掉 `set`（翻转 askEnabled）——DSH 原生 approval/policy 才是唯一人审开关，
 * 插件不再开第二套；新增 `global`/`global-set`（全局架构层读写）、`gate-set`（本区
 * 闸门验收通过条件编辑）、`fingerprint`（目录指纹只读体检）。
 * 不提供读文件/读凭证/执行任意命令的能力——`gate` 只接受白名单动作名，
 * **且不接受调用方指定 root**：工作区由宿主/CLI 侧决定，防止借插件到任意路径
 * 跑闸门脚本（那等于一次受限的任意代码执行）。
 * 这是面板不是控制台。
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
  // Host 为空不算回环（HTTP/1.1 必然带 Host；空 Host 只可能来自畸形请求），与宿主 api-request-trust 口径一致。
  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1'
}

function peerIsLoopback (req) {
  const address = req.socket?.remoteAddress
  // 2026-12-06 安全评审 L2：地址缺失曾**放行**（fail-open）。本路由是挂给宿主 HTTP server 的
  // 真实 socket，拿不到地址只可能是畸形/伪造请求，一律拒绝（fail-closed）；
  // 单测里要测这条门就显式给 `socket.remoteAddress`。
  if (typeof address !== 'string' || address === '') return false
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

/** `gate` 动作允许的子动作。approve 不在这里：人审走单独的 gate-approve，必须带 confirm。 */
export const GATE_ACTIONS = new Set(['init', 'plan', 'gate', 'verify', 'audit'])

/**
 * @param {{
 *   getStatus: () => object,
 *   globalArch?: () => object,
 *   setGlobalArch?: (content: object) => object,
 *   setGatePass?: (workspaceId: string, gate: object) => object,
 *   archFingerprint?: (workspaceId: string) => object,
 *   runGate?: (action: string, args: string[]) => object,
 * }} api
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
          // 0.11.0 删掉 `set`（翻转 askEnabled）：DSH 原生 approval/policy 是唯一人审开关，
          // 插件不再保留第二套开关与持久化状态。未知动作统一落到末尾 400。
          // info：面板用的只读快照（闸门清单 / 待审 hash / CLI 路径）。不 spawn 任何脚本。
          if (body && body.action === 'info') {
            if (typeof api.gateInfo !== 'function') {
              json(res, 503, { ok: false, message: 'info capability unavailable' })
              return
            }
            const info = await api.gateInfo(typeof body.workspaceId === 'string' ? body.workspaceId : undefined)
            // 未选择工作区不是错误：返回 200 + `workspaces` 列表，让面板能直接选。
            // 只有真的解析失败（选了个不存在的区）才 409。
            const failed = !info || info.ok !== true
            json(res, failed && !Array.isArray(info?.workspaces) ? 409 : 200, info)
            return
          }
          // scheme：工作流方案矩阵（只读）。未选区同样返回 200 + 全量 matrix。
          if (body && body.action === 'scheme') {
            if (typeof api.schemeInfo !== 'function') {
              json(res, 503, { ok: false, message: 'scheme capability unavailable' })
              return
            }
            const info = await api.schemeInfo(typeof body.workspaceId === 'string' ? body.workspaceId : undefined)
            json(res, info && Array.isArray(info.matrix) ? 200 : 409, info)
            return
          }
          // scheme-set：写该区 agent/workflow.json。只接受 workspaceId + patch，
          // **不接受路径**——根由插件按宿主台账解析，路径越界在 scheme.mjs 里二次拦。
          if (body && body.action === 'scheme-set') {
            if (typeof api.setProjectScheme !== 'function') {
              json(res, 503, { ok: false, message: 'scheme-set capability unavailable' })
              return
            }
            if (typeof body.workspaceId !== 'string' || body.workspaceId === '') {
              json(res, 400, { ok: false, message: 'workspaceId required' })
              return
            }
            const result = await api.setProjectScheme(body.workspaceId, body.patch)
            json(res, result?.ok === true ? 200 : 400, result)
            return
          }

          // ------------------------------------------------------------ 项目整体架构看板（D-37）
          // arch：只读主数据源（共享设施 / 工作流插件实况 / 每区架构状态 / 预设清单）。
          if (body && body.action === 'arch') {
            if (typeof api.archInfo !== 'function') {
              json(res, 503, { ok: false, message: 'arch capability unavailable' })
              return
            }
            const info = await api.archInfo(typeof body.workspaceId === 'string' ? body.workspaceId : undefined)
            json(res, info && Array.isArray(info.workspaces) ? 200 : 409, info)
            return
          }
          // capability-map：三问能力地图（只读附属能力）。复用已读好的数据源快照，
          // 不写盘、不 spawn、不接受路径或区 id——不引入按区开关。
          if (body && body.action === 'capability-map') {
            if (typeof api.capabilityInfo !== 'function') {
              json(res, 503, { ok: false, message: 'capability-map capability unavailable' })
              return
            }
            const info = await api.capabilityInfo()
            json(res, info && info.ok === true ? 200 : 409, info)
            return
          }
          // arch-new：新建工作区。路径必须由 api 侧围栏（家目录内真实目录），
          // 这里只做长度限制，不替它判断路径。
          if (body && body.action === 'arch-new') {
            if (typeof api.createWorkspace !== 'function') {
              json(res, 503, { ok: false, message: 'arch-new capability unavailable' })
              return
            }
            const path = typeof body.path === 'string' ? body.path : ''
            const title = typeof body.title === 'string' ? body.title.slice(0, 120) : ''
            if (path === '' || path.length > 4096) {
              json(res, 400, { ok: false, message: 'path required and must be ≤ 4096 chars' })
              return
            }
            const result = await api.createWorkspace(path, title)
            json(res, result?.ok === true ? 200 : 400, result)
            return
          }
          // arch-apply：首次搭建（只在未锁定时可写）。workspaceId + preset 都是枚举/白名单，
          // 不接受请求体给路径；真正的锁定判定在 api 侧用「会话数 + 骨架」两信号做。
          if (body && body.action === 'arch-apply') {
            if (typeof api.applyArchitecture !== 'function') {
              json(res, 503, { ok: false, message: 'arch-apply capability unavailable' })
              return
            }
            if (typeof body.workspaceId !== 'string' || body.workspaceId === '' ||
                typeof body.preset !== 'string' || body.preset === '') {
              json(res, 400, { ok: false, message: 'workspaceId and preset required' })
              return
            }
            const result = await api.applyArchitecture(body.workspaceId, body.preset)
            json(res, result?.ok === true ? 200 : 409, result)
            return
          }
          // arch-dispatch：锁定后派发整理任务到该区。同样只给 workspaceId + preset。
          if (body && body.action === 'arch-dispatch') {
            if (typeof api.dispatchReorg !== 'function') {
              json(res, 503, { ok: false, message: 'arch-dispatch capability unavailable' })
              return
            }
            if (typeof body.workspaceId !== 'string' || body.workspaceId === '' ||
                typeof body.preset !== 'string' || body.preset === '') {
              json(res, 400, { ok: false, message: 'workspaceId and preset required' })
              return
            }
            const result = await api.dispatchReorg(body.workspaceId, body.preset)
            json(res, result?.ok === true ? 200 : 409, result)
            return
          }
          // ------------------------------------------------ 0.12.0 工作流生态插件与缝合蓝图 (Stitch Ecosystem)
          if (body && body.action === 'stitch-blueprint') {
            if (typeof api.stitchBlueprint !== 'function') {
              json(res, 503, { ok: false, message: 'stitch-blueprint capability unavailable' })
              return
            }
            const result = await api.stitchBlueprint()
            json(res, result?.ok === true ? 200 : 409, result)
            return
          }
          if (body && body.action === 'stitch-diagnose') {
            if (typeof api.stitchDiagnose !== 'function') {
              json(res, 503, { ok: false, message: 'stitch-diagnose capability unavailable' })
              return
            }
            const result = await api.stitchDiagnose(typeof body.pluginId === 'string' ? body.pluginId : undefined)
            json(res, result?.ok === true ? 200 : 409, result)
            return
          }
          if (body && body.action === 'stitch-snippet') {
            if (typeof api.stitchSnippet !== 'function') {
              json(res, 503, { ok: false, message: 'stitch-snippet capability unavailable' })
              return
            }
            if (typeof body.pluginId !== 'string' || body.pluginId === '') {
              json(res, 400, { ok: false, message: 'pluginId required' })
              return
            }
            const result = await api.stitchSnippet(body.pluginId)
            json(res, result?.ok === true ? 200 : 409, result)
            return
          }
          if (body && body.action === 'stitch-apply-preview') {
            if (typeof api.stitchApplyPreview !== 'function') {
              json(res, 503, { ok: false, message: 'stitch-apply-preview capability unavailable' })
              return
            }
            if (typeof body.pluginId !== 'string' || body.pluginId === '') {
              json(res, 400, { ok: false, message: 'pluginId required' })
              return
            }
            const result = await api.stitchApplyPreview(body.pluginId)
            json(res, result?.ok === true ? 200 : 409, result)
            return
          }
          if (body && body.action === 'stitch-apply') {
            if (typeof api.stitchApply !== 'function') {
              json(res, 503, { ok: false, message: 'stitch-apply capability unavailable' })
              return
            }
            if (typeof body.pluginId !== 'string' || body.pluginId === '') {
              json(res, 400, { ok: false, message: 'pluginId required' })
              return
            }
            if (body.confirm !== true) {
              json(res, 400, { ok: false, message: '需要 confirm: true 才写入' })
              return
            }
            const result = await api.stitchApply(body.pluginId, true)
            json(res, result?.ok === true ? 200 : 409, result)
            return
          }
          if (body && (body.action === 'stitch-install-preview' || body.action === 'stitch-install')) {
            const ids = Array.isArray(body.pluginIds)
              ? body.pluginIds
              : (typeof body.pluginId === 'string' ? body.pluginId : '')
            if ((Array.isArray(ids) && ids.length === 0) || ids === '') {
              json(res, 400, { ok: false, message: 'pluginId required' })
              return
            }
            if (body.action === 'stitch-install-preview') {
              if (typeof api.stitchInstallPreview !== 'function') {
                json(res, 503, { ok: false, message: 'stitch-install-preview capability unavailable' })
                return
              }
              const result = await api.stitchInstallPreview(ids)
              json(res, result?.ok === true ? 200 : 409, result)
              return
            }
            if (typeof api.stitchInstall !== 'function') {
              json(res, 503, { ok: false, message: 'stitch-install capability unavailable' })
              return
            }
            if (body.confirm !== true) {
              json(res, 400, { ok: false, message: '需要 confirm: true 才安装' })
              return
            }
            const result = await api.stitchInstall(ids, true)
            json(res, result?.ok === true ? 200 : 409, result)
            return
          }
          if (body && body.action === 'pipeline-status') {
            if (typeof api.pipelineStatus !== 'function') {
              json(res, 503, { ok: false, message: 'pipelineStatus capability unavailable' })
              return
            }
            const result = await api.pipelineStatus(body.workspaceId)
            json(res, result?.ok === true ? 200 : 409, result)
            return
          }
          if (body && body.action === 'auto-reflow') {
            if (typeof api.autoReflow !== 'function') {
              json(res, 503, { ok: false, message: 'autoReflow capability unavailable' })
              return
            }
            const result = await api.autoReflow(body.workspaceId, body.options || {})
            json(res, result?.ok === true ? 200 : 409, result)
            return
          }
          if (body && body.action === 'match-task') {
            if (typeof api.matchTask !== 'function') {
              json(res, 503, { ok: false, message: 'matchTask capability unavailable' })
              return
            }
            const result = await api.matchTask(body.workspaceId, body.task || {})
            json(res, result?.ok === true ? 200 : 409, result)
            return
          }
          if (body && body.action === 'full-stitch-config') {
            if (typeof api.fullStitchConfig !== 'function') {
              json(res, 503, { ok: false, message: 'fullStitchConfig capability unavailable' })
              return
            }
            const result = await api.fullStitchConfig()
            json(res, result?.ok === true ? 200 : 409, result)
            return
          }
          if (body && body.action === 'memory-status') {
            if (typeof api.memoryStatus !== 'function') {
              json(res, 503, { ok: false, message: 'memoryStatus capability unavailable' })
              return
            }
            const result = await api.memoryStatus(body.workspaceId)
            json(res, result?.ok === true ? 200 : 409, result)
            return
          }
          if (body && body.action === 'memory-warmup') {
            if (typeof api.memoryWarmup !== 'function') {
              json(res, 503, { ok: false, message: 'memoryWarmup capability unavailable' })
              return
            }
            const result = await api.memoryWarmup(body.workspaceId)
            json(res, result?.ok === true ? 200 : 409, result)
            return
          }
          if (body && body.action === 'cross-task-prepare') {
            if (typeof api.crossTaskPrepare !== 'function') {
              json(res, 503, { ok: false, message: 'crossTaskPrepare capability unavailable' })
              return
            }
            const result = await api.crossTaskPrepare(body)
            json(res, result?.ok === true ? 200 : 409, result)
            return
          }
          if (body && body.action === 'injections') {
            if (typeof api.injections !== 'function') {
              json(res, 503, { ok: false, message: 'injections capability unavailable' })
              return
            }
            const result = await api.injections()
            json(res, result?.ok === true ? 200 : 409, result)
            return
          }
          // ------------------------------------------------ 0.11.0 全局架构层 / 验收条件 / 指纹
          // global：只读全局架构层（合作/缝合/验收条件/指纹规则）。root 固定在 $DSH_HOME。
          if (body && body.action === 'global') {
            if (typeof api.globalArch !== 'function') {
              json(res, 503, { ok: false, message: 'global capability unavailable' })
              return
            }
            const result = await api.globalArch()
            json(res, result?.ok === true ? 200 : 409, result)
            return
          }
          // global-set：保存全局架构层。content 必须是对象；不接受请求体里的路径。
          if (body && body.action === 'global-set') {
            if (typeof api.setGlobalArch !== 'function') {
              json(res, 503, { ok: false, message: 'global-set capability unavailable' })
              return
            }
            if (!body.content || typeof body.content !== 'object' || Array.isArray(body.content)) {
              json(res, 400, { ok: false, message: 'content must be object' })
              return
            }
            const result = await api.setGlobalArch(body.content)
            json(res, result?.ok === true ? 200 : 409, result)
            return
          }
          // gate-set：编辑本区一条闸门的验收通过条件（name/script/pass/why）。
          if (body && body.action === 'gate-set') {
            if (typeof api.setGatePass !== 'function') {
              json(res, 503, { ok: false, message: 'gate-set capability unavailable' })
              return
            }
            if (typeof body.workspaceId !== 'string' || body.workspaceId === '' ||
                !body.gate || typeof body.gate !== 'object' || Array.isArray(body.gate)) {
              json(res, 400, { ok: false, message: 'workspaceId and gate required' })
              return
            }
            const result = await api.setGatePass(body.workspaceId, body.gate)
            json(res, result?.ok === true ? 200 : 409, result)
            return
          }
          // gate-approve：人在面板确认后写入本区 agent/gate-approvals.json。
          // 只收工作区 id 和闸门名。脚本路径、哈希都由服务端从 VERIFY.md 现算。
          if (body && body.action === 'gate-approve') {
            if (typeof api.approveGate !== 'function') {
              json(res, 503, { ok: false, message: 'gate-approve capability unavailable' })
              return
            }
            if (typeof body.workspaceId !== 'string' || body.workspaceId === '' ||
                typeof body.gate !== 'string' || body.gate === '') {
              json(res, 400, { ok: false, message: 'workspaceId 和闸门名必填' })
              return
            }
            if (body.confirm !== true) {
              json(res, 400, { ok: false, message: '需要 confirm: true 才写入人审记录' })
              return
            }
            const result = await api.approveGate(body.workspaceId, body.gate, true)
            json(res, result?.ok === true ? 200 : 409, result)
            return
          }
          // fingerprint：目录指纹只读体检（声明 vs 实况），不写盘。
          if (body && body.action === 'fingerprint') {
            if (typeof api.archFingerprint !== 'function') {
              json(res, 503, { ok: false, message: 'fingerprint capability unavailable' })
              return
            }
            const result = await api.archFingerprint(typeof body.workspaceId === 'string' ? body.workspaceId : undefined)
            json(res, result?.ok === true ? 200 : 409, result)
            return
          }
          if (body && body.action === 'gate') {
            const action = body.gate
            if (typeof action !== 'string' || !GATE_ACTIONS.has(action)) {
              json(res, 400, { ok: false, message: 'gate must be one of: ' + [...GATE_ACTIONS].join(', ') })
              return
            }
            if (typeof api.runGate !== 'function') {
              json(res, 503, { ok: false, message: 'gate capability unavailable' })
              return
            }
            const gateArgs = Array.isArray(body.args) ? body.args.filter((a) => typeof a === 'string') : []
            // 根只由插件侧按白名单解析（workspaceId → 已注册工作区路径）。
            // 绝不信任请求体里的路径，也绝不退回 process.cwd()（2026-12-06 评审 H1）。
            // 人审哈希不从请求体注入 CLI。人在闸门行上点「确认批准」才写
            // agent/gate-approvals.json，哈希由服务端按当前脚本现算。
            const resultObj = await api.runGate(action, gateArgs, undefined, body.workspaceId)
            json(res, resultObj && resultObj.exit === 0 ? 200 : 409, { ok: resultObj?.exit === 0, ...resultObj })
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
