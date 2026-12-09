#!/usr/bin/env node
// 闸门：plugin-manifest —— 把 I‑36「dsh-governance 声明了 dsh.client 却没 exports["./client"]，
// 导致必需的 client-modules 插件不激活、dsh-web 每 5 秒重启」变成可执行判据。
//
// 判据与宿主同源：@deepseek-ai/dsh-client-modules 的 clientExportOf()
// （lib/index.js:200-210）：先看 pkg.exports 是不是对象，再取 exports["./client"]，
// 允许 string 或 { default: string }；解析不到就 throw `declares dsh.client but exports no "./client" bundle`，
// 该错误发生在 resolveMeta()，会让 client-modules 这个 required 插件整体不激活 → startup failed。
//
// 本闸门只看「profile 里以 link: 装的插件」（本机自写插件都这么装），对每个：
//   ① dsh.client.platform === "web" 时，必须有合法 exports["./client"]，且目标文件存在
//   ② 列入 profile.bundles 的 link: 插件必须声明 dsh.bundle.patch，且指向的文件存在
//      （否则宿主判 not-bundle、装配回滚，插件 apply() 不会被调用 —— 0.12.0 事故）
// 三性：版本专属（判据抄自宿主源码，随宿主版本复核）/ 自足（无依赖，不跑 dsh）/ 可重放（纯文件检查）。
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, dirname, resolve, isAbsolute } from "node:path";
import { homedir } from "node:os";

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

const pkg = JSON.parse(readFileSync(join(profile, "package.json"), "utf8"));
const deps = pkg.dependencies || {};
// 宿主 dsh.plugin-manager 的 bundleManifest() 只看 package.json 是否声明 dsh.bundle.patch：
// 没声明就报 not-bundle、装配被回滚，profile.bundles 里也不会登记，插件 apply() 根本不会被调用。
// 只有被列进 profile.bundles 的 link: 插件才「承诺」自己是 bundle；名单外允许是纯依赖，不强制。
const bundleNames = new Set(
  Array.isArray(pkg.dsh?.profile?.bundles) ? pkg.dsh.profile.bundles : []
);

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

const links = Object.entries(deps).filter(([, spec]) => typeof spec === "string" && spec.startsWith("link:"));
let checked = 0;
for (const [name, spec] of links) {
  checked++;
  const dir = resolve(dirname(join(profile, "package.json")), "");
  const rawPath = spec.slice("link:".length);
  const pluginDir = isAbsolute(rawPath) ? rawPath : resolve(profile, rawPath);
  const manifestPath = join(pluginDir, "package.json");
  if (!existsSync(manifestPath)) {
    fails.push(`${name}: link: 指向的目录没有 package.json（${pluginDir}）`);
    continue;
  }
  let plugin;
  try {
    plugin = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (err) {
    fails.push(`${name}: package.json 解析失败（${err.message}）`);
    continue;
  }
  // ① web 客户端入口
  const client = plugin.dsh?.client;
  if (client && typeof client === "object" && client.platform === "web") {
    const r = clientExportOf(name, plugin.exports);
    if (!r.ok) {
      fails.push(`${name}@${plugin.version}: 声明 dsh.client.platform=web，但 ${r.why} —— 宿主会 throw，client-modules 不激活，dsh-web 起不来`);
    } else {
      const target = join(pluginDir, r.rel);
      if (!existsSync(target)) {
        fails.push(`${name}@${plugin.version}: exports["./client"] 指向 ${r.rel}，文件不存在`);
      } else {
        notes.push(`${name}@${plugin.version}: client 入口 ${r.rel} ✓`);
      }
    }
  }
  // ② bundle 注册（0.12.0 事故回归）
  const listed = bundleNames.has(name);
  const patchRel = plugin.dsh?.bundle?.patch;
  if (listed && typeof patchRel !== "string") {
    fails.push(`${name}@${plugin.version}: 已列入 profile.bundles，但未声明 dsh.bundle.patch —— 宿主判 not-bundle、装配回滚，apply() 不会被调用`);
  } else if (typeof patchRel === "string") {
    if (isAbsolute(patchRel) || !patchRel.startsWith("./")) {
      fails.push(`${name}@${plugin.version}: dsh.bundle.patch 必须是包内 ./ 相对路径，实际为 ${patchRel}`);
    } else {
      const patchPath = join(pluginDir, patchRel);
      if (!existsSync(patchPath)) {
        fails.push(`${name}@${plugin.version}: dsh.bundle.patch 指向 ${patchRel}，文件不存在`);
      } else {
        notes.push(`${name}@${plugin.version}: bundle patch ${patchRel} ✓`);
      }
    }
  }
}

console.log(`plugin-manifest: 检查 ${checked} 个 link: 插件（profile ${profile}）`);
for (const n of notes) console.log(`  · ${n}`);
if (fails.length) {
  for (const f of fails) console.log(`FAIL ${f}`);
  console.log("提示：这类缺项会让 dsh-web 启动失败并进入重启循环，务必在装之前修好（dsh-dev 已有同一预检）");
  process.exit(1);
}
console.log("PASS link: 插件的 client 入口与 bundle 注册均自洽");
