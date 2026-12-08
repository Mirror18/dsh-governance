import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { collectDeclaredGateNames } from '../verify-md.mjs';

/**
 * 计算路径对应的 Mnemon 工作区存储 SHA256 哈希
 */
export function getWorkspaceMemoryHash(workspacePath) {
  try {
    const real = fs.realpathSync(workspacePath);
    return crypto.createHash('sha256').update(real).digest('hex');
  } catch {
    return crypto.createHash('sha256').update(path.resolve(workspacePath)).digest('hex');
  }
}

/**
 * 获取指定工作区的 Mnemon 存储目录
 */
export function getWorkspaceMemoryDir(workspacePath, homeDir = os.homedir()) {
  const hash = getWorkspaceMemoryHash(workspacePath);
  return path.join(homeDir, '.mnemon', 'workspaces', hash);
}

/**
 * 诊断工作区记忆体健康状态
 */
export function getWorkspaceMemoryStatus(workspacePath, homeDir = os.homedir()) {
  const memDir = getWorkspaceMemoryDir(workspacePath, homeDir);
  const hash = getWorkspaceMemoryHash(workspacePath);

  const status = {
    workspacePath,
    memoryHash: hash,
    storageDir: memDir,
    exists: fs.existsSync(memDir),
    documents: {
      activeCount: 0,
      archivedCount: 0,
      indexBytes: 0,
      lastModified: null
    },
    runtime: {
      memorySizeBytes: 0,
      userSizeBytes: 0,
      entriesCount: 0,
      lastModified: null,
      isEmpty: true
    },
    database: {
      exists: false,
      sizeBytes: 0
    },
    healthScore: 0, // 0-100
    warnings: [],
    suggestions: []
  };

  if (!status.exists) {
    status.warnings.push('工作区未分配独立记忆目录，当前无持久化记忆');
    status.suggestions.push('执行记忆热身初始化 (Warmup)，为工作区建立记忆存储与核心架构规则注入');
    return status;
  }

  // 1. 检查 documents
  const docActiveDir = path.join(memDir, 'documents', 'active');
  const docArchivedDir = path.join(memDir, 'documents', 'archived');
  const docIndexFile = path.join(memDir, 'documents', 'index.json');

  if (fs.existsSync(docActiveDir)) {
    try {
      status.documents.activeCount = fs.readdirSync(docActiveDir).filter(f => f.endsWith('.md')).length;
    } catch {}
  }
  if (fs.existsSync(docArchivedDir)) {
    try {
      status.documents.archivedCount = fs.readdirSync(docArchivedDir).length;
    } catch {}
  }
  if (fs.existsSync(docIndexFile)) {
    try {
      const stat = fs.statSync(docIndexFile);
      status.documents.indexBytes = stat.size;
      status.documents.lastModified = stat.mtime.toISOString();
    } catch {}
  }

  // 2. 检查 runtime memory
  const runtimeDir = path.join(memDir, 'runtime');
  const memoryFile = path.join(runtimeDir, 'MEMORY.md');
  const userFile = path.join(runtimeDir, 'USER.md');
  const memoriesJson = path.join(runtimeDir, 'memories.json');

  if (fs.existsSync(memoryFile)) {
    try {
      const stat = fs.statSync(memoryFile);
      status.runtime.memorySizeBytes = stat.size;
      status.runtime.lastModified = stat.mtime.toISOString();
    } catch {}
  }
  if (fs.existsSync(userFile)) {
    try {
      status.runtime.userSizeBytes = fs.statSync(userFile).size;
    } catch {}
  }
  if (fs.existsSync(memoriesJson)) {
    try {
      const data = JSON.parse(fs.readFileSync(memoriesJson, 'utf-8'));
      status.runtime.entriesCount = Array.isArray(data) ? data.length : (data.memories?.length || 0);
    } catch {}
  }

  status.runtime.isEmpty = (status.runtime.memorySizeBytes === 0 && status.runtime.entriesCount === 0);

  // 3. 检查 SQLite 数据库
  const dbFile = path.join(memDir, 'data', 'main', 'storage.sqlite');
  if (fs.existsSync(dbFile)) {
    status.database.exists = true;
    try {
      status.database.sizeBytes = fs.statSync(dbFile).size;
    } catch {}
  }

  // 4. 计算综合健康度评分与警告
  let score = 30; // 基础存在分

  if (status.runtime.memorySizeBytes > 50) {
    score += 40; // 运行时热记忆在位且有内容
  } else {
    status.warnings.push('运行时工作记忆 (runtime/MEMORY.md) 为空 (0 字节)，Agent 启动将缺失项目关键契约！');
    status.suggestions.push('点击「一键注入架构记忆」将工作区声明与关键规范固化到 MEMORY.md');
  }

  if (status.documents.activeCount > 0) {
    score += 20; // 有冷文档知识
  } else {
    status.suggestions.push('可通过 mnemon_document_create 将重要领域知识与长篇设计归档至 documents');
  }

  if (status.database.exists && status.database.sizeBytes > 0) {
    score += 10;
  }

  status.healthScore = Math.min(100, score);

  return status;
}

/**
 * 提取工作区架构事实与硬规则，生成高密度记忆种子
 */
