#!/usr/bin/env node
// 闸门：plan-gate —— 前置计划闸。把「LLM 制定的计划必须可验证、且不能建立在已退役约束上」变成机器判据。
// 用法：node agent/gates/plan-gate.mjs <plan-file>
// 检查（只查结构，不评判计划好坏——好坏交给复审；它挡的是「根本没写验证方式」和「踩已退役约束」）：
//   ① 计划文件存在   ② 有「目标文件」段且含路径条目   ③ 有「验证」段且含可执行命令
//   ④ 未把 CONSTITUTION 中 [retired] 的旧约束当作活约束引用（~~旧词~~，剔除显式标注退役的行）
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const file = process.argv[2];
if (!file) {
  console.error("用法: node agent/gates/plan-gate.mjs <plan-file>");
  process.exit(2);
}
const abs = file.startsWith("/") ? file : join(root, file);
if (!existsSync(abs)) {
  console.error(`FAIL 计划文件不存在: ${file}`);
  process.exit(1);
}
const text = readFileSync(abs, "utf8");
const fails = [];

// ① 段落提取：按**行**切到下一个 `## ` 标题，不用「惰性匹配 + 前瞻 $」那套。
//    旧写法 `^##\s+TITLE[^\n]*\n([\s\S]*?)(?=^##\s|$)` 带 m 标志：「$」在 m 下匹配**行尾**，
//    所以标题后跟一个空行时，惰性匹配立刻在空行尾停下 → 段落永远是空串 → 两条检查同时误报 FAIL。
//    这是闸门自身的 bug（教训锚点 plan-gate@2026-12-06T08:15:00.000Z），此前只是靠「标题紧跟内容」绕开。
const section = (title) => {
  const lines = text.split("\n");
  const re = new RegExp(`^##\\s+${title}(?:\\s|$)`);
  const idx = lines.findIndex((l) => re.test(l));
  if (idx < 0) return "";
  const out = [];
  for (let i = idx + 1; i < lines.length; i++) {
    if (/^##\s/.test(lines[i])) break;
    out.push(lines[i]);
  }
  return out.join("\n");
};
const targets = section("目标文件");
const pathLines = targets.split("\n").filter((l) => /(?:^|\s)[^\s]*[/.][^\s]*(?:\.md|\.mjs|\.js|\.ts|\.py|\.json|\.yml|\.yaml|\/)/.test(l));
if (!pathLines.length) fails.push("「目标文件」段没有任何文件路径条目");

// ② 验证段：有 fenced code block，或含常见执行器（node / bash / npm / pnpm / sh / python）
const verify = section("验证");
const hasCmd = /```[\s\S]*```/.test(verify) || /\b(node|bash|sh|npm|pnpm|npx|python3?)\b/.test(verify);
if (!verify.trim() || !hasCmd) fails.push("「验证」段没有可执行的验证命令（需代码块或 node/bash/npm… 命令）");

// ③ 已退役约束：从 CONSTITUTION 抽 [retired] 行的 ~~旧词~~，计划若把旧词当活约束引用则红灯。
// 显式标注「退役/retired/已弃/替代」的行算历史叙述，剔除后再查。
const constPath = join(root, "agent", "CONSTITUTION.md");
if (existsSync(constPath)) {
  const retiredTerms = [...readFileSync(constPath, "utf8").matchAll(/\|\[retired\]\|[\s\S]*?~~(.+?)~~/g)].map((m) => m[1].trim());
  const activeText = text.split("\n").filter((l) => !/退役|retired|已弃|替代|~~/.test(l)).join("\n");
  for (const term of retiredTerms) {
    if (term && activeText.includes(term)) fails.push(`计划把已退役约束当作活约束引用: 「${term}」（见 agent/CONSTITUTION.md [retired]）`);
  }
}

console.log(`plan-gate: 检查 ${file}`);
if (fails.length) {
  for (const f of fails) console.log(`FAIL ${f}`);
  process.exit(1);
}
console.log("PASS 计划可验证（有目标文件 + 验证命令），且未引用已退役约束");
