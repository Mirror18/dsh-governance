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
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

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

/**
 * 安全且原子性地向工作区内写入文件，彻底防符号链接劫持与半写入损坏
 */
export function safeWriteInRoot(root, relPath, content, mode = 0o644) {
  const rel = relativeInRoot(root, relPath)
  if (!rel) {
    return { ok: false, message: `路径越出工作区根目录: ${relPath}` }
  }
  const target = resolve(root, rel)

  try {
    const stat = lstatSync(target)
    if (stat.isSymbolicLink()) {
      return { ok: false, message: `拒绝写入符号链接: ${rel}` }
    }
    if (stat.isDirectory()) {
      return { ok: false, message: `目标是目录不能直接写入: ${rel}` }
    }
  } catch (error) {
    if (error && error.code !== 'ENOENT') {
      return { ok: false, message: `无法检测目标文件状态: ${error.message}` }
    }
  }

  const parent = join(target, '..')
  try {
    if (!existsSync(parent)) {
      mkdirSync(parent, { recursive: true })
    }
    const realParent = realpathSync(parent)
    const realRoot = realpathSync(root)
    if (realParent !== realRoot && !realParent.startsWith(realRoot + sep)) {
      return { ok: false, message: `文件父目录已逃逸出工作区: ${parent}` }
    }

    const tmp = `${target}.tmp-${process.pid}-${Date.now()}`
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
  } catch (err) {
    return { ok: false, message: `处理写入目录异常: ${err.message}` }
  }
}

/**
 * 删除工作区内的一个文件。最终分量是符号链接时只删链接本身，不删它指向的区外文件。
 * 父目录的 realpath 必须仍在工作区内：`agent/gates` 若是指向区外的目录符号链接，
 * 按字面路径 unlink 会删到区外的真实文件。
 */
export function safeUnlinkInRoot (root, relPath) {
  const rel = relativeInRoot(root, relPath)
  if (!rel) return { ok: false, message: `路径越出工作区根目录: ${relPath}` }
  const target = resolve(root, rel)
  let st
  try {
    st = lstatSync(target)
  } catch (err) {
    if (err && err.code === 'ENOENT') return { ok: true, missing: true, path: rel }
    return { ok: false, message: `无法检测目标文件状态: ${err.message}` }
  }
  if (st.isDirectory()) return { ok: false, message: `拒绝删除目录: ${rel}` }
  let parentReal
  let rootReal
  try {
    parentReal = realpathSync(join(target, '..'))
    rootReal = realpathSync(root)
  } catch (err) {
    return { ok: false, message: `无法确认父目录仍在工作区内: ${err.message}` }
  }
  if (parentReal !== rootReal && !parentReal.startsWith(rootReal + sep)) {
    return { ok: false, message: `文件父目录已逃逸出工作区: ${rel}` }
  }
  try {
    unlinkSync(target)
  } catch (err) {
    return { ok: false, message: `删除文件失败: ${err.message}` }
  }
  return { ok: true, path: rel }
}
