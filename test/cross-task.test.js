import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { prepareCrossWorkspaceTaskEnvelope } from '../lib/services/cross-task-dispatcher.js';

test('cross-task-dispatcher: prepare envelope with source and target contracts', () => {
  const sourceWs = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-src-ws-'));
  const targetWs = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-tgt-ws-'));

  try {
    fs.mkdirSync(path.join(targetWs, 'agent'), { recursive: true });
    fs.writeFileSync(
      path.join(targetWs, 'agent', 'workflow.json'),
      JSON.stringify({ docs: { method: 'sop', entry: 'sop/README.md' }, capabilities: { verification: { enabled: true } } }),
      'utf-8'
    );
    fs.writeFileSync(
      path.join(targetWs, 'VERIFY.md'),
      '# 闸门\n- `bash scripts/verify.sh`\n',
      'utf-8'
    );

    const envelope = prepareCrossWorkspaceTaskEnvelope({
      sourceWorkspacePath: sourceWs,
      targetWorkspacePath: targetWs,
      title: '同步并对齐鉴权中间件',
      description: '需要将上游的 token 刷新机制同步到目标工程中。',
      urgency: 'urgent'
    });

    assert.ok(envelope.title.includes('跨区协同'));
    assert.ok(envelope.title.includes('同步并对齐鉴权中间件'));
    assert.equal(envelope.workspaceId, targetWs);
    assert.equal(envelope.urgency, 'urgent');
    assert.ok(envelope.description.includes('sop'));
    assert.ok(envelope.description.includes('sop/README.md'));
    assert.ok(envelope.description.includes('bash scripts/verify.sh'));
    assert.ok(Array.isArray(envelope.checklist));
    assert.ok(envelope.checklist.length >= 3);
  } finally {
    fs.rmSync(sourceWs, { recursive: true, force: true });
    fs.rmSync(targetWs, { recursive: true, force: true });
  }
});

test('cross-task-dispatcher: 有 name: path 声明时用闸门名，不把 plan 说明当闸门', () => {
  const sourceWs = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-src-ws-'));
  const targetWs = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-tgt-ws-'));
  try {
    fs.writeFileSync(
      path.join(targetWs, 'VERIFY.md'),
      [
        '## 闸门',
        'docs-index-sync: agent/gates/docs-index-sync.mjs',
        '- `dsh-gate plan <plan-file>`',
      ].join('\n'),
      'utf-8'
    );
    const envelope = prepareCrossWorkspaceTaskEnvelope({
      sourceWorkspacePath: sourceWs,
      targetWorkspacePath: targetWs,
      title: '对齐文档索引',
    });
    assert.match(envelope.description, /docs-index-sync/);
    assert.doesNotMatch(envelope.description, /dsh-gate plan/);
  } finally {
    fs.rmSync(sourceWs, { recursive: true, force: true });
    fs.rmSync(targetWs, { recursive: true, force: true });
  }
});
