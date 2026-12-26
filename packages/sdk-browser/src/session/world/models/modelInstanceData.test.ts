// What a copy of a model's instances carries to its surfaces' graphs (`PlacementRows.instanceData`):
// the `i`-th number of the sequence its object's seed starts, and the fade group of the distances its fade
// runs between (read by
// `perInstanceFadeAmount`; none without an end). A write of the seed or of the distances writes every
// copy again; the object destroyed gives its rows back carrying none. Both are the copies' family's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { lcgFractions } from '../../../../../math/src/sequence/random.ts'
import { INSTANCE_DATA_STRIDE, rowFree, type PlacementRows } from '../../../placement/rows/rows.ts'
import { placedCopies } from './modelCopies.fixture.ts'
import { ModelInstances } from './modelInstances.ts'
import { families } from '../../host/families.ts'
import { fadeTable } from './copyFades.ts'
import { loadedModel, meshLinks } from './models.fixture.ts'
import { createWorldModels } from './models.ts'
import { createWorldRanks } from '../ranks.ts'
import { copyData, copyRandomOf } from './copyData.ts'
import { rowSwitches } from './placedRows.ts'

await families.modelCopies.load()

const refused = { code: 'INVALID_INSTANCES' }

/** Three copies of a model of one mesh in a scene, the writes told to its world recorded; its
 *  record's draws, the copies placed. */
function copies() {
  const { copies: grass, models, rows, told } = placedCopies(3)
  models.pose(grass, true)
  return { grass, models, rows, told }
}

/** The data row `row` of `rows` carries: its random number, its fade group and the copy's centre. */
const dataAt = (rows: PlacementRows, row: number) => [
  ...rows.instanceData!.subarray(INSTANCE_DATA_STRIDE * row, INSTANCE_DATA_STRIDE * (row + 1)),
]

test('copy i draws the i-th number of the sequence its seed starts, the same in every world built alike', () => {
  const { grass, rows } = copies()
  const carried = [1, 2, 3].map((row) => dataAt(rows, row)[0]!),
    drawn = [...copyData(grass).random]
  // A row carries its number held to its part, the value every pass reads (`copyRandomOf`).
  assert.deepEqual(carried, drawn.map(copyRandomOf), 'copy i at rank 1 + i')
  assert.ok(drawn.every((r) => r >= 0 && r < 1))
  assert.equal(new Set(carried).size, 3, 'a number a copy')
  assert.equal(dataAt(rows, 0)[0], 0, 'the model’s own placement carries none')
  assert.equal(grass.instancingRandomSeed, 0)
  assert.deepEqual([...copyData(copies().grass).random], drawn, 'built alike')
  const second = new ModelInstances(grass, 3)
  assert.notDeepEqual([...copyData(second).random], drawn, 'another placement of it')
  // A seed given: the sequence it starts.
  second.instancingRandomSeed = 11
  const next = lcgFractions(11)
  assert.deepEqual([...copyData(second).random], [next(), next(), next()].map(Math.fround))
})

test('a seed written draws another sequence and writes every copy again; 0 seeds anew, a seed of no whole 32-bit number is refused', () => {
  const { grass, models, rows, told } = copies()
  rows.instanceMoved?.clear()
  grass.instancingRandomSeed = 7
  assert.deepEqual(told, [[0, 2]], 'every copy drawn, told once')
  models.pose(grass, true)
  assert.deepEqual([...rows.instanceMoved!], [1, 2, 3], 'each copy’s record to make again')
  const next = lcgFractions(7)
  assert.deepEqual(
    [1, 2, 3].map((row) => dataAt(rows, row)[0]),
    [next(), next(), next()].map((drawn) => copyRandomOf(Math.fround(drawn))),
  )
  grass.instancingRandomSeed = 7
  assert.equal(told.length, 1, 'the same seed writes nothing')
  grass.instancingRandomSeed = 0
  assert.equal(told.length, 2, 'seeded anew: every copy written again')
  assert.throws(() => (grass.instancingRandomSeed = 1.5), refused)
  assert.throws(() => (grass.instancingRandomSeed = 2 ** 33), refused)
})

