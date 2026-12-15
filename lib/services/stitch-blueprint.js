/**
 * 工作流生态插件与缝合蓝图（Stitch & Glue Blueprint）
 *
 * 核心目标：
 * 展示并管理如何将第三方插件体系化搭建为适合当前工作流的胶水系统：
 * 1. 用到了什么插件（插件清单、角色分类、检测方法）；
 * 2. 面对初始化时的插件检测（是否在位、版本状态、是否缺失）；
 * 3. 插件下载后需要开启哪些关键配置，解决什么需求，达到什么效果；
 * 4. 插件打过哪些关键补丁（如 taskboard 错误提取、streamfold 宽度适配等）；
 * 5. 本插件作为缝合者如何让它们配合，并在聚合能力时省成本：同一件事只让一个插件做。
 *
 * 每一项额外带三块给配合管理面用的字段（不是计费）：
 *   capability —— 它贡献的那一条能力
 *   handoff    —— 交给哪个插件，缺口是什么（plugin / gap）
 *   cost       —— 成本口径。axes 只取 context / token / quota；
 *                posture 与 sole 只写仓库里已有的省法，不写数字。
 */
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

function dshHome() {
  return process.env.DSH_HOME || join(homedir(), '.dsh')
}

/**
 * 工作流核心插件缝合蓝图定义
 */
