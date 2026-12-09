/**
 * 面板契约：client.js 是宿主里的浏览器包，单测跑不了 React。
 * 这里锁住已经定下来的界面口径，避免表情、alert、红按钮又写回去。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const client = readFileSync(resolve(root, 'client.js'), 'utf8')
const index = readFileSync(resolve(root, 'index.js'), 'utf8')

test('面板：生成信封失败留在页内错误条，不用 alert', () => {
  assert.equal(client.includes('alert('), false)
  assert.match(client, /crossError/)
  assert.match(client, /生成跨区信封失败/)
  assert.match(client, /className: 'govx-err'/)
})

test('面板：标题不带表情，红灯回流按钮不用错误色', () => {
  assert.equal(/[🧠🔥🚀⚠️]/.test(client), false)
  assert.equal(client.includes('govx-reflow-btn'), false)
  assert.match(client, /红灯回流/)
  assert.match(client, /一键注入架构契约并热身记忆体/)
  assert.match(client, /跨工作区任务/)
})

test('面板：状态栏、流水线、分段编辑和推演回填都在', () => {
  assert.match(client, /govx-status/)
  assert.match(client, /govx-line/)
  assert.equal(client.includes('──►'), false)
  assert.match(client, /高级：自由 JSON/)
  assert.match(client, /填入跨区任务信封/)
  assert.match(client, /派发整理任务/)
  assert.match(client, /data-bad/)
})

test('arch 响应带上只读的列表标记、最近判定和流水线视图', () => {
  assert.match(index, /boardSignalsFromFacts/)
  assert.match(index, /latestVerdictByGate/)
  assert.match(index, /pipelineLineStages/)
  assert.match(index, /latestVerdicts:/)
  assert.match(index, /pipelineView:/)
})
