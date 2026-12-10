#!/usr/bin/env node
/**
 * 把本包的 dsh-gate 装到 ~/bin/dsh-gate，或 DSH_GATE_CLI 指向的位置。
 * 不加 --yes 只打印将要做的事。已有文件不覆盖。不写 gate-approvals.json。
 */
import { installDshGate, planDshGateInstall } from '../lib/install-dsh-gate.mjs'

const yes = process.argv.includes('--yes')
const result = yes ? installDshGate({ confirm: true }) : planDshGateInstall()
const text = result.message || ''
if (result.ok === false || (yes && result.installed !== true)) {
  process.stderr.write(text + '\n')
  process.exit(1)
}
process.stdout.write(text + '\n')
if (!yes) {
  process.stdout.write('确认后执行: node bin/install-dsh-gate.mjs --yes\n')
}
process.exit(0)
