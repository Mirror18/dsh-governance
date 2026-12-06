/**
 * 验证闭环动作的**转发层**（CLI 侧实现，插件只调不实现）。
 *
 * 分层（2026-12-06 用户拍板「插件调 CLI，但只调不实现…如果CLI必须存在，那么CLI部分就承担更多的内容」）：
 *   - **判定层** = CLI `dsh-gate`（独立进程）：跑闸门、校验 verdict、审计。
 *     放在进程外是有意为之：闸门脚本可能死循环、可能有 bug，崩在子进程里不会伤到宿主。
 *   - **触发层** = 插件 tools/pre-execute：只读判定 + ask，绝不跑脚本。
 *   - **执行层** = 本文件：spawn CLI 子进程，把 {exit, stdout, stderr} 原样带回。
 *
 * 为什么不再在插件里实现判定（2026-12-06 安全复评的教训）：
 *  在宿主进程里做「读 VERIFY.md → spawn 脚本 → 写 verdict」等于把任意代码执行和 2 分钟同步
 *  阻塞都搬进了 dsh-web 主线程，为此不得不补一堆授权门（H1/H2/M1/M2）。分层后这些面直接消失：
 *  插件只知道「用哪个根」，脚本由 CLI 在自己进程里跑。
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'

/** 子命令白名单 —— 路由/工具只能转发这几个（approve 也转发：人审动作本身要走 CLI 落盘）。 */
/**
 * 允许插件转发给 CLI 的子命令。
 *
 * 2026-12-06 安全评审 L5：这里曾含 `approve`，而路由侧 `GATE_ACTIONS` 不含——
 * 两处白名单不一致时，唯一挡住「从 GUI 自批闸门」的就是路由那层。`approve`
 * 必须只由人在真终端执行，所以两层都不放，避免以后改路由时把它漏出来。
 */
export const ACTIONS = new Set(['init', 'plan', 'gate', 'verify', 'audit'])

/** CLI 路径：优先环境变量（便于测试与多机迁移），否则 ~/bin/dsh-gate。 */
export function resolveCliPath (env = process.env) {
  if (typeof env.DSH_GATE_CLI === 'string' && env.DSH_GATE_CLI !== '') return env.DSH_GATE_CLI
  const home = env.HOME || ''
  return home ? `${home}/bin/dsh-gate` : 'dsh-gate'
}

/**
 * 转发一次执行给 CLI。
 *
 * 2026-12-06 安全评审 V3：**不接收、不注入 DSH_GATE_APPROVED**。
 * 人审令牌（脚本 hash 前 16 位）不是秘密、可从脚本算出；若允许 HTTP 请求体把它注入
 * CLI env，就等于绕过「approve 只能由人在真终端执行」的封禁（GUI 侧虽未暴露 approve
 * 子命令，但直接带令牌即可）。人审一律走人在终端：
 *   dsh-gate approve <name>                            # 人执行一次，记录 hash
 *   DSH_GATE_APPROVED=<hash> dsh-gate gate <name>      # 再带令牌跑
 * 插件 spawn CLI 时，令牌若已在**插件进程自己的环境**里（人从终端启动 dsh-web 时带入），
 * 会随 `process.env` 自然传递；插件自己绝不凭请求体往里加。
 *
 * @param {string} cli
 * @param {{ root: string, action: string, args?: string[], timeoutMs?: number }} opts
 * @returns {Promise<{exit:number, stdout:string, stderr:string}>}
 */
export function runCli (cli, { root, action, args = [], timeoutMs = 120_000 }) {
  // 工作区根不存在时要**先**报清楚：execFile 在 cwd 缺失时报的是
  // `spawn <cli> ENOENT`，看起来像「找不到 CLI 可执行文件」，排查会被带偏（2026-12-06 实测踩到）。
  if (typeof root !== 'string' || root === '' || !existsSync(root)) {
    return Promise.resolve({
      exit: 2,
      stdout: '',
      stderr: `FAIL 工作区根不存在（${root || '空'}）：请确认 workspaceId 对应的工作区目录还在`,
    })
  }
  // 不构造带 DSH_GATE_APPROVED 的 env：令牌只能来自人启动 dsh-web 时的真实终端环境，
  // 或人在终端直接跑 CLI；绝不来自 HTTP 请求体（评审 V3）。
  return new Promise((resolvePromise) => {
    // 异步执行：绝不用 spawnSync。同步调用会把整个 Web GUI 卡住，直到闸门跑完（评审 P1）。
    execFile(cli, [action, ...args], { cwd: root, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (!error) {
          resolvePromise({ exit: 0, stdout: String(stdout), stderr: String(stderr) })
          return
        }
        // execFile 的 error 三种来源：子进程非 0 退出（有 code）、超时（killed）、启动失败（ENOENT/EACCES）。
        if (typeof error.code === 'number') {
          resolvePromise({ exit: error.code, stdout: String(stdout), stderr: String(stderr) })
          return
        }
        if (error.killed) {
          resolvePromise({ exit: 124, stdout: String(stdout), stderr: `FAIL 闸门超时（${timeoutMs}ms）被终止；可用 --force 前先修脚本` })
          return
        }
        resolvePromise({ exit: 2, stdout: String(stdout), stderr: `FAIL 无法执行 dsh-gate CLI（${cli}）：${error.message}` })
      })
  })
}
