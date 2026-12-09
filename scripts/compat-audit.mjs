#!/usr/bin/env node
// 升级后兼容复核（只读）：四层版本一致性、engines.dsh 实测、版本豁免是否仍然必需、站点补丁在位、bili 门控是否 latch。
// 用法：node scripts/compat-audit.mjs [--profile <dir>] [--json]
// 退出码：0 全绿 / 1 有需人工处理项（NEEDS）。不修改任何文件。
//
// 为什么要有这个脚本：dsh 仍在快速迭代，插件的 engines.dsh 声明普遍滞后（本机 30 个依赖里 17 个根本没声明），
// 少数声明过窄的必须靠 compatibility.json 精确版本豁免才能装。升级 dsh 后要回答两个问题：
//   1) 以前为兼容打的补丁/授的豁免，还必要吗？（宿主可能已原生修复，或插件已放宽声明）
//   2) 新版本会不会需要新的兼容处置？（声明不满足的包、被宿主改掉的装配点、失效的运行时代码补丁）
// 本脚本把这两个问题变成可复跑的检查，结论直接对照 docs/参考/能力网与升级复核.md。
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { clientEntryProblem, linkPluginBundleIssues, localPluginDependencies, packedFileSpecIssue, profileBundleNames, readPluginPackage, resolveLocalPluginDir } from "../lib/bundle-patch.mjs";

const argv = process.argv.slice(2);
const wantJson = argv.includes("--json");
const profileArg = (() => {
  const i = argv.indexOf("--profile");
  return i >= 0 ? argv[i + 1] : null;
})();

function detectDshHome() {
  if (process.env.DSH_HOME && fs.existsSync(process.env.DSH_HOME)) return process.env.DSH_HOME;
  const home = os.homedir();
  for (const c of [path.join(home, ".dsh"), path.join(home, "src", "deepseek-harness")]) {
    if (fs.existsSync(path.join(c, "profiles", "web"))) return c;
  }
  return null;
}

const DSH_HOME = detectDshHome();
if (!DSH_HOME) {
  console.error("✗ 找不到 DSH_HOME（试过 $DSH_HOME、~/.dsh、~/src/deepseek-harness）");
  process.exit(1);
}
const PROFILE = profileArg || path.join(DSH_HOME, "profiles", "web");
const rows = [];
const record = (level, area, msg, hint) => rows.push({ level, area, msg, hint });

// ── 定位宿主安装目录（npm 全局 或 源码 checkout），再借它自带的 semver ──────
function readVersion(p) {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8")).version || null;
  } catch {
    return null;
  }
}

function findDshInstallDir() {
  const cands = [];
  if (process.env.DSH_INSTALL_DIR) cands.push(process.env.DSH_INSTALL_DIR);
  // npm 全局：/<prefix>/bin/dsh 是符号链接，指向 <prefix>/lib/node_modules/@deepseek-ai/dsh
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    if (!dir) continue;
    for (const bin of ["dsh", "dsh.cmd"]) {
      const p = path.join(dir, bin);
      if (!fs.existsSync(p)) continue;
      try {
        const real = fs.realpathSync(p);
        let cur = path.dirname(real);
        for (let i = 0; i < 6; i++) {
          const pj = path.join(cur, "package.json");
          if (fs.existsSync(pj)) {
            const v = readVersion(pj);
            if (v) cands.push(cur);
            break;
          }
          const parent = path.dirname(cur);
          if (parent === cur) break;
          cur = parent;
        }
      } catch {}
    }
  }
  // 源码 checkout / 纯数据目录里的扁平安装
  cands.push(path.join(DSH_HOME, "node_modules", "@deepseek-ai", "dsh"));
  cands.push(path.join(PROFILE, "node_modules", "@deepseek-ai", "dsh"));
  for (const c of cands) {
    const pj = path.join(c, "package.json");
    if (!fs.existsSync(pj)) continue;
    let name = null;
    try { name = JSON.parse(fs.readFileSync(pj, "utf8")).name; } catch {}
    if (name === "@deepseek-ai/dsh" || readVersion(pj)) return c;
  }
  return null;
}

const DSH_INSTALL_DIR = findDshInstallDir();

let semver = null;
for (const base of [DSH_INSTALL_DIR, path.join(PROFILE), DSH_HOME].filter(Boolean)) {
  try {
    semver = createRequire(path.join(base, "package.json"))("semver");
    if (semver) break;
  } catch {}
}
if (!semver) {
  try { semver = createRequire(import.meta.url)("semver"); } catch {}
}

function dshVersion() {
  if (DSH_INSTALL_DIR) {
    const v = readVersion(path.join(DSH_INSTALL_DIR, "package.json"));
    if (v) return v;
  }
  // 兜底：问 CLI（可能受 PATH 影响，但总比 "未知" 好）
  try {
    const out = execFileSync("dsh", ["--version"], { encoding: "utf8", timeout: 15000 });
    const m = out.match(/\d+\.\d+\.\d+[-+0-9A-Za-z.]*/);
    if (m) return m[0];
  } catch {}
  return null;
}

// 宿主某个核心子包（@deepseek-ai/dsh-settings 等）的实装版本；profile 里可能被 hoist 成别的版本，
// 所以先看 profile，再看宿主安装目录。
function corePackageVersion(name) {
  for (const base of [path.join(PROFILE, "node_modules"), path.join(DSH_INSTALL_DIR || "", "node_modules")]) {
    if (!base) continue;
    for (const p of [
      path.join(base, name, "package.json"),
      path.join(base, "@deepseek-ai", name.replace("@deepseek-ai/", ""), "package.json"),
    ]) {
      const v = readVersion(p);
      if (v) return v;
    }
  }
  return null;
}

