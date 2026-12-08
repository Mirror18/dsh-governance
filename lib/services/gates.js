/**
 * 通用闸门与工作区自定义闸门管理服务
 */
import { spawn } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  unlinkSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { isRegularFile, safeWriteInRoot, withRootLock } from '../core/safety.js'
import { collectDeclaredGateNames, readGates } from '../verify-md.mjs'

const MAX_SCRIPT_BYTES = 128 * 1024
// 与 readGates 同口径：冒号后的空白可以没有（`name:path.mjs` 也算声明）。
const CANONICAL_LINE = (name) => new RegExp(`^\\s*${name}:\\s*\\S+\\.(?:mjs|js)\\s*$`)
const DEFAULT_GATE_REL = (name) => `agent/gates/${name}.mjs`

function ownDeclaredPath(declared, name) {
  if (!declared || !Object.hasOwn(declared, name)) return null
  return declared[name]
}

function dshGateCliPath() {
  const custom = join(homedir(), 'bin', 'dsh-gate')
  if (existsSync(custom)) return custom
  return 'dsh-gate'
}

/**
 * 扫描指定工作区的所有闸门信息（通用闸门、自定义脚本、VERIFY.md 声明）
 */
export function listWorkspaceGates(root) {
  const declaredMap = readGates(root) || {}
  const declaredGates = collectDeclaredGateNames(root)

  const customGates = []
  const gatesDir = join(root, 'agent', 'gates')
  if (existsSync(gatesDir)) {
    try {
      const files = readdirSync(gatesDir)
      for (const f of files) {
        if (f.endsWith('.mjs') || f.endsWith('.js') || f.endsWith('.sh')) {
          const name = basename(f, f.slice(f.lastIndexOf('.')))
          const fullPath = join(gatesDir, f)
          let st
          try { st = lstatSync(fullPath) } catch { continue }
          // 软链接 / FIFO 不跟随读：前者能把区外文件送进面板，后者会堵死宿主。
          if (!st.isFile() || st.size > MAX_SCRIPT_BYTES) continue
          let content = ''
          try {
            content = readFileSync(fullPath, 'utf8')
          } catch { continue }
          const rel = `agent/gates/${f}`
          customGates.push({
            name,
            file: rel,
            ext: f.slice(f.lastIndexOf('.')),
            content,
            declared: Object.hasOwn(declaredMap, name) || declaredGates.includes(name),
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
  if (!name || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(name)) {
    return { ok: false, message: '闸门名称须以字母开头，其余仅限字母、数字、短横线与下划线' }
  }
  if (typeof code !== 'string' || code.trim() === '') {
    return { ok: false, message: '闸门脚本内容不能为空' }
  }
  if (Buffer.byteLength(code, 'utf8') > MAX_SCRIPT_BYTES) {
    return { ok: false, message: `闸门脚本超过 ${MAX_SCRIPT_BYTES} 字节，拒绝保存` }
  }

  return withRootLock(root, () => saveCustomGateLocked(root, name, code))
}

function saveCustomGateLocked(root, name, code) {
  const fallbackRel = DEFAULT_GATE_REL(name)
  const verifyAbs = join(root, 'VERIFY.md')
  if (existsSync(verifyAbs) || isDanglingNonFile(verifyAbs)) {
    if (!isRegularFile(verifyAbs)) {
      return { ok: false, message: 'VERIFY.md 不是普通文件，拒绝更新声明' }
    }
  }

  const declaredRel = ownDeclaredPath(readGates(root), name)
  if (declaredRel && declaredRel !== fallbackRel) {
    return {
      ok: false,
      message: `闸门 ${name} 已声明为 ${declaredRel}，与 ${fallbackRel} 不一致，未改脚本也未改声明`,
    }
  }
  const rel = declaredRel || fallbackRel
  const scriptAbs = join(root, rel)
  let previous = null
  if (isRegularFile(scriptAbs)) {
    try { previous = readFileSync(scriptAbs, 'utf8') } catch (err) {
      return { ok: false, message: `无法读取现有脚本: ${err.message}` }
    }
  } else if (existsSync(scriptAbs) || isDanglingNonFile(scriptAbs)) {
    return { ok: false, message: '现有闸门脚本不是普通文件，拒绝覆盖' }
  }

  const writeRes = safeWriteInRoot(root, rel, code, 0o755)
  if (!writeRes.ok) return writeRes
  if (declaredRel === rel) return { ok: true, name, path: rel }

  let verifyText
  if (isRegularFile(verifyAbs)) {
    try {
      verifyText = readFileSync(verifyAbs, 'utf8')
    } catch (err) {
      rollbackScript(root, rel, previous)
      return { ok: false, message: `无法读取 VERIFY.md，已回滚脚本: ${err.message}` }
    }
  } else {
    verifyText = '# VERIFY.md\n\n## 闸门\n'
  }
  if (!verifyText.endsWith('\n')) verifyText += '\n'
  verifyText += `${name}: ${rel}\n`
  const vres = safeWriteInRoot(root, 'VERIFY.md', verifyText, 0o644)
  if (!vres.ok) {
    rollbackScript(root, rel, previous)
    return { ok: false, message: `更新 VERIFY.md 失败，已回滚脚本: ${vres.message}` }
  }
  return { ok: true, name, path: rel }
}

function rollbackScript(root, rel, previous) {
  if (previous === null) {
    const full = join(root, rel)
    try {
      const st = lstatSync(full)
      if (st.isFile() || st.isSymbolicLink()) unlinkSync(full)
    } catch { /* 脚本本来就不在 */ }
    return
  }
  safeWriteInRoot(root, rel, previous, 0o755)
}

function isDanglingNonFile(p) {
  try {
    return !lstatSync(p).isFile()
  } catch {
    return false
  }
}

/**
 * 移除工作区自定义闸门脚本并从 VERIFY.md 注销
 */
export function removeCustomGate(root, name) {
  if (!name || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(name)) {
    return { ok: false, message: '无效的闸门名称' }
  }
  return withRootLock(root, () => removeCustomGateLocked(root, name))
}

function removeCustomGateLocked(root, name) {
  const fallbackRel = DEFAULT_GATE_REL(name)
  const verifyAbs = join(root, 'VERIFY.md')
  if (existsSync(verifyAbs) || isDanglingNonFile(verifyAbs)) {
    if (!isRegularFile(verifyAbs)) {
      return { ok: false, message: 'VERIFY.md 不是普通文件，拒绝修改' }
    }
  }

  const declaredRel = ownDeclaredPath(readGates(root), name)
  if (declaredRel && declaredRel !== fallbackRel) {
    return {
      ok: false,
      message: `闸门 ${name} 已声明为 ${declaredRel}，与 ${fallbackRel} 不一致，未删脚本也未改声明`,
    }
  }
  const rel = declaredRel || fallbackRel
  const full = join(root, rel)

  let originalVerify = null
  if (isRegularFile(verifyAbs)) {
    let text
    try { text = readFileSync(verifyAbs, 'utf8') } catch (err) {
      return { ok: false, message: `无法读取 VERIFY.md: ${err.message}` }
    }
    originalVerify = text
    const decl = CANONICAL_LINE(name)
    const filtered = text.split('\n').filter((l) => !l.includes(`\`${name}\``) && !decl.test(l))
    const vres = safeWriteInRoot(root, 'VERIFY.md', filtered.join('\n'), 0o644)
    if (!vres.ok) return { ok: false, message: `更新 VERIFY.md 失败: ${vres.message}` }
  }

  try {
    const st = lstatSync(full)
    if (st.isSymbolicLink() || st.isFile()) unlinkSync(full)
    else {
      restoreVerify(root, originalVerify)
      return { ok: false, message: '闸门路径不是普通文件，拒绝删除' }
    }
  } catch (err) {
    if (!err || err.code !== 'ENOENT') {
      restoreVerify(root, originalVerify)
      return { ok: false, message: '删除文件失败: ' + (err?.message || err) }
    }
  }

  return { ok: true, name }
}

function restoreVerify(root, original) {
  if (typeof original !== 'string') return
  safeWriteInRoot(root, 'VERIFY.md', original, 0o644)
}

/**
 * 调起独立子进程 CLI 执行闸门判定（绝不污染宿主主进程）
 */
export function executeGateViaCli(root, gateName, timeoutMs = 30000, bin = dshGateCliPath()) {
  if (typeof gateName !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(gateName)) {
    return Promise.resolve({ ok: false, exitCode: 2, stdout: '', stderr: '无效的闸门名称' })
  }
  const limit = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 30000
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let settled = false
    let grace
    const finish = (result) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      clearTimeout(grace)
      resolve(result)
    }
    const append = (prev, chunk) => {
      if (prev.length >= 64 * 1024) return prev
      const next = prev + chunk.toString('utf8')
      return next.length > 64 * 1024 ? next.slice(0, 64 * 1024) : next
    }

    // spawn 不认 timeout（那是 exec/execFile 的选项）。不自己计时的话，卡住的闸门会把面板请求挂死。
    // detached：子进程单独成组。只 kill 外壳时，它拉起的 sleep/node 仍占着管道，close 要等孙进程自己退出。
    const cp = spawn(bin, ['gate', gateName], {
      cwd: root,
      env: { ...process.env, DSH_GATE_IN_HOST: '1' },
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const killTree = () => {
      if (cp.pid != null) {
        try { process.kill(-cp.pid, 'SIGKILL') } catch {
          try { cp.kill('SIGKILL') } catch { /* 进程已退出 */ }
        }
      }
      // 进程组信号不可用时，关掉管道让 close 不必等孙进程。
      try { cp.stdout?.destroy() } catch { /* 已关 */ }
      try { cp.stderr?.destroy() } catch { /* 已关 */ }
    }
    const timer = setTimeout(() => {
      killTree()
      grace = setTimeout(() => {
        finish({
          ok: false,
          exitCode: 1,
          stdout,
          stderr: `${stderr}${stderr ? '\n' : ''}超时，已终止`,
        })
      }, 500)
    }, limit)

    cp.stdout.on('data', (d) => { stdout = append(stdout, d) })
    cp.stderr.on('data', (d) => { stderr = append(stderr, d) })

    cp.on('error', (err) => {
      finish({
        ok: false,
        exitCode: -1,
        stdout,
        stderr: stderr + '\n' + err.message,
      })
    })

    cp.on('close', (code, signal) => {
      finish({
        ok: code === 0,
        exitCode: code ?? 1,
        stdout,
        stderr: signal ? `${stderr}${stderr ? '\n' : ''}被信号 ${signal} 终止` : stderr,
      })
    })
  })
}
