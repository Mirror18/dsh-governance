#!/usr/bin/env node
// 闸门：docs-index-sync —— 把 AGENTS.md「新增文档必须同步 README 入口表与目录树」变成可执行判据。
// 检查 docs/{解释,参考,操作指南} 下每个 .md（不含 README.md；子目录有自己的 README，另案）：
//   ① 出现在本层 README  ② 出现在根 README（入口表或目录树）。
// 三性：版本专属（本仓约定）/ 自足（无依赖）/ 可重放（纯文件检查）。
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const layers = [
  { dir: "docs/解释", readme: "docs/解释/README.md" },
  { dir: "docs/参考", readme: "docs/参考/README.md" },
  { dir: "docs/操作指南", readme: "docs/操作指南/README.md" },
];
const rootReadme = readFileSync(join(root, "README.md"), "utf8");
const fails = [];
let checked = 0;
for (const { dir, readme } of layers) {
  const layerReadme = readFileSync(join(root, readme), "utf8");
  for (const name of readdirSync(join(root, dir))) {
    if (!name.endsWith(".md") || name === "README.md") continue;
    checked++;
    if (!layerReadme.includes(name)) fails.push(`${name} 未收录进 ${readme}`);
    if (!rootReadme.includes(name)) fails.push(`${name} 未收录进根 README（入口表或目录树）`);
  }
}
console.log(`docs-index-sync: 检查 ${checked} 篇文档 × 2 处索引`);
if (fails.length) {
  for (const f of fails) console.log(`FAIL ${f}`);
  process.exit(1);
}
console.log("PASS 全部文档均已同步两处索引");