export const WORKFLOW_STITCH_BLUEPRINT = [
  {
    id: 'dsh-mnemon',
    name: 'dsh-mnemon',
    title: '长期记忆系统 (Mnemon)',
    category: 'memory',
    role: '跨会话记忆与知识图谱',
    why: '原生大模型无持久记忆，复杂开发工作在会话重置后上下文丢失，导致同样的问题反复解释、踩过的坑再次踩入。',
    installCmd: 'dsh plugin --profile web add dsh-mnemon',
    probe: {
      type: 'package',
      pkgName: 'dsh-mnemon',
      dataPath: join(homedir(), '.mnemon', 'data', 'main', 'mnemon.db'),
    },
    configs: [
      {
        key: 'storageScope',
        recommended: 'workspaces',
        why: '按工作区隔离记忆空间，防止项目 A 的业务细节与私有常量污染项目 B。',
        effect: '每个工作区拥有独立的记忆分桶与知识检索索引，多项目互不穿透。',
        file: 'cordis.patch.yml',
      },
      {
        key: 'runtimeMemory.bm25Recall',
        recommended: true,
        why: '纯语义向量检索对精确符号（如方法名、错误码、文件名）命中率低。',
        effect: '结合 BM25 关键词加权召回，精准捞出代码与历史排障中的专有名词。',
        file: 'cordis.patch.yml',
      },
      {
        key: 'runtimeMemory.inheritToSubagents',
        recommended: true,
        why: '子 Agent 默认没有父会话上下文，派发任务时需要重复注入背景。',
        effect: '子 Agent 启动时自动继承父会话的热记忆快照，即刻掌握工作区上下文。',
        file: 'cordis.patch.yml',
      },
      {
        key: 'idleReview',
        recommended: { mode: 'silent', trigger: 'spawn' },
        why: '用户往往不主动整理记忆，需要系统在会话空闲时自动提炼总结。',
        effect: '会话空闲阶段后台自动执行压缩与教训提炼，静默沉淀关键决策。',
        file: 'cordis.patch.yml',
        // 真实插件用 {enabled,silent,provider}；判定层做形状归一，不要误报漂移。
        equivalent: 'idleReview-shape',
      },
      {
        key: 'memoryView',
        recommended: 'default-three-tier',
        why: '记忆全量展开会导致 Token 爆炸，需要分层按需注入。',
        effect: '热记忆 (Hot) / 索引引用 (Ref) / 深度冷存 (Cold) 三层分级，按需展开。',
        file: 'cordis.patch.yml',
        // 真实插件用 {strategyTypeId:'default-three-tier',...}；判定层归一化后比对。
        equivalent: 'memoryView-shape',
      },
    ],
    patches: [],
    stitch: {
      role: '记忆为事实底座，验证为准出准绳',
      description: 'Mnemon 记录「做过什么与历史经验」，本插件在交付动作前检查 VERIFY.md 与判据是否在 6 小时内跑过——把记忆里的主观经验升级为程序判过的客观事实。',
    },
    capabilityKey: 'memory',
    capability: '跨会话记忆：热记忆注入，索引和冷存按需召回',
    handoff: {
      plugin: 'dsh-governance',
      gap: '记忆只记发生过什么，不判断这次交付有没有判过',
    },
    cost: {
      axes: ['token', 'context'],
      posture: 'memoryView 用 default-three-tier：热记忆常驻，索引与冷存按需展开，避免全量展开撑爆 Token。light-context 只收窄投影，不另开一套记忆注入。',
      sole: '记忆注入只由 dsh-mnemon 做。不要再用别的插件的 System Prompt 前后缀把同一份记忆灌进每个会话。',
    },
  },
  {
    id: 'dsh-taskboard',
    name: 'dsh-taskboard',
    title: '任务看板系统 (Taskboard)',
    category: 'taskboard',
    role: '项目看板、任务派发与异步执行',
    why: '复杂多项目演进需要可视化看板进行任务拆解、异步执行和进度跟踪，避免任务依赖混乱与遗漏。',
    installCmd: 'dsh plugin --profile web add dsh-taskboard',
    probe: {
      type: 'package',
      pkgName: 'dsh-taskboard',
      storageFile: 'dsh-taskboard.json',
    },
    configs: [
      {
        key: 'allowClaimFromLinkedRoots',
        recommended: true,
        why: '大型 monorepo 或跨库开发需要主会话或关联工作区跨界协作，避免孤岛。',
        effect: '支持跨关联工作区联合认领与派发任务，保障项目间协作顺畅。',
        file: 'cordis.patch.yml / board-settings',
      },
      {
        key: 'isolation',
        recommended: 'worktree',
        why: '多任务并发执行时直接改动主目录会导致未提交代码冲突。',
        effect: '每个任务执行分配独立的 git worktree 与临时分支，互不干扰、安全隔离。',
        file: 'board-settings',
      },
      {
        key: 'turnErrorCapture',
        recommended: 'detailed-object',
        why: '原版 session-sync 仅处理字符串错误，导致对象级错误（限流、鉴权、连接超时）被吞没成裸 turn error。',
        effect: '完整提取 {message, code, status} 结构化错误并回写到任务日志，便于排障。',
        file: 'patches/dsh-taskboard@0.10.4.patch',
      },
    ],
    patches: [
      {
        id: 'taskboard-session-sync-error',
        file: 'patches/dsh-taskboard@0.10.4.patch',
        why: '修复 handleTurnEnd() 中对对象类型 reason.error 的提取丢失问题。',
        status: 'applied',
      },
    ],
    stitch: {
      role: '架构锁定后的演进载体',
      description: '工作区架构锁定后，本插件不再强行直接修改文件，而是自动组装规范的治理任务派发至 Taskboard，由工作区自己的会话认领执行并形成闭环。',
    },
    capabilityKey: 'taskboard',
    capability: '任务派发、认领和执行隔离',
    handoff: {
      plugin: 'dsh-governance',
      gap: '看板不知道架构锁定，也不校验整理是否合规',
    },
    cost: {
      axes: ['context'],
      posture: '任务状态留在看板，不把整份任务史再注入每个会话。交付前的验证询问只在移入 in_review 或提交执行报告时出现。',
      sole: '任务台账只由 dsh-taskboard 做。本插件只组整理任务，不自己再记一套任务。',
    },
  },
  {
    id: 'dsh-gate',
    name: 'dsh-gate(CLI)',
    title: '独立验证闸门 (dsh-gate CLI)',
    category: 'verify',
    role: '独立子进程判据执行与人审哈希把关',
    why: '闸门脚本具有任意代码执行能力，若在宿主主进程内运行，任何死循环或异常都会导致 Web GUI 挂起崩溃。',
    installCmd: 'node bin/install-dsh-gate.mjs --yes',
    probe: {
      type: 'executable',
      paths: ['/home/mirror/bin/dsh-gate', join(homedir(), 'bin', 'dsh-gate')],
    },
    configs: [
      {
        key: 'architecture',
        recommended: 'out-of-process',
        why: '进程强隔离：判定层在 CLI 子进程跑，宿主插件只调不实现。',
        effect: '即使闸门脚本死循环或内存暴涨，宿主核心服务绝对安全。',
        file: 'AGENTS.md / bin/dsh-gate',
      },
      {
        key: 'approvalToken',
        recommended: {
          '<gate>': {
            hash: '<16位哈希>',
            approvedAt: '<ISO时间>',
          },
        },
        why: '人在治理环的闸门行上点「确认批准」，或执行 dsh-gate approve <闸门名>，把当前脚本的 16 位哈希写入该区 agent/gate-approvals.json。插件不自己批准。脚本一改，旧哈希作废。',
        effect: '脚本内容一旦更改哈希立即失效，强制要求重新人审，确保信任根不可篡改。',
        file: 'agent/gate-approvals.json',
      },
    ],
    patches: [],
    stitch: {
      role: '交付前最终门禁',
      description: '本插件在 tools/pre-execute 拦截 git commit、taskboard_move 等交付动作，验证是否有近期合格 verdict。若无则唤起人审提醒，只拦截不越权。',
    },
    capabilityKey: 'verification',
    capability: '独立子进程跑闸门并写 verdict',
    handoff: {
      plugin: 'dsh-governance',
      gap: 'CLI 不知道宿主里哪次工具调用算交付',
    },
    cost: {
      axes: ['context'],
      posture: '判据在子进程里跑，结果是 verdict 文件。不把闸门脚本或完整日志注入会话。',
      sole: '跑闸只由 dsh-gate 做。本插件只读近期 verdict 并弹 ask，不在宿主进程里再跑一遍脚本。',
    },
  },
  {
    id: 'dsh-streamfold',
    name: 'dsh-streamfold',
    title: '流式提问栏与折叠器',
    category: 'style',
    role: '会话提问栏置顶与自适应布局',
    why: '在长对话中输入框与提问栏跟随页面翻滚，在复杂排版下容易错位影响体验。',
    installCmd: 'dsh plugin --profile web add dsh-streamfold',
    probe: {
      type: 'package',
      pkgName: 'dsh-streamfold',
    },
    configs: [
      {
        key: 'pinPrompt',
        recommended: true,
        why: '长页面保持提问条置顶，方便随时补充输入。',
        effect: '输入区域固定在可视窗口上方，操作无缝。',
        file: 'cordis.patch.yml',
        // 真实插件只在 cordis.patch.yml 里 insert 自身，没有 pinPrompt 这个键。
        // 置顶是插件内建行为，面板改不了也不该伪造；标为咨询项，不参与漂移判定。
        advisory: true,
      },
    ],
    patches: [
      {
        id: 'streamfold-claude-width-alignment',
        file: 'patches/dsh-streamfold@0.7.15.patch',
        why: 'claude-style 将内容宽度收窄为 680px 居中后，原版 streamfold 仍按视口全宽量测导致左侧错位，补丁实现宽度与消息列自动对齐。',
        status: 'applied',
      },
    ],
    stitch: {
      role: '界面整洁与操作聚焦',
      description: '协同 claude-style 共同维护高专注度的交互界面，减少视觉杂音。',
    },
    capabilityKey: 'layout',
    capability: '提问栏置顶和宽度对齐，只动界面',
    handoff: {
      plugin: 'dsh-claude-style',
      gap: '宽度对齐要跟着消息列。补丁在站点，不进模型上下文',
    },
    cost: {
      axes: ['context'],
      posture: '只改界面，不往模型上下文注入。',
      sole: '布局只由 dsh-streamfold 和样式插件做，不把排版规则写进每个会话的 System Prompt。',
    },
  },
  {
    id: 'dsh-bws',
    name: 'dsh-bws',
    title: '凭证金库 (BWS Vault)',
    category: 'security',
    role: '本地加密凭证管理与环境变量安全注入',
    why: 'API Key、密码等敏感信息容易散落在 .env 或代码库中，不仅有泄露风险，还极易在 Agent 读取文件时被转录污染。',
    installCmd: 'dsh plugin --profile web add dsh-bws',
    probe: {
      type: 'package',
      pkgName: 'dsh-bws',
      dataPath: join(homedir(), '.dsh', 'dsh-bws', 'vault.db'),
    },
    configs: [
      {
        key: 'injectionMode',
        recommended: 'env-only',
        why: '严禁把密钥明文以字符串形式返回给 LLM。',
        effect: '通过 bws_run 直接注入子进程环境变量，模型自身永远见不到明文。',
        file: 'cordis.patch.yml',
        // env-only 是 bws 的内建设计（bws_run 注入子进程），不是 cordis.patch.yml 里的键。
        // 面板没有可写位置，标为咨询项，不参与漂移判定。
        advisory: true,
      },
    ],
    patches: [],
    stitch: {
      role: '环境与敏感信息隔离',
      description: '为测试、部署及闸门脚本提供无感凭证注入，与本插件的高危命令拦截协同防护。',
    },
    capabilityKey: 'credentials',
    capability: '凭证进子进程环境变量，不进模型',
    handoff: {
      plugin: 'dsh-gate',
      gap: '金库不判断交付。闸门脚本要密钥时走 bws_run，不把明文写进 verdict',
    },
    cost: {
      axes: ['context'],
      posture: 'injectionMode 推荐 env-only：密钥经 bws_run 进入子进程环境变量，不作为字符串回到模型。',
      sole: '凭证注入只由 dsh-bws 做。不把密钥再写进记忆、计划文件或 System Prompt。',
    },
  },
  {
    id: 'dsh-squeeze',
    name: 'dsh-squeeze',
    title: '长材料摘要 (Squeeze)',
    category: 'context',
    role: '长材料交 helper 模型，主模型只拿答案',
    why: '长网页、长文本和 PDF 若整篇交给主模型，会吃掉这一轮的上下文。',
    installCmd: 'dsh plugin --profile web add dsh-squeeze',
    probe: {
      type: 'package',
      pkgName: 'dsh-squeeze',
    },
    configs: [],
    patches: [],
    stitch: {
      role: '长材料不进主模型',
      description: '摘要由 helper 做完再交回。要留下的结论再进记忆，不把原文和摘要各注入一遍。',
    },
    capabilityKey: 'summarization',
    capability: '长材料交 helper 模型摘要，主模型只拿答案',
    handoff: {
      plugin: 'dsh-mnemon',
      gap: '摘要不是记忆。要留下的结论再进记忆，不把原文和摘要各注入一遍',
    },
    cost: {
      axes: ['context', 'token'],
      posture: '长网页、文本、PDF 交 helper 摘要，主模型只拿答案。材料会外发给 helper；PDF 依赖 pdftotext。面板不报 helper 的花费。',
      sole: '长材料摘要只由 dsh-squeeze 做。不要再把同一份长文贴进会话，也不要让记忆把原文当热记忆展开。',
    },
  },
  {
    id: 'billion-context',
    name: 'billion-context',
    title: '长会话压缩 (billion-context)',
    category: 'context',
    role: '长会话折叠与缓存账本',
    why: '会话变长之后，整段历史继续堆在请求里。压缩和缓存要有一处账本，不能靠猜。',
    installCmd: 'dsh plugin --profile web add billion-context',
    probe: {
      type: 'package',
      pkgName: 'billion-context',
    },
    configs: [],
    patches: [],
    stitch: {
      role: '压缩历史不代替判据',
      description: '长会话由它折叠。压缩会丢细节，折叠后的文本不能当成原始判据。',
    },
    capabilityKey: 'context-compaction',
    capability: '长会话压缩、折叠，以及缓存账本',
    handoff: {
      plugin: 'dsh-governance',
      gap: '压缩会丢细节。压缩过的历史不能当成原始判据，判据仍是 verdict 文件',
    },
    cost: {
      axes: ['context', 'token'],
      posture: '超长历史折叠进模型请求，缓存命中看它自己的账本。压缩后的文本不是原始记录。面板不报缓存命中次数。',
      sole: '长会话压缩只由 billion-context 做。profile 里的另一套自动压缩不再叠加上去。',
    },
  },
  {
    id: 'dsh-context',
    name: 'dsh-context',
    title: '用量面板 (dsh-context)',
    category: 'context',
    role: '用量只给人看，不负责省',
    why: 'token、成本和时间线需要能看见。看见和再注入一轮不是同一件事。',
    installCmd: 'dsh plugin --profile web add dsh-context',
    probe: {
      type: 'package',
      pkgName: 'dsh-context',
    },
    configs: [],
    patches: [],
    stitch: {
      role: '用量与压缩分开',
      description: '它展示用量。压缩交给 billion-context。两边不抢同一个入口做两件事。',
    },
    capabilityKey: 'usage-display',
    capability: '用量面板：token、成本、时间线只给人看',
    handoff: {
      plugin: 'billion-context',
      gap: '它看见用量，不负责压缩。两边的上下文入口要分开',
    },
    cost: {
      axes: ['context', 'token'],
      posture: '面板上的成本是启发式估算，不是账单。System Prompt 前后缀会追加到每个会话，包括子代理。',
      sole: '用量只由 dsh-context 展示。前后缀留空，不用它把别的插件已经注入的内容再灌进每个会话。',
    },
  },
  {
    id: 'dsh-planning-with-files',
    name: 'dsh-planning-with-files',
    title: '计划落盘 (planning-with-files)',
    category: 'planning',
    role: '计划写成文件，每轮只带这几份',
    why: '长任务如果只靠对话压缩续上，计划会漂。计划需要落在文件里。',
    installCmd: 'dsh plugin --profile web add dsh-planning-with-files',
    probe: {
      type: 'package',
      pkgName: 'dsh-planning-with-files',
    },
    configs: [],
    patches: [],
    stitch: {
      role: '计划文件不是判据',
      description: '计划落在三份文件里。动手前的计划闸仍走 dsh-gate plan，不把计划文件当成 verdict。',
    },
    capabilityKey: 'planning',
    capability: '计划落盘，每轮只注入这几份文件里的进度',
    handoff: {
      plugin: 'dsh-gate',
      gap: '计划文件不是判据。动手前的计划闸仍走 dsh-gate plan',
    },
    cost: {
      axes: ['context', 'token'],
      posture: '计划在 task_plan.md、findings.md、progress.md。每轮注入的是这些文件，不是整段对话。',
      sole: '计划注入只由 dsh-planning-with-files 做。不要把同一份计划再写进 System Prompt 前后缀或热记忆全文。',
    },
  },
  {
    id: '@liustack/modsearch',
    name: '@liustack/modsearch',
    title: '联网取证 (modsearch)',
    category: 'retrieval',
    role: 'web / X 搜索与网页抓取',
    why: '没有原生联网的模型需要搜索和抓取。抓回来的长文不该整篇进入主模型。',
    installCmd: 'dsh plugin --profile web add @liustack/modsearch',
    probe: {
      type: 'package',
      pkgName: '@liustack/modsearch',
    },
    configs: [],
    patches: [],
    stitch: {
      role: '取证之后把长文交出去',
      description: '搜索和抓取由它做。长文交给 dsh-squeeze 摘要，不整篇注入会话。',
    },
    capabilityKey: 'web-search',
    capability: '给没有原生联网的模型补 web / X 搜索和网页抓取',
    handoff: {
      plugin: 'dsh-squeeze',
      gap: '抓回来的长文不要整篇进主模型，交给摘要',
    },
    cost: {
      axes: ['quota', 'context'],
      posture: 'keyless 配额要自己管。profile 把抓取钉在本地 http，避免云侧 reader 去共享搜索额度。面板不报剩余额度。',
      sole: '联网取证只由 modsearch 做。抓到的长文不整篇注入会话，交给 dsh-squeeze。',
    },
  },
]

