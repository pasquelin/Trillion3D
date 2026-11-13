// The thresholds of a page and path: a baseline sets each limit with its margin and holds its own
// run, a worse number fails by name, value and limit, a number no longer measured fails, and a
// limit never rises whatever runs tighten it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { PathError } from './judge.ts'
import {
  BASELINE_MARGIN,
  baselineThresholds,
  checkThresholds,
  ghostNumbers,
  readThresholds,
  tightenThresholds,
  writeThresholds,
  type GhostReport,
} from './thresholds.ts'

const run = (numbers: Record<string, number>): GhostReport => ({
  page: 'long-district',
  path: 'forwardRun',
  numbers,
})
const limitOf = (value: number) =>
  value * (1 + BASELINE_MARGIN.relative) + BASELINE_MARGIN.absolute

test('a run’s numbers are named by part, a null left out', () => {
  const path: PathError = {
    frames: 3,
    mean: { mean: 0.1, p95: 0.2, worst: 0.25 },
    p95: { mean: 0.3, p95: 0.4, worst: 0.5 },
    inMask: null,
    settled: { mean: 0.05, p95: 0.06, worst: 0.07 },
    worstFrames: [2, 0, 1],
  }
  const windows = { windows: [], mean: [0.5, null], worst: [0.75, null] }
  const still = { frames: 80, over3: 0.02, over10: 0.004, over25: 0 }
  assert.deepEqual(ghostNumbers({ path, windows, still }), {
    'frame.mean.mean': 0.1,
    'frame.mean.p95': 0.2,
    'frame.mean.worst': 0.25,
    'frame.p95.mean': 0.3,
    'frame.p95.p95': 0.4,
    'frame.p95.worst': 0.5,
    'frame.settled.mean': 0.05,
    'frame.settled.p95': 0.06,
    'frame.settled.worst': 0.07,
    'window.mean.0': 0.5,
    'window.worst.0': 0.75,
    'still.over3': 0.02,
    'still.over10': 0.004,
    'still.over25': 0,
  })
  assert.deepEqual(ghostNumbers({ still }), {
    'still.over3': 0.02,
    'still.over10': 0.004,
    'still.over25': 0,
  })
})

test('a baseline sets each limit with its margin, and its own run holds against it', () => {
  const first = run({ 'frame.mean.mean': 0.1, 'still.over25': 0 })
  const thresholds = baselineThresholds(first)
  assert.deepEqual(thresholds, {
    format: 'trillion3d-ghost-thresholds/1',
    page: 'long-district',
    path: 'forwardRun',
    limits: { 'frame.mean.mean': 0.1 * 1.05 + 0.002, 'still.over25': 0.002 },
  })
  assert.deepEqual(checkThresholds(first, thresholds), [])
  const atLimit = run({ 'frame.mean.mean': limitOf(0.1), 'still.over25': 0.002 })
  assert.deepEqual(checkThresholds(atLimit, thresholds), [], 'a number at its limit holds')
})

test('a number above its limit fails by name, value and limit; one not measured fails', () => {
  const thresholds = baselineThresholds(run({ 'frame.mean.mean': 0.1, 'still.over25': 0 }))
  const worse = run({ 'frame.mean.mean': 0.2 })
  assert.deepEqual(checkThresholds(worse, thresholds), [
    `frame.mean.mean = 0.2, above its threshold ${limitOf(0.1)}`,
    `still.over25: not measured, its threshold ${limitOf(0)}`,
  ])
})

test('a limit never rises: a better run lowers it, a worse one leaves it', () => {
  let thresholds = baselineThresholds(run({ a: 0.3, b: 0.3 }))
  const sequence: Record<string, number>[] = [
    { a: 0.5, b: 0.5 },
    { a: 0.2, b: 0.4 },
    { a: 0.25, b: 0.1 },
    { a: 0.9 },
    { a: 0.05, b: 0.6, c: 0.01 },
  ]
  const seen: Record<string, number>[] = []
  for (const numbers of sequence) {
    const next = tightenThresholds(thresholds, run(numbers))
    for (const name of Object.keys(thresholds.limits))
      assert.ok(next.limits[name] <= thresholds.limits[name], `${name} rose`)
    thresholds = next
    seen.push(thresholds.limits)
  }
  assert.deepEqual(seen, [
    { a: limitOf(0.3), b: limitOf(0.3) },
    { a: limitOf(0.2), b: limitOf(0.3) },
    { a: limitOf(0.2), b: limitOf(0.1) },
    { a: limitOf(0.2), b: limitOf(0.1) },
    { a: limitOf(0.05), b: limitOf(0.1) },
  ])
})

test('thresholds of another page or path are refused', () => {
  const thresholds = baselineThresholds(run({ a: 0.1 }))
  const other = { ...run({ a: 0.1 }), path: 'turn' }
  assert.throws(() => checkThresholds(other, thresholds), /BENCH_GHOST_SUBJECT/)
  assert.throws(() => tightenThresholds(thresholds, other), /BENCH_GHOST_SUBJECT/)
})

test('thresholds are written and read back; a file of another shape is refused', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ghost-thresholds-'))
  const thresholds = baselineThresholds(run({ 'frame.mean.mean': 0.1, 'window.mean.0': 0.3 }))
  writeThresholds(join(dir, 'held.json'), thresholds)
  assert.deepEqual(readThresholds(join(dir, 'held.json')), thresholds)
  for (const [name, body] of [
    ['format.json', { ...thresholds, format: 'other/1' }],
    ['limit.json', { ...thresholds, limits: { a: 'high' } }],
    ['page.json', { ...thresholds, page: 3 }],
  ] as const) {
    writeFileSync(join(dir, name), JSON.stringify(body))
    assert.throws(() => readThresholds(join(dir, name)), /BENCH_GHOST_THRESHOLDS/, name)
  }
})
