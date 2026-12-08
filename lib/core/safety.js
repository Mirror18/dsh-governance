/**
 * 路径安全围栏与防逃逸原子操作
 */
import { createHash } from 'node:crypto'
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

const DIR_OPEN = constants.O_RDONLY | constants.O_DIRECTORY | (constants.O_NOFOLLOW || 0)

/**
 * 校验路径是否在目标工作区根目录以内（防跨目录逃逸与反向相对路径）
 */
export function relativeInRoot(root, p) {
  try {
    const abs = resolve(root, p)
    const rel = relative(root, abs)
    if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) return null
    return rel
  } catch {
    return null
  }
}

/**
 * 断言工作区有效性与围栏检查
 */
export function assertPathInWorkspace(root, p) {
  if (!root || typeof root !== 'string') {
    throw new Error('工作区根路径不能为空')
  }
  const absRoot = resolve(root)
  const absP = resolve(p)
  if (absP !== absRoot && !absP.startsWith(absRoot + sep)) {
    throw new Error(`路径越界: ${p} 不在工作区 ${root} 内`)
  }
}

/** 同步读之前的常规文件守卫：符号链接 / 目录 / FIFO 一律不当文件读。 */
export function isRegularFile(p) {
  try { return lstatSync(p).isFile() } catch { return false }
}

/**
 * 同一工作区的读改写串行化。锁放在系统临时目录，不进工作区。
 * 进程崩溃留下的锁超过 30 秒视为过期。
 */
export function withRootLock(root, fn) {
  let realRoot
  try { realRoot = realpathSync(root) } catch (err) {
    return { ok: false, message: `工作区根目录无法解析: ${err.message}`, error: `工作区根目录无法解析: ${err.message}` }
  }
  const lockPath = join(tmpdir(), `dsh-gov-lock-${createHash('sha256').update(realRoot).digest('hex').slice(0, 20)}`)
  const deadline = Date.now() + 3000
  const pause = new Int32Array(new SharedArrayBuffer(4))
  let lockFd
  while (lockFd === undefined) {
    try {
      lockFd = openSync(lockPath, 'wx', 0o600)
    } catch (err) {
      if (!err || err.code !== 'EEXIST' || Date.now() >= deadline) {
        const message = '工作区写入锁被占用，请稍后重试'
        return { ok: false, message, error: message }
      }
      try {
        const st = lstatSync(lockPath)
        if (st.isFile() && Date.now() - st.mtimeMs > 30_000) unlinkSync(lockPath)
      } catch { /* 锁刚好被别人清掉 */ }
      Atomics.wait(pause, 0, 0, 20)
    }
  }
  try {
    return fn()
  } finally {
    try { closeSync(lockFd) } catch { /* 锁句柄已关 */ }
    try { unlinkSync(lockPath) } catch { /* 锁文件已不在 */ }
  }
}

function fdPath(dirFd, name) {
  if (typeof name !== 'string' || name === '' || name === '.' || name === '..' || name.includes('/') || name.includes('\0')) {
    throw new Error('非法文件名')
  }
  return `/proc/self/fd/${dirFd}/${name}`
}

/**
 * 安全且原子性地向工作区内写入文件。
 *
 * 与 `writeProjectScheme` 的 H1 / V5 同口径：
 *  - 父目录用 realpath 校验，临时文件和最终路径都锚定在这份真实目录上
 *    （校验用字面路径、写入用另一条路径，中间可以被换成软链接）；
 *  - 目标已存在时必须是普通文件，符号链接、目录、FIFO 一律拒绝，rename 不跟随。
 */
export function safeWriteInRoot(root, relPath, content, mode = 0o644) {
  const rel = relativeInRoot(root, relPath)
  if (!rel) {
    return { ok: false, message: `路径越出工作区根目录: ${relPath}` }
  }
  if (typeof content !== 'string') {
    return { ok: false, message: '写入内容必须是字符串' }
  }

  let realRoot
  try {
    realRoot = realpathSync(root)
  } catch (err) {
    return { ok: false, message: `工作区根目录无法解析: ${err.message}` }
  }

  const parentLexical = dirname(resolve(realRoot, rel))
  try {
    if (!existsSync(parentLexical)) {
      mkdirSync(parentLexical, { recursive: true })
    }
  } catch (err) {
    return { ok: false, message: `处理写入目录异常: ${err.message}` }
  }

  let realParent
  try {
    realParent = realpathSync(parentLexical)
  } catch (err) {
    return { ok: false, message: `处理写入目录异常: ${err.message}` }
  }
  if (realParent !== realRoot && !realParent.startsWith(realRoot + sep)) {
    return { ok: false, message: `文件父目录已逃逸出工作区: ${parentLexical}` }
  }

  // 打开已校验目录的句柄，后续创建/替换都走这个 inode。
  // 若仍用 realParent 拼路径，校验之后目录被换成软链接，写入会跟出去。
  const name = basename(rel)
  let dirFd
  try {
    const stBefore = lstatSync(realParent)
    if (!stBefore.isDirectory()) {
      return { ok: false, message: `文件父目录不是目录: ${parentLexical}` }
    }
    dirFd = openSync(realParent, DIR_OPEN)
    const stFd = fstatSync(dirFd)
    if (stBefore.dev !== stFd.dev || stBefore.ino !== stFd.ino) {
      return { ok: false, message: '父目录在校验期间被替换，拒绝写入' }
    }
    const targetVia = fdPath(dirFd, name)
    try {
      const stat = lstatSync(targetVia)
      if (stat.isSymbolicLink()) {
        return { ok: false, message: `拒绝写入符号链接: ${rel}` }
      }
      if (stat.isDirectory()) {
        return { ok: false, message: `目标是目录不能直接写入: ${rel}` }
      }
      if (!stat.isFile()) {
        return { ok: false, message: `拒绝写入非常规文件: ${rel}` }
      }
    } catch (error) {
      if (error && error.code !== 'ENOENT') {
        return { ok: false, message: `无法检测目标文件状态: ${error.message}` }
      }
    }

    const tmpName = `.${name}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`
    const tmpVia = fdPath(dirFd, tmpName)
    let fd
    try {
      fd = openSync(tmpVia, 'wx', mode)
      writeSync(fd, content)
      closeSync(fd)
      fd = undefined
      renameSync(tmpVia, targetVia)
      return { ok: true, path: rel }
    } catch (err) {
      if (fd !== undefined) {
        try { closeSync(fd) } catch { /* 已关 */ }
      }
      try { unlinkSync(tmpVia) } catch { /* 临时文件未留下 */ }
      return { ok: false, message: `写入失败: ${err.message}` }
    }
  } catch (err) {
    return { ok: false, message: `处理写入目录异常: ${err.message}` }
  } finally {
    if (dirFd !== undefined) {
      try { closeSync(dirFd) } catch { /* 目录句柄已关 */ }
    }
  }
}
