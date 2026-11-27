// What the instruments' report says an image was drawn at (`drawnQuality`): the preset as the world
// says it, each group's level in the engine's order, the bounds of each group the page bounds,
// what the hardware benchmark found, the resolution asked with every field written out, the last
// image's size and scale; read from the engine's own `world.quality` when the report is made,
// never at a tick.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { HardwareBenchmarkResult } from '../../../../sdk-core/src/modules/benchmark/engine.ts'
import {
  QUALITY_GROUPS,
  type QualityGroup,
} from '../../../../sdk-core/src/runtime/renderSettings.ts'
import type { QualityBenchmark } from '../benchmark/engine.ts'
import { quality } from '../../session/world/quality.fixture.ts'
import { drawnQuality } from './drawnQuality.ts'
import { mounted } from './panel/mounted.fixture.ts'
import { opening } from './stats.fixture.ts'

/** A result kept for the adapter: a processor index of 30, a graphics index of 60. */
const KEPT: HardwareBenchmarkResult = {
  cpuIndex: 30,
  gpuIndex: 60,
  cpuSteps: [30, 30],
  gpuSteps: [60],
  workScale: 10,
  gpuWorkScale: 10,
  gpuMultiplier: 1,
}

/** A benchmark that keeps `KEPT` and refuses a run. */
const keptBenchmark: QualityBenchmark = {
  saved: async () => KEPT,
  run: () => Promise.reject(new Error('no run in this test')),
}

/** The levels `KEPT` gives: the groups that read the lower index at its 30, `balanced`; the
 *  others at the graphics index of 60, `fine`. */
const KEPT_LEVELS = {
  viewDistance: 'balanced',
  edgeSmoothing: 'fine',
  imageEffects: 'fine',
  shadows: 'balanced',
  textures: 'fine',
  effects: 'balanced',
  indirectLight: 'fine',
  foliage: 'fine',
}

test("auto draws the benchmark's levels: each group's own, in the engine's order, what it found beside", async () => {
  const { quality: q, frame, decided } = quality({ preset: 'auto' }, undefined, keptBenchmark)
  await decided()
  const world = { quality: q, renderScale: 0.5 }
  const drawn = drawnQuality(world)!
  assert.equal(drawn.preset, 'auto')
  assert.deepEqual(drawn.groups, KEPT_LEVELS)
  assert.deepEqual(Object.keys(drawn.groups!), [...QUALITY_GROUPS], "the engine's order")
  assert.deepEqual(drawn.hardware, { ...KEPT, groups: KEPT_LEVELS })
  // The report is its reader's: what a script writes in it is none of the engine's.
  drawn.hardware!.cpuSteps.push(0)
  drawn.hardware!.groups!.shadows = 'smooth'
  assert.deepEqual(q.hardware!.cpuSteps, [30, 30], "the kept result's steps")
  assert.equal(q.hardware!.groups!.shadows, 'balanced', "the result's levels")
  assert.equal(q.get('shadows'), 'balanced', 'the level the engine draws at')
  assert.deepEqual(
    drawn.resolution,
    { mode: 'native', scale: null, dynamic: false, standard: true },
    "the engine's own resolution says so, though the world keeps `standard` unlisted",
  )
  assert.equal(drawn.render, null, 'no image yet')
  frame.last = { renderWidth: 1317, renderHeight: 886 }
  const shown = drawnQuality(world)!
  assert.deepEqual(shown.render, { width: 1317, height: 886, scale: 0.5 })
  assert.deepEqual(JSON.parse(JSON.stringify(shown)), shown, 'a JSON file holds every field')
})

test('a named preset reads no benchmark; a group the page set makes it custom, read as it stands', () => {
  const { quality: q } = quality({ preset: 'fine', groups: { shadows: 'smooth' } }, 0.6)
  const world = { quality: q }
  const drawn = drawnQuality(world)!
  assert.equal(drawn.preset, 'custom')
  assert.equal(drawn.groups!.shadows, 'smooth')
  const others = QUALITY_GROUPS.filter((group) => group !== 'shadows')
  assert.deepEqual(new Set(others.map((group) => drawn.groups![group])), new Set(['fine']))
  assert.equal(drawn.hardware, null, 'no benchmark read nor run under a named preset')
  const own = { mode: 'native', scale: 0.6, dynamic: false, standard: false }
  assert.deepEqual(drawn.resolution, own, "a scale of the page's own")
  q.set('shadows', 'preset')
  q.resolution = { mode: 'fast', dynamic: true }
  const after = drawnQuality(world)!
  assert.equal(after.preset, 'fine', 'the group given back')
  assert.equal(after.groups!.shadows, 'fine')
  assert.deepEqual(after.resolution, { mode: 'fast', scale: null, dynamic: true, standard: false })
})

test('the report says each group the page bounds with its bounds, every field written out, as they stand', () => {
  // Given in another order than the engine's (`QUALITY_GROUPS`: the shadows before the foliage).
  const groups = {
    foliage: { min: 'balanced' },
    effects: 'smooth',
    shadows: { max: 'fine' },
  } as const
  const { quality: q } = quality({ preset: 'cinematic', groups })
  const drawn = drawnQuality({ quality: q })!
  const foliage = { min: 'balanced', max: null }
  assert.deepEqual(drawn.bounds, { shadows: { min: null, max: 'fine' }, foliage })
  assert.deepEqual(Object.keys(drawn.bounds!), ['shadows', 'foliage'], "the engine's order")
  assert.equal(drawn.groups!.shadows, 'fine', 'the level drawn, within them')
  assert.equal(drawn.groups!.effects, 'smooth', 'a level of its own is no bounds')
  assert.deepEqual(JSON.parse(JSON.stringify(drawn)), drawn, 'a JSON file holds every field')
  q.set('shadows', 'preset')
  assert.deepEqual(drawnQuality({ quality: q })!.bounds, { foliage }, 'given back: unbounded')
})

test('a world with no quality says none; a stand-in quality says what it holds, null for the rest', () => {
  assert.equal(drawnQuality({}), null)
  const drawn = drawnQuality({ quality: { preset: 'max', resolution: { mode: 'native' } } })
  assert.deepEqual(drawn, {
    preset: 'max',
    groups: null,
    bounds: null,
    hardware: null,
    resolution: { mode: 'native', scale: null, dynamic: false, standard: false },
    render: null,
  })
})

test("the report reads the watched world's quality when it is made: no tick reads it", async (t) => {
  const panel = mounted(t, false)
  const levels = Object.fromEntries(QUALITY_GROUPS.map((group) => [group, 'fine'])) as Record<
    QualityGroup,
    'fine' | 'smooth'
  >
  let reads = 0
  panel.world.quality = {
    preset: 'fine',
    resolution: { mode: 'native' },
    get: (group: QualityGroup) => (reads++, levels[group]),
  } as typeof panel.world.quality
  await opening()
  panel.tick(1000)
  assert.equal(reads, 0, 'the ticks read no level')
  assert.equal(panel.instruments!.report.quality?.groups?.shadows, 'fine')
  assert.equal(reads, QUALITY_GROUPS.length, 'each group once, as the report is made')
  levels.shadows = 'smooth'
  assert.equal(panel.instruments!.report.quality?.groups?.shadows, 'smooth', 'never a copy kept')
  panel.stop()
})