export function generateArchitectureMemorySeed(workspacePath) {
  const seeds = [];
  const now = new Date().toISOString().slice(0, 10);

  // 1. 读取 workflow.json
  const wfPath = path.join(workspacePath, 'agent', 'workflow.json');
  if (fs.existsSync(wfPath)) {
    try {
      const wf = JSON.parse(fs.readFileSync(wfPath, 'utf-8'));
      const method = wf.docs?.method || 'freeform';
      const entry = wf.docs?.entry || 'docs/README.md';
      const verify = wf.capabilities?.verification?.enabled ? '已开启' : '未开启';
      seeds.push(`[架构规范] 本工作区采用文档方法 ${method}，文档入口为 ${entry}。`);
      seeds.push(`[验证门禁] 工作区验证闭环状态为: ${verify}。`);
    } catch {}
  }

  // 2. 读取 VERIFY.md。正式声明（name: script.mjs）优先；没有时才退回说明里的反引号行。
  const verifyPath = path.join(workspacePath, 'VERIFY.md');
  let gateLabels = collectDeclaredGateNames(workspacePath);
  if (gateLabels.length === 0 && fs.existsSync(verifyPath)) {
    try {
      const st = fs.lstatSync(verifyPath);
      if (st.isFile()) {
        const lines = fs.readFileSync(verifyPath, 'utf-8').split('\n');
        gateLabels = lines
          .filter(l => l.includes('`') && (l.includes('agent/gates/') || l.includes('npm test')))
          .slice(0, 3)
          .map(l => l.replace(/^[#*\s-]+/, '').trim());
      }
    } catch {}
  }
  if (gateLabels.length > 0) {
    seeds.push(`[验收闸门] 交付前必须执行并全部绿灯: ${gateLabels.slice(0, 6).join('; ')}。`);
  }

  // 3. 读取 AGENTS.md 第一段核心定位
  const agentsPath = path.join(workspacePath, 'AGENTS.md');
  if (fs.existsSync(agentsPath)) {
    try {
      const content = fs.readFileSync(agentsPath, 'utf-8');
      const match = content.match(/##\s*1\.\s*项目核心业务与定位([\s\S]*?)##/);
      if (match) {
        const summary = match[1]
          .split('\n')
          .map(l => l.trim())
          .filter(l => l.startsWith('-'))
          .slice(0, 3)
          .map(l => l.replace(/^-\s*/, ''))
          .join(' ');
        if (summary) {
          seeds.push(`[核心原则] ${summary}`);
        }
      }
    } catch {}
  }

  if (seeds.length === 0) {
    seeds.push(`[工作区记忆] 工作区根目录: ${workspacePath}，已挂载至 DSH 治理体系。(${now})`);
  }

  return seeds.join('\n');
}

/**
 * 一键热身与注入工作区记忆
 */
export function warmupWorkspaceMemory(workspacePath, homeDir = os.homedir()) {
  const memDir = getWorkspaceMemoryDir(workspacePath, homeDir);
  const runtimeDir = path.join(memDir, 'runtime');
  const documentsDir = path.join(memDir, 'documents', 'active');
  const dataDir = path.join(memDir, 'data', 'main');

  // 确保必要目录结构存在
  fs.mkdirSync(runtimeDir, { recursive: true });
  fs.mkdirSync(documentsDir, { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });

  const memoryFile = path.join(runtimeDir, 'MEMORY.md');
  const userFile = path.join(runtimeDir, 'USER.md');
  const memoriesJson = path.join(runtimeDir, 'memories.json');

  if (!fs.existsSync(userFile)) {
    fs.writeFileSync(userFile, '# USER PROFILE\n', 'utf-8');
  }

  // 生成种子记忆
  const seedText = generateArchitectureMemorySeed(workspacePath);
  const now = new Date().toISOString();

  let existing = '';
  if (fs.existsSync(memoryFile)) {
    existing = fs.readFileSync(memoryFile, 'utf-8');
  }

  const header = `# WORKING MEMORY (${path.basename(workspacePath)})\n`;
  const ruleBlock = `\n## 架构与契约记忆（由 dsh-governance 自动对齐注入于 ${now}）\n${seedText}\n`;

  // 检查是否已有该内容，避免重复堆叠
  let updatedContent = existing;
  if (!existing || existing.trim().length === 0) {
    updatedContent = header + ruleBlock;
  } else if (!existing.includes('dsh-governance 自动对齐注入')) {
    updatedContent = existing + '\n' + ruleBlock;
  }

  fs.writeFileSync(memoryFile, updatedContent, 'utf-8');

  // 更新 memories.json 索引
  const memoryId = 'mem_' + crypto.createHash('md5').update(seedText).digest('hex').slice(0, 12);
  let memoryEntries = [];
  if (fs.existsSync(memoriesJson)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(memoriesJson, 'utf-8'));
      memoryEntries = Array.isArray(parsed) ? parsed : (parsed.memories || []);
    } catch {}
  }

  const idx = memoryEntries.findIndex(m => m.id === memoryId);
  const entryObj = {
    id: memoryId,
    target: 'memory',
    content: seedText,
    importance: 'critical',
    source: 'dsh-governance-engine',
    updatedAt: now
  };

  if (idx >= 0) {
    memoryEntries[idx] = entryObj;
  } else {
    memoryEntries.push(entryObj);
  }

  fs.writeFileSync(memoriesJson, JSON.stringify(memoryEntries, null, 2), 'utf-8');

  return {
    success: true,
    workspacePath,
    memoryDir: memDir,
    injectedLength: seedText.length,
    seedText,
    runtimeMemoryFile: memoryFile,
    status: getWorkspaceMemoryStatus(workspacePath, homeDir)
  };
}
