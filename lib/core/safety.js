/**
 * 路径安全围栏与防逃逸原子操作
 */
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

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

  const target = join(realParent, basename(rel))
  try {
    const stat = lstatSync(target)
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

  const tmp = join(realParent, `.${basename(rel)}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  let fd
  try {
    fd = openSync(tmp, 'wx', mode)
    writeSync(fd, content)
    closeSync(fd)
    fd = undefined
    renameSync(tmp, target)
    return { ok: true, path: rel }
  } catch (err) {
    if (fd !== undefined) {
      try { closeSync(fd) } catch {}
    }
    try { unlinkSync(tmp) } catch {}
    return { ok: false, message: `写入失败: ${err.message}` }
  }
}
