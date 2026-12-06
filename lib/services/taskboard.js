/**
 * Taskboard 治理任务组装与派发服务
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

function dshHome() {
  return process.env.DSH_HOME || join(homedir(), '.dsh')
}

/**
 * 组装治理与方案调整的标准任务规格
 */
export function buildGovernanceTaskPayload(root, plan) {
  const method = plan?.method || 'diataxis'
  const title = `【架构治理】工作区知识库方案与闸门校准 (${method})`
  const checklist = [
    '核对 agent/workflow.json 中 docs.method 与 entry 声明',
    '按照知识库方法规整现有文档目录，确保入口文件与索引双向对齐',
    '运行 npm test 或独立闸门脚本，确保所有自动化判据全绿',
    '生成合格 verdict 并自验，移交验收评审',
  ]

  const description = [
    `## 治理任务背景`,
    `当前工作区 (${root}) 架构已锁定。用户在架构看板中发起了治理升级请求。`,
    `目标文档方法：\`${method}\``,
    plan?.notes ? `用户补充要求：${plan.notes}` : '',
    ``,
    `## 交付验收标准 (DoD)`,
    checklist.map((c, i) => `${i + 1}. [ ] ${c}`).join('\n'),
  ].join('\n')

  return {
    title,
    workspaceId: root,
    urgency: 'normal',
    isolation: 'worktree',
    description,
    checklist,
    status: 'todo',
  }
}

/**
 * 尝试向 Taskboard 存储库中注入或派发治理任务
 */
export function dispatchTaskToStorage(root, plan) {
  const task = buildGovernanceTaskPayload(root, plan)
  const taskboardFile = join(dshHome(), 'storages', 'dsh-taskboard', 'tasks.json')

  try {
    if (existsSync(taskboardFile)) {
      const tasks = JSON.parse(readFileSync(taskboardFile, 'utf8'))
      const taskId = `gov-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
      const fullTask = {
        id: taskId,
        ...task,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        version: 1,
      }
      tasks.push(fullTask)
      writeFileSync(taskboardFile, JSON.stringify(tasks, null, 2), 'utf8')
      return { ok: true, taskId, task: fullTask, method: 'direct-storage' }
    }
  } catch (err) {
    // 降级为提供待认领的任务规格
  }

  return {
    ok: true,
    taskId: null,
    task,
    method: 'payload-ready',
    note: '已生成标准治理任务规格，可通过 taskboard_create 工具认领创建。',
  }
}