/**
 * 扫描当前系统的插件与配置实况，生成与缝合蓝图的比对报告
 */
export function auditStitchStatus() {
  const blueprintResults = WORKFLOW_STITCH_BLUEPRINT.map((bp) => {
    let installed = false
    let detail = ''
    let dataReady = false

    if (bp.probe.type === 'package') {
      try {
        const pkgFile = join(dshHome(), 'profiles', 'web', 'node_modules', bp.probe.pkgName, 'package.json')
        if (existsSync(pkgFile)) {
          const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'))
          installed = true
          detail = `已安装 v${pkg.version}`
        } else {
          installed = false
          detail = '未在 profile web 中找到该插件包'
        }
      } catch (err) {
        installed = false
        detail = '检查包失败: ' + err.message
      }
      if (bp.probe.dataPath) {
        dataReady = existsSync(bp.probe.dataPath)
      } else {
        dataReady = installed
      }
    } else if (bp.probe.type === 'executable') {
      const paths = []
      if (typeof process.env.DSH_GATE_CLI === 'string' && process.env.DSH_GATE_CLI !== '') {
        paths.push(process.env.DSH_GATE_CLI)
      }
      for (const p of bp.probe.paths) {
        if (!paths.includes(p)) paths.push(p)
      }
      for (const p of paths) {
        if (existsSync(p)) {
          installed = true
          dataReady = true
          detail = `执行文件在位: ${p}`
          break
        }
      }
      if (!installed) {
        detail = '未在标准 PATH 或预设路径中找到该可执行程序'
      }
    }

    return {
      id: bp.id,
      name: bp.name,
      title: bp.title,
      category: bp.category,
      role: bp.role,
      why: bp.why,
      installCmd: bp.installCmd,
      installed,
      dataReady,
      detail,
      configs: bp.configs,
      patches: bp.patches,
      stitch: bp.stitch,
      capabilityKey: bp.capabilityKey,
      capability: bp.capability,
      handoff: bp.handoff,
      cost: bp.cost,
    }
  })

  const total = blueprintResults.length
  const ready = blueprintResults.filter((r) => r.installed && r.dataReady).length
  const allReady = ready === total

  return {
    ok: true,
    summary: {
      total,
      ready,
      missing: total - ready,
      status: allReady ? 'healthy' : 'drift-detected',
      note: allReady
        ? '所有工作流缝合插件均在位且配置对齐'
        : `发现 ${total - ready} 个组件待安装或配置需同步`,
    },
    items: blueprintResults,
  }
}
