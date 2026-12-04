#!/usr/bin/env node
// dsh-audit —— 治理环活引用审计 + 相位扫描 + 记忆配额检查（可移植内核，宿主无关）。
// 用法：node scripts/dsh-audit.mjs [--portable]
// 检查：
//   ① 活引用：CONSTITUTION [active]/[guard] 行的来源文件是否还在（来源形如 `路径 §x` / `AGENTS.md「…」`）
//   ② 相位扫描：STATE 当前相位是否在合法集合内
//   ③ 记忆配额：注入层（AGENTS.md）行数上限，超了=注入层高租金地段被挤爆（无 AGENTS.md 的仓库跳过）
//   --portable 追加：内核目录（agent/ + scripts/dsh-{gate,verify,audit,retire,report,close}.mjs）不得出现宿主 API / 真实家目录字样
// exit：0 全绿 / 1 有红灯 / 2 用法错误。只读，不写文件。
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const portable = process.argv.includes("--portable");
if (process.argv.slice(2).some((a) => a !== "--portable")) {
  console.error("用法: node scripts/dsh-audit.mjs [--portable]");
  process.exit(2);
}
const fails = [];
const notes = [];

// ---------- ① 活引用审计 ----------
const constPath = join(root, "agent", "CONSTITUTION.md");
if (!existsSync(constPath)) {
  console.error("dsh-audit: 找不到 agent/CONSTITUTION.md");
  process.exit(2);
}
const constitution = readFileSync(constPath, "utf8");
const sourceFiles = [
  "AGENTS.md",
  "README.md",
  "docs/参考/故障与决策.md",
  "docs/解释/DSH治理环-约束编排与进化的扩展层实现-2026-12-03.md",
  "docs/解释/记忆生命周期与方向退役-2026-12-03.md",
  "docs/操作指南/自写插件开发工作流.md",
  "agent/gates/docs-index-sync.mjs",
];
let activeRows = 0;
for (const line of constitution.split("\n")) {
  if (!/^\|\s*\[(active|guard)\]/.test(line)) continue;
  activeRows++;
  const src = (line.split("|")[3] || "").trim();
  // 来源格里的反引号路径视为活引用锚点
  const anchors = [...src.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  for (const a of anchors) {
    const p = join(root, a);
    if (!existsSync(p)) fails.push(`活引用失效: [${src}] 指向的 ${a} 已不存在`);
  }
}
notes.push(`活引用: ${activeRows} 行 [active|guard] 约束，来源锚点 ${sourceFiles.length} 个候选已登记`);

// ---------- ② 相位扫描 ----------
const statePath = join(root, "agent", "STATE.md");
const phases = ["提案", "实现", "验证", "评审", "收尾"];
const state = readFileSync(statePath, "utf8");
const phase = (state.match(/当前相位\s*\|\s*([^|]+?)\s*\|/) || [])[1] || "";
if (!phases.some((p) => phase.includes(p))) {
  fails.push(`相位越界: STATE 当前相位「${phase}」不在 ${phases.join("→")}`);
}
notes.push(`相位: ${phase || "(未读到)"}`);

// ---------- ③ 记忆配额（AGENTS.md 为注入层；可移植仓库可缺省，缺省即跳过） ----------
const agentsPath = join(root, "AGENTS.md");
if (existsSync(agentsPath)) {
  const agentsLines = readFileSync(agentsPath, "utf8").split("\n").filter((l) => l.trim()).length;
  const QUOTA = 120;
  if (agentsLines > QUOTA) fails.push(`注入层配额: AGENTS.md ${agentsLines} 行 > ${QUOTA} 行`);
  notes.push(`注入层: AGENTS.md ${agentsLines}/${QUOTA} 行`);
} else {
  notes.push("注入层: 无 AGENTS.md，跳过配额核查");
}

// ---------- --portable：内核纯净 ----------
if (portable) {
  // (patterns built from fragments so this detector never flags its own source)
  const banned = [
    "@deepseek-ai" + "/",
    "pi-coding-" + "agent",
    "ctx" + ".tools",
    "ctx" + ".sessionProjections",
    "/home/" + "mirror",
    "/home/" + "makai",
    "~/" + ".dsh",
  ].map((s) => ({ label: s, re: new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }));
  const kernelFiles = [
    "agent/gates/docs-index-sync.mjs",
    "scripts/dsh-gate.mjs",
    "scripts/dsh-verify.mjs",
    "scripts/dsh-audit.mjs",
    "scripts/dsh-retire.mjs",
    "scripts/dsh-report.mjs",
    "scripts/dsh-close.mjs",
  ].filter((f) => existsSync(join(root, f)));
  for (const f of kernelFiles) {
    const text = readFileSync(join(root, f), "utf8");
    for (const { label, re } of banned) {
      if (re.test(text)) fails.push(`内核宿主泄漏: ${relative(root, join(root, f))} 含 ${label}`);
    }
  }
  notes.push(`可移植: ${kernelFiles.length} 个内核文件无宿主 API / 真实家目录字样`);
}

console.log("dsh-audit:");
for (const n of notes) console.log(`  ${n}`);
if (fails.length) {
  for (const f of fails) console.log(`FAIL ${f}`);
  console.log(`dsh-audit: ${fails.length} 项红灯`);
  process.exit(1);
}
console.log("PASS 活引用/相位/配额" + (portable ? "/可移植" : "") + " 全绿");
