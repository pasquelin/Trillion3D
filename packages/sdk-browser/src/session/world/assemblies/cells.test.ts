import test from 'node:test'
import assert from 'node:assert/strict'
import { assemblyGroup, cellGrid, cellOf, standsAt } from './cells.ts'
import { fakeBatch, fakeMesh, fakeRoots } from './assemblies.fixture.ts'
import { castAs } from './merged.ts'
import { assignOffsetSwitches } from '../../../../../sdk-core/src/world/object/offsetSwitches.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { ObjectPhysics } from '../../../../../sdk-core/src/physics/objectPhysics.ts'

/** The cell and root limits `cells.ts` sizes by. */
const CELL_PLACEMENTS = 256,
  ROOT_TRIANGLES_MAX = 1024

const batch = fakeBatch
const mesh = (fields: Record<string, unknown> = {}) => fakeMesh(0, fields)

test('a placement joins the group of its surface, its sides, its casting and its attributes', () => {
  const stone = batch()
  assert.equal(assemblyGroup(mesh(), stone), assemblyGroup(mesh(), batch()))
  const others = [
    batch({ id: 'brick' }),
    batch({ twoSided: true }),
    batch({ roots: fakeRoots(true) }),
  ]
  for (const other of others)
    assert.notEqual(assemblyGroup(mesh(), other), assemblyGroup(mesh(), stone))
  assert.notEqual(assemblyGroup(mesh({ castShadow: false }), stone), assemblyGroup(mesh(), stone))
})

test('a placement joins the group of its switches, which its merged mesh wears for all', () => {
  const stone = batch()
  const outlined = mesh({ index: 0 })
  assignOffsetSwitches(outlined as never, { renderCustomDepth: true })
  assert.notEqual(assemblyGroup(outlined, stone), assemblyGroup(mesh(), stone))
  const other = mesh({ index: 1 })
  assignOffsetSwitches(other as never, { renderCustomDepth: true })
  assert.equal(assemblyGroup(other, stone), assemblyGroup(outlined, stone))
  // One its owner's view skips by its own root stands apart.
  const held = mesh({ index: 3 })
  assignOffsetSwitches(held as never, { ownerNoSee: true })
  assert.equal(assemblyGroup(held, stone), null)
  const owner = mesh({ index: 2, castShadow: false })
  castAs(owner, other)
  assert.equal(owner.castShadow, true)
  assert.equal(assemblyGroup(owner, stone), assemblyGroup(other, stone))
})

test('a surface without its roots, one cut each frame, one moved after its cut or a moving body joins none', () => {
  assert.equal(assemblyGroup(mesh(), batch({ roots: undefined })), null)
  assert.equal(assemblyGroup(mesh(), batch({ dynamic: true })), null)
  assert.equal(assemblyGroup(mesh({ waves: {} }), batch()), null)
  assert.equal(assemblyGroup(mesh({ skeleton: {} }), batch()), null)
  // An instanced mesh's rows are its placements', drawn as one object.
  const trees = object.instanced(geometry.box(1, 1, 1), undefined, 2)
  assert.equal(assemblyGroup(trees, batch()), null)
  // Roots of more than eight clusters' worth: 256 of them would make a request of whole meshes.
  const heavy = fakeRoots()
  heavy.drawn.indices = new Uint32Array((ROOT_TRIANGLES_MAX + 1) * 3)
  assert.equal(assemblyGroup(mesh(), batch({ roots: heavy })), null)
  // A merged mesh stands at its cell's origin: a material that reads its object's place joins none.
  assert.equal(assemblyGroup(mesh(), batch({ nodes: ['objectPosition'] })), null)
  assert.notEqual(assemblyGroup(mesh(), batch({ nodes: ['worldPosition'] })), null)
  // A body the simulation moves writes its row itself; a static one stays where it is put.
  assert.equal(assemblyGroup(mesh({ physics: new ObjectPhysics('dynamic') }), batch()), null)
  assert.equal(assemblyGroup(mesh({ physics: new ObjectPhysics('kinematic') }), batch()), null)
  // A raft's mast rides the raft: a part of a moving body joins none, of a static one does.
  const raft = { physics: new ObjectPhysics('dynamic'), parent: null }
  assert.equal(assemblyGroup(mesh({ parent: raft }), batch()), null)
  const quay = { physics: new ObjectPhysics('static'), parent: null }
  assert.notEqual(assemblyGroup(mesh({ parent: quay }), batch()), null)
  assert.equal(
    assemblyGroup(mesh({ physics: new ObjectPhysics('static') }), batch()),
    assemblyGroup(mesh(), batch()),
  )
})

test('a page’s own data under `physics` on a node of no body — a light, a bare node — is no body: what hangs under it joins its group', () => {
  const marker = { physics: { type: 'dynamic' }, parent: null }
  assert.notEqual(assemblyGroup(mesh({ parent: marker }), batch()), null)
})

test("a placement stands at its world matrix's translation", () => {
  const elements = new Array(16).fill(0)
  elements.splice(12, 3, 4, -2, 7)
  assert.deepEqual(standsAt(mesh({ matrixWorld: { elements } })), [4, -2, 7])
})

test('a field of placements is cut into square cells of about the placements a cell holds', () => {
  // A field 100 × 100 over x and z, a little height: four times the placements a cell holds.
  const field = Array.from({ length: CELL_PLACEMENTS * 4 }, (_, k) => {
    const [x, z] = [(k % 64) * (100 / 63), Math.floor(k / 64) * (100 / 15)]
    return [x, (k % 3) * 0.1, z] as const
  })
  assert.ok(Math.abs(cellGrid(field).side - 50) < 1e-6, `${cellGrid(field).side}`)
  // A row of lamps spans one axis: its cells are cut along it alone.
  const row = Array.from({ length: CELL_PLACEMENTS * 2 }, (_, k) => [k, 3, 0] as const)
  assert.ok(Math.abs(cellGrid(row).side - (CELL_PLACEMENTS * 2 - 1) / 2) < 1e-6)
  // Measured from the first quiet placements of a field, the side is the whole field's.
  const some = field.filter((_, k) => k % 3 === 0)
  assert.ok(Math.abs(cellGrid(some, field.length).side - 50) < 1e-6)
  // Placements that stand at one point make one cell of side one, never zero.
  assert.equal(cellGrid([[1, 2, 3]]).side, 1)
  assert.equal(cellGrid([]).side, 1)
})

test('a point lies in the cell its coordinates fall in, below zero as above', () => {
  assert.equal(cellOf([0, 0, 0], 10, [0, 0, 0]), '0,0,0')
  assert.equal(cellOf([9.99, 10, -0.01], 10, [0, 0, 0]), '0,1,-1')
  assert.equal(cellOf([-10, 25, 31], 10, [0, 0, 0]), '-1,2,3')
  // Laid from the group's corner: a flat field whose heights straddle a multiple of the side stays
  // one layer.
  // A row of ten lamps: one cell holds them all, the last at the far end too.
  const lamps = Array.from({ length: 10 }, (_, k) => [k, 0, 0] as const)
  const row = cellGrid(lamps)
  assert.equal(new Set(lamps.map((p) => cellOf(p, row.side, row.corner))).size, 1)
  const { corner } = cellGrid([
    [3, -0.4, 5],
    [40, 0.4, 9],
  ])
  assert.deepEqual(corner, [3, -0.4, 5])
  assert.equal(cellOf([4, -0.4, 6], 16, corner), cellOf([5, 0.4, 7], 16, corner))
})
