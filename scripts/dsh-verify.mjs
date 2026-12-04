#!/usr/bin/env node
// dsh-verify —— 重放既有 verdict（不重跑，验完整性）。设计见治理环篇 §5。
// 用法：node scripts/dsh-verify.mjs agent/verdicts/<file>.json
// 检查：① 必填字段齐全 ② pass=true ③ criteriaHash 与当前闸门脚本一致（闸门改过 = 判据失效）。
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const file = process.argv[2];
if (!file || !existsSync(file)) {
  console.error(`FAIL verdict 不存在: ${file}`);
  process.exit(1);
}
const v = JSON.parse(readFileSync(file, "utf8"));
const need = ["gate", "criteriaHash", "exit", "pass", "startedAt", "outputTail"];
const missing = need.filter((k) => !(k in v));
if (missing.length) {
  console.error(`FAIL verdict 缺字段: ${missing.join(", ")}`);
  process.exit(1);
}
if (!v.pass) {
  console.error(`FAIL verdict 记录为未通过（exit=${v.exit}）: ${v.gate}`);
  process.exit(1);
}
const gatePath = join(process.cwd(), "agent", "gates", `${v.gate}.mjs`);
if (!existsSync(gatePath)) {
  console.error(`FAIL 闸门脚本已不存在: ${gatePath}`);
  process.exit(1);
}
const hash = createHash("sha256").update(readFileSync(gatePath)).digest("hex").slice(0, 16);
if (hash !== v.criteriaHash) {
  console.error(`FAIL 判据已变更（hash ${v.criteriaHash} → ${hash}），verdict 失效，需重跑 dsh-gate`);
  process.exit(1);
}
console.log(`PASS verdict 完整且判据未变: ${v.gate} @ ${v.startedAt}`);
