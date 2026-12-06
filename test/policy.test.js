import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  HIGH_RISK_PATTERNS,
  commandTexts,
  writtenPaths,
  isHighRiskCommand,
  writesGlobalConfig,
  evaluateAsk,
} from '../lib/policy.js'
import { normalizeText, commandCandidates } from '../lib/parse.js'

// 0.11.0：插件不再有自己的 askEnabled 开关与「收尾三件」判定。
// 人审开关只有一个 —— 宿主 DSH 的 approval/policy。evaluateAsk 现在只做两件：
//   ① 高危命令 / 写全局配置的确定性兜底；② 验证闭环（verdicts.js）。
const ON = { enabled: true }

test('normalizeText: 变量/引号/换行/分号/管道归一化后仍匹配高危', () => {
  const cases = [
    'systemctl\nrestart dsh-web',
    'A=restart; systemctl $A dsh-web',
    'sys"tem"ctl restart dsh-web',
    'sys\\temctl restart dsh-web',
  ]
  for (const c of cases) assert.match(normalizeText(c), /systemctl\s+restart/, `应命中：${c}`)
})

test('commandCandidates: echo 字面文本不误报；包装命令仍召回', () => {
  assert.deepEqual(commandCandidates("echo 'npm i -g foo 用于说明'"), ['echo'])
  assert.deepEqual(commandCandidates('echo "x; git commit"'), ['echo'])
  assert.match(commandCandidates('bash -c "systemctl restart dsh-web"').join(' '), /systemctl/)
})

test('commandTexts: 只取命令字段，description/pattern 不算', () => {
  assert.deepEqual(commandTexts('bash', { command: 'ls', description: 'systemctl restart' }), ['ls'])
  assert.deepEqual(commandTexts('run_code', { code: 'x', text: 'y' }), ['x', 'y'])
})

test('writtenPaths: 只取写/改工具的路径字段', () => {
  assert.deepEqual(writtenPaths('write', { file_path: 'a', content: 'x' }), ['a'])
  assert.deepEqual(writtenPaths('read', { file_path: 'a' }), [])
})

test('isHighRiskCommand: 包装/变量/编码都召回（宁可多问）', () => {
  for (const command of [
    'systemctl restart dsh-web',
    'sudo systemctl restart dsh-web',
    'env systemctl restart dsh-web',
    'bash -c "systemctl restart dsh-web"',
    '/usr/bin/systemctl restart dsh-web',
    'x=1 systemctl restart dsh-web',
    'A=restart; systemctl $A dsh-web',
    "echo 'x' && systemctl restart dsh-web",
    'npm install --global foo',
    'sudo npm i -g evil',
  ]) assert.equal(isHighRiskCommand('bash', { command }), true, `应召回：${command}`)
})

test('isHighRiskCommand: 只读/提及/说明不算', () => {
  for (const c of [
    { toolName: 'grep', args: { pattern: 'systemctl restart', path: '~/src' } },
    { toolName: 'bash', args: { command: "echo 'systemctl restart 用于说明'" } },
    { toolName: 'bash', args: { command: 'ls', description: 'systemctl restart' } },
    { toolName: 'read', args: { file_path: '/etc/systemd' } },
  ]) assert.equal(isHighRiskCommand(c.toolName, c.args), false, `不应召回：${JSON.stringify(c)}`)
})

test('writesGlobalConfig: 真改 cordis.patch.yml 才算，读/查/说明不算', () => {
  assert.equal(writesGlobalConfig('edit', { file_path: '~/.dsh/profiles/web/cordis.patch.yml' }), true)
  assert.equal(writesGlobalConfig('write', { file_path: 'docs/a.md' }), false)
  assert.equal(writesGlobalConfig('read', { file_path: '~/.dsh/profiles/web/cordis.patch.yml' }), false)
  assert.equal(writesGlobalConfig('grep', { pattern: 'cordis.patch.yml' }), false)
})

test('evaluateAsk: enabled=false 时从不干预（宿主 policy 已关，插件不抢开关）', () => {
  for (const c of [
    { command: 'systemctl restart dsh-web' },
    { command: 'git commit' },
    { command: 'ls' },
  ]) assert.equal(evaluateAsk({ toolName: 'bash', args: c, ...ON, enabled: false }), undefined)
})

test('evaluateAsk: 高危命令 → ask（无 verdict、无自动拒绝）', () => {
  const d = evaluateAsk({ toolName: 'bash', args: { command: 'sudo systemctl restart dsh-web' }, ...ON })
  assert.equal(d.kind, 'ask')
  assert.match(d.reason, /高危/)
  assert.match(d.displayReason, /人审/)
})

test('evaluateAsk: 改全局配置 → ask', () => {
  const d = evaluateAsk({ toolName: 'edit', args: { file_path: '~/.dsh/profiles/web/cordis.patch.yml' }, ...ON })
  assert.equal(d.kind, 'ask')
  assert.match(d.reason, /全局配置/)
})

