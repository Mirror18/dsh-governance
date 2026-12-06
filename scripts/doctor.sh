#!/usr/bin/env bash
# dsh 健康检查（只读）：实例/端口、CodeArts UA（xdpool 原生）、profile 完整性、bili 配置、运行日志。
# 用法：bash scripts/doctor.sh
#
# 自动识别 DSH_HOME（优先级：$DSH_HOME → ~/.dsh → $HOME/src/deepseek-harness），
# 因此在本机（mirror，数据在 ~/.dsh）和 makai（源码 checkout）上都能直接跑。
set -uo pipefail

detect_dsh_home() {
  if [ -n "${DSH_HOME:-}" ] && [ -d "$DSH_HOME" ]; then printf '%s' "$DSH_HOME"; return; fi
  if [ -d "$HOME/.dsh/profiles/web" ]; then printf '%s' "$HOME/.dsh"; return; fi
  if [ -d "$HOME/src/deepseek-harness/profiles/web" ]; then printf '%s' "$HOME/src/deepseek-harness"; return; fi
  if [ -d "$HOME/.dsh" ]; then printf '%s' "$HOME/.dsh"; return; fi
  printf ''
}

DSH_HOME="$(detect_dsh_home)"
if [ -z "$DSH_HOME" ]; then echo "✗ 找不到 DSH_HOME（试过 \$DSH_HOME、~/.dsh、$HOME/src/deepseek-harness）"; exit 1; fi
PROFILE="$DSH_HOME/profiles/web"
PACK="$PROFILE/node_modules/dsh-xdpool/vendor/channel-pack/pack.js"
BILI_CONFIG="$HOME/.config/billion-context/billion-context.json"
# 本机日志在 ~/.dsh/logs，makai 在 ~/.local/state/dsh-web；取最近有内容的一处。
LOG_DIR=""
for d in "$DSH_HOME/logs" "$HOME/.local/state/dsh-web"; do
  [ -d "$d" ] || continue
  if [ -z "$LOG_DIR" ] || [ "$(find "$d" -maxdepth 1 -type f -newer "$LOG_DIR" 2>/dev/null | head -1)" ]; then :; fi
  LOG_DIR="${LOG_DIR:-$d}"
done
[ -n "$LOG_DIR" ] || LOG_DIR="$DSH_HOME/logs"
pass=0; warn=0; fail=0

ok()   { printf '  \033[32m✓\033[0m %s\n' "$*"; pass=$((pass+1)); }
warnc(){ printf '  \033[33m!\033[0m %s\n' "$*"; warn=$((warn+1)); }
bad()  { printf '  \033[31m✗\033[0m %s\n' "$*"; fail=$((fail+1)); }
head_() { printf '\n\033[1m%s\033[0m\n' "$*"; }

head_ "环境"
printf '  · host=%s  node=%s\n' "$(hostname)" "$(node --version 2>/dev/null || echo '?')"
printf '  · DSH_HOME=%s\n' "$DSH_HOME"
if command -v dsh >/dev/null 2>&1; then
  ok "dsh CLI: $(dsh --version 2>/dev/null | head -1)（$(command -v dsh)）"
else
  bad "PATH 中找不到 dsh"
fi
if git -C "$DSH_HOME" rev-parse --git-dir >/dev/null 2>&1; then
  ok "DSH_HOME 是 git 仓库 @ $(git -C "$DSH_HOME" describe --tags --always 2>/dev/null)"
else
  printf '  · DSH_HOME 不是源码仓库（纯数据目录，正常）\n'
fi

head_ "进程与端口"
if command -v ss >/dev/null 2>&1; then
  for port in 3080 8326 18787; do
    count=$(ss -ltnH 2>/dev/null | awk '{print $4}' | sed 's/.*://' | grep -cx "$port")
    if [ "$count" -eq 1 ]; then ok "端口 $port 监听正常"
    elif [ "$count" -eq 0 ]; then bad "端口 $port 没有监听"
    else bad "端口 $port 有多个监听（重复实例）"; fi
  done
  # dsh 的会话/网关还会用这几个端口，重复实例时常在这里报 EADDRINUSE
  for port in 45917 45835; do
    count=$(ss -ltnH 2>/dev/null | awk '{print $4}' | sed 's/.*://' | grep -cx "$port")
    [ "$count" -gt 1 ] && warnc "端口 $port 有 $count 个监听（疑似残留实例）"
  done
