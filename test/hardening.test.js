/**
 * 安全评审报出的洞 → 先写失败测试，再修。
 * 只覆盖决定修复的项：H1（systemctl flags）、H2（npm -g 参数序）、
 * H4（shell 改全局配置关开关）、F1（只读/说明误伤）、H5（工具白名单）、H6（数组参数）。
 * H3（未定义变量动词）/M1（sudo git）/M2（注释续行）等作为文本层固有局限写进 README，不在此假装能修。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  isHighRiskCommand,
  writesGlobalConfig,
  shellWritesGlobalConfig,
  evaluateAsk,
} from '../lib/policy.js'

const ASK_ON = { enabled: true, closingStatus: {} }

test('H1: systemctl 带 --user/--now 等 flag 仍召回（本机重启命令就是这种写法）', () => {
  for (const command of [
    'systemctl --user restart dsh-web.service',
    'sudo systemctl --user stop dsh-web.service',
    'systemctl --now --user restart dsh-web.service',
    'systemd-run --user --on-active=15s --unit=dsh-web-restart /usr/bin/systemctl --user restart dsh-web.service',
  ]) assert.equal(isHighRiskCommand('bash', { command }), true, `应召回：${command}`)
})

test('H2: npm/yarn/pnpm 全局安装的参数顺序变化仍召回', () => {
  for (const command of [
    'npm --global i evil',
    'npm i evil -g',
    'npm install evil --global',
    'pnpm add -g evil',
    'yarn global add evil',
  ]) assert.equal(isHighRiskCommand('bash', { command }), true, `应召回：${command}`)
})

test('H4: shell 重定向/sed/cp/mv 改 cordis.patch.yml 仍识别（ask 放行给宿主）', () => {
  for (const command of [
    'echo "askEnabled: false" > ~/.dsh/profiles/web/cordis.patch.yml',
    'sed -i "s/true/false/" ~/.dsh/profiles/web/cordis.patch.yml',
    'cp x ~/.dsh/profiles/web/cordis.patch.yml',
    'mv x cordis.patch.yml',
  ]) assert.equal(shellWritesGlobalConfig('bash', { command }), true, `应识别：${command}`)
  // 2026-12-12：识别保留供面板/审计；evaluateAsk 不再发 ask，交给宿主审批。
  const d = evaluateAsk({ toolName: 'bash', args: { command: 'echo false > cordis.patch.yml' }, ...ASK_ON })
  assert.equal(d, undefined)
})

test('H4 不误伤: 只读/提及 cordis.patch.yml 不触发 shell 写判定', () => {
  for (const command of [
    'grep cordis.patch.yml',
    'cat ~/.dsh/profiles/web/cordis.patch.yml',
    'echo "看一眼 cordis.patch.yml 的内容"',
  ]) assert.equal(shellWritesGlobalConfig('bash', { command }), false, `不应识别为写：${command}`)
})

test('F1: 只读工具/说明文字不再误报高危', () => {
  assert.equal(isHighRiskCommand('grep', { pattern: 'systemctl restart', path: '~' }), false)
  assert.equal(isHighRiskCommand('bash', { command: 'grep -r "systemctl restart" .' }), false)
  assert.equal(isHighRiskCommand('bash', { command: '# systemctl restart dsh-web (just a note)' }), false)
  assert.equal(isHighRiskCommand('bash', { command: 'echo systemctl restart 用于说明' }), false)
})

test('F1 不回退: 说明文字后跟真命令仍召回', () => {
  assert.equal(isHighRiskCommand('bash', { command: "echo 'x' && systemctl --user restart dsh-web" }), true)
  assert.equal(isHighRiskCommand('bash', { command: '# 说明\nsystemctl restart dsh-web' }), true)
})

test('H5: 更多写工具名纳入全局配置判定', () => {
  assert.equal(writesGlobalConfig('notebook_edit', { file_path: '~/.dsh/profiles/web/cordis.patch.yml' }), true)
})

test('H6: 数组型命令参数也召回', () => {
  assert.equal(isHighRiskCommand('bash', { args: ['systemctl', '--user', 'restart', 'dsh-web'] }), true)
})
