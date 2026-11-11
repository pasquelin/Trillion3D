// What a copy of a model's instances carries to its surfaces' graphs (`PlacementRows.instanceData`):
// the `i`-th number of the sequence its object's seed starts (the reference's `FRandomStream` of
// `InstancingRandomSeed`, read by `PerInstanceRandom`), and the distances its fade runs between
// (`InstanceStartCullDistance`, `InstanceEndCullDistance`, read by `PerInstanceFadeAmount`). A
// write of the seed or of the distances writes every copy again; the object destroyed gives its
// rows back carrying none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { Matrix4 } from '../../../../../sdk-core/src/world/math/matrix4.ts'
import type { SceneLink } from '../../../../../sdk-core/src/world/object/sceneLink.ts'
import { lcgFractions } from '../../../../../math/src/sequence/random.ts'
import { INSTANCE_DATA_STRIDE, type PlacementRows } from '../../../placement/rows/rows.ts'
import { createWorldModels } from './models.ts'
import { createWorldRanks } from '../ranks.ts'
import { loadedModel, meshLinks } from './models.fixture.ts'
import { ModelInstances } from './modelInstances.ts'

const refused = { code: 'INVALID_INSTANCES' }

/** Three copies of a model of one mesh in a scene, the writes told to its world recorded; its
 *  record's draws, the copies placed. */
function copies() {
  const { loaded } = loadedModel(meshLinks(1))
  const grass = new ModelInstances(loaded, 3)
  for (let at = 0; at < 3; at++) grass.setMatrixAt(at, new Matrix4().makeTranslation(at, 0, 0))
  const scene = new Object3D()
  scene.add(grass)
  scene.updateMatrixWorld(true)
  const told: [number, number][] = []
  grass._link = {
    instances: (_, from, to) => void told.push([from, to]),
  } as Partial<SceneLink> as SceneLink
  const models = createWorldModels(createWorldRanks())
  const { rows } = models.drawsOf(grass).rowed[0]!
  models.pose(grass, true)
  return { grass, models, rows, told }
}

/** The data row `row` of `rows` carries: its random number, its fade's start and end. */
const dataAt = (rows: PlacementRows, row: number) => [
  ...rows.instanceData!.subarray(INSTANCE_DATA_STRIDE * row, INSTANCE_DATA_STRIDE * (row + 1)),
]

test('copy i draws the i-th number of the sequence its seed starts, the same in every world built alike', () => {
  const { grass, rows } = copies()
  const next = lcgFractions(grass.instancingRandomSeed)
  const expected = [next(), next(), next()].map(Math.fround)
  assert.deepEqual(
    [1, 2, 3].map((row) => dataAt(rows, row)[0]),
    expected,
    'copy i at rank 1 + i',
  )
  assert.ok(expected.every((r) => r >= 0 && r < 1))
  assert.equal(dataAt(rows, 0)[0], 0, 'the model’s own placement carries none')
  assert.equal(copies().grass.instancingRandomSeed, grass.instancingRandomSeed, 'built alike')
  assert.notEqual(grass.instancingRandomSeed, 0)
})

test('a seed written draws another sequence and writes every copy again; a seed of 0 is refused', () => {
  const { grass, models, rows, told } = copies()
  grass.instancingRandomSeed = 7
  assert.deepEqual(told, [[0, 2]], 'every copy drawn, told once')
  models.pose(grass, true)
  const next = lcgFractions(7)
  assert.deepEqual(
    [1, 2, 3].map((row) => dataAt(rows, row)[0]),
    [next(), next(), next()].map(Math.fround),
  )
  grass.instancingRandomSeed = 7
  assert.equal(told.length, 1, 'the same seed writes nothing')
  assert.throws(() => (grass.instancingRandomSeed = 0), refused)
  assert.throws(() => (grass.instancingRandomSeed = 1.5), refused)
  assert.throws(() => (grass.instancingRandomSeed = 2 ** 33), refused)
})

test('the cull distances give every copy its fade, from the start to the end, and its cull at the end', () => {
  const { grass, models, rows, told } = copies()
  assert.deepEqual(dataAt(rows, 2).slice(1), [0, 0], 'no fade by default')
  grass.setCullDistances(40, 60)
  assert.deepEqual([grass.instanceStartCullDistance, grass.maxDrawDistance], [40, 60])
  assert.deepEqual(told.at(-1), [0, 2])
  models.pose(grass, true)
  assert.deepEqual(
    [1, 2, 3].map((row) => dataAt(rows, row).slice(1)),
    [
      [40, 60],
      [40, 60],
      [40, 60],
    ],
  )
  assert.deepEqual(
    [rows.drawDistance![3 * 2 + 1], rows.drawDistance![3 * 2 + 2]],
    [60, 1],
    'culled at the end, each copy at its centre',
  )
  assert.throws(() => grass.setCullDistances(-1, 10), refused)
  assert.throws(() => (grass.instanceStartCullDistance = Number.NaN), refused)
  assert.deepEqual(grass.instanceStartCullDistance, 40, 'a refusal writes nothing')
})

test('the copies destroyed give their rows back carrying no copy’s data', () => {
  const { grass, models, rows } = copies()
  grass.setCullDistances(10, 20)
  models.pose(grass, true)
  assert.ok(dataAt(rows, 2).some((value) => value !== 0))
  models.unplace(grass)
  assert.deepEqual(
    [1, 2, 3].flatMap((row) => dataAt(rows, row)),
    Array(9).fill(0),
  )
})