else
  warnc "没有 ss，跳过端口检查"
fi
if command -v pgrep >/dev/null 2>&1; then
  # 只匹配真实服务进程（node .../bin/dsh web ...），不要用裸 '[d]sh web'：
  # 那会命中任何命令行里出现该文本的 shell（例如体检脚本自身、echo），并误导 pkill 杀掉健康服务。
  n=$(pgrep -fc '^node .*/bin/dsh web' 2>/dev/null || true)
  if [ "${n:-0}" -eq 1 ]; then ok "dsh web 进程数: 1"
  elif [ "${n:-0}" -eq 0 ]; then
    warnc "进程命名空间内看不到 dsh web（沙箱/容器内常见）；以端口为准"
  else bad "dsh web 进程数: $n（应只有 1 个，先确认是否有双实例）"; fi
else
  warnc "没有 pgrep，跳过进程数检查"
fi

head_ "CodeArts UA（xdpool 2.6.4+ 原生处理，无需手工补丁）"
if [ -f "$PACK" ]; then
  native=$(grep -n 'CodeArts-Agent/1.0' "$PACK" | head -1 | cut -d: -f1)
  if [ -n "$native" ]; then ok "pack.js 已带原生 CodeArts-Agent/1.0 UA（第 $native 行）"
  else warnc "pack.js 未见原生 UA，确认 dsh-xdpool 版本 ≥ 2.6.4"; fi
  legacy=$(grep -n 'CodeArts-Plugin/1.0' "$PACK" | head -1 | cut -d: -f1)
  if [ -n "$legacy" ]; then warnc "发现旧手工补丁 CodeArts-Plugin/1.0（第 $legacy 行）；xdpool 已原生处理，建议清除"
  else ok "无遗留手工 UA 补丁"; fi
else
  bad "找不到 pack.js: $PACK"
fi

head_ "profile 完整性"
if [ -f "$PROFILE/package.json" ]; then
  node - "$PROFILE" "$(dsh --version 2>/dev/null | tail -1 | tr -d '\r\n')" <<'NODE'
const fs = require("node:fs");
const path = require("node:path");
const [profile, dshVersionArg] = process.argv.slice(2);
const p = JSON.parse(fs.readFileSync(path.join(profile, "package.json"), "utf8"));
const deps = p.dependencies || {};
const bundles = p.dsh?.profile?.bundles || [];
console.log(`  · 依赖 ${Object.keys(deps).length} 个，bundle ${bundles.length} 个`);
// bundle 里出现但 dependencies 未声明的条目：多为局部路径或写错，值得看一眼
const missing = bundles.filter((b) => b.startsWith("@") && !deps[b] && !b.startsWith("@deepseek-ai/"));
if (missing.length) console.log(`  ! bundle 未在 dependencies 声明: ${missing.join(", ")}`);
// 运行时核心包若被 hoist 进 profile，会遮蔽全局运行时（11-04 的启动失败根因）
const core = ["dsh-llm", "dsh-session", "dsh-session-projection", "dsh-agent", "dsh-tools", "cordis"];
const nm = path.join(profile, "node_modules", "@deepseek-ai");
if (fs.existsSync(nm)) {
  const hit = core.filter((c) => fs.existsSync(path.join(nm, c)));
  if (hit.length) console.log(`  ! profile 内装了运行时核心包: ${hit.join(", ")}（可能遮蔽全局运行时；用 pnpm-workspace.yaml overrides 兜底）`);
}
if (fs.existsSync(path.join(profile, "node_modules", "@deepseek-ai", "dsh-app-boot"))) {
  console.log("  ✗ profile 内出现 dsh-app-boot（运行时启动器不应装进 profile）");
}
const compat = path.join(profile, "compatibility.json");
if (fs.existsSync(compat)) {
  const raw = fs.readFileSync(compat, "utf8");
  const empty = raw.replace(/\s/g, "") === "{}";
  if (empty) {
    console.log("  ✓ compatibility.json 为空");
  } else {
    // 豁免是「包@版本 → 允许的 dsh 版本」精确映射；宿主升级后旧条目会失效，逐条核对。
    let map = null;
    try { map = JSON.parse(raw); } catch { map = null; }
    const dshVersion = dshVersionArg || "";
    if (!map) {
      console.log("  ! compatibility.json 无法解析，请人工检查");
    } else {
      const entries = Object.entries(map);
      const stale = [];
      const live = [];
      for (const [spec, hosts] of entries) {
        const at = spec.lastIndexOf("@");
        const name = spec.slice(0, at);
        const ver = spec.slice(at + 1);
        const declared = deps[name] || "";
        const declaredVer = declared.replace(/^[~^]/, "");
        const hostOk = Array.isArray(hosts) && hosts.includes(dshVersion);
        const verOk = declaredVer === ver || declared === "";
        if (hostOk && verOk) live.push(spec); else stale.push(spec + (hostOk ? "（已升级，豁免作废）" : "（宿主版本已变）"));
      }
      if (stale.length) {
        console.log(`  ! 有 ${stale.length} 条豁免已失效：${stale.join("；")} → 重新 allow-version 或改用兼容版本`);
        if (live.length) console.log(`    · 仍有效：${live.join("；")}`);
      } else {
        console.log(`  ✓ ${live.length} 条版本豁免对 dsh ${dshVersion} 均有效：${live.join("；")}`);
      }
    }
  }
} else {
  console.log("  · 没有 compatibility.json（未启用版本豁免）");
}
NODE
else
  bad "找不到 $PROFILE/package.json"
