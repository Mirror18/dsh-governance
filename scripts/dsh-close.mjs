#!/usr/bin/env node
// dsh-close —— 收尾串联（可移植内核）：把「靠人记得」变成「机器挡着」。
// 用法：node scripts/dsh-close.mjs <gate-name> [verdict.json]
// 串联：dsh-gate <gate> && dsh-audit && dsh-verify <verdict>（verdict 省略则取当日 <gate> 的）
// 任一环非零立即停，exit code 是唯一真话；改了闸门判据后 verify 会因 hash 失配而红。
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const args = process.argv.slice(2);
const gate = args.find((a) => !a.startsWith("--"));
const force = args.includes("--force");
if (!gate || args.some((a) => a !== gate && a !== "--force" && !a.endsWith(".json"))) {
  console.error("用法: node scripts/dsh-close.mjs <gate-name> [verdict.json] [--force]");
  process.exit(2);
}
let verdict = args.find((a) => a.endsWith(".json"));
const run = (script, a) => {
  console.log(`\n==> ${a.join(" ")}`);
  const r = spawnSync(process.execPath, [join(root, "scripts", script), ...a], {
    cwd: root,
    encoding: "utf8",
    stdio: "inherit",
  });
  return r.status ?? 1;
};
// ① 闸门
const gateArgs = ["dsh-gate.mjs", gate, ...(force ? ["--force"] : [])];
const g = run("dsh-gate.mjs", gateArgs.slice(1));
if (g !== 0) { console.error(`dsh-close: 闸门红（exit=${g}），停止`); process.exit(g); }
// ② 活引用审计
const a = run("dsh-audit.mjs", ["--portable"]);
if (a !== 0) { console.error(`dsh-close: audit 红（exit=${a}），停止`); process.exit(a); }
// ③ verdict 重放
if (!verdict) {
  // 与 dsh-gate.mjs 同口径：本地时区日期（toISOString 的 UTC 在 CST 00:00–08:00 会偏成昨天）
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const dir = join(root, "agent", "verdicts");
  const found = existsSync(dir)
    ? readdirSync(dir).filter((f) => f === `${today}-${gate}.json`).pop()
    : undefined;
  if (!found) { console.error("dsh-close: 找不到当日 verdict，无法重放"); process.exit(1); }
  verdict = join("agent", "verdicts", found);
}
const v = run("dsh-verify.mjs", [verdict]);
if (v !== 0) { console.error(`dsh-close: verify 红（exit=${v}），停止`); process.exit(v); }
console.log("\nPASS 收尾三件齐：gate && audit && verify");
