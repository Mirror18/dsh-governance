// dsh.bundle.patch 的包内路径判据。plugin-manifest 闸门与 compat-audit 共用，避免两处口径再分叉。
//
// 宿主（deepseek-harness packages/boot/app-boot）：
//   bundlePatchPaths() 只做 join(packageDir, declared)
//   loadOverlayPatches() 用 readFileSync 读结果（跟随符号链接，不按 realpath 把目标关在包内）
// 因此：
//   - 声明串解析后落在包外（./../…）→ 闸门拒绝。宿主会照读，但本判据的契约是「包内」。
//   - 目标不是普通文件（目录、指向目录的符号链接、FIFO）→ 拒绝。宿主 readFileSync 对目录抛 EISDIR，
//     该 bundle 被跳过；FIFO 还会堵住读。
//   - 声明路径留在包内、但是指向包外普通文件的符号链接 → 放行。宿主 readFileSync 会跟随并读到内容，
//     不检查 realpath 是否仍在包内。这与 icon 的 realpath 封包不是同一条口径。
import { accessSync, constants, readFileSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

function escapesPackage (pluginDir, patchRel) {
  const root = resolve(pluginDir)
  const target = resolve(root, patchRel)
  const rel = relative(root, target)
  return rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)
}

/**
 * @param {string} pluginDir 插件包目录
 * @param {string} patchRel package.json 里的 dsh.bundle.patch
 * @returns {string | null} 失败原因；null 表示宿主能把它当补丁文件读
 */
export function bundlePatchProblem (pluginDir, patchRel) {
  if (isAbsolute(patchRel) || !patchRel.startsWith('./')) {
    return `dsh.bundle.patch 必须是包内 ./ 相对路径，实际为 ${patchRel}`
  }
  if (escapesPackage(pluginDir, patchRel)) {
    return `dsh.bundle.patch 解析后落在插件包外，实际为 ${patchRel}`
  }
  // 宿主 bundlePatchPaths 用 join，会保留末尾斜杠；resolve 会把它剥掉。
  // ./cordis.patch.yml/ 在 resolve 下看起来是普通文件，join 后 readFileSync 抛 ENOTDIR。
  const patchPath = join(pluginDir, patchRel)
  let st
  try {
    // stat 跟随符号链接，与宿主 readFileSync 一致：链到普通文件即算文件，链到目录则不是。
    st = statSync(patchPath)
  } catch (err) {
    const code = err && err.code
    if (code === 'ENOENT') {
      return `dsh.bundle.patch 指向 ${patchRel}，文件不存在`
    }
    if (code === 'ENOTDIR') {
      return `dsh.bundle.patch 指向 ${patchRel}，必须是普通文件`
    }
    return `dsh.bundle.patch 指向 ${patchRel}，无法读取（${code || err.message}）`
  }
  if (!st.isFile()) {
    return `dsh.bundle.patch 指向 ${patchRel}，必须是普通文件`
  }
  try {
    accessSync(patchPath, constants.R_OK)
  } catch (err) {
    const code = err && err.code
    return `dsh.bundle.patch 指向 ${patchRel}，无法读取（${code || err.message}）`
  }
  return null
}

/**
 * 列入 profile.bundles 的 link: / file: 插件必须声明可被宿主读到的包内 patch。
 * 未列入 bundles 的纯依赖不强制。
 * @returns {string[]} 失败行（已带 name@version 前缀）；空数组表示这一项通过
 */
export function linkPluginBundleIssues ({ name, version, pluginDir, listed, patchRel }) {
  const id = `${name}@${version}`
  if (listed && typeof patchRel !== 'string') {
    return [`${id}: 已列入 profile.bundles，但未声明 dsh.bundle.patch —— 宿主判 not-bundle、装配回滚，apply() 不会被调用`]
  }
  if (typeof patchRel !== 'string') return []
  const problem = bundlePatchProblem(pluginDir, patchRel)
  return problem ? [`${id}: ${problem}`] : []
}

const LOCAL_PLUGIN_PREFIXES = ['link:', 'file:']

/**
 * profile dependencies 里指向本机目录的规格。link: 与 file: 都是未发布的本地包；
 * 只认 link: 时，file: 且列入 bundles、却没声明 dsh.bundle.patch 的插件会被整段跳过。
 * @returns {{ protocol: 'link' | 'file', rawPath: string } | null}
 */
export function parseLocalPluginSpec (spec) {
  if (typeof spec !== 'string') return null
  const prefix = LOCAL_PLUGIN_PREFIXES.find((item) => spec.startsWith(item))
  if (!prefix) return null
  return { protocol: prefix.slice(0, -1), rawPath: spec.slice(prefix.length) }
}

/**
 * @param {Record<string, unknown> | null | undefined} deps package.json 的 dependencies
 * @returns {{ name: string, protocol: 'link' | 'file', rawPath: string }[]}
 */
