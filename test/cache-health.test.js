import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, symlinkSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { summarizeCacheUsage, readCacheHealth } from '../lib/cache-health.js'

const line = (input, cached, hit) =>
  `2026-12-14T21:23:05.780 [info] [plugin] [acp-usage] input=${input} cached=${cached} (cache hit ${hit}%)`

test('summarizeCacheUsage：健康序列 → healthy，样本数正确', () => {
  const text = [line(100000, 99000, 99), line(105000, 104000, 99), line(110000, 109000, 99)].join('\n')
  const r = summarizeCacheUsage(text)
  assert.equal(r.samples, 3)
  assert.equal(r.avgHit, 99)
  assert.equal(r.grade, 'healthy')
  assert.equal(r.collapsed, false)
})

test('summarizeCacheUsage：cached 恒定 + input 翻倍 → 塌陷签名，grade=broken', () => {
  const text = [
    line(40000, 39424, 99),   // 冷启动前最后一次高命中
    line(60000, 39424, 65),
    line(80000, 39424, 49),
    line(100000, 39424, 39),
    line(120000, 39424, 33),
  ].join('\n')
  const r = summarizeCacheUsage(text)
  assert.equal(r.cachedPinned, true)
  assert.equal(r.collapsed, true)
  assert.equal(r.grade, 'broken')
  assert.equal(r.worstHit, 33)
})

test('summarizeCacheUsage：健康但输入没怎么变时，不误判成塌陷', () => {
  const text = [line(100000, 40000, 40), line(101000, 40000, 40), line(102000, 40000, 40)].join('\n')
  const r = summarizeCacheUsage(text)
  assert.equal(r.cachedPinned, false)   // input 没超过 2 倍跨度
  assert.equal(r.collapsed, false)
  assert.equal(r.grade, 'broken')       // 低命中仍然是 broken
})

test('summarizeCacheUsage：冷启动样本单列，不吃掉平均与最差', () => {
  // 实测里「最差 4%」就是一次进程刚起的冷启动；把它算进均值会把健康会话误报成偏低。
  const text = [line(39000, 0, 0), line(100000, 99000, 99), line(105000, 104000, 99)].join('\n')
  const r = summarizeCacheUsage(text)
  assert.equal(r.coldStarts, 1)
  assert.equal(r.avgHit, 99)
  assert.equal(r.worstHit, 99)
  assert.equal(r.grade, 'healthy')
})

test('summarizeCacheUsage：只取最后 sample 条，不受早期记录拖累', () => {
  const text = [line(10000, 0, 0), ...Array.from({ length: 5 }, () => line(100000, 99000, 99))].join('\n')
  const r = summarizeCacheUsage(text, { sample: 5 })
  assert.equal(r.samples, 5)
  assert.equal(r.avgHit, 99)
  assert.equal(r.grade, 'healthy')
})

test('summarizeCacheUsage：空文本/无记录 → unknown，不编造健康结论', () => {
  assert.equal(summarizeCacheUsage('').grade, 'unknown')
  assert.equal(summarizeCacheUsage(null).grade, 'unknown')
  assert.equal(summarizeCacheUsage('no usage lines here').samples, 0)
})

test('readCacheHealth：读尾部日志，源路径显示为 ~/…', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cache-health-'))
  const file = join(dir, 'bili.log')
  writeFileSync(file, [line(100000, 99000, 99), line(100000, 99000, 98)].join('\n'))
  const r = readCacheHealth({ logPath: file })
  assert.equal(r.ok, true)
  assert.equal(r.readable, true)
  assert.equal(r.samples, 2)
  assert.equal(r.grade, 'healthy')
  assert.match(r.source, /bili\.log$/)
})

test('readCacheHealth：日志是符号链接 → 不跟随，readable=false', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cache-health-'))
  const real = join(dir, 'real.log')
  writeFileSync(real, line(1, 1, 100))
  const link = join(dir, 'bili.log')
  symlinkSync(real, link)
  const r = readCacheHealth({ logPath: link })
  assert.equal(r.readable, false)
  assert.equal(r.grade, 'unknown')
})

test('readCacheHealth：目录冒充日志 → readable=false，不抛 EISDIR', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cache-health-'))
  const asDir = join(dir, 'bili.log')
  mkdirSync(asDir)
  const r = readCacheHealth({ logPath: asDir })
  assert.equal(r.readable, false)
  assert.equal(r.ok, true)
})
