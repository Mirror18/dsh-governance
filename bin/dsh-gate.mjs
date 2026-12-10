#!/usr/bin/env node
/**
 * dsh-gate 外壳。五个子命令的判定在 lib/gate.mjs，本进程只负责打印和退出。
 * 插件 lib/runner.mjs 用 spawn 调的就是 init / plan / gate / verify / audit。
 * 没有 approve：人审必须由人在真终端执行，本外壳不写 agent/gate-approvals.json。
 */
import { ACTIONS } from '../lib/gate.mjs'

const [action, ...args] = process.argv.slice(2)
const names = Object.keys(ACTIONS)

function fail (text) {
  process.stderr.write(text.endsWith('\n') ? text : text + '\n')
  process.exit(2)
}

if (!action || action === '-h' || action === '--help') {
  fail(
    '用法: dsh-gate <init|plan|gate|verify|audit> [参数]\n' +
    '本外壳没有 approve。人审要由人在真终端执行，这里不写 agent/gate-approvals.json。'
  )
}

if (action === 'approve') {
  fail('本随插件提供的 dsh-gate 没有 approve。人审要由人在真终端执行，这里不写 agent/gate-approvals.json。')
}

const fn = ACTIONS[action]
if (typeof fn !== 'function') {
  fail('未知子命令: ' + action + '\n可用: ' + names.join(', ') + '\n没有 approve。')
}

const out = action === 'audit'
  ? fn(process.cwd(), args, { allowAll: true })
  : fn(process.cwd(), args)
if (out.stdout) process.stdout.write(out.stdout.endsWith('\n') ? out.stdout : out.stdout + '\n')
if (out.stderr) process.stderr.write(out.stderr.endsWith('\n') ? out.stderr : out.stderr + '\n')
process.exit(out.exit)
