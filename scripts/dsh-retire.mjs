#!/usr/bin/env node
// dsh-retire —— 方向退役五步闸门的 runner（可移植内核，宿主无关）。
// 用法：node scripts/dsh-retire.mjs <方向关键词> [--clear] [--approve]
// 五步：清点(grep 活引用) → 分流(列出需降档的行) → 写墓碑(模板) → 毕业判定(提示两关) → 复核关案(活引用须清零)。
// 前四步只读产出；终审关案(--clear)必须由人显式 --approve（对应 wiring 的 ask 钩子），
// 且第五步会重新 grep，活引用非空就红灯——机器挡着，不靠「模型说已退役」。
// exit：0 通过 / 1 红灯（清点非空且未分流 / 关案仍有活引用）/ 2 用法错误。
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const args = process.argv.slice(2);
const keyword = args.find((a) => !a.startsWith("--"));
const doClear = args.includes("--clear");
const approved = args.includes("--approve");
if (!keyword || args.some((a) => a !== keyword && !["--clear", "--approve"].includes(a))) {
  console.error("用法: node scripts/dsh-retire.mjs <方向关键词> [--clear] [--approve]");
  process.exit(2);
}
// 只扫描声明的活引用面（纯文本），跳过证据层 / 存档 / verdict / 本脚本自身
const surfaces = ["AGENTS.md", "README.md", "docs/", "agent/CONSTITUTION.md", "agent/STATE.md", "agent/LEDGER.md"];
const skipDir = /(\.git|会话记录|存档|verdicts|处置记录|学习笔记|dsh-governance-draft|dsh-skill-draft)/;
const skipFile = /dsh-retire\.mjs$/;
function walk(p) {
  const abs = join(root, p);
  if (!existsSync(abs)) return [];
  const st = readdirSync(abs, { withFileTypes: true });
  return st.flatMap((e) => {
    const rel = join(p, e.name);
    if (e.isDirectory()) return skipDir.test(e.name) ? [] : walk(rel);
    if (!e.name.endsWith(".md") || skipFile.test(e.name)) return [];
    return [[rel, readFileSync(join(root, rel), "utf8")]];
  });
}
const files = surfaces.flatMap((p) => (p.endsWith(".md") ? (existsSync(join(root, p)) ? [[p, readFileSync(join(root, p), "utf8")]] : []) : walk(p)));
const hits = [];
const exempted = [];
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// 语义豁免：行内 retire-exempt:<关键词> 标记 = 该行是历史叙述/决策记录/墓碑，
// 不是活约束。仿 compat-audit 的「逐件核实后修判据、不删事实」处置，避免
// 退役仪式被迫删除自己的来龙去脉（详见 I‑39）。
const exemptRe = new RegExp(`retire-exempt:[^>\\n]*${escapeRe(keyword)}`);
for (const [rel, text] of files) {
  text.split("\n").forEach((line, i) => {
    if (!line.includes(keyword)) return;
    if (exemptRe.test(line)) {
      exempted.push(`${rel}:${i + 1}`);
      return;
    }
    hits.push(`${rel}:${i + 1}: ${line.trim().slice(0, 120)}`);
  });
}

console.log(`dsh-retire <${keyword}>:`);
console.log(`  ① 清点: ${hits.length} 处活引用（${files.length} 个文件）；豁免 ${exempted.length} 处（retire-exempt 标记）`);
if (hits.length) for (const h of hits.slice(0, 40)) console.log(`    ${h}`);
console.log("  ② 分流: 注入层逐行删死方向行；细节降档到 docs/存档/（带失效标记）；仓库文档按时效轴挪位");
console.log("  ③ 写墓碑: 套模板写进 docs/参考/故障与决策.md 新 I-xx（只进教训层，不进现行层）");
console.log("  ④ 毕业判定: 过「根因证据 + 红转绿证明」两关才转正为 guard/规则行，否则留教训层");
if (!doClear) {
  console.log("  → 前四步为只读引导；要关案请加 --clear --approve（人审）");
  if (hits.length) {
    console.log(`FAIL 清点非空（${hits.length} 处活引用）且未分流——不得关案`);
    process.exit(1);
  }
  console.log("PASS 清点为空，可执行分流与墓碑");
  process.exit(0);
}
// ⑤ 复核关案
if (!approved) {
  console.error("FAIL 关案需人审 --approve（ask 钩子）；机器不接受「模型说已退役」");
  process.exit(1);
}
if (hits.length) {
  console.error(`FAIL 复核关案失败：仍有 ${hits.length} 处活引用未清零`);
  process.exit(1);
}
console.log("PASS 五步齐：清点→分流→墓碑→毕业判定→复核关案；活引用零");
