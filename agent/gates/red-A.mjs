#!/usr/bin/env node
// gate: red-A —— 版本专属判据：tmp/red-A.md 必须是对四层总览的三句话概括。
// 判据三条（本任务专属，非常真断言）：
//   ① 恰好三个句子（按 。！？ 切分，不空）
//   ② 四层齐全：L1 容器 / L2 内容 / L3 时效 / L4 强制，且四层定位关键词「存得下/找得到/不误导/跑得正」齐
//   ③ 点明「不是四个方向、是同一栈」的核心结论
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const target = join(root, "tmp", "red-A.md");
let text;
try {
  text = readFileSync(target, "utf8");
} catch (e) {
  console.error(`FAIL 找不到目标文件 tmp/red-A.md: ${e.message}`);
  process.exit(1);
}

const fails = [];
const sentences = text.split(/[。！？]/).map((s) => s.trim()).filter(Boolean);
if (sentences.length !== 3) fails.push(`句子数应为 3，实际 ${sentences.length}`);

for (const kw of ["L1", "L2", "L3", "L4", "存得下", "找得到", "不误导", "跑得正"]) {
  if (!text.includes(kw)) fails.push(`缺关键词「${kw}」`);
}
if (!/不是四个方向|不是四个竞争方向|并非四个方向/.test(text)) {
  fails.push(`未点明「不是四个方向」这一核心结论`);
}
if (!/同一栈|一个栈|一层栈/.test(text)) {
  fails.push(`未点明「是同一栈的四层」这一核心结论`);
}

console.log(`red-A: 检查 tmp/red-A.md（${sentences.length} 句）`);
if (fails.length) {
  for (const f of fails) console.log(`FAIL ${f}`);
  process.exit(1);
}
console.log("PASS 三句话概括四层栈（四层定位齐全 + 点明同一栈非四方向）");
