// The foliage's quality group: its levels write the share of
// the copies that scale with the density drawn and the grass's density (`foliage.DensityScale`,
// `grass.DensityScale`: 0, 0.4, 0.8, then 1), the benchmark reading its own row; a model's instances
// that scale with it draw copy `i` only where its random number is not
// above the density of their world, a new
// density writing those copies again and nothing else (`copyDensity.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { quality } from '../quality.fixture.ts'
import { familyOfSetting } from '../../../../../sdk-core/src/runtime/settingFamilies.ts'
import { placedCopies } from './modelCopies.fixture.ts'
import { INSTANCE_DATA_STRIDE } from '../../../placement/rows/rows.ts'
import { families } from '../../host/families.ts'
import { resultLevels } from '../../../../../sdk-core/src/modules/benchmark/engine.ts'
import { createWorldSettings } from '../settings.ts'
import { registerWorld } from '../session.ts'
import { densityOf } from './copyDensity.ts'
import { copyData, copyRandomOf, keptCopies } from './copyData.ts'
import { ModelInstances } from './modelInstances.ts'
import { loadedModel, meshLinks } from './models.fixture.ts'
import {
  contentsWrittenSince,
  contentWrites,
} from '../../../../../sdk-core/src/scene/core/nodeEdits.ts'
import type { SceneLink } from '../../../../../sdk-core/src/world/object/sceneLink.ts'
import type { WorldParts } from '../worldParts.ts'

await families.modelCopies.load()

/** Eight copies of a model of one mesh in the scene of a world whose settings are `settings`, the
 *  writes told to it recorded; its world's models and the copies' rows. */
function copies(settings = createWorldSettings()) {
  const { copies: grass, models, rows, told } = placedCopies(8)
  const parts = { switches: { settings } } as unknown as WorldParts
  const access = { session: () => null, last: () => null, awaitPages: async () => {}, parts }
  registerWorld({ scene: grass.parent }, access)
  const drawn = () => [...rows.live.subarray(1, 9)]
  return { grass, models, rows, told, drawn, settings }
}

test('the foliage levels write its two densities by level, and the page’s holds', () => {
  const { settings, quality: q } = quality()
  const rows = { smooth: 0, balanced: 0.4, fine: 0.8, max: 1, cinematic: 1 }
  for (const [preset, scale] of Object.entries(rows)) {
    q.preset = preset as keyof typeof rows
    assert.deepEqual(
      [settings.get('foliageDensityScale'), settings.get('grassDensityScale')],
      [scale, scale],
      preset,
    )
  }
  assert.equal(familyOfSetting('foliageDensityScale'), 'foliage')
  q.preset = 'smooth'
  q.set('foliage', 'fine')
  assert.equal(settings.get('foliageDensityScale'), 0.8, 'a group the page set')
  settings.set('grassDensityScale', 2, 'page')
  q.preset = 'balanced'
  assert.equal(settings.get('grassDensityScale'), 2, 'the page, over the preset')
  assert.throws(() => settings.set('foliageDensityScale', 1.5, 'page'), /RENDER_SETTING_VALUE/)
})

test('copies that scale follow their world’s density from their first write, those that do not draw all', () => {
  const { grass, told, settings } = copies()
  assert.equal(densityOf(grass), 1, 'a copy that does not scale')
  settings.set('foliageDensityScale', 0.4, 'quality')
  assert.deepEqual(told, [], 'no copy scales: none followed')
  grass.enableDensityScaling = true
  told.length = 0
  assert.equal(densityOf(grass), 0.4, 'its world’s')
  settings.set('foliageDensityScale', 0.8, 'page')
  settings.set('foliageDensityScale', 0.1, 'quality')
  assert.deepEqual(told, [[0, 7]], 'a preset under the page’s value tells nothing')
  grass.enableDensityScaling = false
  assert.equal(densityOf(grass), 1)
  told.length = 0
  settings.set('foliageDensityScale', 0.6, 'page')
  assert.deepEqual(told, [], 'scaling with none since: written no more')
  const away = placedCopies(2).copies
  away.enableDensityScaling = true
  assert.equal(densityOf(away), 1, 'in no world: every copy')
})