test('the cull distances give every copy its fade group, from the start to the end, and its cull at the end', () => {
  const { grass, models, rows, told } = copies()
  assert.equal(dataAt(rows, 2)[1], 0, 'no fade by default')
  grass.instanceStartCullDistance = 40
  models.pose(grass, true)
  assert.equal(dataAt(rows, 2)[1], 0, 'a start with no end fades nothing')
  grass.setCullDistances(40, 60)
  assert.deepEqual([grass.instanceStartCullDistance, grass.maxDrawDistance], [40, 60])
  assert.deepEqual(told.at(-1), [0, 2])
  models.pose(grass, true)
  const groups = [1, 2, 3].map((row) => dataAt(rows, row)[1])
  assert.ok(groups[0] > 0 && groups.every((g) => g === groups[0]), `one group: ${groups}`)
  // Its word in the table the decode reads: from 40 m, over 20.
  const word = fadeTable(1, {})[groups[0]]
  assert.equal(word & 0xffff, 0x5100, 'starts at 40 m')
  assert.deepEqual(
    [rows.drawDistance![3 * 2 + 1], rows.drawDistance![3 * 2 + 2]],
    [60, 1],
    'culled at the end, each copy at its centre',
  )
  assert.throws(() => grass.setCullDistances(-1, 10), refused)
  assert.throws(() => (grass.instanceStartCullDistance = Number.NaN), refused)
  assert.deepEqual(grass.instanceStartCullDistance, 40, 'a refusal writes nothing')
})

test('the copies destroyed give their rows back carrying no copy’s data, each noted moved', () => {
  const { grass, models, rows } = copies()
  grass.setCullDistances(10, 20)
  models.pose(grass, true)
  assert.ok(dataAt(rows, 2).some((value) => value !== 0))
  rows.instanceMoved?.clear()
  models.unplace(grass)
  assert.deepEqual(
    [1, 2, 3].flatMap((row) => dataAt(rows, row)),
    Array(3 * INSTANCE_DATA_STRIDE).fill(0),
  )
  // Their records are made again for the rows' next owner, which carries none.
  assert.deepEqual([...(rows.instanceMoved ?? [])].sort(), [1, 2, 3])
})

test('a copy’s cached shadow keeps the fade it was drawn with (`Auto`); its object asking `always` declares every copy’s row each image', () => {
  const { grass, models, rows } = copies()
  grass.setCullDistances(10, 20)
  models.pose(grass, true)
  // The switch the shadow scheduler reads of each copy's row (`followOffsets`, `rowSwitches`).
  const caches = () => [1, 2, 3].map((row) => rowSwitches(rows.sources![row] as never).shadowCache)
  assert.deepEqual(caches(), ['auto', 'auto', 'auto'], 'no page drawn again for a fade')
  grass.shadowCacheInvalidation = 'always'
  models.pose(grass, true)
  assert.deepEqual(caches(), ['always', 'always', 'always'])
})

test('a hidden copy holds its row, a destroyed one frees it: one placement or a run of copies', () => {
  const { grass, models, rows } = copies()
  const free = () => [1, 2, 3].map((index) => rowFree({ rows, index }))
  models.pose(grass, false)
  assert.deepEqual(free(), [false, false, false], 'hidden')
  models.unplace(grass)
  assert.deepEqual(free(), [true, true, true], 'destroyed')
  const { loaded } = loadedModel(meshLinks(1)),
    one = createWorldModels(createWorldRanks())
  const [source] = one.drawsOf(loaded).rowed,
    first = () => rowFree({ rows: source!.rows, index: 0 })
  one.leave(loaded)
  assert.ok(first(), 'left before its first write')
  one.pose(loaded, false)
  assert.ok(!first(), 'a placement hidden')
  one.leave(loaded)
  assert.ok(first(), 'out of the scene')
  one.pose(loaded, false)
  assert.ok(!first(), 'and back')
  one.unplace(loaded)
  assert.ok(first(), 'and destroyed')
})
