#!/usr/bin/env node
// dsh-report —— 治理健康度报告（可移植内核，宿主无关）。恒 exit 0，只读。
// 用法：node scripts/dsh-report.mjs [--json]
// 报告：注入字节、约束行数、闸门执行率、失败归因分布（含 ≥3 达线提案候选）。
// 数据源全部是纯文件（agent/ 协议 + 失败分类表），不依赖宿主 API。
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const read = (p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), "utf8") : "");
const jsonMode = process.argv.includes("--json");

const agentsLines = read("AGENTS.md").split("\n").filter((l) => l.trim()).length;
const agentsBytes = Buffer.byteLength(read("AGENTS.md"), "utf8");
const constitution = read("agent/CONSTITUTION.md");
const rows = constitution.split("\n").filter((l) => /^\|\s*\[(active|guard|retired)\]/.test(l));
const count = (tag) => rows.filter((l) => l.includes(`[${tag}]`)).length;

const gatesDir = join(root, "agent", "gates");
const verdictDir = join(root, "agent", "verdicts");
const gates = existsSync(gatesDir) ? readdirSync(gatesDir).filter((f) => f.endsWith(".mjs")) : [];
const verdicts = existsSync(verdictDir) ? readdirSync(verdictDir).filter((f) => f.endsWith(".json")) : [];
const covered = new Set(verdicts.map((f) => f.replace(/^\d{4}-\d{2}-\d{2}-/, "").replace(/\.json$/, "")));
const coveredGates = gates.filter((g) => covered.has(g.replace(/\.mjs$/, "")));
const rate = gates.length ? `${coveredGates.length}/${gates.length}` : "0/0";

// 归因分布：只数事故表行（第一列是 I‑n 锚点），按第三列归因类聚合。
// 「闸门化？」列以「否」开头 = 尚未硬化；这类累计 ≥3 才需要新提案（已上闸门的不再计入）。
const taxonomy = read("agent/eval/FAILURE-TAXONOMY.md");
const KNOWN = ["导向失效", "判据缺失", "记忆失效", "编排越界", "外部事实错误"];
const dist = Object.fromEntries(KNOWN.map((k) => [k, 0]));
const ungated = Object.fromEntries(KNOWN.map((k) => [k, 0]));
const incidents = [];
let other = 0;
for (const line of taxonomy.split("\n")) {
  // 事故行形如 | I‑1 | 现象 | 归因类 | 修复 | 闸门化？ |
  const m = line.match(/^\|\s*(I[-‑]\d+)\s*\|/);
  if (!m) continue;
  const cells = line.split("|").map((c) => c.trim());
  const cat = cells[3] ?? "";
  if (KNOWN.includes(cat)) {
    dist[cat] += 1;
    if (/^否/.test(cells[5] ?? "")) ungated[cat] += 1;
    incidents.push({ id: m[1], cat });
  } else {
    other += 1;
  }
}
const totalIncidents = incidents.length;
const candidates = KNOWN.filter((k) => ungated[k] >= 3); // 未硬化且累计 ≥3 → 需提闸门化提案

const report = {
  injection: { agentsLines, agentsBytes },
  constraints: { total: rows.length, active: count("active"), guard: count("guard"), retired: count("retired") },
  gates: { covered: coveredGates.length, total: gates.length, rate },
  failures: {
    total: totalIncidents,
    byCategory: dist,
    ungatedByCategory: ungated,
    unclassified: other,
    proposalCandidates: candidates,
  },
};

if (jsonMode) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log("dsh-report（治理健康度）");
  console.log(`  注入层: AGENTS.md ${agentsLines} 行 / ${agentsBytes} B`);
  console.log(`  约束行: 共 ${rows.length} 行  active=${count("active")} guard=${count("guard")} retired=${count("retired")}`);
  console.log(`  闸门执行率: ${rate}（有 verdict 的闸门 / 已上线闸门）`);
  console.log(`  失败归因: 已记 ${totalIncidents} 行（按 I‑n 锚点去重；括号内为未硬化数）`);
  for (const k of KNOWN) {
    const mark = ungated[k] >= 3 ? "  ← 未硬化 ≥3，提闸门化提案" : "";
    console.log(`    ${k}: ${dist[k]}（未硬化 ${ungated[k]}）${mark}`);
  }
  if (other) console.log(`    未分类: ${other}`);
  console.log(`  提案候选: ${candidates.length ? candidates.join("、") : "无"}`);
}
