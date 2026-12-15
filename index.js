/**
 * dsh-governance — 项目整体架构看板 + 结构强制层（0.11.0）。
 *
 * `tools/pre-execute` 返回 `ask`（升级人审）：仅验证闭环一种情形
 * （lib/verdicts.js：交付前无 VERIFY.md 或无近期合格 verdict 时 ask）——这是宿主
 * 没有的能力。高危命令/写全局配置不再在本插件发 ask（2026-12-12 决策）：宿主原生
 * 审批 + auto-review 已覆盖，重复发 ask 在 approval/policy=never 下会直接变 denied，
 * 反而挡掉宿主自动审批；这类命令一律 next() 交回宿主。明确不做：自动拒绝、导向注入、
 * 审计投影。
 *
 * 人审开关只有宿主 `approval/policy=ask|never` 一个（0.11.0 起）：删掉了插件自己
 * 的 askEnabled 持久化开关与面板 toggle，以及死代码「收尾三件」。evaluateAsk 的
 * `enabled` 恒为 true —— 宿主 policy=never 时由宿主审批层把 ask 降级为 deny，
 * 插件不再决定「要不要问」，只负责「什么情形值得问」。
 *
 * 红线：waterfall 不拥有决策，必须 return next()；ask 只是「升级人审」。
 *
 * 方向 B（2026-12-13 用户拍板）：用户点「同意」只放行那一次工具调用，ask 文案里
 * 让人跑的 `dsh-gate init/gate` 宿主不会执行，于是没有新 verdict、6 小时窗口一过
 * 又弹同一句 ask。插件因此再挂一个 `approval/request` 前置监听：**先让宿主裁决，
 * 只在结果是 `allowed-once` 且确实是本插件自己发的那次 ask 时**，补跑一次
 * `dsh-gate`（逻辑见 lib/approve-auto-gate.mjs）。跑闸结果绝不影响审批 outcome。
 *
 * 单实例不变量（安全评审 H4）：热重载时宿主可能「先 apply 新实例、后 dispose 旧实例」，
 * 若用布尔锁直接 return，新实例不注册、旧实例随后被拆 → 钩子消失（fail-open）。
 * 这里改为：新 apply 先拆除任何既存实例，再注册；注册失败时清理半成品并复位。
 */
import { evaluateAsk } from './lib/policy.js'
import { resolvePosture, adaptDecisionForPosture, POSTURE_INFO } from './lib/posture.js'
import { makeGovernanceRoute } from './lib/route.js'
import { ACTIONS, resolveCliPath, runCli } from './lib/runner.mjs'
import { autoGateOnApprove, createPendingAsks, planAutoGate } from './lib/approve-auto-gate.mjs'
import { VERDICT_MAX_AGE_MS, hasRecentPassingVerdict } from './lib/verdicts.js'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { readGates } from './lib/verify-md.mjs'
import { pendingApprovals, readApprovals } from './lib/cli-status.mjs'
import { approveDeclaredGate } from './lib/gate-approve.mjs'
import { DOC_METHODS, DEFAULT_GATES, checkDocs, checkShared, readPresets, readProjectScheme, resolveScheme, writeProjectScheme } from './lib/scheme.mjs'
import { architectureState, scaffoldEntry, validateNewWorkspacePath } from './lib/architecture.js'
import { pluginBoard } from './lib/plugins.js'
import { buildCapabilityMap } from './lib/capability-map.js'
import { buildBaselineReport } from './lib/baseline.js'
import { buildReorgTask, canApplyArchitecture, canDispatch, resolveTaskboardWorkspace } from './lib/arch-board.js'
import { readGlobalArch, writeGlobalArch, archDisplayPath } from './lib/global-arch.js'
import { fingerprint } from './lib/fingerprint.js'
import { injectionBoard } from './lib/injections.js'
import { auditStitchStatus } from './lib/services/stitch-blueprint.js'
import { applyAlignment, diagnosePluginAlignment, generateAlignmentPatchSnippet, previewAlignmentApply } from './lib/services/stitch-sync.js'
import { applyStitchInstall, previewStitchInstall } from './lib/services/stitch-install.js'
import {
  getPipelineStatus,
  autoReflowFailure,
  matchTaskGates,
  generateFullStitchConfig,
} from './lib/services/synergy-hub.js'
import { getWorkspaceMemoryStatus, warmupWorkspaceMemory } from './lib/services/memory-governor.js'
import { prepareCrossWorkspaceTaskEnvelope } from './lib/services/cross-task-dispatcher.js'
import {
  boardSignalsFromFacts,
  latestVerdictByGate,
  pipelineLineStages,
  readReflowText,
  readVerdictRecords,
} from './lib/board-view.js'

export const name = 'dsh-governance'

const VERSION = '0.13.0'

/**
 * 面板数据源：本区闸门清单 + 待审 hash + 已批准记录。
 * 抽成独立导出函数是为了能被接口层测试直接调用——
 * 2026-12-06 踩过「单元测试全绿但面板空」：`readGates` 解构自错模块，
 * 只有对这条函数本身断言才抓得到。
 * @param {{ root: string, cli?: string }} opts
 */
export async function buildGateInfo ({ root, cli }) {
  try {
    // nullIfAbsent：本区没有 VERIFY.md 时返回 null，面板要显示成「尚未初始化」而不是报错。
    const gates = readGates(root, { nullIfAbsent: true })
    return {
      ok: true,
      root,
      cli,
      initialized: gates !== null,
      gates: gates === null ? [] : Object.keys(gates),
      pending: pendingApprovals(root),
      approved: Object.fromEntries(Object.entries(readApprovals(root)).map(([k, v]) => [k, v?.hash ?? null])),
    }
  } catch (error) {
    return { ok: false, root, message: String(error?.message ?? error) }
  }
}

/** 当前活跃实例；热重载时用于先拆旧再装新，保证单钩子。 */
let active = null

