#!/usr/bin/env node
// 闸门：plugin-manifest —— 把 I‑36「dsh-governance 声明了 dsh.client 却没 exports["./client"]，
// 导致必需的 client-modules 插件不激活、dsh-web 每 5 秒重启」变成可执行判据。
//
// 判据与宿主同源：@deepseek-ai/dsh-client-modules 的 clientExportOf()
// （lib/index.js:200-210）：先看 pkg.exports 是不是对象，再取 exports["./client"]，
// 允许 string 或 { default: string }；解析不到就 throw `declares dsh.client but exports no "./client" bundle`，
// 该错误发生在 resolveMeta()，会让 client-modules 这个 required 插件整体不激活 → startup failed。
//
// 本闸门只看「profile 里以 link: 或 file: 装的插件」（本机自写插件的两种本地规格），对每个：
//   ① dsh.client.platform === "web" 时，必须有合法 exports["./client"]，且目标是可读的普通文件
//   ② 列入 profile.bundles 的本地插件必须声明 dsh.bundle.patch：包内 ./ 相对路径、
//      解析后仍落在包内、且目标是普通文件（否则宿主判 not-bundle 或读补丁失败、装配被跳过 —— 0.12.0 事故）
//      路径与文件形态的细节在 lib/bundle-patch.mjs，与 compat-audit 共用。
// profile 的 package.json 必须是合法 JSON 对象，解析失败是 FAIL，不是未捕获异常。
// dsh.profile.bundles 缺省视为空名单；写成非字符串数组则 FAIL，不能当成空名单把漏声明的 patch 放过去。
// 三性：版本专属（判据抄自宿主源码，随宿主版本复核）/ 自足（无依赖，不跑 dsh）/ 可重放（纯文件检查）。
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { clientEntryProblem, linkPluginBundleIssues, localPluginDependencies, packedFileSpecIssue, profileBundleNames, readPluginPackage, resolveLocalPluginDir } from "../../lib/bundle-patch.mjs";

const root = process.cwd();
const dshHome = process.env.DSH_HOME || join(homedir(), ".dsh");
const profileArg = (() => {
  const i = process.argv.indexOf("--profile");
  return i >= 0 ? process.argv[i + 1] : undefined;
})();
let profile = profileArg;
if (!profile) {
  const web = join(dshHome, "profiles", "web");
  profile = existsSync(join(web, "package.json"))
    ? web
    : (() => {
        const dir = join(dshHome, "profiles");
        if (!existsSync(dir)) return undefined;
        const hit = readdirSync(dir).find((n) => existsSync(join(dir, n, "package.json")));
        return hit ? join(dir, hit) : undefined;
      })();
}

const fails = [];
const notes = [];
if (!profile || !existsSync(join(profile, "package.json"))) {
  console.log("plugin-manifest: 找不到 profile 的 package.json，跳过（无插件面可查）");
  console.log("PASS 无可检查对象");
  process.exit(0);
}

let pkg;
try {
  pkg = JSON.parse(readFileSync(join(profile, "package.json"), "utf8"));
} catch (err) {
  const why = err instanceof SyntaxError
    ? `不是合法 JSON（${err.message}）`
    : `无法读取（${err.code || err.message}）`;
  console.log(`FAIL profile 的 package.json ${why}`);
  process.exit(1);
}
if (pkg === null || typeof pkg !== "object" || Array.isArray(pkg)) {
  console.log("FAIL profile 的 package.json 必须是 JSON 对象");
  process.exit(1);
}
const deps = pkg.dependencies || {};
// 宿主 dsh.plugin-manager 的 bundleManifest() 只看 package.json 是否声明 dsh.bundle.patch：
// 没声明就报 not-bundle、装配被回滚，profile.bundles 里也不会登记，插件 apply() 根本不会被调用。
// 只有被列进 profile.bundles 的 link: / file: 插件才「承诺」自己是 bundle；名单外允许是纯依赖，不强制。
// 非数组不能降级成空名单，否则对象/字符串形态里该查的漏声明会直接通过。
const bundleParsed = profileBundleNames(pkg.dsh?.profile?.bundles);
if (!bundleParsed.ok) fails.push(bundleParsed.error);
const bundleNames = new Set(bundleParsed.names);

// 与宿主 clientExportOf 同口径
function clientExportOf(pkgName, exportsField) {
  if (typeof exportsField !== "object" || exportsField === null) return { ok: false, why: "package.json 没有 exports 字段" };
  const client = exportsField["./client"];
  if (client === undefined) return { ok: false, why: 'exports 缺少 "./client"' };
  if (typeof client === "string") return { ok: true, rel: client };
  if (typeof client === "object" && client !== null && typeof client.default === "string") {
    return { ok: true, rel: client.default };
  }
  return { ok: false, why: 'exports["./client"] 必须是字符串或 { default: string }' };
}

const locals = localPluginDependencies(deps);
let checked = 0;
for (const { name, protocol, rawPath } of locals) {
  if (rawPath === "") {
    checked++;
    fails.push(`${name}: ${protocol}: 规格没有路径`);
    continue;
  }
  const pluginDir = resolveLocalPluginDir(profile, rawPath);
  const listed = bundleNames.has(name);
  const packed = packedFileSpecIssue({ protocol, pluginDir, listed });
  if (packed?.skip) continue;
  checked++;
  if (packed) {
    fails.push(`${name}: ${packed.message}`);
    continue;
  }
  const manifestPath = join(pluginDir, "package.json");
  if (!existsSync(manifestPath)) {
    fails.push(`${name}: ${protocol}: 指向的目录没有 package.json（${pluginDir}）`);
    continue;
  }
  const loaded = readPluginPackage(manifestPath);
  if (loaded.error) {
    fails.push(`${name}: ${loaded.error}`);
    continue;
  }
  const plugin = loaded.plugin;
  // ① web 客户端入口
  const client = plugin.dsh?.client;
  if (client && typeof client === "object" && client.platform === "web") {
    const r = clientExportOf(name, plugin.exports);
    if (!r.ok) {
      fails.push(`${name}@${plugin.version}: 声明 dsh.client.platform=web，但 ${r.why} —— 宿主会 throw，client-modules 不激活，dsh-web 起不来`);
    } else {
      const problem = clientEntryProblem(pluginDir, r.rel);
      if (problem) fails.push(`${name}@${plugin.version}: ${problem}`);
      else notes.push(`${name}@${plugin.version}: client 入口 ${r.rel} ✓`);
    }
  }
  // ② bundle 注册（0.12.0 事故回归）。路径是否出包、是不是普通文件，见 lib/bundle-patch.mjs。
  const patchRel = plugin.dsh?.bundle?.patch;
  const patchIssues = linkPluginBundleIssues({
    name,
    version: plugin.version,
    pluginDir,
    listed,
    patchRel,
  });
  if (patchIssues.length) {
    fails.push(...patchIssues);
  } else if (typeof patchRel === "string") {
    notes.push(`${name}@${plugin.version}: bundle patch ${patchRel} ✓`);
  }
}

console.log(`plugin-manifest: 检查 ${checked} 个 link:/file: 插件（profile ${profile}）`);
for (const n of notes) console.log(`  · ${n}`);
if (fails.length) {
  for (const f of fails) console.log(`FAIL ${f}`);
  console.log("提示：这类缺项会让 dsh-web 启动失败并进入重启循环，务必在装之前修好（dsh-dev 已有同一预检）");
  process.exit(1);
}
console.log("PASS link:/file: 插件的 client 入口与 bundle 注册均自洽");
