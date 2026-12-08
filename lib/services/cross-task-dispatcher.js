import fs from 'node:fs';
import path from 'node:path';
import { collectDeclaredGateNames } from '../verify-md.mjs';

/**
 * 提取目标工作区的架构契约，用于跨区任务包装
 */
function extractWorkspaceContract(workspacePath) {
  const contract = {
    method: 'freeform',
    entry: 'docs/README.md',
    verification: false,
    gates: []
  };

  const wfPath = path.join(workspacePath, 'agent', 'workflow.json');
  if (fs.existsSync(wfPath)) {
    try {
      const wf = JSON.parse(fs.readFileSync(wfPath, 'utf-8'));
      if (wf.docs?.method) contract.method = wf.docs.method;
      if (wf.docs?.entry) contract.entry = wf.docs.entry;
      if (wf.capabilities?.verification?.enabled) contract.verification = true;
    } catch {}
  }

  const verifyPath = path.join(workspacePath, 'VERIFY.md');
  const declared = collectDeclaredGateNames(workspacePath);
  if (declared.length > 0) {
    // 有正式声明时只报闸门名。说明里的 `dsh-gate plan …` 不是闸门。
    contract.gates = declared.slice(0, 8);
  } else if (fs.existsSync(verifyPath)) {
    try {
      const st = fs.lstatSync(verifyPath);
      if (st.isFile()) {
        const lines = fs.readFileSync(verifyPath, 'utf-8').split('\n');
        contract.gates = lines
          .filter(l => l.includes('`'))
          .map(l => {
            const m = l.match(/`([^`]+)`/);
            return m ? m[1] : null;
          })
          .filter(Boolean)
          .slice(0, 4);
      }
    } catch {}
  }

  return contract;
}

/**
 * 组装跨工作区任务信封（Cross-Workspace Task Envelope）
 */
export function prepareCrossWorkspaceTaskEnvelope({
  sourceWorkspacePath,
  targetWorkspacePath,
  title,
  description = '',
  urgency = 'normal'
}) {
  const targetContract = extractWorkspaceContract(targetWorkspacePath);
  const sourceName = path.basename(sourceWorkspacePath);
  const targetName = path.basename(targetWorkspacePath);

  const structuredDesc = [
    `【跨工作区协同任务】来源项目: ${sourceName} (${sourceWorkspacePath}) -> 目标项目: ${targetName}`,
    `\n### 业务需求与背景说明\n${description || '由上游工作区协同派发，请针对目标工作区进行对齐与闭环实现。'}`,
    `\n### 目标工作区约束契约`,
    `- 文档搭建方法: ${targetContract.method} (入口: ${targetContract.entry})`,
    `- 验证门禁要求: ${targetContract.verification ? '已强制开启，交付前必须跑通闸门' : '可选'}`,
    targetContract.gates.length > 0 ? `- 关键验收闸门: ${targetContract.gates.join('; ')}` : '- 关键验收闸门: 以目标工作区 VERIFY.md 为准',
    `\n### 协作纪律`,
    `1. 严格在目标工作区目录内执行读写与构建，切勿跨区污染。`,
    `2. 遵守先认领 (todo->in_progress) 后施工原则。`,
    `3. 交付前必须跑通自验并提交 taskboard_execution_report。`
  ].join('\n');

  const checklist = [
    `严格在目标工作区 (${targetName}) 范围内执行，不越界修改源项目`,
    `遵循目标工作区文档方法 (${targetContract.method}) 与规范结构`,
    `完成业务代码/文档改动并保证闭环与鲁棒性`,
    targetContract.gates.length > 0
      ? `跑通目标工作区闸门自验 (${targetContract.gates[0]})`
      : '跑通工作区声明的各项验收判据与自动化测试',
    `提交执行报告 taskboard_execution_report 并交接审核`
  ];

  const executionPrompt = [
    `你正在执行跨工作区协同任务，工作区为: ${targetWorkspacePath}。`,
    `本任务由 ${sourceName} 派发。`,
    `文档方法为 ${targetContract.method}，文档入口为 ${targetContract.entry}。`,
    `请按照目标工作区的 AGENTS.md 和 VERIFY.md 严格执行。`
  ].join(' ');

  return {
    title: `[跨区协同·${sourceName}] ${title}`,
    workspaceId: targetWorkspacePath,
    urgency,
    description: structuredDesc,
    prompt: executionPrompt,
    checklist,
    sourceWorkspacePath,
    targetWorkspacePath,
    targetContract
  };
}