export function apply (ctx, config = {}) {
  // 新 apply 先于旧 dispose 时，先拆掉旧实例（幂等），避免钩子被后到的 dispose 拆空。
  if (active) {
    try { active.dispose() } catch {}
    active = null
  }

  // 0.11.0：删掉插件自己的 askEnabled 开关与状态文件持久化。人审是否生效完全由宿主
  // `approval/policy` 决定（policy=never 时宿主审批层把 ask 降级为 deny）。这里恒开，
  // 插件只判断「什么情形值得问」，不再有「要不要问」的第二套开关。
  const enabled = true
  const stateLoaded = true
  // 路由侧验证闭环动作的工作区根 —— 安全评审 H1 修正：显式配置 gateRoot 才作为固定根；
  // 否则不给根，runGate 一律拒绝（exit 2），绝不退回 process.cwd()。
  const gateRoot = typeof config.gateRoot === 'string' && config.gateRoot !== ''
    ? config.gateRoot
    : null

  // 方向 B（0.13.0 行为变更）：审批同意后自动补跑一次闸。默认开；置 false 即回退成旧行为
  // 「只放行工具调用、不跑闸」——循环弹出的问题会回来，但至少一个配置项就能关掉，
  // 不用卸插件。
  const autoVerifyOnApprove = config.autoVerifyOnApprove !== false
  const autoVerifyTimeoutMs = Number.isFinite(config.autoVerifyTimeoutMs) && config.autoVerifyTimeoutMs > 0
    ? Number(config.autoVerifyTimeoutMs)
    : undefined
  // `approval/request` 只带 { agent, toolName, callId }，不带工作区根；而跑闸必须知道
  // 跑哪个区。根的来源只能是 pre-execute 阶段按宿主同口径解析的那个（上方 resolveExecCwd），
  // 所以在这里留一张 callId → { root, toolName } 的短命关联表。
  const pendingAsks = createPendingAsks()
  const autoLogger = {
    info (message) {
      const msg = '[dsh-governance] ' + message
      try { ctx.logger?.info?.(msg) } catch {}
      console.log(msg)
    },
    warn (message) {
      const msg = '[dsh-governance] ' + message
      try { ctx.logger?.warn?.(msg) } catch {}
      console.warn(msg)
    },
  }

  // 路由调用 runGate(action, args) 时不带 cwd（HTTP 层拿不到「哪个会话发的」）。
  // 安全评审 H1 要求：绝不能因此退回某个全局目录去跑脚本 —— 显式选了会话才给根。
  // 面板接线前，路由侧 gate 动作一律 exit 2 并提示用会话工具；暂不开放「跑脚本」这条路。
  /**
   * 本次调用实际**落在哪个工作区**（安全评审 H2）。
   *
   * `exec.agent.session.header.cwd` 是会话**创建时**冻结的元数据，`working_directory` 工具
   * 或会话中途 cd 之后就不代表当前目录了。宿主真正的活投影是 `workingDirectory` 服务
   * （`get(session)` 同步读、`ensure(agent)` 异步解析）。若仍按 header.cwd 判定，就会出现
   * 「在已验证的 A 区里把交付动作执行到未验证的 B 区，却被判成 A 区合格」——静默放行。
   *
   * 口径（与宿主 `dsh-tool-bash` 一致）：
   *  1. 会话根 = `workingDirectory.get(session)` → 回落 `header.cwd`；
   *  2. 若这次调用自带 `workdir`，绝对路径直接用它；相对路径按宿主同口径拼到会话根上。
   * 拿不到就返回 undefined（调用方据此跳过判定，宁可漏问不误伤）。
   */
  /**
   * 会话**自己的**目录（活投影 → header.cwd），不含 `workdir` / `git -C` 的改写。
   *
   * 安全评审 H1：审批 `allowed-once` 只授权「这一次工具调用」。自动跑闸要按本区
   * VERIFY.md 执行脚本，就必须只落在会话自己的区；`workdir` / `git -C` 把判定根
   * 换到别的目录时，那条路径的内容不能成为被执行对象。
   */
  const sessionRootOf = (exec) => {
    let cwd
    const session = exec?.agent?.session
    // 宿主 ctx 是 Proxy：**未在 inject 里声明**的服务读一次就抛
    // `cannot get property "workingDirectory" without inject`（cordis/lib/index.js:1257）。
    // 本插件不声明 inject（声明了会把 apply 推迟到服务就绪，还可能拿不到），
    // 所以必须走 ctx.reflect.get(name, false) —— 不要求 inject 的读取路径，
    // 与上面探测 webServer 同一姿势。直接读 ctx.workingDirectory 只会抛，
    // 抛了再 catch 回落 header.cwd，等于 H2 的修复在生产里根本不存在（2026-12-06 实测：
    // 普通对象 ctx 的测试全绿，换成会抛的 Proxy 立刻红）。
    const service = (() => {
      try {
        const probe = ctx.reflect?.get?.('workingDirectory', false)
        if (probe && typeof probe.get === 'function') return probe
      } catch {}
      try {
        const direct = ctx.workingDirectory
        if (direct && typeof direct.get === 'function') return direct
      } catch {}
      return null
    })()
    try {
      const live = service && session ? service.get(session) : undefined
      if (typeof live === 'string' && live !== '') cwd = live
    } catch { /* 投影不可用就回落元数据 */ }
    if (typeof cwd !== 'string' || cwd === '') {
      const meta = exec?.agent?.session?.header?.cwd
      if (typeof meta === 'string' && meta !== '') cwd = meta
    }
    return typeof cwd === 'string' && cwd !== '' ? cwd : undefined
  }

  /**
   * `tools/pre-execute` 判定用的根：会话根 + `workdir` / `git -C` 的显式覆盖。
   * 拿不到就返回 undefined（调用方据此跳过判定，宁可漏问不误伤）。
   */
  const resolveExecCwd = (exec) => {
    const cwd = sessionRootOf(exec)
    if (cwd === undefined) return undefined

    const workdir = exec?.arguments?.workdir
    if (typeof workdir === 'string' && workdir !== '') {
      if (isAbsolute(workdir)) return workdir
      // 与宿主 `resolveWorkdir(modelWorkdir, sessionCwd)` 同口径：非绝对路径拼到会话根。
      return join(cwd, workdir)
    }

    // 安全评审 H3（2026-12-06）：`git -C <dir> commit` 把操作目录换掉，但会话 cwd 没变。
    // 只用会话根判定，会拿已验证区的 verdict 给未验证区的提交放行。
    // 命令里显式给出的目录优先，取第一个能解析成目录的 `-C <dir>` / `--git-dir`。
    const cmd = exec?.arguments?.command
    if (typeof cmd === 'string') {
      const target = gitDashC(cmd, cwd)
      if (target) return target
    }
    return cwd
  }

  /**
   * 从 shell 命令里取 `git -C <dir>` 的目标目录（安全评审 H3）。
   *
   * 只处理最常见的两种写法：`git -C <dir>` 与 `git -c k=v -C <dir>`（`-c` 只吃 k=v）；
   * 取不到、或目录不存在，返回 null（调用方回落会话根）。
   * 刻意不解析引号与变量展开：**误解析只会让判定根变严格或不判定，绝不放松**。
   */
  const gitDashC = (command, base) => {
    const m = command.match(/(?:^|[\s;&|(])git\s+((?:-[cC]\s+\S+\s+)*)/)
    if (!m) return null
    const flags = m[1] || ''
    const dirMatch = flags.match(/(?:^|\s)-C\s+(?:"([^"]+)"|'([^']+)'|(\S+))/)
    if (!dirMatch) return null
    const raw = dirMatch[1] || dirMatch[2] || dirMatch[3]
    if (typeof raw !== 'string' || raw === '') return null
    const abs = isAbsolute(raw) ? raw : join(base, raw)
    try {
      return statSync(abs).isDirectory() ? abs : null
    } catch {
      return null
    }
  }

  // 读宿主的审批策略（概念宪法 §1）。`ctx.get('approval')` 是宿主自己的消费方式
  // （dsh-tools/lib/pipeline.js:619 同款）；effectivePolicy 需要 session，从 exec 拿。
  // 拿不到服务/session 时返回 undefined → resolvePosture 回落 cooperative（宁可多问）。
  const readApprovalPolicy = (exec) => {
    try {
      const approval = ctx.get('approval')
      const session = exec?.agent?.session
      if (!approval || typeof approval.effectivePolicy !== 'function' || !session) return undefined
      return approval.effectivePolicy(session)
    } catch {
      return undefined
    }
  }

  // 面板「人与关口」只读展示用：宿主审批服务的配置默认策略（HTTP 无 session，
  // 不能用需要 session 的 effectivePolicy）。只读一个配置字符串，不裁决、不改写。
  const readConfiguredApprovalPolicy = () => {
    try {
      const approval = ctx.get('approval')
      const policy = approval && approval.config && approval.config.policy
      return typeof policy === 'string' && policy !== '' ? policy : undefined
    } catch {
      return undefined
    }
  }

  // deterministic posture 下自动跑闸：复用 approve-auto-gate 的后台跑闸核心，
  // 但由 pre-execute 直接触发（never 下 approval/request 不派发，方向 B 补手够不着）。
  // 关键：不阻断工具调用、不 approve；失败原样红灯上报。
  const runNeverPostureGate = (decision, root, exec) => {
    // 安全评审 H1（与 autoGateOnApprove 同口径）：判定根 root 可能来自
    // `workdir` / `git -C` 的显式覆盖，指向会话之外的任意目录。自动跑闸会执行
    // 该目录 VERIFY.md 声明的脚本——等于用一次交付调用换来执行任意目录代码。
    // 只允许在会话**自己的**目录跑；换过根就如实跳过、记日志。
    const sessionRoot = sessionRootOf(exec)
    if (typeof sessionRoot !== 'string' || sessionRoot === '' || root !== sessionRoot) {
      autoLogger.warn(`never posture 跳过自动跑闸（root-override）：本次交付在 ${root}，`
        + `不是本会话自己的目录 ${sessionRoot ?? '(未知)'}；不据此执行另一个目录里 VERIFY.md 声明的脚本。`)
      return
    }
    const cli = resolveCliPath()
    if (!cli) {
      autoLogger.warn('never posture 自动跑闸跳过：找不到 dsh-gate CLI。')
      return
    }
    let gates
    try { gates = readGates(root, { nullIfAbsent: true }) } catch (error) {
      autoLogger.warn('never posture 读 VERIFY.md 失败：' + (error?.message ?? error))
      return
    }
    const plan = planAutoGate(gates, { stale: true })
    if (plan === null) {
      autoLogger.warn('never posture 无可自动跑的闸门（无 VERIFY.md 或零声明），跳过。')
      return
    }
    // 后台执行，不 await、不阻断本次工具调用。
    void (async () => {
      try {
        const result = await runCli(cli, { root, action: plan.action, args: plan.args, timeoutMs: autoVerifyTimeoutMs })
        const exit = Number.isInteger(result?.exit) ? result.exit : 1
        const detail = String(result?.stderr || result?.stdout || '').trim().split('\n').slice(-4).join(' | ')
        if (exit === 0) {
          autoLogger.info(`never posture 自动跑闸通过：${plan.gate}${detail ? '（' + detail + '）' : ''}`)
        } else {
          // 红灯原样上报：exit + stderr，判断权交回委托人，不自行判「不适用」。
          autoLogger.warn(`【红灯】never posture 自动跑闸未通过：${plan.gate} exit ${exit}${detail ? ' | ' + detail : ''}`)
        }
      } catch (error) {
        autoLogger.warn(`【红灯】never posture 自动跑闸异常：${error?.message ?? error}`)
      }
    })()
  }

  const onPreExecute = async (exec, next) => {
    const root = resolveExecCwd(exec)
    // 方案层：本区在 agent/workflow.json（或全局默认 / 预设）里**声明**了哪些能力。
    // 声明里 verification=off 的区，交付动作就不再追问验证（声明即契约）；
    // 没声明（verification 缺省 enabled:false）同样不问——漏问只等于没装插件。
    // 解析失败一律回落「跟随总开关」，宁可多问一次，不因方案文件坏掉就静默放行。
    // 2026-12-06 纠偏：验证闭环**不再**按区开关。共享层（记忆体/Wiki/CLI/看板）是全项目共用的一份，
    // 每个项目要自己声明的是「文档按哪套知识库方法搭」。所以这里只跟总开关走：
    // 声明「本项目要不要验证」这件事已经不存在了——要验证就要有 VERIFY.md 与闸门，
    // 没有就是欠账，由 evaluateVerify 用 ask 如实报出来，而不是被一个勾选框静音。
    const verifyEnabled = enabled
    const decision = evaluateAsk({
      toolName: exec.name,
      args: exec.arguments,
      enabled,
      // 验证闭环需要知道「哪个工作区的 VERIFY.md」：会话创建元数据里带着绝对 cwd。
      // 拿不到（子代理/非常规会话）就不判定——宁可漏问，不误伤全体。
      root,
      verifyEnabled,
    })
    if (decision) {
      // 概念宪法 §1：按宿主审批策略决定 posture。never 下 ask 无放行路径，
      // 改走 deterministic（自动跑闸）或 unsupported（放行+标记），绝不返回会被宿主
      // 直接 reject 的 ask（R3：解除路径必须存在）。
      const policy = readApprovalPolicy(exec)
      const canAutoGate = autoVerifyOnApprove && typeof root === 'string' && root !== ''
      const posture = resolvePosture({ policy, canAutoGate })
      const adapted = adaptDecisionForPosture(decision, posture)

      if (adapted.kind === 'auto-gate') {
        // deterministic：后台自动跑闸，然后放行本次工具调用（不 approve、不阻断）。
        runNeverPostureGate(adapted, root, exec)
        return next()
      }
      if (adapted.kind === 'pass-flag') {
        // unsupported：放行并如实标记，不假装验过。
        autoLogger.info('never posture: ' + adapted.displayReason)
        return next()
      }

      // cooperative：沿用原 ask + 方向 B 补手。
      // 把「这次 ask 属于哪个区」记下来，供 approval/request 回调回连。
      // 只在**本插件真的要发 ask** 时登记——没发 ask 的调用不该有自动跑闸的资格。
      // callId 缺失（非常规会话）就记不下，回调侧会当作「不是我们的审批」跳过。
      if (adapted.kind === 'ask' && autoVerifyOnApprove) {
        try {
          pendingAsks.remember(exec?.callId, {
            root,
            // 安全评审 H1/M1：跑闸只认会话自己的目录，且必须由同一个 agent 取回。
            sessionRoot: sessionRootOf(exec),
            toolName: exec?.name,
            owner: exec?.agent,
          })
        } catch (error) {
          autoLogger.warn('登记审批关联失败（不影响 ask 本身）：' + (error?.message ?? error))
        }
      }
      return adapted
    }
    // 不拥有决策：任何情况下都把裁决权交回流水线。
    return next()
  }

  /**
   * 审批结果的**事后补手**（方向 B，2026-12-13 用户拍板）。
   *
   * 宿主 `user-approval` 用 waterfall 派发 `approval/request`，所以这里 `prepend: true`
   * 挂最外层：先 `await next()` 拿宿主真实裁决（不抢先、不改写、不替用户做决定），
   * 再只对「本插件自己发的那次 ask 且被 allowed-once 批准」补跑一次闸。
   *
   * 红线：**无论跑闸成功、失败、超时还是抛错，都原样返回宿主的 outcome**。
   * 自动跑闸是补手，不是审批的一部分；它绝不能把用户的「同意」变成拒绝，
   * 也不能因为它自己出错就阻断那次工具调用。
   */
  const onApprovalRequest = async (request, next) => {
    const outcome = await next()
    // 安全评审 M2：**不阻塞**裁决。闸门最长可跑 2 分钟，若在这里 await，工具调用会被
    // 挂住，宿主取消信号还会与它竞速，把 allowed-once 变成 cancelled。补手放后台跑，
    // 结果只进日志；裁决立即原样返回。
    if (outcome === 'allowed-once' && autoVerifyOnApprove) {
      const fire = () => autoGateOnApprove({
        request,
        outcome,
        owner: request?.agent,
        pending: pendingAsks,
        cli: resolveCliPath(),
        runCli,
        readGates,
        // 6 小时内已有合格 verdict 就不重跑（评审 M3）；窗口与 ask 判定同一份常量。
        hasFreshVerdict: (root) => hasRecentPassingVerdict(root, Date.now(), VERDICT_MAX_AGE_MS),
        logger: autoLogger,
        ...autoVerifyTimeoutMs === undefined ? {} : { timeoutMs: autoVerifyTimeoutMs },
      })
      try {
        void fire().catch((error) => {
          autoLogger.warn('审批后自动跑闸异常（审批结果不受影响）：' + (error?.message ?? error))
        })
      } catch (error) {
        autoLogger.warn('审批后自动跑闸启动失败（审批结果不受影响）：' + (error?.message ?? error))
      }
    }
    return outcome
  }

  /**
   * 把面板传来的 workspaceId（或工作区**标题**）解析成**已注册工作区**的绝对路径。
   * 白名单来源是宿主自己的工作区台账（storage），不是请求体——请求体只提供 id / 名字。
   * 读不到台账时返回 null（fail-closed）。
   *
   * 2026-12-06 浏览器实测：面板挂在 `main` 插槽时宿主**不传** workspaceId，DOM 里也没有
   * 可用的 data 属性，唯一稳定可见的是路由里的工作区分段（`#/workspace/<title>/session/…`）。
   * 所以允许按 `title` 精确匹配——但**只接受唯一命中**，重名一律拒绝，避免选错区跑错闸。
   */
  const resolveWorkspaceRoot = (workspaceId) => {
    if (typeof workspaceId !== 'string' || workspaceId === '') return null
    try {
      const file = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'storages', 'workspace.json')
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      const table = raw?.tables?.workspaces || {}
      const asPath = (meta) => {
        const p = typeof meta?.path === 'string' ? meta.path : null
        return p && p.startsWith('/') ? p : null
      }
      const direct = table[workspaceId]
      if (direct) return asPath(direct)
      const titleHits = Object.values(table).filter((meta) => meta && meta.title === workspaceId)
      return titleHits.length === 1 ? asPath(titleHits[0]) : null
    } catch {
      return null
    }
  }

  /** 宿主台账里的全部工作区（只读、只给 id/title/path 存在性），供面板做选择器。 */
  const listWorkspaces = () => listWorkspaceRecords().map(({ path, ...rest }) => rest)

  /** 方法 id → 人看的标签（面板与派发任务正文共用一份事实）。 */
  const methodLabel = (id) => {
    const m = DOC_METHODS.find((x) => x.id === id)
    return m ? m.label : id
  }

  /**
   * 取宿主 workspaceRegistry（服务晚到时用 inject 回调，但不轮询）。
   * 与 webServer 同姿势：先 reflect，失败再直接取 ctx。
   */
  const probeRegistry = () => {
    try {
      const r = ctx.reflect?.get?.('workspaceRegistry', false)
      if (r && typeof r.create === 'function') return r
    } catch {}
    try {
      if (ctx.workspaceRegistry && typeof ctx.workspaceRegistry.create === 'function') return ctx.workspaceRegistry
    } catch {}
    return null
  }

  /** 取本机 Web 服务 origin（同源派发 taskboard 任务用），拿不到返回 null。 */
  const probeOrigin = () => {
    const server = probeWebServer()
    try {
      return typeof server?.getOrigin === 'function' ? server.getOrigin() : null
    } catch {
      return null
    }
  }

  /**
   * 台账原始记录（含绝对路径，**只在服务端内部用**，不下发给面板）。
   * 按 id 取根比按 title 取更安全：title 可重名，resolveWorkspaceRoot 的重名拒绝
   * 会让矩阵里两个重名区同时显示「未知工作区」。
   */
  const listWorkspaceRecords = () => {
    try {
      const file = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'storages', 'workspace.json')
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      const table = raw?.tables?.workspaces || {}
      return Object.entries(table)
        .map(([id, meta]) => ({
          id,
          title: typeof meta?.title === 'string' ? meta.title : id,
          path: typeof meta?.path === 'string' && meta.path.startsWith('/') ? meta.path : null,
          present: typeof meta?.path === 'string' && existsSync(meta.path),
        }))
        .sort((a, b) => a.title.localeCompare(b.title))
    } catch {
      return []
    }
  }

  /**
   * 注入体检的唯一入口。三处调用（globalArch / archInfo / injections action）必须同源：
   * 漏传 workspaces 会只读全局 AGENTS.md，把「有重复」读成「没重复」，等于同一判断写两遍且两遍不一致。
   */
  const injectionSnapshot = () => injectionBoard({ workspaces: listWorkspaceRecords() })

  let disposePre = null
  let disposeRoute = null
  let disposeApproval = null

  try {
    disposePre = ctx.on('tools/pre-execute', onPreExecute)
  } catch (error) {
    // 钩子都挂不上就彻底不装，避免「面板能开、实际没生效」的假象。
    console.warn('[dsh-governance] 挂载 tools/pre-execute 失败，插件未生效：' + (error?.message ?? error))
    throw error
  }

  // 方向 B：审批结果的补手。prepend 让它成为 waterfall 最外层——先拿到宿主裁决，
  // 再决定要不要补跑闸。挂载失败不算致命：退化成 0.13.0 的旧行为（只提醒不跑闸），
  // 而不是让整个插件不生效。
  if (autoVerifyOnApprove) {
    try {
      disposeApproval = ctx.on('approval/request', onApprovalRequest, { prepend: true })
    } catch (error) {
      disposeApproval = null
      autoLogger.warn('挂载 approval/request 失败，自动跑闸不生效（交付 ask 照常提醒）：' + (error?.message ?? error))
    }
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
      // 0.11.0：不再暴露 askEnabled/stateLoaded —— 宿主 approval/policy 是唯一开关。
      return { version: VERSION, routeMounted: disposeRoute !== null }
    },
    // 面板用的只读快照：待审闸门（要人确认 hash）、已批准记录、CLI 路径。
    // 全部**只读**，不 spawn 脚本——打开面板不该有副作用。
    async gateInfo (workspaceId) {
      const base = resolveWorkspaceRoot(workspaceId) || gateRoot
      if (!base) {
        // 没指定区不算错误：面板是全局入口，本就可能还没选。把可选列表一起给出，
        // 让界面能直接选，而不是只显示一句「未指定工作区」。
        return { ok: false, root: null, workspaces: listWorkspaces(), message: '未选择工作区' }
      }
      const gateInfo = await buildGateInfo({ root: base, cli: resolveCliPath() })
      return { ...gateInfo, workspaces: listWorkspaces() }
    },
    /**
     * 面板主数据源：共享层快照 + 每个区的**文档搭建方式**。
     * 一次给全所有区是刻意的——面板主体是「每个项目的文档按什么方法搭」，一屏看全部，
     * 不该让人一个个点开才知道哪区还没定方法。检查只用文件事实，不 spawn、无副作用。
     * 共享层（记忆体/Wiki/CLI/看板）读一次给全体，不按区重复。
     */
    async schemeInfo (workspaceId) {
      const records = listWorkspaceRecords()
      const list = records.map(({ path, ...rest }) => rest)
      const presets = readPresets()
      // 共享层：全项目一份，读一次就够（不按区变化，面板只展示不可勾选）。
      const shared = checkShared()

      // 矩阵：每个区只给轻量摘要（文档方法 + 是否有欠账），避免一次回太多。
      const matrix = records.map((w) => {
        const root = w.path && w.present ? w.path : null
        const real = root ? resolveScheme(root, { presets }) : { docs: {}, docsSource: 'undeclared', projectFile: null, scheme: null }
        const docs = root ? checkDocs(root, real) : { method: null, entry: null, issues: [] }
        return {
          id: w.id,
          title: w.title,
          present: w.present,
          hasProjectFile: real.projectFile !== null,
          scheme: real.scheme,
          method: docs.method ? docs.method.id : null,
          methodLabel: docs.method ? docs.method.label : null,
          issues: docs.issues.length,
        }
      })

      const base = resolveWorkspaceRoot(workspaceId) || gateRoot
      if (!base) {
        return { ok: false, root: null, workspaces: list, matrix, presets: presets.map((p) => p.name), shared, message: '未选择工作区' }
      }
      const resolved = resolveScheme(base, { presets })
      const docs = checkDocs(base, resolved)
      // buildGateInfo 是 async：直接展开 Promise 只会得到空对象（2026-12-06 实测
      // `scheme` 响应里缺 ok/root/gates），必须先 await 再合并。
      const gateInfo = await buildGateInfo({ root: base, cli: resolveCliPath() })
      return {
        ...gateInfo,
        workspaces: list,
        matrix,
        presets: presets.map((p) => p.name),
        // 共享层快照（只读）：记忆体 / Wiki 规则 / CLI / 看板 / 联网检索。
        shared,
        // 项目层：这个区的文档按哪套方法搭、入口在哪、有没有欠账。
        scheme: {
          name: resolved.scheme,
          globalPresent: resolved.globalPresent,
          projectFile: resolved.projectFile,
          projectBroken: resolved.projectBroken,
          docs: resolved.docs,
          docsSource: resolved.docsSource,
          problems: resolved.problems,
          check: docs,
          // 方法元数据与文档共用一份事实：管理单元 / 靠什么检索 / 哪种规模会失效。
          methods: DOC_METHODS.map((m) => ({
            id: m.id, label: m.label, hint: m.hint, unit: m.unit, index: m.index, breaks: m.breaks,
          })),
          // 闸门清单：base 是全局默认结构，effective 是叠加本项目增删后的实际清单。
          gatesList: resolved.gates,
        },
      }
    },
    /** 写项目层方案（只写该区 agent/workflow.json 的 docs / scheme）。 */
    async setProjectScheme (workspaceId, patch) {
      const base = resolveWorkspaceRoot(workspaceId)
      // 根只能来自宿主台账——不接受请求体给路径（否则等于开放任意写）。
      if (!base) return { ok: false, message: '未知工作区：' + String(workspaceId) }
      return writeProjectScheme({ root: base, patch })
    },

    // ---------------------------------------------------------------- 项目整体架构看板（D-37）
    // ---------------------------------------------------------------- 全局架构层（D-38，m01814/m01846）
    /**
     * 多一层目录：`~/.dsh/dsh-governance/architecture/config.json`。
     * 本机一份、全项目共用，放「各工作区里重复且不可更改的内容」——插件联动配合
     * （cooperation）、本插件的缝合定位（stitch）、闸门验收通过条件（gatePasses）、
     * 目录指纹规则（fingerprints）。面板可读、可直接编辑（自由 JSON），不参与任何判定。
     */
    async globalArch () {
      const arch = readGlobalArch()
      return {
        ok: true,
        present: arch.present,
        display: archDisplayPath(),
        arch,
        // D-39：通用闸门（根目录总表）与工作区自定义闸门分层展示的依据。
        // DEFAULT_GATES 是插件内置的通用清单，与每个项目 VERIFY.md 里那几行一致。
        commonGates: DEFAULT_GATES.map((g) => ({
          name: g.name, script: g.script, why: g.why || '', pass: g.pass || '',
        })),
        // 全局注入：AGENTS.md / skills / 各区 AGENTS.md 的只读体检（m02544 第 4 点）。
        injections: injectionSnapshot(),
      }
    },

    /** 保存全局架构层：内容必须是由 readGlobalArch 形状来的对象，路径固定不接受请求体。 */
    async setGlobalArch (content) {
      if (!content || typeof content !== 'object' || Array.isArray(content)) {
        return { ok: false, message: '全局架构内容必须是对象' }
      }
      const written = writeGlobalArch(content)
      if (!written.ok) return written
      return { ok: true, file: written.file, display: archDisplayPath() }
    },

    /**
     * 闸门「验收通过条件」可在页面修改（用户 m01814 第 3 点）：
     * 把一条 `{name, script, pass, why}` 写进**本区** agent/workflow.json 的 docs.gates.add
     * （复用 writeProjectScheme 的全部围栏：路径固定、未知键拒、符号链接拒、原子 rename）。
     * 这里只改描述文字，不替人改脚本；脚本一改，人审 hash 会变（旧批准失效）由 CLI 把关。
     * 「保存验收条件」和「添加自定义闸门」都进这里。写入前看 architectureState：
     * 锁定（有会话，或 agent/workflow.json 与 VERIFY.md 都在）就拒绝，不写盘。
     */
    async setGatePass (workspaceId, gate) {
      const base = resolveWorkspaceRoot(workspaceId)
      if (!base) return { ok: false, written: false, message: '未知工作区：' + String(workspaceId) }
      if (!gate || typeof gate !== 'object' || typeof gate.name !== 'string' || typeof gate.script !== 'string') {
        return { ok: false, written: false, message: '闸门条目需要 name 与 script' }
      }
      const arch = architectureState(base)
      if (arch.locked) {
        return {
          ok: false,
          written: false,
          locked: true,
          message: '架构已锁定，不能从面板改自定义闸门。这次没有写盘。',
        }
      }
      const add = { name: gate.name, script: gate.script }
      if (typeof gate.pass === 'string') add.pass = gate.pass
      if (typeof gate.why === 'string') add.why = gate.why
      // 读现有 add 列表，替换同名条目（不改其它条目、不动 remove）。
      const proj = readProjectScheme(base)
      const prev = proj && proj.docs && proj.docs.gates && Array.isArray(proj.docs.gates.add)
        ? proj.docs.gates.add.filter((g) => g && g.name !== gate.name)
        : []
      const written = writeProjectScheme({ root: base, patch: { docs: { gates: { add: [...prev, add] } } } })
      if (!written.ok) return { ok: false, message: written.message }
      return { ok: true, file: written.file, name: gate.name, note: '脚本路径如有改动，旧哈希对不上，闸门行会重新变成待审。在这一行点「确认批准」才更新人审记录。' }
    },

    /**
     * 只读「目录指纹」体检（用户 m01814 第 4 点 + m02023 放宽）：按全局配置里的
     * 通用目录分级规则排查本区，给出 `{inferred, confidence, evidence, mismatch}`。
     * 纯 exists/readdir、零写盘；**声明永远优先**，指纹只提示「声明 vs 实况」的差异，
     * 绝不改写 docs.method（agent-2 结论：目录指纹是证人与校对，不是判官）。
     */
    async archFingerprint (workspaceId) {
      const base = resolveWorkspaceRoot(workspaceId)
      if (!base) return { ok: false, message: '未知工作区：' + String(workspaceId) }
      const arch = readGlobalArch()
      const real = resolveScheme(base)
      const fp = fingerprint(base, {
        rules: arch.fingerprints || [],
        declared: real.docs && real.docs.method ? real.docs.method : null,
      })
      return { ok: true, ...fp }
    },

    // 0.12.0 工作流生态插件与缝合蓝图 (Stitch Ecosystem)
    async stitchBlueprint () {
      return auditStitchStatus()
    },
    async stitchDiagnose (pluginId) {
      return diagnosePluginAlignment(pluginId)
    },
    async stitchSnippet (pluginId) {
      return generateAlignmentPatchSnippet(pluginId)
    },
    async stitchApplyPreview (pluginId) {
      return previewAlignmentApply(pluginId)
    },
    async stitchApply (pluginId, confirm) {
      return applyAlignment(pluginId, confirm)
    },
    async stitchInstallPreview (pluginIds) {
      return previewStitchInstall(pluginIds)
    },
    async stitchInstall (pluginIds, confirm) {
      return applyStitchInstall(pluginIds, confirm)
    },
    /**
     * 人审写入。根只从 workspaceId 查宿主台账。
     * 不看 architectureState。锁定拒绝的是 applyArchitecture 改骨架，以及 setGatePass 改自定义闸门。
     * 「确认批准」在锁定区仍然写入。
     */
    async approveGate (workspaceId, gateName, confirm) {
      const base = resolveWorkspaceRoot(workspaceId)
      if (!base) return { ok: false, written: false, message: '未知工作区：' + String(workspaceId) }
      return approveDeclaredGate(base, gateName, { confirm })
    },
    async injections () {
      // 与 globalArch/archInfo 走同一个入口：漏传 workspaces 会让同一次审计得出相反结论
      // （只读全局 AGENTS.md → no/light；带上各区 → yes/heavy），这是「同一判断写两遍」。
      return { ok: true, items: injectionSnapshot() }
    },
    async pipelineStatus (workspaceId) {
      const base = resolveWorkspaceRoot(workspaceId) || gateRoot
      if (!base) return { ok: false, message: '未找到工作区' }
      try {
        const status = getPipelineStatus(base)
        return { ok: true, ...status }
      } catch (err) {
        return { ok: false, message: err.message }
      }
    },
    async autoReflow (workspaceId, options = {}) {
      const base = resolveWorkspaceRoot(workspaceId) || gateRoot
      if (!base) return { ok: false, message: '未找到工作区' }
      try {
        const result = autoReflowFailure(base, options)
        return result
      } catch (err) {
        return { ok: false, message: err.message }
      }
    },
    async matchTask (workspaceId, task = {}) {
      const base = resolveWorkspaceRoot(workspaceId) || gateRoot
      if (!base) return { ok: false, message: '未找到工作区' }
      try {
        const result = matchTaskGates(base, task)
        return { ok: true, ...result }
      } catch (err) {
        return { ok: false, message: err.message }
      }
    },
    async fullStitchConfig () {
      return { ok: true, config: generateFullStitchConfig() }
    },
    async memoryStatus (workspaceId) {
      const base = resolveWorkspaceRoot(workspaceId) || gateRoot
      if (!base) return { ok: false, message: '未找到工作区' }
      try {
        const status = getWorkspaceMemoryStatus(base)
        return { ok: true, status }
      } catch (err) {
        return { ok: false, message: err.message }
      }
    },
    async memoryWarmup (workspaceId) {
      const base = resolveWorkspaceRoot(workspaceId) || gateRoot
      if (!base) return { ok: false, message: '未找到工作区' }
      try {
        const result = warmupWorkspaceMemory(base)
        return { ok: true, ...result }
      } catch (err) {
        return { ok: false, message: err.message }
      }
    },
    async crossTaskPrepare (data = {}) {
      try {
        const sourceBase = resolveWorkspaceRoot(data.sourceWorkspaceId) || gateRoot
        const targetBase = resolveWorkspaceRoot(data.targetWorkspaceId)
        if (!sourceBase || !targetBase) {
          return { ok: false, message: '未找到源或目标工作区' }
        }
        const envelope = prepareCrossWorkspaceTaskEnvelope({
          sourceWorkspacePath: sourceBase,
          targetWorkspacePath: targetBase,
          title: data.title || '跨工作区协同任务',
          description: data.description || '',
          urgency: data.urgency || 'normal'
        })
        return { ok: true, envelope }
      } catch (err) {
        return { ok: false, message: err.message }
      }
    },

    /**
     * 面板主数据源 = 三块只读事实 + 每区的「首次搭建 / 已锁定」状态：
     *   - globalArch：全局架构层（合作/缝合/验收条件/指纹规则）一份，本机共用；
     *   - fingerprint：选中区的目录指纹体检（声明 vs 实况），只读；
     *   - shared：共享设施（记忆体/Wiki/CLI/看板/检索），全项目一份、只读；
     *   - plugins：工作流相关三方插件实况（启用了哪些/被调成什么样/配置写在哪），
     *     插件进程级加载，`perWorkspace:false` 明确回答「不能按区启用」；
     *   - workspaces：每个区的架构状态（locked / skeleton / 当前方法 / 入口）。
     * 预设清单单独给全（label + description + docs），供「首次搭建」选择。
     * 全部文件事实，不 spawn、不写盘。
     */
    async archInfo (workspaceId) {
      const records = listWorkspaceRecords()
      const presets = readPresets()
      const shared = checkShared()
      const plugins = pluginBoard()
      const globalArch = readGlobalArch()
      const emptySignals = { mismatch: false, pending: 0, red: 0, declared: null, inferred: null }
      const workspaces = records.map((w) => {
        const root = w.path && w.present ? w.path : null
        const arch = root ? architectureState(root) : { root: null, sessions: 0, skeleton: { hasScheme: false, hasVerify: false, ready: false }, stage: 'S0', label: '未搭建', locked: false, reason: '目录不可达或路径未登记' }
        const real = root ? resolveScheme(root, { presets }) : { docs: {}, docsSource: 'undeclared', projectFile: null, scheme: null }
        // 左侧列表的问题标记：只读，不改闸门判定。单个区读失败就当没有标记。
        let signals = emptySignals
        if (root) {
          let fpHit = null
          let pendingList = []
          let verdicts = []
          try {
            fpHit = fingerprint(root, {
              rules: globalArch.fingerprints || [],
              declared: real.docs && real.docs.method ? real.docs.method : null,
            })
          } catch { fpHit = null }
          try { pendingList = pendingApprovals(root) } catch { pendingList = [] }
          try { verdicts = readVerdictRecords(root) } catch { verdicts = [] }
          signals = boardSignalsFromFacts({ fp: fpHit, pending: pendingList, verdicts })
        }
        return {
          id: w.id,
          title: w.title,
          present: w.present,
          arch,
          scheme: real.scheme,
          docs: real.docs,
          docsSource: real.docsSource,
          method: real.docs && real.docs.method ? real.docs.method : null,
          methodLabel: real.docs && real.docs.method && methodLabel(real.docs.method),
          entry: real.docs && real.docs.entry ? real.docs.entry : null,
          signals,
        }
      })
      const base = resolveWorkspaceRoot(workspaceId) || gateRoot
      // 前端从路由拿到的是「工作区标题」（不是 id），所以 selected 要按 id 或 title 两种都认。
      const selected = workspaces.find((w) => w.id === workspaceId || w.title === workspaceId) || null
      // 选中区的闸门快照也一并给全，让「架构看板」一屏就能看到本区判据；
      // 锁定后闸门也是「整理」的对象（派任务改 VERIFY.md），不是这里能直接改的。
      let gateInfo = null
      if (base) {
        try { gateInfo = await buildGateInfo({ root: base, cli: resolveCliPath() }) } catch { gateInfo = null }
      }
      const fp = base ? fingerprint(base, {
        rules: globalArch.fingerprints || [],
        declared: selected && selected.docs && selected.docs.method ? selected.docs.method : null,
      }) : null
      // 0.11.0：把「生效闸门清单」连 script/pass/why 一起给面板，供「验收通过条件」编辑卡用。
      // checkDocs 只读算差，不写盘；pass 是给人看的描述文字，判定路径不读它。
      const real = base ? resolveScheme(base, { presets }) : null
      const docsCheck = base && real ? checkDocs(base, real) : null
      let pipeline = null
      let verdictRecords = []
      let reflowText = ''
      if (base) {
        try { pipeline = getPipelineStatus(base) } catch { pipeline = null }
        try { verdictRecords = readVerdictRecords(base) } catch { verdictRecords = [] }
        try { reflowText = readReflowText(base) } catch { reflowText = '' }
      }
      // 基线对齐（面板「定盘星」核心）：把已算好的各区事实 + 插件配合诊断，
      // 交给纯函数比对出 drift[]。不新增路由/读盘/跑脚本；对齐按钮复用既有动作。
      let stitchDiag = null
      try { stitchDiag = diagnosePluginAlignment() } catch { stitchDiag = null }
      const alignment = buildBaselineReport({
        workspaces,
        diagnoses: stitchDiag && Array.isArray(stitchDiag.diagnoses) ? stitchDiag.diagnoses : [],
      })
      return {
        ok: true,
        root: base,
        shared,
        plugins,
        gateInfo,
        alignment,
        // 「人与关口」：三 posture 的人读口径 + 宿主配置默认策略（只读展示，不参与判定）。
        approval: {
          configuredPolicy: readConfiguredApprovalPolicy() || null,
          postures: POSTURE_INFO,
          constitution: 'docs/解释/治理环概念宪法-2026-12-14.md',
        },
        pipeline,
        latestVerdicts: latestVerdictByGate(verdictRecords),
        pipelineView: pipelineLineStages(pipeline, verdictRecords, reflowText),
        effectiveGates: docsCheck && Array.isArray(docsCheck.gates) ? docsCheck.gates : [],
        presets: presets.map((p) => ({ name: p.name, label: p.label, description: p.description, docs: p.docs, error: p.error })),
        workspaces,
        selected: selected ? { id: selected.id, title: selected.title, arch: selected.arch } : null,
        globalArch: { present: globalArch.present, display: archDisplayPath(), cooperation: globalArch.cooperation, stitch: globalArch.stitch, gatePasses: globalArch.gatePasses, fingerprints: globalArch.fingerprints, note: globalArch.note },
        commonGates: DEFAULT_GATES.map((g) => ({ name: g.name, script: g.script, why: g.why || '', pass: g.pass || '' })),
        injections: injectionSnapshot(),
        fingerprint: fp,
        stitch: auditStitchStatus(),
        // 与 alignment 同源：同一份诊断算一次，避免两处调用得出不同结论（判断分叉）。
        stitchDiagnose: stitchDiag || { ok: false, message: '插件配合诊断读取失败' },
        memoryStatus: base ? getWorkspaceMemoryStatus(base) : null,
      }
    },

    /**
     * 能力地图（附属能力，只读）：三问盘点——① DSH 内置底座 ② 插件六域 ③ 最终需要与按项目类型预设。
     * 复用已读好的数据源快照，不写盘、不 spawn、不读凭证，也不引入按区开关（宿主是进程级）。
     */
    async capabilityInfo () {
      // 与 archInfo 的 stitchDiag / 面板「插件配合」卡同源：同一次 diagnose 的口径，避免判断分叉。
      let diagnoses = []
      try { diagnoses = diagnosePluginAlignment().diagnoses || [] } catch { diagnoses = [] }
      return buildCapabilityMap({
        plugins: pluginBoard(),
        presets: readPresets(),
        shared: checkShared(),
        diagnoses,
      })
    },

    /**
     * 在面板里新建工作区：路径先过 validateNewWorkspacePath 围栏（家目录内真实目录），
     * 再调宿主 `workspaceRegistry.create(path, title)`（宿主自己还会 realpath 一次）。
     * 只注册，不搭骨架——搭骨架由下一步 applyArchitecture 在无会话时做。
     */
    async createWorkspace (path, title) {
      const check = validateNewWorkspacePath(path, title)
      if (!check.ok) return { ok: false, message: check.message }
      const registry = probeRegistry()
      if (!registry || typeof registry.create !== 'function') {
        return { ok: false, message: '宿主未提供 workspaceRegistry，无法在面板里新建工作区；请在宿主界面新建' }
      }
      try {
        const entity = await registry.create(check.root, check.title)
        const root = typeof entity?.path === 'string' ? entity.path : check.root
        return { ok: true, root, title: check.title, id: entity?.id ?? null }
      } catch (error) {
        return { ok: false, message: '新建工作区失败：' + (error?.message ?? String(error)) }
      }
    },

    /**
     * 首次搭建：把「init 模式」从命令行挪到面板里做（用户 m01099）。
     * 只在架构未锁定时可写；锁定一律拒绝并提示改走派发整理任务。
     * 三件原子动作：① 写 agent/workflow.json（复用 writeProjectScheme，含全部围栏）
     * ② 跑共享 CLI 的 init 补 VERIFY.md + agent/ 骨架 ③ 落文档入口桩（不覆盖已有）。
     */
    async applyArchitecture (workspaceId, presetName) {
      const base = resolveWorkspaceRoot(workspaceId)
      if (!base) return { ok: false, message: '未知工作区：' + String(workspaceId) }
      const ready = canApplyArchitecture(base)
      if (!ready.ok) return { ok: false, message: ready.reason, locked: true }
      const presets = readPresets()
      const preset = presets.find((p) => p.name === presetName)
      if (!preset || preset.error) return { ok: false, message: '未知预设：' + String(presetName) }
      const docs = preset.docs || {}
      const method = typeof docs.method === 'string' ? docs.method : null
      if (!method || !DOC_METHODS.some((m) => m.id === method)) {
        return { ok: false, message: '预设里的 docs.method 不合法：' + String(method) }
      }

      const steps = []
      // ① 写项目层声明（scheme + docs.method + docs.entry）。复用唯一写盘入口。
      const written = writeProjectScheme({ root: base, patch: { scheme: presetName, docs: { method, entry: docs.entry || null } } })
      if (!written.ok) return { ok: false, message: '写 agent/workflow.json 失败：' + written.message }
      steps.push(`agent/workflow.json ← ${presetName} / ${method}`)
      // ② 补 VERIFY.md + agent/{gates,verdicts}/ + 记忆回流.md（CLI 幂等，已存在就保留）。
      const init = await runCli(resolveCliPath(), { root: base, action: 'init', args: [] })
      steps.push(init.exit === 0 ? 'VERIFY.md 与 agent/ 骨架已就位（dsh-gate init，幂等）' : `init 返回 ${init.exit}：${init.stderr || init.stdout}`)
      // ③ 文档入口桩：只在文件不存在时写，绝不覆盖人已经写好的 README/docs。
      if (typeof docs.entry === 'string' && docs.entry !== '') {
        const s = scaffoldEntry(base, docs.entry, methodLabel(method))
        steps.push(s.created ? `入口 ${s.path} 已生成` : `入口未生成：${s.reason}`)
      }
      // init 非 0 也要如实回报（红灯纪律），但不把前面已写的声明回滚——幂等可重跑。
      return { ok: init.exit === 0, exit: init.exit, root: base, preset: presetName, method, steps, message: init.exit === 0 ? '首次架构搭建完成' : '声明已写入，但 init 未通过，请看 steps' }
    },

    /**
     * 锁定后的「整理」：往该区派一条 taskboard 任务，让那个区的 agent 自己改。
     * 插件只组装请求体并走同源 POST，不直接改已锁定区的文件。
     */
    async dispatchReorg (workspaceId, presetName) {
      const base = resolveWorkspaceRoot(workspaceId)
      if (!base) return { ok: false, message: '未知工作区：' + String(workspaceId) }
      const arch = architectureState(base)
      const allowed = canDispatch(arch)
      if (!allowed.ok) return { ok: false, message: allowed.reason }
      const presets = readPresets()
      const preset = presets.find((p) => p.name === presetName)
      if (!preset || preset.error) return { ok: false, message: '未知预设：' + String(presetName) }
      const method = preset.docs && preset.docs.method ? preset.docs.method : 'freeform'
      const real = resolveScheme(base, { presets })
      // 面板传来的 workspaceId 可能是工作区标题（见 resolveWorkspaceRoot 注释），
      // 但 taskboard 的 POST /tasks 只认规范 UUID。按「已解析出的根路径」反查台账，
      // 拿到规范 id 再派发；拿不到就 fail-closed，别把标题原样塞给 taskboard 导致 404。
      // 优先按路径命中（重名标题也安全），退化按 id/title 精确匹配。
      const rec = resolveTaskboardWorkspace(workspaceId, base, listWorkspaceRecords())
      if (!rec || !rec.id) return { ok: false, message: '台账里找不到该工作区的规范 id，无法派发：' + String(workspaceId) }
      const body = buildReorgTask({
        workspaceId: rec.id,
        workspaceTitle: rec.title,
        presetName,
        presetLabel: preset.label || presetName,
        method,
        entry: preset.docs && preset.docs.entry ? preset.docs.entry : '',
        description: preset.description || '',
        currentMethod: real.docs && real.docs.method ? real.docs.method : '',
      })
      const origin = probeOrigin()
      if (!origin) return { ok: false, message: '拿不到本机 Web 服务地址（webServer 未就绪），无法派发任务' }
      try {
        const response = await fetch(origin + '/dsh-taskboard/tasks', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })
        const text = await response.text()
        let parsed = {}
        try { parsed = text ? JSON.parse(text) : {} } catch { parsed = { raw: String(text).slice(0, 500) } }
        if (!response.ok || parsed.ok === false) {
          return { ok: false, status: response.status, message: '派发失败：' + (parsed.message || parsed.raw || response.statusText) }
        }
        const taskId = parsed.value?.id ?? parsed.value?.taskId ?? parsed.id ?? null
        return { ok: true, status: response.status, taskId, title: body.title }
      } catch (error) {
        return { ok: false, message: '派发请求失败：' + (error?.message ?? String(error)) }
      }
    },
    // 0.11.0 删除 setEnabled：宿主 approval/policy 是唯一人审开关，面板不再翻转插件开关。
    // 验证闭环动作（init/plan/gate/verify/audit）：转发给 CLI 子进程，插件内不实现判定。
    // root 绝不取请求体里的**路径**（否则等于开一个「到任意路径跑脚本」的口子）。
    // 请求体只能给 workspaceId，由插件去宿主台账里查真实路径（白名单）。
    async runGate (action, args, root, workspaceId) {
      if (!ACTIONS.has(action)) return { exit: 2, stdout: '', stderr: `未知动作: ${action}` }
      // 根来源优先级（2026-12-06 评审 H1）：
      //   1) 调用方显式给的会话 cwd（agent 工具路径）
      //   2) workspaceId → 宿主已注册工作区里查到的 path（路由路径，白名单）
      //   3) cordis config 的 gateRoot
      //   4) 都没有 → 拒绝。**绝不退回 process.cwd()**。
      const base = (typeof root === 'string' && root !== '')
        ? root
        : (resolveWorkspaceRoot(workspaceId) || gateRoot)
      if (!base) {
        return { exit: 2, stdout: '', stderr: 'FAIL 没有工作区根：请在 cordis.patch.yml 配置 gateRoot，或由会话传入 cwd / workspaceId' }
      }
      // 只调不实现：判定、跑闸、写 verdict 全在 CLI 子进程里完成（分层见 lib/runner.mjs 头注释）。
      // 不传 approvedHash（评审 V3）：人审令牌绝不从 HTTP 请求体注入 CLI env。
      return runCli(resolveCliPath(), {
        root: base,
        action,
        args: Array.isArray(args) ? args : [],
      })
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

  console.log(`[dsh-governance] v${VERSION} mounted ask=${enabled} autoGate=${autoVerifyOnApprove}（插件配合 + 交付前验证，只 ask 不自动拒绝）`)

  const dispose = () => {
    try { disposePre?.() } catch {}
    try { disposeApproval?.() } catch {}
    try { disposeRoute?.() } catch {}
    try { disposeDeferred?.dispose?.() } catch {}
    try { disposeDeferred?.() } catch {}
    // 关联表随实例一起清：热重载不该把旧实例认下的 ask 留给新实例去跑闸。
    try { pendingAsks.clear() } catch {}
    disposePre = null
    disposeApproval = null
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