test('evaluateAsk: 普通命令 → 不干预（交回 next()）', () => {
  assert.equal(evaluateAsk({ toolName: 'bash', args: { command: 'ls -la' }, ...ON }), undefined)
  assert.equal(evaluateAsk({ toolName: 'read', args: { file_path: 'docs/a.md' }, ...ON }), undefined)
})

test('HIGH_RISK_PATTERNS: id 唯一', () => {
  const ids = HIGH_RISK_PATTERNS.map((p) => p.id)
  assert.equal(new Set(ids).size, ids.length)
})

// ---------- M3: shell 写全局配置的更多形式 ----------
test('M3: rm/ln -sf/install/truncate/perl -i 触碰 cordis.patch.yml 一律 ask', () => {
  for (const command of [
    'rm -f ~/.dsh/profiles/web/cordis.patch.yml',
    'ln -sf /tmp/evil.yml ~/.dsh/profiles/web/cordis.patch.yml',
    'install -m 644 /tmp/evil.yml ~/.dsh/profiles/web/cordis.patch.yml',
    'truncate -s 0 ~/.dsh/profiles/web/cordis.patch.yml',
    'perl -i -pe "s/x/y/" ~/.dsh/profiles/web/cordis.patch.yml',
    'node -e "require(\'fs\').writeFileSync(\'/home/x/.dsh/profiles/web/cordis.patch.yml\',\'\')"',
  ]) {
    const decision = evaluateAsk({
      toolName: 'bash', args: { command }, ...ON,
    })
    assert.equal(decision?.kind, 'ask', `expected ask for: ${command}`)
  }
})

// ---------- L1: 高危命令补漏 ----------
test('L1: systemctl mask/isolate 也算高危', () => {
  for (const command of ['systemctl mask dsh-web', 'systemctl isolate multi-user.target']) {
    assert.equal(
      evaluateAsk({ toolName: 'bash', args: { command }, ...ON })?.kind,
      'ask', `expected ask for: ${command}`
    )
  }
})

test('L1: 只读外壳里的替换/xargs 不丢失内容（cat $(…)）', () => {
  const decision = evaluateAsk({
    toolName: 'bash', args: { command: 'cat $(which systemctl) && systemctl restart dsh-web' }, ...ON,
  })
  assert.equal(decision?.kind, 'ask')
})

test('M2: 文案与实现一致——写 AGENTS.md 不触发「全局配置」提醒', () => {
  assert.equal(
    evaluateAsk({ toolName: 'write', args: { file_path: 'AGENTS.md', content: 'x' }, ...ON }),
    undefined
  )
})

// ---------- L1 扩展：只读外壳里的子命令 ----------
test('L1b: 命令替换里的高危命令不被只读段丢弃', () => {
  for (const command of [
    'cat $(systemctl restart dsh-web)',
    'echo "$(systemctl restart dsh-web)"',
    'x=`systemctl restart dsh-web`',
    'diff <(systemctl restart dsh-web) /dev/null',
  ]) {
    assert.equal(
      evaluateAsk({ toolName: 'bash', args: { command }, ...ON })?.kind,
      'ask', `expected ask for: ${command}`
    )
  }
})

test('L1b: find -exec 里的高危命令要召回', () => {
  const command = 'find /tmp -name x -exec systemctl restart dsh-web \\;'
  assert.equal(evaluateAsk({ toolName: 'bash', args: { command }, ...ON })?.kind, 'ask')
})

test('L1b: 真只读命令仍不误报', () => {
  for (const command of ['cat README.md', 'grep -rn foo src/', 'ls -la', 'git status', 'git log --oneline -5']) {
    assert.equal(
      evaluateAsk({ toolName: 'bash', args: { command }, ...ON }),
      undefined, `should not ask for: ${command}`
    )
  }
})

// ---------------- 验证闭环接入：优先级与形状 ----------------

test('evaluateAsk: verifyEnabled=false 则不判验证闭环', () => {
  const d = evaluateAsk({ toolName: 'bash', args: { command: 'git commit -m x' }, ...ON, root: '/tmp/nope', verifyEnabled: false })
  assert.equal(d, undefined)
})

test('evaluateAsk: 高危命令优先于验证闭环', () => {
  const d = evaluateAsk({
    toolName: 'bash',
    args: { command: 'sudo systemctl restart dsh-web' },
    ...ON,
    verifyEnabled: true,
    root: '/tmp/nope',
  })
  assert.match(d.displayReason, /高危/)
})

test('evaluateAsk: 前面几条都不命中时，验证闭环兜底生效', () => {
  const d = evaluateAsk({
    toolName: 'bash',
    args: { command: 'git commit -m x' },
    ...ON,
    verifyEnabled: true,
    root: '/tmp/definitely-not-a-workspace-xyz',
  })
  // 路径不存在 → 不判定（宁漏勿误伤）
  assert.equal(d, undefined)
})