fi

head_ "界面补丁"
# claude-style 0.19.8+ 曾把提问卡固定 576px 宽，本机打过「100% 占满消息列」补丁。
# 0.21.7 起上游原生改为 var(--dsh-claude-question-width)，576px 字面量归零，补丁不再需要。
# 因此判定顺序：上游原生修复 → 通过；否则看本地补丁是否在位 → 缺了才告警。
CS_CLIENT="$PROFILE/node_modules/dsh-claude-style/lib/client.js"
if [ -f "$CS_CLIENT" ]; then
  if grep -q 'dsh-claude-question-width' "$CS_CLIENT"; then
    ok "claude-style 提问卡宽度由上游原生处理（无需本地补丁）"
  elif grep -q '\.dsh-claude-question-flow-item{box-sizing:border-box;width:100%' "$CS_CLIENT"; then
    ok "claude-style 提问卡全宽补丁在位（上游未修，本地补丁）"
  else
    warnc "claude-style 提问卡宽度问题重现且无补丁 → node scripts/patch-claude-style-question-card.mjs"
  fi
else
  printf '  · 未安装 dsh-claude-style（跳过提问卡补丁检查）\n'
fi
# toolview 撞车：claude-style 与 diff-viewer 都注册 tool.call.toolview 的
# edit/write（claude-style 还多一个 read），同为 priority -1 会撞车。
# 2026-11-22 已卸载 dsh-diff-viewer，claude-style 独占该槽，无需任何优先级补丁。
DV_CLIENT="$PROFILE/node_modules/dsh-diff-viewer/lib/client.js"
if [ -f "$DV_CLIENT" ]; then
  if [ -d "$PROFILE/node_modules/dsh-claude-style" ] && ! grep -q 'priority: -2' "$DV_CLIENT"; then
    warnc "diff-viewer 与 claude-style 同装且都是 -1 → toolview 撞车（给一方降 priority，见事件簿 I-17）"
  else
    printf '  · 已装 dsh-diff-viewer（toolview 优先级无冲突）\n'
  fi
else
  ok "dsh-diff-viewer 已卸载，claude-style 独占 toolview 的 edit/write/read（无需优先级补丁）"