export function localPluginDependencies (deps) {
  if (!deps || typeof deps !== 'object' || Array.isArray(deps)) return []
  const out = []
  for (const [name, spec] of Object.entries(deps)) {
    const parsed = parseLocalPluginSpec(spec)
    if (!parsed) continue
    out.push({ name, protocol: parsed.protocol, rawPath: parsed.rawPath })
  }
  return out
}

/** link:/file: 后面的路径：绝对路径原样用，相对路径相对 profile 目录。 */
export function resolveLocalPluginDir (profileDir, rawPath) {
  return isAbsolute(rawPath) ? rawPath : resolve(profileDir, rawPath)
}

/**
 * dsh.profile.bundles 缺省（undefined）是空名单：没有插件承诺自己是 bundle。
 * 字段在、但不是字符串数组时不能再当成空名单——那样列入其中却漏了 patch 的插件会直接通过。
 * @returns {{ ok: true, names: string[] } | { ok: false, names: [], error: string }}
 */
export function profileBundleNames (bundles) {
  if (bundles === undefined) return { ok: true, names: [] }
  if (!Array.isArray(bundles)) {
    const kind = bundles === null ? 'null' : typeof bundles
    return {
      ok: false,
      names: [],
      error: `dsh.profile.bundles 必须是字符串数组，实际为 ${kind}；不能当成空名单跳过 patch 声明检查`,
    }
  }
  const bad = bundles.findIndex((name) => typeof name !== 'string')
  if (bad !== -1) {
    const value = bundles[bad]
    const kind = value === null ? 'null' : typeof value
    return {
      ok: false,
      names: [],
      error: `dsh.profile.bundles[${bad}] 必须是字符串，实际为 ${kind}；不能跳过 patch 声明检查`,
    }
  }
  return { ok: true, names: bundles }
}

/**
 * 读插件 package.json。JSON 合法但根不是对象（null、数组）时不能再往下取 .dsh，否则闸门抛 TypeError。
 * @returns {{ plugin: object } | { error: string }}
 */
export function readPluginPackage (manifestPath) {
  let text
  try {
    text = readFileSync(manifestPath, 'utf8')
  } catch (err) {
    return { error: `package.json 无法读取（${err.code || err.message}）` }
  }
  let plugin
  try {
    plugin = JSON.parse(text)
  } catch (err) {
    return { error: `package.json 解析失败（${err.message}）` }
  }
  if (plugin === null || typeof plugin !== 'object' || Array.isArray(plugin)) {
    return { error: 'package.json 必须是 JSON 对象' }
  }
  return { plugin }
}

/** 路径是目录、普通文件，还是不存在。stat 跟随符号链接，和宿主读文件一致。 */
export function localPluginPathKind (pluginDir) {
  try {
    const st = statSync(pluginDir)
    if (st.isFile()) return 'file'
    if (st.isDirectory()) return 'dir'
    return 'other'
  } catch (err) {
    return err && err.code === 'ENOENT' ? 'missing' : 'error'
  }
}

/**
 * file: 也可以指向 tarball。那不是目录插件。
 * 没列入 bundles 时跳过，避免「没有 package.json」误伤普通打包依赖；
 * 列入了则无法打开包内的 dsh.bundle.patch，必须失败。
 * @returns {null | { skip: true } | { skip: false, message: string }}
 */
export function packedFileSpecIssue ({ protocol, pluginDir, listed }) {
  if (protocol !== 'file' || localPluginPathKind(pluginDir) !== 'file') return null
  if (!listed) return { skip: true }
  return {
    skip: false,
    message: `file: 指向文件而不是插件目录（${pluginDir}），无法核对 dsh.bundle.patch`,
  }
}

/**
 * exports["./client"] 要能被宿主当成模块加载：普通文件且当前进程可读。
 * 不按 realpath 把符号链接关在包内——指向包外普通文件仍放行，和 bundle patch 同一口径。
 * @returns {string | null}
 */
export function clientEntryProblem (pluginDir, rel) {
  const target = join(pluginDir, rel)
  let st
  try {
    st = statSync(target)
  } catch (err) {
    const code = err && err.code
    if (code === 'ENOENT') return `exports["./client"] 指向 ${rel}，文件不存在`
    if (code === 'ENOTDIR') return `exports["./client"] 指向 ${rel}，必须是普通文件`
    return `exports["./client"] 指向 ${rel}，无法读取（${code || err.message}）`
  }
  if (!st.isFile()) return `exports["./client"] 指向 ${rel}，必须是普通文件`
  try {
    accessSync(target, constants.R_OK)
  } catch (err) {
    const code = err && err.code
    return `exports["./client"] 指向 ${rel}，无法读取（${code || err.message}）`
  }
  return null
}
