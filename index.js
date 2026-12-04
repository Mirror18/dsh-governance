/**
 * dsh-governance — 治理环结构强制层（阶段 2 MVP）。
 *
 * 只做一件事：`tools/pre-execute` 返回 `ask`（升级人审）。
 * 明确不做：自动拒绝（guard）、verdict 放行、导向注入、审计投影。
 *
 * 为什么只有 ask：插件拿不到宿主真实 argv（exec 只有 {name, arguments}），
 * 文本匹配必可被 sudo/bash -c/编码等绕过；自动拒绝 + verdict 放行会给出
 * 「已拦截」错觉且 verdict 可自签，比不开更危险。仅 ask 时漏匹配 = 不多问
 * （等价没装插件），人审批准即解决路径，语义诚实。
 *
 * 红线：waterfall 不拥有决策，必须 return next()；ask 只是「升级人审」，
 * 最终由 approval 层裁决（approval=never 时宿主会降级为 deny）。
 *
 * 开关：默认 false。启动时以 cordis config 的 askEnabled 为默认值，若状态文件
 * 存在则以其为准；人可在 设置 → 内置插件 → 治理环 面板里实时切换。
 *
 * 单实例不变量（安全评审 H4）：热重载时宿主可能「先 apply 新实例、后 dispose 旧实例」，
 * 若用布尔锁直接 return，新实例不注册、旧实例随后被拆 → 钩子消失（fail-open）。
 * 这里改为：新 apply 先拆除任何既存实例，再注册；注册失败时清理半成品并复位，
 * 绝不留下「已置位但没钩子」的状态。
 */
import { evaluateAsk } from './lib/policy.js'
import { readAskEnabled, writeAskEnabled } from './lib/config.js'
import { makeGovernanceRoute } from './lib/route.js'

export const name = 'dsh-governance'

const VERSION = '0.3.3'

/** 当前活跃实例；热重载时用于先拆旧再装新，保证单钩子。 */
let active = null

export function apply (ctx, config = {}) {
  // 新 apply 先于旧 dispose 时，先拆掉旧实例（幂等），避免钩子被后到的 dispose 拆空。
  if (active) {
    try { active.dispose() } catch {}
    active = null
  }

  const configDefault = config.askEnabled === true
  const closingStatus = config.closingState && typeof config.closingState === 'object' ? config.closingState : {}
  const stateOpts = typeof config.stateDir === 'string' && config.stateDir !== ''
    ? { stateDir: config.stateDir }
    : { env: process.env }

  // 状态文件优先（人在面板里改过），否则用 cordis config 的默认值。
  // 启动时异步读一次；读不到就保持默认，不阻塞 apply。
  let enabled = configDefault
  let stateLoaded = false
  readAskEnabled(stateOpts)
    .then((persisted) => {
      if (typeof persisted === 'boolean') enabled = persisted
      stateLoaded = true
      console.log(`[dsh-governance] askEnabled=${enabled}${typeof persisted === 'boolean' ? '（来自状态文件）' : '（来自配置默认值）'}`)
    })
    .catch(() => { stateLoaded = true })

  const onPreExecute = async (exec, next) => {
    const decision = evaluateAsk({
      toolName: exec.name,
      args: exec.arguments,
      closingStatus,
      enabled,
    })
    if (decision) return decision
    // 不拥有决策：任何情况下都把裁决权交回流水线。
    return next()
  }

  let disposePre = null
  let disposeRoute = null

  try {
    disposePre = ctx.on('tools/pre-execute', onPreExecute)
  } catch (error) {
    // 钩子都挂不上就彻底不装，避免「面板能开、实际没生效」的假象。
    console.warn('[dsh-governance] 挂载 tools/pre-execute 失败，插件未生效：' + (error?.message ?? error))
    throw error
  }

  // webServer 是可选能力：不声明 inject（未声明时直接读 ctx.webServer 会抛
  // `cannot get property "webServer" without inject`，日志里实测过）。
  // 用 ctx.reflect.get(name, false) 无 inject 需求地探测服务是否可用。
  //
  // I-37：宿主装配时本插件 apply 可能**早于** webServer 服务 provide，
  // 一次性探测永远拿到 undefined（日志里「宿主未提供 webServer」正是如此）。
  // 服务晚到时必须用 ctx.inject(['webServer'], cb) 延迟注入——cordis 会在
  // 服务就绪后回调，这是宿主给插件等的正确姿势，不用轮询/定时器。
  const probeWebServer = () => {
    try {
      const probe = ctx.reflect?.get?.('webServer', false)
      if (probe && typeof probe.register === 'function') return probe
    } catch {}
    try {
      const direct = ctx.webServer
      if (direct && typeof direct.register === 'function') return direct
    } catch {}
    return null
  }
  const webServer = probeWebServer()

  const api = {
    getStatus () {
      return { version: VERSION, askEnabled: enabled, stateLoaded, routeMounted: disposeRoute !== null }
    },
    async setEnabled (value) {
      await writeAskEnabled(value, stateOpts)
      enabled = value
      console.log(`[dsh-governance] askEnabled 已切换为 ${value}`)
    }
  }

  const mountRoute = (server) => {
    if (disposeRoute !== null) return
    try {
      disposeRoute = server.register(makeGovernanceRoute(api))
      console.log('[dsh-governance] 设置面板路由已挂载 /dsh-governance')
    } catch (err) {
      const msg = '[dsh-governance] 设置面板路由注册失败（不影响 ask 钩子）：' + (err?.message ?? err)
      try { ctx.logger?.warn?.(msg) } catch {}
      console.warn(msg)
    }
  }

  let disposeDeferred = null

  if (webServer) {
    mountRoute(webServer)
  } else if (typeof ctx.inject === 'function') {
    // 服务晚到：交给 cordis 回调，不做轮询。
    try {
      disposeDeferred = ctx.inject(['webServer'], (child) => {
        const late = child?.webServer
        if (late && typeof late.register === 'function') mountRoute(late)
      })
    } catch (err) {
      const msg = '[dsh-governance] 延迟注入 webServer 失败（不影响 ask 钩子）：' + (err?.message ?? err)
      try { ctx.logger?.warn?.(msg) } catch {}
      console.warn(msg)
    }
  } else {
    const msg = '[dsh-governance] 宿主未提供 webServer，设置面板不可用（ask 钩子照常工作）'
    try { ctx.logger?.warn?.(msg) } catch {}
    console.warn(msg)
  }

  console.log(`[dsh-governance] v${VERSION} mounted ask=${enabled}（仅人审提醒，无自动拒绝/verdict）`)

  const dispose = () => {
    try { disposePre?.() } catch {}
    try { disposeRoute?.() } catch {}
    try { disposeDeferred?.dispose?.() } catch {}
    try { disposeDeferred?.() } catch {}
    disposePre = null
    disposeRoute = null
    disposeDeferred = null
    if (active && active.dispose === dispose) active = null
  }
  active = { dispose }
  return dispose
}

/** 测试用：复位模块级状态，允许同一进程重新 apply。 */
export function resetHostState () {
  if (active) {
    try { active.dispose() } catch {}
  }
  active = null
}
