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
