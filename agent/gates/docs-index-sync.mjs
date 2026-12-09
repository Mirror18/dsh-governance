#!/usr/bin/env node
// 闸门：docs-index-sync —— 把 AGENTS.md「新增文档必须同步 README 入口表与目录树」变成可执行判据。
// 检查 docs/{解释,参考,操作指南} 下每个 .md（不含 README.md；子目录有自己的 README，另案）：
//   ① 出现在本层 README  ② 出现在根 README（入口表或目录树）。
// 三性：版本专属（本仓约定）/ 自足（无依赖）/ 可重放（纯文件检查）。
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

function readPlain (p, label) {
  try {
    const st = lstatSync(p);
    if (!st.isFile()) return { error: `${label} 不是普通文件` };
    return { text: readFileSync(p, "utf8") };
  } catch (err) {
    return { error: `${label} 无法读取（${err.code || err.message}）` };
  }
}

const root = process.cwd();
const layers = [
  { dir: "docs/解释", readme: "docs/解释/README.md" },
  { dir: "docs/参考", readme: "docs/参考/README.md" },
  { dir: "docs/操作指南", readme: "docs/操作指南/README.md" },
];
const rootLoaded = readPlain(join(root, "README.md"), "根 README");
const rootReadme = rootLoaded.text || "";
const fails = [];
if (rootLoaded.error) fails.push(rootLoaded.error);
let checked = 0;
for (const { dir, readme } of layers) {
  const layerLoaded = readPlain(join(root, readme), readme);
  const layerReadme = layerLoaded.text || "";
  if (layerLoaded.error) fails.push(layerLoaded.error);
  let names;
  try {
    names = readdirSync(join(root, dir));
  } catch (err) {
    fails.push(`${dir} 无法读取（${err.code || err.message}）`);
    continue;
  }
  for (const name of names) {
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
