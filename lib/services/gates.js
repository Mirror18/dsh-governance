/**
 * 通用闸门与工作区自定义闸门管理服务
 */
import { spawn } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { safeUnlinkInRoot, safeWriteInRoot } from '../core/safety.js'

function dshGateCliPath() {
  const custom = join(homedir(), 'bin', 'dsh-gate')
  if (existsSync(custom)) return custom
  return 'dsh-gate'
}

/**
 * 扫描指定工作区的所有闸门信息（通用闸门、自定义脚本、VERIFY.md 声明）
 */
export function listWorkspaceGates(root) {
  const verifyFile = join(root, 'VERIFY.md')
  const declaredGates = []
  if (existsSync(verifyFile)) {
    try {
      const text = readFileSync(verifyFile, 'utf8')
      const matches = text.matchAll(/^-\s*`([^`]+)`/gm)
      for (const m of matches) {
        declaredGates.push(m[1].trim())
      }
    } catch {
      // 容错
    }
  }

  const customGates = []
  const gatesDir = join(root, 'agent', 'gates')
  if (existsSync(gatesDir)) {
    try {
      const files = readdirSync(gatesDir)
      for (const f of files) {
        if (f.endsWith('.mjs') || f.endsWith('.js') || f.endsWith('.sh')) {
          const name = basename(f, f.slice(f.lastIndexOf('.')))
          const fullPath = join(gatesDir, f)
          let content = ''
          try {
            content = readFileSync(fullPath, 'utf8')
          } catch {}
          customGates.push({
            name,
            file: `agent/gates/${f}`,
            ext: f.slice(f.lastIndexOf('.')),
            content,
            declared: declaredGates.includes(name),
          })
        }
      }
    } catch {}
  }

  // 通用内置推荐闸门清单
  const standardGates = [
    {
      name: 'docs-index-sync',
      role: '文档双处索引同步检查',
      desc: '检查四象限文档与本层 README + 根 README 的三方索引对齐。',
    },
    {
      name: 'plugin-manifest',
      role: '插件清单与客户端导出规范核验',
      desc: '核查 package.json、client 入口及 bundle 补丁规范。',
    },
    {
      name: 'verdict-reflow',
      role: '红灯与失败判据回流追踪',
      desc: '确保失败的测试或闸门判据已记录到 agent/记忆回流.md。',
    },
  ]

  return {
    declaredGates,
    customGates,
    standardGates,
  }
}

/**
 * 添加或更新工作区自定义闸门脚本
 */
export function saveCustomGate(root, name, code) {
  if (!name || !/^[a-zA-Z0-9_-]+$/.test(name)) {
    return { ok: false, message: '闸门名称仅限英文字母、数字、短横线与下划线' }
  }
  if (typeof code !== 'string' || code.trim() === '') {
    return { ok: false, message: '闸门脚本内容不能为空' }
  }

  const rel = `agent/gates/${name}.mjs`
  const writeRes = safeWriteInRoot(root, rel, code, 0o755)
  if (!writeRes.ok) {
    return writeRes
  }

  const verifyWrite = updateVerify(root, (text) => {
    if (text.includes(`\`${name}\``)) return text
    // 2026-12-14 格式统一：判据 readGates 只认行首 `name: path.mjs`。
    // 面板原先只写 `- \`name\`: ...(path)`，判据读不到 → 新增闸门在免 ask 判定里不可见。
    // 这里写一行判据可读的声明 + 一行反引号描述（人读 + 兼容既有 UI 断言 + listWorkspaceGates）。
    return `${text}\n${name}: ${rel}\n- \`${name}\`: 自定义自动化判据脚本 (${rel})\n`
  })
  if (!verifyWrite.ok) return verifyWrite

  return { ok: true, name, path: rel }
}

/**
 * 移除工作区自定义闸门脚本并从 VERIFY.md 注销
 */
export function removeCustomGate(root, name) {
  if (!name || !/^[a-zA-Z0-9_-]+$/.test(name)) {
    return { ok: false, message: '无效的闸门名称' }
  }
  const rel = `agent/gates/${name}.mjs`
  const removed = safeUnlinkInRoot(root, rel)
  if (!removed.ok) return removed

  const verifyWrite = updateVerify(root, (text) => {
    // 两行都要删：判据可读的 `name: path.mjs` 声明 + 反引号的人读描述行。
    const declRe = new RegExp('^\\s*' + name + ':\\s*\\S+\\.(?:mjs|js)\\s*$')
    const lines = text.split('\n').filter((l) => !l.includes('`' + name + '`') && !declRe.test(l))
    return lines.join('\n')
  }, { create: false })
  if (!verifyWrite.ok) return verifyWrite

  return { ok: true, name }
}

/** 改 VERIFY.md。已有文件必须是普通文件；符号链接不跟随，避免写到区外。 */
function updateVerify (root, mutate, { create = true } = {}) {
  const file = join(root, 'VERIFY.md')
  let text = '# 验收标准 (VERIFY.md)\n\n## 闸门清单\n'
  if (!existsSync(file) && !create) return { ok: true }
  if (existsSync(file)) {
    let st
    try {
      st = lstatSync(file)
    } catch (err) {
      return { ok: false, message: `无法检测 VERIFY.md: ${err.message}` }
    }
    if (!st.isFile()) {
      return { ok: false, message: '拒绝改写符号链接或非常规的 VERIFY.md' }
    }
    try {
      text = readFileSync(file, 'utf8')
    } catch (err) {
      return { ok: false, message: `无法读取 VERIFY.md: ${err.message}` }
    }
  }
  const next = mutate(text)
  if (next === text && existsSync(file)) return { ok: true }
  return safeWriteInRoot(root, 'VERIFY.md', next)
}

/**
 * 调起独立子进程 CLI 执行闸门判定（绝不污染宿主主进程）
 */
export function executeGateViaCli(root, gateName, timeoutMs = 30000) {
  return new Promise((resolve) => {
    const bin = dshGateCliPath()
    let stdout = ''
    let stderr = ''

    const cp = spawn(bin, ['gate', gateName], {
      cwd: root,
      env: { ...process.env, DSH_GATE_IN_HOST: '1' },
      timeout: timeoutMs,
    })

    cp.stdout.on('data', (d) => {
      stdout += d.toString('utf8')
    })
    cp.stderr.on('data', (d) => {
      stderr += d.toString('utf8')
    })

    cp.on('error', (err) => {
      resolve({
        ok: false,
        exitCode: -1,
        stdout,
        stderr: stderr + '\n' + err.message,
      })
    })

    cp.on('close', (code) => {
      resolve({
        ok: code === 0,
        exitCode: code ?? 1,
        stdout,
        stderr,
      })
    })
  })
}