test('a query reads the density of copies never placed and follows none: destroyed unplaced, none holds them', () => {
  const { grass, models, settings } = copies()
  // Copies of another model in the same world, which no write placed: what a query alone reads.
  const lone = new ModelInstances(loadedModel(meshLinks(1)).loaded, 8)
  grass.parent!.add(lone)
  const told: [number, number][] = []
  lone._link = {
    instances: (_, from, to) => void told.push([from, to]),
  } as Partial<SceneLink> as SceneLink
  lone.enableDensityScaling = true
  const kept = () => [0, 1, 2, 3, 4, 5, 6, 7].map(keptCopies(lone).kept)
  settings.set('foliageDensityScale', 0, 'page')
  assert.deepEqual(kept(), Array(8).fill(false), 'its world’s density read: none at 0')
  settings.set('foliageDensityScale', 1, 'page')
  assert.deepEqual(kept(), Array(8).fill(true), 'every copy at 1')
  told.length = 0
  // Destroyed never placed: its world forgets nothing of it (`unplace`), having held nothing.
  models.unplace(lone)
  settings.set('foliageDensityScale', 0.3, 'page')
  assert.deepEqual(told, [], 'no density followed it')
})

test('the benchmark gives the foliage its graphics row, 18 42 115', () => {
  const result = { cpuIndex: null, cpuSteps: [], gpuSteps: [], workScale: 1, gpuWorkScale: 1 }
  const at = (gpu: number) =>
    resultLevels({ ...result, gpuIndex: gpu, gpuMultiplier: 1 })!.groups.foliage
  assert.deepEqual([at(10), at(30), at(100), at(200)], ['smooth', 'balanced', 'fine', 'max'])
})

test('copies that scale with the density draw those it keeps; a new density writes them again', () => {
  const { grass, models, rows, told, drawn, settings } = copies()
  const density = (scale: number) => settings.set('foliageDensityScale', scale, 'page')
  density(0.5)
  models.pose(grass, true)
  assert.deepEqual(
    drawn(),
    Array(8).fill(1),
    'a copy that does not scale draws whatever the density',
  )
  assert.deepEqual(told, [], 'a new density tells no copy that does not scale')
  grass.enableDensityScaling = true
  assert.deepEqual(told, [[0, 7]])
  models.pose(grass, true)
  // Each copy's number as it was drawn: a density keeps a copy by it, never by the number its row
  // carries for the passes, held to its part (`copyRandomOf`).
  const randoms = [...copyData(grass).random]
  assert.deepEqual(
    drawn(),
    [...randoms].map((random) => (random <= 0.5 ? 1 : 0)),
    'each copy by its own number',
  )
  assert.ok(drawn().includes(0) && drawn().includes(1), 'the eight numbers fall on both sides')
  density(0)
  assert.deepEqual(told.at(-1), [0, 7], 'every copy that may be drawn written again')
  models.pose(grass, true)
  assert.deepEqual(drawn(), Array(8).fill(0), 'none at 0')
  // A seed whose first number is 0: that copy too is drawn at no density. Its row carries the
  // middle of the first part, the number every pass reads of it, 0 held to its part.
  grass.instancingRandomSeed = -1768226079
  models.pose(grass, true)
  assert.equal(copyData(grass).random[0], 0)
  assert.equal(rows.instanceData![INSTANCE_DATA_STRIDE], copyRandomOf(0))
  assert.deepEqual(drawn(), Array(8).fill(0), 'not even a number of 0')
  density(1)
  models.pose(grass, true)
  assert.deepEqual(drawn(), Array(8).fill(1))
  grass.count = 3
  models.pose(grass, true)
  assert.deepEqual(drawn(), [1, 1, 1, 0, 0, 0, 0, 0], 'never past the count')
  const before = told.length
  models.unplace(grass)
  density(0.2)
  assert.equal(told.length, before, 'copies destroyed hear nothing more')
})

// Mutant: `noteContentWrite` out of `writeAgain` (`copyDensity.ts`), red: no write to read.
test('a new density is noted as a write of the copies out of the scene, read as they come back', () => {
  const { grass, settings } = copies()
  grass.enableDensityScaling = true
  densityOf(grass)
  grass.parent!.remove(grass)
  grass._link = null
  const from = contentWrites(),
    written: number[] = []
  settings.set('foliageDensityScale', 0.4, 'page')
  contentsWrittenSince(from, (slot) => void written.push(slot))
  assert.deepEqual(written, [grass.index])
})
