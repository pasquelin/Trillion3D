// The foliage's quality group (the reference's `sg.FoliageQuality`): its levels write the share of
// the copies that scale with the density drawn and the grass's density (`foliage.DensityScale`,
// `grass.DensityScale`: 0, 0.4, 0.8, then 1), the benchmark reading its own row; a model's instances
// that scale with it (`bEnableDensityScaling`) draw copy `i` only where its random number is not
// above the density, as the reference's cluster build keeps an instance, a new density writing
// those copies again and nothing else.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { SceneLink } from '../../../../../sdk-core/src/world/object/sceneLink.ts'
import { quality } from '../quality.fixture.ts'
import { familyOfSetting } from '../../../../../sdk-core/src/runtime/settingFamilies.ts'
import { createWorldModels } from './models.ts'
import { createWorldRanks } from '../ranks.ts'
import { loadedModel, meshLinks } from './models.fixture.ts'
import { ModelInstances } from './modelInstances.ts'
import { keptAtDensity } from './modelInstanceRows.ts'
import { resultLevels } from '../../../../../sdk-core/src/runtime/benchmarkResult.ts'
import { createWorldSettings } from '../settings.ts'
import { followFoliageDensity } from '../worldRuntime.ts'

test('the foliage levels write its two densities as the reference rows, and the page’s holds', () => {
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

test('a world’s models follow its foliage density, at once and at each new value', () => {
  const settings = createWorldSettings()
  const told: number[] = []
  followFoliageDensity(settings, (scale) => void told.push(scale))
  settings.set('foliageDensityScale', 0.4, 'quality')
  settings.set('foliageDensityScale', 0.8, 'page')
  settings.set('foliageDensityScale', 0.1, 'quality')
  assert.deepEqual(told, [1, 0.4, 0.8], 'a preset under the page’s value tells nothing')
})

test('the benchmark gives the foliage the reference’s graphics row, 18 42 115', () => {
  const result = { cpuIndex: null, cpuSteps: [], gpuSteps: [], workScale: 1, gpuWorkScale: 1 }
  const at = (gpu: number) =>
    resultLevels({ ...result, gpuIndex: gpu, gpuMultiplier: 1 })!.groups.foliage
  assert.deepEqual([at(10), at(30), at(100), at(200)], ['smooth', 'balanced', 'fine', 'max'])
})

test('a copy is kept where its random number is not above the density: all at 1, none at 0', () => {
  assert.deepEqual(
    [0, 0.3, 0.4, 0.9].map((random) => keptAtDensity(random, 0.4)),
    [true, true, true, false],
  )
  assert.ok(keptAtDensity(0.999, 1) && !keptAtDensity(0, 0))
})

/** Eight copies of a model of one mesh in a scene, the writes told to its world recorded; its
 *  world's models and the copies' rows. */
function copies() {
  const { loaded } = loadedModel(meshLinks(1))
  const grass = new ModelInstances(loaded, 8)
  const scene = new Object3D()
  scene.add(grass)
  scene.updateMatrixWorld(true)
  const told: [number, number][] = []
  grass._link = {
    instances: (_, from, to) => void told.push([from, to]),
  } as Partial<SceneLink> as SceneLink
  const models = createWorldModels(createWorldRanks())
  const { rows } = models.drawsOf(grass).rowed[0]!
  const drawn = () => [...rows.live.subarray(1, 9)]
  return { grass, models, rows, told, drawn }
}

test('copies that scale with the density draw those it keeps; a new density writes them again', () => {
  const { grass, models, told, drawn } = copies()
  models.densityScale = 0.5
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
  const randoms = grass.instanceRandoms
  assert.deepEqual(
    drawn(),
    [...randoms].map((random) => (random <= 0.5 ? 1 : 0)),
    'each copy by its own number',
  )
  assert.ok(drawn().includes(0) && drawn().includes(1), 'the eight numbers fall on both sides')
  models.densityScale = 0
  assert.deepEqual(told.at(-1), [0, 7], 'every copy that may be drawn written again')
  models.pose(grass, true)
  assert.deepEqual(drawn(), Array(8).fill(0), 'none at 0, as the reference builds none')
  models.densityScale = 1
  models.pose(grass, true)
  assert.deepEqual(drawn(), Array(8).fill(1))
  grass.count = 3
  models.pose(grass, true)
  assert.deepEqual(drawn(), [1, 1, 1, 0, 0, 0, 0, 0], 'never past the count')
  const before = told.length
  models.unplace(grass)
  models.densityScale = 0.2
  assert.equal(told.length, before, 'copies destroyed hear nothing more')
})
