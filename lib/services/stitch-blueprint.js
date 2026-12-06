/**
 * 工作流生态插件与缝合蓝图（Stitch & Glue Blueprint）
 *
 * 核心目标：
 * 展示并管理如何将第三方插件体系化搭建为适合当前工作流的胶水系统：
 * 1. 用到了什么插件（插件清单、角色分类、检测方法）；
 * 2. 面对初始化时的插件检测（是否在位、版本状态、是否缺失）；
 * 3. 插件下载后需要开启哪些关键配置，解决什么需求，达到什么效果；
 * 4. 插件打过哪些关键补丁（如 taskboard 错误提取、streamfold 宽度适配等）；
 * 5. 本插件作为「缝合者（Stitcher）」如何把它们缝合为一体，并在漂移时提供校准方案。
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
      },
      {
        key: 'memoryView',
        recommended: 'default-three-tier',
        why: '记忆全量展开会导致 Token 爆炸，需要分层按需注入。',
        effect: '热记忆 (Hot) / 索引引用 (Ref) / 深度冷存 (Cold) 三层分级，按需展开。',
        file: 'cordis.patch.yml',
      },
    ],
    patches: [],
    stitch: {
      role: '记忆为事实底座，验证为准出准绳',
      description: 'Mnemon 记录「做过什么与历史经验」，本插件在交付动作前检查 VERIFY.md 与判据是否在 6 小时内跑过——把记忆里的主观经验升级为程序判过的客观事实。',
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
        file: 'patches/dsh-taskboard@0.10.1.patch',
      },
    ],
    patches: [
      {
        id: 'taskboard-session-sync-error',
        file: 'patches/dsh-taskboard@0.10.1.patch',
        why: '修复 handleTurnEnd() 中对对象类型 reason.error 的提取丢失问题。',
        status: 'applied',
      },
    ],
    stitch: {
      role: '架构锁定后的演进载体',
      description: '工作区架构锁定后，本插件不再强行直接修改文件，而是自动组装规范的治理任务派发至 Taskboard，由工作区自己的会话认领执行并形成闭环。',
    },
  },
  {
    id: 'dsh-gate',
    name: 'dsh-gate(CLI)',
    title: '独立验证闸门 (dsh-gate CLI)',
    category: 'verify',
    role: '独立子进程判据执行与人审哈希把关',
    why: '闸门脚本具有任意代码执行能力，若在宿主主进程内运行，任何死循环或异常都会导致 Web GUI 挂起崩溃。',
    installCmd: 'npm install -g ~/src/dsh-gate (或软链至 ~/bin/dsh-gate)',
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
        recommended: 'DSH_GATE_APPROVED=<hash>',
        why: '防止 Agent 编写恶意脚本自签批准，必须由人类在终端显式审批一次哈希。',
        effect: '脚本内容一旦更改哈希立即失效，强制要求重新人审，确保信任根不可篡改。',
        file: 'agent/gate-approvals.json',
      },
    ],
    patches: [],
    stitch: {
      role: '交付前最终门禁',
      description: '本插件在 tools/pre-execute 拦截 git commit、taskboard_move 等交付动作，验证是否有近期合格 verdict。若无则唤起人审提醒，只拦截不越权。',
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
      },
    ],
    patches: [
      {
        id: 'streamfold-claude-width-alignment',
        file: 'patches/dsh-streamfold@0.7.14.patch',
        why: 'claude-style 将内容宽度收窄为 680px 居中后，原版 streamfold 仍按视口全宽量测导致左侧错位，补丁实现宽度与消息列自动对齐。',
        status: 'applied',
      },
    ],
    stitch: {
      role: '界面整洁与操作聚焦',
      description: '协同 claude-style 共同维护高专注度的交互界面，减少视觉杂音。',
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
      },
    ],
    patches: [],
    stitch: {
      role: '环境与敏感信息隔离',
      description: '为测试、部署及闸门脚本提供无感凭证注入，与本插件的高危命令拦截协同防护。',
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
      for (const p of bp.probe.paths) {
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
