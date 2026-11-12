// One node of a compiled model set to collide with nothing (`LoadedModel.setNodeCollision`), as
// Unreal's per-component `SetCollisionEnabled(ECollisionEnabled::NoCollision)`: what the physics
// reads of it (`_collides`), its node addressed by rank or by name, its world told.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { LoadedModel, type ModelRecord } from './loadedModel.ts'
import { settledRuns } from '../frames/allocation.fixture.ts'

/** A compiled model of three nodes — `turbine` (0), `rotor` (1) and a second `turbine` (2) —, a
 *  partition drawing node 1 alone while `placed` holds it when `partitioned`; and the collision
 *  changes its world was told of. */
function model(partitioned = false) {
  const root = new Object3D(),
    [turbine, rotor, twin] = [new Object3D(), new Object3D(), new Object3D()]
  ;[turbine.name, rotor.name, twin.name] = ['turbine', 'rotor', 'turbine']
  root.add(turbine, rotor, twin)
  const placed = new Set<number>()
  let moves = 0
  const draws = {
    drawn: (node: number) => placed.has(node),
    get changes() {
      return moves
    },
  }
  const partitions = partitioned ? [{ draws }] : []
  const record = {
    scene: { source: root, nodes: [turbine, rotor, twin], streams: new Set([1]), partitions },
  } as unknown as ModelRecord
  const made = new LoadedModel(record)
  const told: Object3D[] = []
  made._link = { collision: (node: Object3D) => told.push(node) } as never
  const place = (node: number) => (placed.add(node), moves++)
  return { model: made, told, place }
}

test('a model none of whose nodes was set aside reads as every node colliding: nothing read per node', () => {
  const { model: plain } = model()
  assert.equal(plain._collides(), null)
  assert.deepEqual(
    [0, 1, 2].map((node) => plain.nodeCollision(node)),
    [true, true, true],
  )
})

test('a node set aside, by rank or by name, collides no more, the others as before; set back, it collides again', () => {
  const { model: made, told } = model()
  assert.equal(made.setNodeCollision('turbine', false), made, 'chained')
  const collides = made._collides()!
  assert.deepEqual([0, 1, 2].map(collides.holds), [false, true, true], 'the first by rank named so')
  assert.deepEqual([made.nodeCollision(0), made.nodeCollision('turbine')], [false, false])
  assert.equal(collides.changes, 1)
  assert.deepEqual(
    told.map((node) => node === made),
    [true],
    'its world told',
  )
  made.setNodeCollision(0, false)
  assert.deepEqual([collides.changes, told.length], [1, 1], 'the same write moves nothing')
  made.setNodeCollision(2, false).setNodeCollision(0, true)
  assert.equal(made._collides(), collides, 'one reading')
  assert.deepEqual([0, 1, 2].map(collides.holds), [true, true, false])
  assert.deepEqual([collides.changes, told.length], [3, 3])
  // A rank no node of its graph stands for — one a cell places — is a node all the same.
  made.setNodeCollision(9, false)
  assert.equal(collides.holds(9), false)
})

test('a node a cell draws collides while its cell is placed and it is not set aside', () => {
  const { model: made, place } = model(true)
  const drawn = made._collides()!
  assert.deepEqual([0, 1].map(drawn.holds), [true, false], 'node 1 waits for its cell')
  made.setNodeCollision(1, false)
  const collides = made._collides()!
  place(1)
  assert.deepEqual([0, 1].map(collides.holds), [true, false], 'placed, but set aside')
  const before = collides.changes
  made.setNodeCollision(1, true)
  assert.deepEqual([collides.holds(1), collides.changes], [true, before + 1])
  place(0)
  assert.equal(collides.changes, before + 2, 'its cells’ moves counted too')
})

test('a node no rank or name names, or a switch that is none, is refused by name, nothing set', () => {
  const { model: made, told } = model()
  assert.throws(
    () => made.setNodeCollision('crane', false),
    /^RangeError: A model: no node .*"crane"/,
  )
  for (const wrong of [-1, 1.5, NaN])
    assert.throws(() => made.setNodeCollision(wrong, false), /^RangeError: A model's node/)
  assert.throws(() => made.nodeCollision('crane'), RangeError)
  assert.throws(
    () => made.setNodeCollision(0, 'false' as unknown as boolean),
    /^TypeError: setNodeCollision takes true or false/,
  )
  assert.deepEqual([made._collides(), told.length], [null, 0])
})

test('what of a model collides is read with nothing made, a node set aside or none, cells drawing it or none', async () => {
  for (const partitioned of [false, true]) {
    const { model: made } = model(partitioned)
    // The physics reads it for every model a frame (`physics/modelOpenings.ts`).
    const read = () => void made._collides()
    for (const aside of [false, true]) {
      if (aside) made.setNodeCollision(0, false)
      const runs = await settledRuns(read)
      const what = `${partitioned ? 'cells' : 'no cell'}, ${aside ? 'one' : 'none'} aside`
      assert.ok(runs.at(-1)!.startsWith('none'), `${what}: ${runs.join('; ')}`)
    }
  }
})