fi
# 多 agent 自 2026-11-22 起只用核心：第三方 dsh-agent-teams 已卸载，核心
# Team 面板必须启用，且 agent-team row 应带 defaultEnabled: true 让新根
# Session 默认开 Team 模式（见事件簿 I-16）。这里核对这个终态。
PATCH_YML="$PROFILE/cordis.patch.yml"
if [ -f "$PATCH_YML" ]; then
  if [ -d "$PROFILE/node_modules/@nanmicoder/dsh-agent-teams" ]; then
    warnc "第三方 dsh-agent-teams 仍在装 → 与核心 Team 双面板（应卸载，见 I-16）"
  elif grep -A1 -x -- '^- id: ui-agent-team$' "$PATCH_YML" 2>/dev/null | grep -qx -- '  disabled: true'; then
    warnc "核心 Team 面板仍被 disabled: true 冻结，但第三方已卸载 → 现在没有可用的 Team 面板"
  elif grep -q -- 'defaultEnabled: true' "$PATCH_YML" 2>/dev/null; then
    ok "只用核心 Agent Team：面板启用 + 新根 Session 默认开 Team 模式"
  else
    printf '  · 核心 Team 面板启用，但未设 defaultEnabled（新会话需手动开 Team 模式）\n'
  fi
fi

head_ "bili 配置"
if [ -f "$BILI_CONFIG" ]; then
  node - "$BILI_CONFIG" "$DSH_HOME/.credentials.yaml" <<'NODE'
const fs = require("node:fs");
const [file, creds] = process.argv.slice(2);
const c = JSON.parse(fs.readFileSync(file, "utf8"));
const r = c.resign?.["sdk-hmac-sha256"] || {};
console.log(`  · credentialRef = ${r.credentialRef ?? "(缺失)"}`);
if (fs.existsSync(creds)) {
  const text = fs.readFileSync(creds, "utf8");
  const present = r.credentialRef && text.includes(r.credentialRef);
  console.log(present ? "  ✓ 该 ref 在 .credentials.yaml 中存在" : "  ✗ 该 ref 不在 .credentials.yaml 中（凭证会 401）");
} else {
  console.log("  · 没有 .credentials.yaml（无法校验 ref）");
}
console.log(r.passthrough === true ? "  ✓ passthrough = true（字节透传）" : "  ! passthrough 未开启");
const providers = c.providers || {};
for (const [host, cfg] of Object.entries(providers)) {
  if (!/myhuaweicloud/.test(host)) continue;
  for (const [name, model] of Object.entries(cfg.models || {})) {
    console.log(model?.benefit === false
      ? `  ✓ ${name} benefit=false`
      : `  ! ${name} benefit 未显式关闭（启动时快照，改完需重启）`);
  }
}
NODE
else
  warnc "没有 bili 配置（未启用压缩时正常）"
fi

head_ "运行日志（$LOG_DIR）"
WEB_LOG="$HOME/.local/state/dsh-web/dsh-web.log"
newest=""
if [ -f "$WEB_LOG" ] && [ $(( $(date +%s) - $(stat -c %Y "$WEB_LOG") )) -lt 3600 ]; then newest="$WEB_LOG"; fi
if [ -z "$newest" ]; then
  newest=$(find "$LOG_DIR" -maxdepth 1 -type f -name '*.log' -printf '%T@ %p\n' 2>/dev/null | sort -nr | head -1 | cut -d' ' -f2-)
fi
if [ -n "$newest" ]; then
  printf '  · 最新日志: %s\n' "$newest"
  age=$(( $(date +%s) - $(stat -c %Y "$newest") ))
  if [ "$age" -ge 3600 ]; then
    printf '  · 该日志已超过 1 小时；正常启动不写 startup 日志（失败才写），跳过“本次运行”判断\n'
  else
  # CodeArts UA 已由 xdpool 2.6.4+ 原生处理，日志不再做旧 UA debug 检查
  if tail -n 500 "$newest" 2>/dev/null | grep -qiE 'Cannot find package|EADDRINUSE|plugin.*failed|AUTH.*failed'; then
    warnc "日志中有启动/端口/鉴权错误，查看 $newest"
  else
    ok "最近日志无启动/端口/鉴权错误"
  fi
  fi
  tok=$(grep -oE 'https?://[^ ]*token=[^ ]*' "$newest" 2>/dev/null | tail -1)
  [ -n "$tok" ] && printf '  · UI 地址（含 token，勿外传）: %s\n' "${tok:0:60}…"
else
  warnc "没有 .log 文件"
fi

printf '\n\033[1m结果\033[0m  ✓ %d   ! %d   ✗ %d\n' "$pass" "$warn" "$fail"
[ "$fail" -eq 0 ]