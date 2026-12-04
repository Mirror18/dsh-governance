#!/usr/bin/env node
// dsh-gate —— 治理环闸门 runner（阶段 1 雏形；设计见 docs/解释/DSH治理环-…-2026-12-03.md §5）
// 用法：node scripts/dsh-gate.mjs <gate-name> [--force]
// 行为：运行 agent/gates/<gate-name>.mjs，把 exit / 判据 hash / 输出尾 30 行
//       写进 agent/verdicts/<YYYY-MM-DD>-<gate-name>.json。exit code 是唯一真话。
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const repo = process.cwd();
const gateName = process.argv[2];
const force = process.argv.includes("--force");
if (!gateName || gateName.startsWith("-")) {
  console.error("用法: node scripts/dsh-gate.mjs <gate-name> [--force]  （gate 脚本在 agent/gates/<name>.mjs）");
  process.exit(2);
}

const gatePath = join(repo, "agent", "gates", `${gateName}.mjs`);
if (!existsSync(gatePath)) {
  console.error(`闸门不存在: ${gatePath}`);
  process.exit(2);
}

// 日期一律用本地时区（与仓库时间线、文档日期、故障与决策的 I‑n 日期口径一致）。
// toISOString() 是 UTC：在 CST 下 00:00–08:00 之间会把「今天」写成昨天，
// 导致 --force 守卫与 dsh-close 的自动查找各算各的一天（2026-12-04 实测踩到）。
const localDate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const today = localDate();
const verdictPath = join(repo, "agent", "verdicts", `${today}-${gateName}.json`);
if (existsSync(verdictPath) && !force) {
  console.error(`今日 verdict 已存在且未失效: ${verdictPath}\n重跑请加 --force（覆盖同日记录）`);
  process.exit(2);
}

const criteriaHash = createHash("sha256").update(readFileSync(gatePath)).digest("hex").slice(0, 16);
const startedAt = new Date().toISOString();
const run = spawnSync(process.execPath, [gatePath], { cwd: repo, encoding: "utf8", timeout: 60_000 });
const finishedAt = new Date().toISOString();
const tail = `${run.stdout || ""}\n${run.stderr || ""}`.split("\n").map(s => s.trimEnd()).filter(Boolean).slice(-30);
const verdict = {
  gate: gateName,
  criteriaHash,
  startedAt,
  finishedAt,
  exit: run.status ?? 1,
  pass: run.status === 0,
  outputTail: tail,
  runner: "scripts/dsh-gate.mjs",
};
mkdirSync(join(repo, "agent", "verdicts"), { recursive: true });
writeFileSync(verdictPath, `${JSON.stringify(verdict, null, 2)}\n`);
console.log(tail.join("\n"));
console.log(`\nverdict → ${verdictPath} (exit=${verdict.exit})`);
process.exit(verdict.exit);
