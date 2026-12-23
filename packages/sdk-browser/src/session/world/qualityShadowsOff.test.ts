// Under `auto` a slow machine's levels switch the shadows off (`shadowQuality` 0): said on the console
// whichever path leads there, never for what the page asked itself nor while the shadows module is off.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { quality } from './quality.fixture.ts'
import { benchmarkResult } from '../../modules/benchmark/kit.fixture.ts'
import type { WorldQualityOptions } from './quality.ts'

const SLOW = benchmarkResult(5, 200)
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

/** A world's quality whose benchmark finds a slow processor, its answer landed: what it said, and
 *  its `shadowQuality`. */
async function slowWorld(t: TestContext, options?: WorldQualityOptions, runs = true) {
  const warned = t.mock.method(console, 'warn', () => {})
  const source = { saved: async () => null, run: async () => SLOW }
  const made = quality(options, undefined, source, () => runs)
  await made.decided()
  await settle()
  const casts = () => made.settings.get('shadowQuality')
  return { ...made, said: () => warned.mock.callCount(), casts, warned }
}

test('levels found that switch the shadows off are said once (#1720)', async (t) => {
  const { quality: q, said, casts, warned } = await slowWorld(t)
  assert.deepEqual([casts(), said()], [0, 1])
  assert.match(String(warned.mock.calls[0].arguments[0]), /no light casts a shadow/)
  assert.deepEqual(warned.mock.calls[0].arguments[1], { cpuIndex: 5, gpuIndex: 200 })
  await q.benchmark()
  assert.equal(said(), 1, 'off already: nothing more to say')
})

test("a page that leaves a named level for 'auto', the slow result known, is told (#1720)", async (t) => {
  const { quality: q, said, casts } = await slowWorld(t)
  q.preset = 'fine'
  assert.deepEqual([casts(), said()], [5, 1])
  q.preset = 'auto'
  assert.deepEqual([casts(), said()], [0, 2])
})

test("a page that gives the shadows back to the preset is told under 'auto' alone (#1720)", async (t) => {
  const { quality: q, said, casts } = await slowWorld(t, { groups: { shadows: 'fine' } })
  assert.deepEqual([casts(), said()], [5, 0], 'held on by the page')
  q.set('shadows', 'preset')
  assert.deepEqual([casts(), said()], [0, 1])
  q.set('shadows', 'fine')
  q.set('shadows', { max: 'fine' })
  assert.deepEqual([casts(), said()], [0, 2], 'given back within bounds')
  q.set('shadows', 'fine')
  q.preset = 'smooth'
  q.set('shadows', 'preset')
  assert.deepEqual([casts(), said()], [0, 2], 'a preset the page named')
})

test('shadows the page switches off itself, or whose module is off, are not said (#1720)', async (t) => {
  const asked = await slowWorld(t, { groups: { shadows: 'fine' } })
  asked.quality.set('shadows', 'smooth')
  assert.deepEqual([asked.casts(), asked.said()], [0, 0])
  asked.quality.set('shadows', 'fine')
  asked.settings.set('shadowQuality', 0, 'page')
  assert.deepEqual([asked.casts(), asked.said()], [0, 0])
  // On a fast machine, a bound of the page's own.
  const warned = t.mock.method(console, 'warn', () => {})
  const source = { saved: async () => benchmarkResult(200, 200), run: async () => SLOW }
  const fast = quality(undefined, undefined, source)
  await fast.decided()
  fast.quality.set('shadows', { max: 'smooth' })
  assert.equal(fast.settings.get('shadowQuality'), 0)
  assert.equal(warned.mock.callCount(), 0)
  const off = await slowWorld(t, undefined, false)
  assert.deepEqual([off.casts(), off.said()], [0, 0])
})
