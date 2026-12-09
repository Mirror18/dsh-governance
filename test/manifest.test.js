import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))

// 宿主 @deepseek-ai/dsh-client-modules 的 resolveMeta() 只看 exports["./client"]：
// 有 dsh.client 声明却没有这个入口时，必需的 modules 插件启动失败，整个 dsh-web 起不来。
test('manifest: dsh.client 的 web 面板声明必须导出可解析的 ./client bundle', () => {
  assert.equal(pkg.dsh?.client?.platform, 'web')
  const client = pkg.exports?.['./client']
  const clientPath = typeof client === 'string'
    ? client
    : client && typeof client === 'object' ? client.default : undefined
  assert.equal(typeof clientPath, 'string', 'package.json 必须声明 exports["./client"]')
  assert.ok(clientPath.startsWith('./'), `exports["./client"] 必须是包内相对路径: ${clientPath}`)
  assert.equal(existsSync(resolve(root, clientPath)), true, `client bundle 不存在: ${clientPath}`)
})

// 宿主 dsh-plugin-manager 判定「这是不是一个 bundle」只看 package.json 有没有声明 dsh.bundle.patch：
// 没声明就报 not-bundle、装配被回滚，profile.bundles 里也不会登记，插件 apply() 根本不会被调用。
// 0.12.0 开源发布时误删了这段声明与 cordis.patch.yml，插件因此「装上了却没运行」。
// 这条回归把「漏声明」钉死：声明必须存在、指向包内相对路径、且文件真实在位。
test('manifest: 必须声明 dsh.bundle.patch 且 patch 文件在位（否则宿主 not-bundle，插件不装配）', () => {
  const patch = pkg.dsh?.bundle?.patch
  assert.equal(typeof patch, 'string', 'package.json 必须声明 dsh.bundle.patch（否则宿主判 not-bundle，插件不装配）')
  assert.ok(patch.startsWith('./'), `dsh.bundle.patch 必须是包内相对路径: ${patch}`)
  assert.equal(existsSync(resolve(root, patch)), true, `bundle patch 文件不存在: ${patch}`)
})