// ── 读取 profile 事实 ────────────────────────────────────────────────────
const pkgPath = path.join(PROFILE, "package.json");
if (!fs.existsSync(pkgPath)) {
  console.error(`✗ 找不到 ${pkgPath}`);
  process.exit(1);
}
let pkg;
try {
  pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
} catch (err) {
  const why = err instanceof SyntaxError
    ? `不是合法 JSON（${err.message}）`
    : `无法读取（${err.code || err.message}）`;
  console.error(`✗ profile 的 package.json ${why}`);
  process.exit(1);
}
if (pkg === null || typeof pkg !== "object" || Array.isArray(pkg)) {
  console.error("✗ profile 的 package.json 必须是 JSON 对象");
  process.exit(1);
}
const deps = pkg.dependencies || {};
// 与 plugin-manifest 闸门共用：缺省是空名单，非字符串数组不能降级成 []，否则漏声明的 patch 会被跳过。
const bundleParsed = profileBundleNames(pkg.dsh?.profile?.bundles);
const bundles = bundleParsed.names;
const host = dshVersion() || "(未知)";

// 1) deps ↔ bundles 对账
// 「装了但不启用」是合法形态（bundle 层不参与组装，包仍在 node_modules，随时可 opt-in），
// 所以未列入 bundles 的依赖要分两类：确实是 bundle 的 → INFO（parked）；不是 bundle 或没实装 → NEEDS。
// bundles 不是字符串数组时先记 NEEDS，不再拿空名单去对账（那会把该查的漏声明说成「没列入」）。
{
  if (!bundleParsed.ok) {
    record("NEEDS", "装配", bundleParsed.error, "把 dsh.profile.bundles 改成包名字符串数组后再对账；对象或其它类型不能当成空名单");
  } else {
    // 第三种合法形态：不是 bundle，但在 profile 的 cordis.patch.yml 里用 insert 显式挂了行
    // （@deepseek-ai/dsh-lsp / dsh-lsp-stdio / dsh-tool-lsp 就是这样接进来的 —— 它们是裸插件，
    //  没有 dsh.bundle.patch，靠 insert 装配）。
    let insertedNames = new Set();
    try {
      const patchFile = path.join(PROFILE, "cordis.patch.yml");
      if (fs.existsSync(patchFile)) {
        const text = fs.readFileSync(patchFile, "utf8");
        for (const m of text.matchAll(/^\s*(?:- )?name:\s*['"]?(@?[\w./@-]+)['"]?\s*$/gm)) insertedNames.add(m[1]);
      }
    } catch {}
    const notInBundles = Object.keys(deps).filter((n) => !bundles.includes(n));
    const parked = [];
    const missing = [];
    const inserted = [];
    for (const name of notInBundles) {
      const installedPath = path.join(PROFILE, "node_modules", name, "package.json");
      let isBundle = false;
      try {
        if (fs.existsSync(installedPath)) isBundle = JSON.parse(fs.readFileSync(installedPath, "utf8")).dsh?.bundle?.patch !== undefined;
      } catch {}
      if (insertedNames.has(name)) inserted.push(name);
      else (isBundle ? parked : missing).push(name);
    }
    if (inserted.length) record("OK", "装配", `insert 直挂（非 bundle，cordis.patch.yml 显式挂行）: ${inserted.map((e) => e.split("/").pop()).join(", ")}`);
    const extra = bundles.filter((b) => !Object.prototype.hasOwnProperty.call(deps, b));
    if (missing.length) record("NEEDS", "装配", `依赖未列入 dsh.profile.bundles: ${missing.join(", ")}`, "该包不会被加载；补进 bundles 或从 deps 移除");
    else record("OK", "装配", `deps ${Object.keys(deps).length} 个: ${bundles.length} 条在 bundles 里${parked.length ? `，${parked.length} 个已装未启用` : "，全部启用"}`);
    if (parked.length) record("INFO", "装配", `已装未启用（bundle 层不进组装，包仍在 node_modules，随时可 opt-in）: ${parked.join(", ")}`);
    if (extra.length) record("INFO", "装配", `bundles 比 deps 多 ${extra.length} 条（核心自带，正常）: ${extra.map((e) => e.split("/").pop()).join(", ")}`);
  }
}

// 1b) link: / file: 插件 manifest 自洽（I-36，2026-12-04）
// dsh-governance 0.3.1 声明了 dsh.client.platform=web 却没有 exports["./client"]：
// 宿主 client-modules 的 resolveMeta() 直接 throw，而它是 required 插件 → startup failed，
// systemd 每 5 秒拉起一次。判据与宿主 clientExportOf() 同口径（lib/index.js:200-210），
// 与 agent/gates/plugin-manifest.mjs 共用 lib/bundle-patch.mjs（那里给人手动跑，这里进提交前体检）。
// file: 与 link: 一样是本地包；只滤 link: 时，file: 且列入 bundles 却没声明 patch 的插件不会进这道检查。
{
  const locals = localPluginDependencies(deps);
  const bad = [];
  const inspectedNames = [];
  let inspected = 0;
  for (const { name, protocol, rawPath } of locals) {
    if (rawPath === "") {
      inspected++;
      bad.push(`${name}: ${protocol}: 规格没有路径`);
      continue;
    }
    const dir = resolveLocalPluginDir(PROFILE, rawPath);
    const listed = bundleParsed.ok && bundles.includes(name);
    const packed = packedFileSpecIssue({ protocol, pluginDir: dir, listed });
    if (packed?.skip) continue;
    inspected++;
    inspectedNames.push(name);
    if (packed) {
      bad.push(`${name}: ${packed.message}`);
      continue;
    }
    const manifestPath = path.join(dir, "package.json");
    if (!fs.existsSync(manifestPath)) {
      bad.push(`${name}: ${protocol}: 目录没有可读的 package.json（${dir}）`);
      continue;
    }
    const loaded = readPluginPackage(manifestPath);
    if (loaded.error) {
      bad.push(`${name}: ${loaded.error}`);
      continue;
    }
    const plugin = loaded.plugin;
    const client = plugin.dsh?.client;
    if (client && typeof client === "object" && client.platform === "web") {
      const e = plugin.exports;
      const v = e && typeof e === "object" ? e["./client"] : undefined;
      const rel = typeof v === "string" ? v : v && typeof v === "object" && typeof v.default === "string" ? v.default : undefined;
      if (rel === undefined) {
        bad.push(`${name}@${plugin.version}: 声明 dsh.client.platform=web 但没有 exports["./client"] —— 宿主会 throw，dsh-web 起不来`);
      } else {
        const problem = clientEntryProblem(dir, rel);
        if (problem) bad.push(`${name}@${plugin.version}: ${problem}`);
      }
    }
    bad.push(...linkPluginBundleIssues({
      name,
      version: plugin.version,
      pluginDir: dir,
      listed,
      patchRel: plugin.dsh?.bundle?.patch,
    }));
  }
  if (bad.length) record("NEEDS", "装配", `link:/file: 插件 manifest 不自洽（${bad.length} 处）`, bad.join("；") + " —— 这类缺项会让 dsh-web 启动失败并进入重启循环，见 I-36");
  // bundles 不是字符串数组时，listed 无从判断。不能把「没查出 patch 问题」报成自洽，
  // 否则 file: 且漏了 dsh.bundle.patch 的插件会在这一行看起来通过。
  else if (bundleParsed.ok && inspected) record("OK", "装配", `${inspected} 个 link:/file: 插件的 client 入口与 bundle patch 声明自洽（${inspectedNames.map((name) => name.split("/").pop()).join(", ")}）`);
}

// 2) 四层版本一致性：package.json spec ↔ lock spec ↔ 实装版本
{
  const lockPath = path.join(PROFILE, "pnpm-lock.yaml");
  if (!fs.existsSync(lockPath)) {
    record("INFO", "版本", "没有 pnpm-lock.yaml（跳过 lock 对账）");
  } else {
    const lock = fs.readFileSync(lockPath, "utf8");
    const importers = {};
    let cur = null;
    let inDot = false;
    for (const line of lock.split("\n")) {
      if (/^importers:\s*$/.test(line)) { inDot = false; continue; }
      if (/^  \.:\s*$/.test(line)) { inDot = true; continue; }
      if (/^\S/.test(line)) { inDot = false; continue; }
      if (!inDot) continue;
      const mName = line.match(/^      '?([^':]+)'?:\s*$/);
      if (mName) { cur = mName[1]; importers[cur] = {}; continue; }
      if (!cur) continue;
      const mSpec = line.match(/specifier:\s*(\S+)/);
      if (mSpec) { importers[cur].spec = mSpec[1]; continue; }
      const mVer = line.match(/version:\s*(\S+)/);
      if (mVer && importers[cur]) { importers[cur].resolved = mVer[1]; }
    }
    const drift = [];
    for (const [name, spec] of Object.entries(deps)) {
      const e = importers[name];
      if (!e) { drift.push(`${name}: lock 无条目（pkg=${spec}）`); continue; }
      if (e.spec !== spec) drift.push(`${name}: pkg=${spec} lock=${e.spec}`);
    }
    if (drift.length) {
      record(
        "NEEDS",
        "版本",
        `package.json 与 pnpm-lock.yaml 有 ${drift.length} 处 spec 不一致（lock 落后）`,
        "此刻再跑 dsh plugin install / pnpm install 会按旧 lock 静默降级这些插件；先对齐（见 SOP『lock 落后』一节）"
      );
      drift.forEach((d) => record("NEEDS", "版本", `  · ${d}`));
    } else {
      record("OK", "版本", `lock 与 package.json 的 ${Object.keys(deps).length} 条 spec 完全一致`);
    }
  }
}

// 3) engines.dsh 实测：声明是否满足当前宿主；不满足的必须有豁免
const compatPath = path.join(PROFILE, "compatibility.json");
let compat = {};
if (fs.existsSync(compatPath)) {
  try { compat = JSON.parse(fs.readFileSync(compatPath, "utf8")); } catch {}
}
const compatEntries = Object.entries(compat); // "name@ver": ["0.2.2-rc.5", ...]

function installedVersion(name) {
  const p = path.join(PROFILE, "node_modules", name, "package.json");
  if (!fs.existsSync(p)) return null;
  try { return JSON.parse(fs.readFileSync(p, "utf8")).version || null; } catch { return null; }
}

const needExempt = []; // 声明不满足 → 必须豁免
const undeclared = [];
const okDeclared = [];
for (const [name, spec] of Object.entries(deps)) {
  const ver = installedVersion(name);
  const ip = path.join(PROFILE, "node_modules", name, "package.json");
  if (!fs.existsSync(ip)) { record("NEEDS", "兼容", `${name} 在 deps 中但 node_modules 里没有实装`); continue; }
  let meta = {};
  try { meta = JSON.parse(fs.readFileSync(ip, "utf8")); } catch {}
  const declared = meta.engines?.dsh;
  // dsh 的兼容判定同时看 engines.dsh 与 peerDependencies 里的 @deepseek-ai/* 版本范围
  // （两条实测拒绝里，quote-followup 卡在 engines.dsh，turn-rewind 卡在 peerDeps 的 dsh-settings 白名单）
  const badPeers = [];
  if (semver) {
    for (const [peer, range] of Object.entries(meta.peerDependencies || {})) {
      // 只核对 dsh 版本化的 peer（@deepseek-ai/dsh-*）；cordis、schemastery 等走各自主版本号，
      // 拿宿主版本去比它们会全量误报（^4.1.0 vs 0.2.2-rc.5）。
      if (!peer.startsWith("@deepseek-ai/dsh")) continue;
      const peerVer = corePackageVersion(peer) || host;
      let ok;
      try { ok = semver.satisfies(peerVer, range, { includePrerelease: true }); } catch { ok = true; }
      if (!ok) badPeers.push(`${peer}@${range}（实装 ${peerVer}）`);
    }
  }
  if (badPeers.length) {
    needExempt.push({ name, ver, declared: declared || "(未声明)", peers: badPeers });
    continue;
  }
  if (!declared) { undeclared.push(name); continue; }
  if (!semver) { record("INFO", "兼容", "拿不到 semver，跳过 engines.dsh 实测"); break; }
  let satisfied;
  try {
    satisfied = semver.satisfies(host, declared, { includePrerelease: true });
  } catch {
    record("INFO", "兼容", `${name} 的 engines.dsh 无法解析: ${declared}`);
    continue;
  }
  if (satisfied) okDeclared.push(name);
  else needExempt.push({ name, ver, declared });
}

record(
  "INFO",
  "兼容",
  `engines.dsh 声明覆盖: ${okDeclared.length} 个满足 / ${needExempt.length} 个不满足 / ${undeclared.length} 个未声明`
);
if (needExempt.length) {
  for (const n of needExempt) {
    record(
      "INFO",
      "兼容",
      `声明不满足: ${n.name}@${n.ver}  engines.dsh=${n.declared}${n.peers ? "  peer 冲突: " + n.peers.join("; ") : ""}`
    );
  }
}
if (undeclared.length) {
  record("INFO", "兼容", `未声明 engines.dsh（无法靠声明判兼容，只能靠启动验证）: ${undeclared.join(", ")}`);
}

// 4) 豁免清单：每条是否仍然必需 + 是否仍然有效
const exemptNames = new Set();
for (const [key, hosts] of compatEntries) {
  const at = key.lastIndexOf("@");
  if (at <= 0) { record("NEEDS", "豁免", `compatibility.json 条目格式异常: ${key}`); continue; }
  const name = key.slice(0, at);
  const ver = key.slice(at + 1);
  exemptNames.add(name);
  const inst = installedVersion(name);
  const hostsOk = Array.isArray(hosts) && hosts.includes(host);
  if (inst !== ver) {
    record(
      "NEEDS",
      "豁免",
      `豁免 ${key} 已过期：实装为 ${inst ?? "(未安装)"}`,
      "插件已升级，旧豁免该删（dsh plugin --profile web allow-version --remove 或手改 compatibility.json）"
    );
    continue;
  }
  if (!hostsOk) {
    record(
      "NEEDS",
      "豁免",
      `豁免 ${key} 对当前宿主 ${host} 无效（记录的是 ${JSON.stringify(hosts)}）`,
      "重新授予：dsh plugin --profile web allow-version " + key + " --dsh-version " + host + " --accept-risk"
    );
    continue;
  }
  const target = needExempt.find((n) => n.name === name);
  if (target) {
    record("OK", "豁免", `${key} 仍然必需且有效（插件声明 ${target.declared} 不含宿主 ${host}）`, "等插件放宽 engines.dsh 后即可删除");
  } else {
    record(
      "NEEDS",
      "豁免",
      `${key} 已不再必需（该包声明已覆盖宿主 ${host} 或未声明）`,
      "建议删除这条豁免，减少下次升级的维护面"
    );
  }
}

// 5) 声明不满足却没豁免的包 → 下次 install 会被拒
for (const n of needExempt) {
  if (!exemptNames.has(n.name)) {
    record(
      "NEEDS",
      "兼容",
      `${n.name}@${n.ver} 声明 engines.dsh=${n.declared}，不含宿主 ${host}，但没有豁免`,
      "要么授豁免，要么等插件放宽声明；否则 dsh plugin install 会整批回滚"
    );
  }
}

// 6) 站点运行时代码补丁是否还在位（装/升插件会被覆盖）
{
  const csClient = path.join(PROFILE, "node_modules", "dsh-claude-style", "lib", "client.js");
  if (fs.existsSync(csClient)) {
    const s = fs.readFileSync(csClient, "utf8");
    if (s.includes("dsh-claude-question-width")) {
      record("OK", "补丁", "claude-style 提问卡宽度由上游原生处理（无需本地补丁）", "上游若回退 grep 会失配，届时看下一行");
    } else if (s.includes(".dsh-claude-question-flow-item{box-sizing:border-box;width:100%")) {
      record("OK", "补丁", "claude-style 提问卡全宽补丁在位（上游未修，靠本地补丁）");
    } else {
      record("NEEDS", "补丁", "claude-style 提问卡宽度问题重现且无补丁", "node scripts/patch-claude-style-question-card.mjs");
    }
  }
  // 2026-11-23 用户决定：改用 npm 原生 dsh-claude-style（0.22.0），放弃 11-22 那份
  // 本地源码 + 四处界面改动（顶部两行跟正文列、输入区座位不增高、标签条从标题右缘
  // 起头、右侧工具簇延后淡入）。所以「npm 真目录」现在是期望状态，link: 源码版才是
  // 需要提示的异常（见事件簿 I-20、I-21 与 I-26）。
  {
    const csPath = path.join(PROFILE, "node_modules", "dsh-claude-style");
    let linkTarget = null;
    try {
      if (fs.lstatSync(csPath).isSymbolicLink()) linkTarget = fs.realpathSync(csPath);
    } catch {
      linkTarget = null;
    }
    const marks = [
      ["dsh-header-column-lead", "顶部两行跟正文列"],
      ["margin-block-start:auto", "输入区座位不再被撑高"],
      ["dsh-view-tabs-inline-span", "标签条从标题文字右缘起头"],
      ["dsh-claude-toolbar", "右侧工具簇等数据齐了再显示"],
    ];
    if (!fs.existsSync(csPath)) {
      record("INFO", "补丁", "dsh-claude-style 未安装（皮肤不生效，不影响功能）", "需要时 dsh plugin --profile web add dsh-claude-style@0.22.0");
    } else if (linkTarget === null) {
      const text = fs.readFileSync(path.join(csPath, "lib", "client.js"), "utf8");
      const upstreamFix = text.includes("dsh-claude-question-width");
      const missing = marks.filter(([mark]) => !text.includes(mark)).map(([, name]) => name);
      record(
        "OK",
        "补丁",
        `claude-style 用 npm 原生版（按 2026-11-23 决定；提问卡宽度${upstreamFix ? "上游已含" : "上游标记未检出，刷新后看效果"}）`,
        missing.length ? `原生版没有 mirror 那四处改动：${missing.join("、")}；这是已接受的状态` : "四处改动已含在原生版里（意外之喜）"
      );
    } else {
      const built = path.join(linkTarget, "lib", "client.js");
      const text = fs.existsSync(built) ? fs.readFileSync(built, "utf8") : "";
      const missing = marks.filter(([mark]) => !text.includes(mark)).map(([, name]) => name);
      record(
        "INFO",
        "补丁",
        missing.length
          ? `claude-style 又换回了源码版（${linkTarget.replace(process.env.HOME || "", "~")}），且缺：${missing.join("、")}`
          : `claude-style 又换回了源码版（${linkTarget.replace(process.env.HOME || "", "~")}），四处改动都在位`,
        "本机已决定用 npm 原生版；这是有意切换时的提示，不是故障"
      );
    }
  }
  // toolview 撞车：claude-style 与 diff-viewer 都注册 tool.call.toolview 的
  // edit/write（claude-style 还多一个 read），同为 priority -1 会撞车。
  // 2026-11-22 用户要求卸载 dsh-diff-viewer：它一走，claude-style 独占这批 key，
  // 不需要任何 -2 补丁，node_modules 手工改动与 patches/ 目录双双归零。
  // 若将来又装回 diff-viewer，必须重新给一方降 priority（详见事件簿 I-17/I-18）。
  const dvClient = path.join(PROFILE, "node_modules", "dsh-diff-viewer", "lib", "client.js");
  const claudeStyleInstalled = fs.existsSync(
    path.join(PROFILE, "node_modules", "dsh-claude-style", "package.json"),
  );
  if (!fs.existsSync(dvClient)) {
    record(
      "OK",
      "补丁",
      "dsh-diff-viewer 已卸载，claude-style 独占 toolview 的 edit/write/read（无需优先级补丁）",
      claudeStyleInstalled ? "" : "claude-style 也不在装，该 slot 回到官方 FileMutationRow",
    );
  } else {
    const patched = /priority:\s*-2/.test(fs.readFileSync(dvClient, "utf8"));
    if (claudeStyleInstalled && !patched) {
      record("NEEDS", "补丁", "diff-viewer 与 claude-style 同装且都是 priority -1 → keyed slot 撞车", "给一方降 priority（pnpm patch 持久化），见 I-17");
    } else if (!claudeStyleInstalled && patched) {
      record("INFO", "补丁", "diff-viewer 打了 -2 但 claude-style 未装（无撞车对象，保留无害）");
    } else {
      record("OK", "补丁", "toolview 优先级不冲突（claude-style " + (claudeStyleInstalled ? "在装" : "未装") + "）");
    }
  }
  // 2026-11-22 站点补丁②：dsh-streamfold 的置顶提问条原本按「会话视口」量宽高，
  // 而 claude-style 把消息列收窄居中（max-width:680px），于是置顶条贴着面板左缘、
  // 顶部看起来错位。补丁改成「横向跟内容列、纵向仍跟视口」（pinColumnOf）。
  // 三件套：patches/ 里有补丁文件、pnpm-workspace.yaml 有登记、node_modules 里已落盘。
  {
    // 版本从已装包动态取：升级后补丁文件/登记都跟着换版本，硬编码版本会在升级后误报 NEEDS。
    const sfDir = path.join(PROFILE, "node_modules", "dsh-streamfold");
    const sfClient = path.join(sfDir, "lib", "client.js");
    if (!fs.existsSync(sfClient)) {
      record("INFO", "补丁", "dsh-streamfold 未安装（置顶提问条补丁不适用）");
    } else {
      const sfVer = readVersion(path.join(sfDir, "package.json"));
      const sfPatch = path.join(PROFILE, "patches", `dsh-streamfold@${sfVer}.patch`);
      const wsYaml = path.join(PROFILE, "pnpm-workspace.yaml");
      const registered =
        sfVer &&
        fs.existsSync(sfPatch) &&
        fs.existsSync(wsYaml) &&
        fs.readFileSync(wsYaml, "utf8").includes(`dsh-streamfold@${sfVer}: patches/dsh-streamfold@${sfVer}.patch`);
      const landed = /function pinColumnOf\(/.test(fs.readFileSync(sfClient, "utf8"));
      if (registered && landed) {
        record("OK", "补丁", "streamfold 置顶提问条按内容列对齐（pnpm patch 在位）", "升级 dsh-streamfold 后补丁文件会失效，需要重做");
      } else if (!registered && !landed) {
        record("INFO", "补丁", "streamfold 未打置顶提问条对齐补丁（claude-style 收窄消息列时顶部会错位）", "见事件簿 I-19");
      } else {
        record("NEEDS", "补丁", "streamfold 补丁链不完整：登记或落盘缺一（升级后常见）", "cd ~/.dsh/profiles/web && pnpm install（重放 patches/）");
      }
    }
  }
  // 2026-11-25 站点补丁③：dsh-xdpool 的浏览器候选清单只有 Windows 形态（*.exe 加
  // PROGRAMFILES / LOCALAPPDATA），`defaultBrowser()` 又直接要求 win32，于是 WSL 会话里
  // 扫码登录报「没找到 Chrome 或 Edge」。补丁在 linux 下改用 Playwright 自带 Chromium，
  // 并给子进程补 DISPLAY=:0（WSLg）。三件套同 streamfold：patches/ 有文件、workspace
  // 有登记、node_modules 里已落盘。
  {
    const xpDir = path.join(PROFILE, "node_modules", "dsh-xdpool");
    const xpLib = path.join(xpDir, "lib", "index.js");
    const xpClient = path.join(xpDir, "lib", "client.js");
    if (!fs.existsSync(xpLib)) {
      record("INFO", "补丁", "dsh-xdpool 未安装（WSL 浏览器登录补丁不适用）");
    } else {
      // 版本从已装包动态取（2026-12-06 修）：这一段原来把版本写死成 3.0.7，
      // 升级到 3.1.10 后补丁文件与登记都随版本换了名，检查却还找旧名 →
      // 恒报「补丁链不完整」的假红灯。与 streamfold / taskboard 两段改成同一写法。
      const xpVer = readVersion(path.join(xpDir, "package.json"));
      const xpPatch = path.join(PROFILE, "patches", `dsh-xdpool@${xpVer}.patch`);
      const wsYaml = path.join(PROFILE, "pnpm-workspace.yaml");
      const registered =
        Boolean(xpVer) &&
        fs.existsSync(xpPatch) &&
        fs.existsSync(wsYaml) &&
        fs.readFileSync(wsYaml, "utf8").includes(`dsh-xdpool@${xpVer}: patches/dsh-xdpool@${xpVer}.patch`);
      const landed = /Chromium \(Playwright\)/.test(fs.readFileSync(xpLib, "utf8"));
      if (registered && landed) {
        record("OK", "补丁", "xdpool 在 WSL 下用 Playwright Chromium 做扫码登录（pnpm patch 在位）", "升级 dsh-xdpool 后补丁会失配；上游若已支持 Linux 就删补丁");
      } else if (!registered && !landed) {
        record("INFO", "补丁", "xdpool 未打 WSL 浏览器补丁（扫码登录会报「没找到 Chrome 或 Edge」）", "见故障与决策 I-31");
      } else {
        record("NEEDS", "补丁", "xdpool 浏览器补丁链不完整：登记或落盘缺一（升级后常见）", "cd ~/.dsh/profiles/web && pnpm install（重放 patches/），或按 I-31 重做");
      }
      // 站点补丁⑤（同文件第二段）：设置页勾选模型后把结果写回 settings 的
      // modelSelectionCn/Global，否则选择器读的是另一套存储、勾了不生效（I-35）。
      const xpPatchText = fs.existsSync(xpPatch) ? fs.readFileSync(xpPatch, "utf8") : "";
      const saveInPatch = /lib\/client\.js/.test(xpPatchText) && /savePoolLaneSelection/.test(xpPatchText);
      const saveLanded = fs.existsSync(xpClient) && /savePoolLaneSelection/.test(fs.readFileSync(xpClient, "utf8"));
      if (saveInPatch && saveLanded) {
        record("OK", "补丁", "xdpool 模型勾选会写回选择器（settings modelSelectionCn/Global）", "升级 dsh-xdpool 后补丁会失配；上游若恢复保存链路就删这一段");
      } else if (!saveInPatch && !saveLanded) {
        record("INFO", "补丁", "xdpool 未打模型选择写回补丁（设置页勾选不影响模型选择器）", "见故障与决策 I-35");
      } else {
        record("NEEDS", "补丁", "xdpool 模型写回补丁链不完整：patch 或 node_modules 缺一（升级后常见）", "cd ~/.dsh/profiles/web && pnpm install（重放 patches/），或按 I-35 重做");
      }
    }
  }
  // 2026-12-02 站点补丁④：dsh-taskboard 的 session-sync.handleTurnEnd() 抽取错误只认
  // 字符串（typeof r.error === "string"），而 agent 失败时 reason.error 是对象
  // {message, code, status}（同包 execution.js 的 isErrorTurnEnd() 就读 .error.message），
  // 于是看板执行记录只剩裸的「turn error」，无从判断是限流、吊销还是配额。补丁让
  // 对象错误也走 .error.message。三件套同 streamfold。
  {
    // 版本从已装包动态取（同 streamfold）：升级后补丁文件/登记换版本，硬编码会误报。
    const tbDir = path.join(PROFILE, "node_modules", "dsh-taskboard");
    const tbLib = path.join(tbDir, "lib", "host", "session-sync.js");
    if (!fs.existsSync(tbLib)) {
      record("INFO", "补丁", "dsh-taskboard 未安装（错误明细补丁不适用）");
    } else {
      const tbVer = readVersion(path.join(tbDir, "package.json"));
      const tbPatch = path.join(PROFILE, "patches", `dsh-taskboard@${tbVer}.patch`);
      const wsYaml = path.join(PROFILE, "pnpm-workspace.yaml");
      const registered =
        tbVer &&
        fs.existsSync(tbPatch) &&
        fs.existsSync(wsYaml) &&
        fs.readFileSync(wsYaml, "utf8").includes(`dsh-taskboard@${tbVer}: patches/dsh-taskboard@${tbVer}.patch`);
      const landed = /typeof r\.error\.message === "string"/.test(fs.readFileSync(tbLib, "utf8"));
      if (registered && landed) {
        record("OK", "补丁", "taskboard 执行记录保留错误明细（pnpm patch 在位）", "升级 dsh-taskboard 后补丁会失配；上游修好 handleTurnEnd 就删补丁");
      } else if (!registered && !landed) {
        record("INFO", "补丁", "taskboard 未打错误明细补丁（执行记录只剩裸 turn error）", "见故障与决策 I-33");
      } else {
        record("NEEDS", "补丁", "taskboard 补丁链不完整：登记或落盘缺一（升级后常见）", "cd ~/.dsh/profiles/web && pnpm install（重放 patches/），或按 I-33 重做");
      }
    }
  }
  const patchYml = path.join(PROFILE, "cordis.patch.yml");
  if (fs.existsSync(patchYml)) {
    const s = fs.readFileSync(patchYml, "utf8");
    // 2026-11-22 起只用核心 Agent Team：dsh-agent-teams 已卸载，核心面板必须
    // 处于启用态；若又被 `disabled: true` 冻掉，说明有人按旧方案回退了。
    const frozen = /^- id: ui-agent-team\n  disabled: true$/m.test(s);
    const thirdParty = fs.existsSync(
      path.join(PROFILE, "node_modules", "@nanmicoder", "dsh-agent-teams", "package.json"),
    );
    const teamDefault = /^- id: agent-team\n(?:.*\n)*?\s+defaultEnabled: true$/m.test(s);
    if (thirdParty) {
      record("INFO", "补丁", "第三方 dsh-agent-teams 仍在装（与核心 Team 并存，注意面板重复）", "只保留一套：要么卸它，要么冻结 ui-agent-team");
    } else if (frozen) {
      record("INFO", "补丁", "核心 Team 界面被冻结但第三方已卸载 → 没有 Team 面板可用", "删掉 cordis.patch.yml 里的 `- id: ui-agent-team` + `disabled: true`（见事件簿 I‑16）");
    } else if (teamDefault) {
      record("OK", "补丁", "核心 Team：面板启用 + 新根 Session 默认开 Team 模式");
    } else {
      record("OK", "补丁", "核心 Team 面板启用（Team 模式需在根 Session 手动打开）", "想让新会话默认开启，给 agent-team row 加 defaultEnabled: true");
    }
  }
}

// 6.5) MCP 舰队与 LSP 供给链：都是 2026-11-22 新接的，容易在重装后悄悄失效
{
  const patchFile = path.join(PROFILE, "cordis.patch.yml");
  let patchText = "";
  try { patchText = fs.readFileSync(patchFile, "utf8"); } catch {}
  // MCP：mcp-manager 由 dsh-web-app 挂着，servers 由 profile patch 整体替换。
  const cut = (text, marker) => {
    const i = text.search(marker);
    if (i < 0) return "";
    const rest = text.slice(i);
    const next = rest.slice(1).search(/\n-(?=\s|\n)/);
    return next < 0 ? rest : rest.slice(0, next + 1);
  };
  const mcpBlock = cut(patchText, /^- id: mcp-manager/m);
  const serverNames = [...mcpBlock.matchAll(/^ {6}([A-Za-z0-9_-]{1,32}):\s*$/gm)].map((m) => m[1]);
  if (!/^- id: mcp-manager/m.test(patchText)) {
    record("INFO", "MCP", "未配置 MCP server（mcp-manager 仍由 web-app 挂着，servers 为空）", "在 profile cordis.patch.yml 加 `- id: mcp-manager` + config.servers");
  } else {
    const runners = [...mcpBlock.matchAll(/^\s+command:\s*(\S+)\s*$/gm)].map((m) => m[1]);
    const bad = [];
    for (const cmd of new Set(runners)) {
      const home = process.env.HOME || "";
      const dirs = (process.env.PATH || "").split(path.delimiter).concat([path.join(home, ".local", "bin")]);
      const ok = dirs.some((d) => { try { return fs.existsSync(path.join(d, cmd)); } catch { return false; } });
      if (!ok) bad.push(cmd);
    }
    if (bad.length) record("NEEDS", "MCP", `server 命令不在 PATH: ${bad.join(", ")}`, "装对应可执行文件，或把 command 写成绝对路径");
    else record("OK", "MCP", `${serverNames.length} 个 server 已配置（${serverNames.join(", ")}），命令均在 PATH`);
  }
  // LSP：三包靠 insert 直挂，服务器命令在 load 时就解析，缺一个整套 provider 都不注册。
  if (!/@deepseek-ai\/dsh-lsp-stdio/.test(patchText)) {
    record("INFO", "LSP", "未接入 LSP（无 lsp / lsp-stdio / tool-lsp 行）");
  } else {
    const lspBlock = cut(patchText, /- id: lsp-stdio/);
    const srv = [...lspBlock.matchAll(/^ {10}([a-z][\w-]*):\s*$/gm)].map((m) => m[1]).filter((n) => n !== "servers");
    const cmds = [...lspBlock.matchAll(/^\s+command:\s*(\S+)\s*$/gm)].map((m) => m[1]);
    const missingCmd = [];
    for (const cmd of new Set(cmds)) {
      const home = process.env.HOME || "";
      const dirs = (process.env.PATH || "").split(path.delimiter).concat([path.join(home, ".local", "bin")]);
      const ok = dirs.some((d) => { try { return fs.existsSync(path.join(d, cmd)); } catch { return false; } });
      if (!ok) missingCmd.push(cmd);
    }
    const pkgs = ["dsh-lsp", "dsh-lsp-stdio", "dsh-tool-lsp"].filter(
      (n) => !fs.existsSync(path.join(PROFILE, "node_modules", "@deepseek-ai", n, "package.json")),
    );
    if (pkgs.length) record("NEEDS", "LSP", `LSP 包缺失: ${pkgs.join(", ")}`, "pnpm add @deepseek-ai/<pkg>@next —— 必须用 next 标签，latest 是 0.0.1-rc.x，与宿主 peer 不匹配");
    else if (missingCmd.length) record("NEEDS", "LSP", `语言服务器不在 PATH: ${missingCmd.join(", ")}`, "装服务器或把 command 写成绝对路径；load 期解析失败会让整组 provider 不注册");
    else record("OK", "LSP", `${srv.length} 个语言服务器已配置（${srv.join(", ")}），命令均在 PATH`);
  }
}

// 7) billion-context 压缩门控是否 latch（宿主升级最容易踩的一处）
{
  const gate = path.join(PROFILE, "node_modules", "billion-context", "dist", "agent", "dsh-compaction-gate.js");
  if (!fs.existsSync(gate)) {
    record("INFO", "bili", "未安装 billion-context（跳过压缩门控检查）");
  } else {
    const logDir = path.join(DSH_HOME, "logs");
    const alt = path.join(os.homedir(), ".local", "state", "dsh-web");
    let logFile = null;
    // 优先用 supervisor 的 console 日志（dsh-web.log）：正常启动只在失败时写 startup-*.log，
    // 否则会拿几天前的失败日志误报“本次启动失败”。
    const webLog = path.join(alt, "dsh-web.log");
    if (fs.existsSync(webLog) && Date.now() - fs.statSync(webLog).mtimeMs < 3600_000) logFile = webLog;
    for (const d of [logDir, alt]) {
      if (logFile) break;
      if (!fs.existsSync(d)) continue;
      const cands = fs
        .readdirSync(d)
        .filter((f) => f.endsWith(".log"))
        .map((f) => path.join(d, f))
        .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
      if (cands.length) { logFile = cands[0]; break; }
    }
    if (!logFile) {
      record("INFO", "bili", "找不到启动日志，无法判断压缩门控是否 latch");
    } else if (Date.now() - fs.statSync(logFile).mtimeMs > 3600_000) {
      record("INFO", "bili", `最新日志超过 1 小时（${path.basename(logFile)}），未反映本次启动；正常启动不写 startup 日志，跳过门控/启动检查`);
    } else {
      // 只看最后一次启动之后的行
      const lines = fs.readFileSync(logFile, "utf8").split("\n");
      let lastStart = 0;
      lines.forEach((l, i) => { if (l.includes("dsh web: http")) lastStart = i; });
      const tail = lines.slice(lastStart);
      const gapWarn = tail.find((l) => /compaction-disable overlay|#3354/.test(l) && /could not latch/.test(l));
      if (gapWarn) {
        record(
          "NEEDS",
          "bili",
          "bili 压缩门控未能 latch —— 宿主原生自动压缩可能已启用（会与 ACP 压缩打架）",
          "#2474：在 cordis.patch.yml 对 preset-standard 行做全量快照覆盖（config 整体替换，勿写片段）"
        );
      } else {
        const armed = tail.find((l) => /stays ARMED/.test(l));
        if (armed) {
          record("NEEDS", "bili", "bili 报告宿主原生压缩仍处于 ARMED 状态", "同上：按 #2474 全量覆盖 preset-standard 行");
        } else {
          record("OK", "bili", `压缩门控已 latch（本次启动无 overlay 告警，日志 ${path.basename(logFile)}）`);
        }
      }
      const loadFail = tail.filter((l) => /failed to import|did not activate/.test(l));
      if (loadFail.length) {
        record("NEEDS", "启动", `本次启动有 ${loadFail.length} 条插件加载/激活失败`, "看日志对应行；常见原因是插件用了宿主已删除的导出（如 dsh-at-file 的 settingsNamespace）");
        loadFail.slice(0, 5).forEach((l) => record("NEEDS", "启动", `  · ${l.trim().slice(0, 200)}`));
      } else {
        record("OK", "启动", "本次启动无插件加载/激活失败");
      }
    }
  }
}

// ── 输出 ─────────────────────────────────────────────────────────────────
if (wantJson) {
  console.log(JSON.stringify({ host, profile: PROFILE, rows }, null, 2));
} else {
  const color = { OK: "\x1b[32m✓\x1b[0m", NEEDS: "\x1b[31m✗\x1b[0m", INFO: "·" };
  console.log(`\x1b[1m升级后兼容复核\x1b[0m  dsh ${host}  profile ${PROFILE}\n`);
  const order = ["装配", "版本", "兼容", "豁免", "补丁", "MCP", "LSP", "bili", "启动"];
  for (const area of order) {
    const group = rows.filter((r) => r.area === area);
    if (!group.length) continue;
    console.log(`\x1b[1m${area}\x1b[0m`);
    for (const r of group) {
      console.log(`  ${color[r.level] || "·"} ${r.msg}`);
      if (r.hint && r.level !== "OK") console.log(`      → ${r.hint}`);
    }
    console.log("");
  }
  const needs = rows.filter((r) => r.level === "NEEDS").length;
  const ok = rows.filter((r) => r.level === "OK").length;
  console.log(`\x1b[1m结果\x1b[0m  ✓ ${ok}   ✗ ${needs}${needs ? "   （逐条看上面 → 的处置）" : "   可以收工"}`);
}
process.exit(rows.some((r) => r.level === "NEEDS") ? 1 : 0);
