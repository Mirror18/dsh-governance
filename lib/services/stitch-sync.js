/**
 * 工作流插件配置同步与校准服务（Stitch Synchronization & Alignment）
 *
 * 核心功能：
 * 1. 比对当前环境实际配置与缝合蓝图推荐配置，精确识别配置漂移（Drift）；
 * 2. 导出可执行的补丁指导方案或自动同步片段（如 cordis.patch.yml 规则）；
 * 3. 针对记忆系统、任务看板、流式输入等模块，提供配置效果说明与调优指引。
 */
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { WORKFLOW_STITCH_BLUEPRINT, auditStitchStatus } from './stitch-blueprint.js'

function dshHome() {
  return process.env.DSH_HOME || join(homedir(), '.dsh')
}

/**
 * 读取当前环境的主配置文件（cordis.patch.yml 或 settings）
 */
function readProfilePatchConfig() {
  const patchFile = join(dshHome(), 'profiles', 'web', 'cordis.patch.yml')
  if (!existsSync(patchFile)) {
    return { exists: false, content: '' }
  }
  try {
    const raw = readFileSync(patchFile, 'utf8')
    return { exists: true, content: raw }
  } catch {
    return { exists: false, content: '' }
  }
}

/**
 * 诊断指定插件或全量插件的配置对齐状态
 */
export function diagnosePluginAlignment(pluginId = null) {
  const audit = auditStitchStatus()
  const patchConf = readProfilePatchConfig()

  const targets = pluginId
    ? audit.items.filter((item) => item.id === pluginId)
    : audit.items

  const diagnoses = targets.map((plugin) => {
    const configDrifts = []

    for (const cfg of plugin.configs) {
      let isConfigured = false
      if (patchConf.exists && patchConf.content.includes(cfg.key)) {
        isConfigured = true
      }

      configDrifts.push({
        key: cfg.key,
        recommended: cfg.recommended,
        isConfigured,
        why: cfg.why,
        effect: cfg.effect,
        targetFile: cfg.file,
      })
    }

    const patchStatuses = plugin.patches.map((p) => {
      // 检查补丁文件是否存在于工作区或项目根
      const patchPath = join(process.cwd(), p.file)
      const patchFilePresent = existsSync(patchPath)
      return {
        id: p.id,
        file: p.file,
        why: p.why,
        installed: patchFilePresent,
        status: patchFilePresent ? 'applied' : 'missing-patch-file',
      }
    })

    const hasDrift = configDrifts.some((c) => !c.isConfigured) || !plugin.installed

    return {
      id: plugin.id,
      title: plugin.title,
      category: plugin.category,
      role: plugin.role,
      installed: plugin.installed,
      dataReady: plugin.dataReady,
      detail: plugin.detail,
      installCmd: plugin.installCmd,
      hasDrift,
      configs: configDrifts,
      patches: patchStatuses,
      stitch: plugin.stitch,
      capability: plugin.capability,
      handoff: plugin.handoff,
      cost: plugin.cost,
    }
  })

  return {
    ok: true,
    total: diagnoses.length,
    driftCount: diagnoses.filter((d) => d.hasDrift).length,
    summary: audit.summary,
    diagnoses,
  }
}

/**
 * 生成推荐的配置补丁片段（可用于查看或合入 profile 配置）
 */
export function generateAlignmentPatchSnippet(pluginId) {
  const plugin = WORKFLOW_STITCH_BLUEPRINT.find((p) => p.id === pluginId)
  if (!plugin) {
    return { ok: false, message: `未知的插件 ID: ${pluginId}` }
  }

  const lines = [
    `# ==========================================`,
    `# 缝合配置推荐: ${plugin.title} (${plugin.name})`,
    `# 解决需求: ${plugin.why}`,
    `# 缝合效果: ${plugin.stitch.role} - ${plugin.stitch.description}`,
    `# ==========================================`,
  ]

  for (const cfg of plugin.configs) {
    lines.push(`# [配置项] ${cfg.key}`)
    lines.push(`# 目的: ${cfg.why}`)
    lines.push(`# 效果: ${cfg.effect}`)
    lines.push(`${cfg.key}: ${JSON.stringify(cfg.recommended)}`)
    lines.push('')
  }

  return {
    ok: true,
    pluginId,
    title: plugin.title,
    snippet: lines.join('\n'),
  }
}
