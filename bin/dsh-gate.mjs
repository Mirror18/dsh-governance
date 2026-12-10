#!/usr/bin/env node
/**
 * dsh-gate 外壳。
 * init / plan / gate / verify / audit 的判定在 lib/gate.mjs，本进程只负责打印和退出。
 * approve 复用 lib/gate-approve.mjs：执行这个子命令就是确认，写入本区 agent/gate-approvals.json。
 * 插件 lib/runner.mjs 不转发 approve。
 */
import { ACTIONS } from '../lib/gate.mjs'
import { approveDeclaredGate } from '../lib/gate-approve.mjs'

const [action, ...args] = process.argv.slice(2)
const names = [...Object.keys(ACTIONS), 'approve']

function fail (text) {
  process.stderr.write(text.endsWith('\n') ? text : text + '\n')
  process.exit(2)
}

if (!action || action === '-h' || action === '--help') {
  fail(
    '用法: dsh-gate <init|plan|gate|verify|audit|approve> [参数]\n' +
    'approve <闸门名> 按 VERIFY.md 里的脚本写入本区 agent/gate-approvals.json。\n' +
    '治理环闸门行上的「确认批准」写的是同一份记录。'
  )
}

if (action === 'approve') {
  const gateName = args[0]
  if (typeof gateName !== 'string' || gateName === '') fail('用法: dsh-gate approve <闸门名>')
  const result = approveDeclaredGate(process.cwd(), gateName, { confirm: true })
  if (result.ok !== true || result.written !== true) fail(result.message || '没有写入人审记录')
  const line = result.message || ('已写入 ' + gateName)
  process.stdout.write(line.endsWith('\n') ? line : line + '\n')
  process.exit(0)
}

const fn = ACTIONS[action]
if (typeof fn !== 'function') {
  fail('未知子命令: ' + action + '\n可用: ' + names.join(', '))
}

const out = action === 'audit'
  ? fn(process.cwd(), args, { allowAll: true })
  : fn(process.cwd(), args)
if (out.stdout) process.stdout.write(out.stdout.endsWith('\n') ? out.stdout : out.stdout + '\n')
if (out.stderr) process.stderr.write(out.stderr.endsWith('\n') ? out.stderr : out.stderr + '\n')
process.exit(out.exit)
