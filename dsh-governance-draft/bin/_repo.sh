#!/usr/bin/env bash
# 共享：解析治理环内核所在仓库根（agent/ + scripts/dsh-*.mjs 所在处）。
# 优先级：DSH_GOV_REPO env > 从 cwd 向上找 > 从本脚本位置向上找。
# 纯定位，无宿主 API；找到后导出 GOV_REPO。被各 dsh-* 包装 source。
_gov_find_repo() {
  local d="$1"
  while [[ -n "$d" && "$d" != "/" ]]; do
    [[ -f "$d/agent/CONSTITUTION.md" && -f "$d/scripts/dsh-gate.mjs" ]] && { echo "$d"; return 0; }
    d="$(dirname "$d")"
  done
  return 1
}
if [[ -n "${DSH_GOV_REPO:-}" ]]; then
  GOV_REPO="$DSH_GOV_REPO"
elif GOV_REPO="$(_gov_find_repo "$PWD")"; then
  :
elif GOV_REPO="$(_gov_find_repo "$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." 2>/dev/null && pwd)")"; then
  :
else
  echo "dsh-gov: 找不到治理环内核仓库根（需有 agent/CONSTITUTION.md + scripts/dsh-gate.mjs）。" >&2
  echo "        从仓库根运行，或设 DSH_GOV_REPO=<仓库路径>。" >&2
  return 1 2>/dev/null || exit 1
fi
export GOV_REPO
# 内核脚本以 cwd 为仓库根；包装进程 cd 过去，保证从任意目录调用都解析正确。
cd "$GOV_REPO"
