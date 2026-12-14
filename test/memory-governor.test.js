import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  getWorkspaceMemoryHash,
  getWorkspaceMemoryDir,
  getWorkspaceMemoryStatus,
  generateArchitectureMemorySeed,
  warmupWorkspaceMemory
} from '../lib/services/memory-governor.js';

test('memory-governor: hash and directory calculation', () => {
  const ws = '/tmp/fake-workspace';
  const hash = getWorkspaceMemoryHash(ws);
  assert.equal(typeof hash, 'string');
  assert.equal(hash.length, 64);

  const memDir = getWorkspaceMemoryDir(ws, '/tmp/fake-home');
  assert.equal(memDir, path.join('/tmp/fake-home', '.mnemon', 'workspaces', hash));
});

test('memory-governor: seed generation from workspace files', () => {
  const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-mem-ws-'));
  try {
    fs.mkdirSync(path.join(tmpWs, 'agent'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpWs, 'agent', 'workflow.json'),
      JSON.stringify({ docs: { method: 'diataxis', entry: 'docs/README.md' }, capabilities: { verification: { enabled: true } } }),
      'utf-8'
    );
    fs.writeFileSync(
      path.join(tmpWs, 'VERIFY.md'),
      '# 验收闸门\n- `npm test`\n- `node agent/gates/docs-index-sync.mjs`\n',
      'utf-8'
    );

    const seed = generateArchitectureMemorySeed(tmpWs);
    assert.match(seed, /diataxis/);
    assert.match(seed, /docs\/README\.md/);
    assert.match(seed, /验收闸门/);
  } finally {
    fs.rmSync(tmpWs, { recursive: true, force: true });
  }
});

test('memory-governor: 探针认 mnemon.db 而非 storage.sqlite', () => {
  const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-mem-ws-'));
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-mem-home-'));
  try {
    const hash = getWorkspaceMemoryHash(tmpWs);
    const dataDir = path.join(tmpHome, '.mnemon', 'workspaces', hash, 'data', 'main');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'mnemon.db'), 'fake-db', 'utf-8');
    const status = getWorkspaceMemoryStatus(tmpWs, tmpHome);
    assert.equal(status.database.exists, true, 'mnemon.db 存在时 database.exists 应为 true');
  } finally {
    fs.rmSync(tmpWs, { recursive: true, force: true });
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('memory-governor: warmup memory creates files and updates status', () => {
  const tmpWs = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-mem-ws-'));
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-mem-home-'));
  try {
    fs.mkdirSync(path.join(tmpWs, 'agent'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpWs, 'agent', 'workflow.json'),
      JSON.stringify({ docs: { method: 'kcs', entry: 'kcs/README.md' } }),
      'utf-8'
    );

    const initialStatus = getWorkspaceMemoryStatus(tmpWs, tmpHome);
    assert.equal(initialStatus.exists, false);
    assert.equal(initialStatus.healthScore, 0);

    const res = warmupWorkspaceMemory(tmpWs, tmpHome);
    assert.equal(res.success, true);
    assert.ok(fs.existsSync(res.runtimeMemoryFile));

    const content = fs.readFileSync(res.runtimeMemoryFile, 'utf-8');
    assert.match(content, /WORKING MEMORY/);
    assert.match(content, /kcs/);

    const afterStatus = getWorkspaceMemoryStatus(tmpWs, tmpHome);
    assert.equal(afterStatus.exists, true);
    assert.equal(afterStatus.runtime.isEmpty, false);
    assert.ok(afterStatus.healthScore >= 70);
  } finally {
    fs.rmSync(tmpWs, { recursive: true, force: true });
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});
