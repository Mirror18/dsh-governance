#!/usr/bin/env node
// 闸门：verdict-reflow —— 后置闸。把「失败 verdict 必须回流成一条可 recall 的教训才能关案」变成机器判据。
// 用法：node agent/gates/verdict-reflow.mjs [verdict.json]
//   不给参数 = 扫 agent/verdicts/ 下全部 FAIL verdict；给参数 = 只查指定 verdict。
// 判据（只看存在性，不评内容质量——质量交给复审/测试）：
//   agent/记忆回流.md 中必须有一条 `## <gate>@<startedAt>` 锚点，含「症状/原因/修正」三段 + 可选 mnemon 回执 id。
// 设计理由（用户 2026-12-06 拍板）：LLM 执行不可靠是常态，唯一资产是每次错都变成下次防线；
//   所以「没过闸门 → 必须留教训」由程序挡着，不靠 agent 自觉写。
import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const verdictDir = join(root, "agent", "verdicts");
const logPath = join(root, "agent", "记忆回流.md");
const arg = process.argv[2];

function loadVerdict (abs, label) {
  let raw;
  try {
    raw = readFileSync(abs, "utf8");
  } catch (err) {
    return { error: `${label} 无法读取（${err.code || err.message}）` };
  }
  let verdict;
  try {
    verdict = JSON.parse(raw);
  } catch (err) {
    return { error: `${label} 不是合法 JSON（${err.message}）` };
  }
  if (verdict === null || typeof verdict !== "object" || Array.isArray(verdict)) {
    return { error: `${label} 必须是 JSON 对象` };
  }
  return { verdict };
}

const verdicts = [];
const problems = [];
if (arg) {
  const abs = arg.startsWith("/") ? arg : join(root, arg);
  if (!existsSync(abs)) {
    console.error(`FAIL verdict 不存在: ${arg}`);
    process.exit(1);
  }
  const loaded = loadVerdict(abs, arg);
  if (loaded.error) problems.push(loaded.error);
  else verdicts.push(loaded.verdict);
} else if (existsSync(verdictDir)) {
  for (const name of readdirSync(verdictDir).filter((n) => n.endsWith(".json"))) {
    const loaded = loadVerdict(join(verdictDir, name), name);
    if (loaded.error) problems.push(loaded.error);
    else verdicts.push(loaded.verdict);
  }
}

function readReflowLog (p) {
  try {
    const st = lstatSync(p);
    if (!st.isFile()) return { error: "记忆回流.md 不是普通文件（符号链接、目录或特殊文件），拒绝读取" };
    return { text: readFileSync(p, "utf8") };
  } catch (err) {
    if (err && err.code === "ENOENT") return { text: "" };
    return { error: `记忆回流.md 无法读取（${err.code || err.message}）` };
  }
}

const loadedLog = readReflowLog(logPath);
const log = loadedLog.text || "";
if (loadedLog.error) problems.push(loadedLog.error);
const failed = verdicts.filter((v) => v.pass === false || (typeof v.exit === "number" && v.exit !== 0));
const missing = [...problems];
for (const v of failed) {
  const anchor = `## ${v.gate}@${v.startedAt}`;
  if (!log.includes(anchor)) {
    missing.push(`${v.gate}@${v.startedAt}`);
    continue;
  }
  // 从锚点末尾之后取正文：若从 `## ` 起切，split(/^## /m)[0] 会在开头再切一刀得到空串（2026-12-06 自测踩到）。
  const block = log.slice(log.indexOf(anchor) + anchor.length).split(/^## /m)[0];
  for (const part of ["症状", "原因", "修正"]) {
    if (!block.includes(part)) missing.push(`${v.gate}@${v.startedAt} 缺「${part}」段`);
  }
}

console.log(`verdict-reflow: ${verdicts.length} 份 verdict，其中 ${failed.length} 份 FAIL`);
if (missing.length) {
  for (const m of missing) console.log(`FAIL ${m} —— 失败未回流，不得关案`);
  console.log(`请把教训追加到 agent/记忆回流.md（锚点 ## <gate>@<startedAt>，含症状/原因/修正），并写回 mnemon。`);
  process.exit(1);
}
console.log("PASS 所有 FAIL verdict 均已回流成教训（存在性通过；内容质量仍须复审）");
