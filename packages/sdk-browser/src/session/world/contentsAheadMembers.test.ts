// The meshes a scene loses, gains back or replaces while its world's contents wait for the session's
// code (#1652, `contentsHeld.ts`): each drawn from its last geometry, and none counted that is gone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry, Geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { until } from '../../geometry/streaming/eventually.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'
import { ahead, box, changed, heldDigests, widthOf } from './contentsAhead.fixture.ts'
import { contentsLinked, linkOf } from './contentsLinked.fixture.ts'

// Mutants, each red on its case: `dropAhead` of the meshes that left, or that moved, out of `take`:
// nothing drawn.
for (const [when, apart] of [
  ['added again later', true],
  ['added at once to another parent', false],
] as const)
  test(`an empty mesh cut, removed, given a geometry then ${when} is drawn`, async () => {
    const mesh = box(1)
    mesh.geometry = new Geometry()
    const other = object.group()
    const world = ahead([mesh, other])
    const { scene, contents, code, land } = world
    const said: number[] = []
    code.cut((completed) => said.push(completed))
    await until(() => said.at(-1) === 1)
    contents.handOver()
    scene.remove(mesh)
    if (apart) changed(world, () => {})
    mesh.geometry = geometry.box(4, 1, 1)
    contents.changed(other)
    changed(world, () => (apart ? scene : other).add(mesh))
    land()
    await contents.resolve()
    contents.seat()
    assert.equal(widthOf(contents.seats.get(mesh)!.batch.cut), 4)
    contents.cuts.dispose()
  })

// Mutant: the cuts under way that the first resolve does not read forgotten by `takeAhead`, red: the
// first cut lands last, the resource drawn is released.
test('a mesh gone while it is cut, back once the code arrived, wears its last geometry', async (t) => {
  const held = heldDigests(t)
  const mesh = box(9)
  const world = ahead([mesh])
  const { scene, contents, code, land } = world
  const cut = t.mock.method(contents.cuts, 'of')
  code.cut()
  await until(() => held.length === 1)
  contents.handOver()
  changed(world, () => scene.remove(mesh))
  land()
  await contents.resolve()
  mesh.geometry = geometry.box(2, 1, 1)
  scene.add(mesh)
  contents.changed(scene)
  const resolved = contents.resolve()
  await turns(20)
  const [first, ...beside] = held.splice(0)
  t.mock.restoreAll()
  for (const through of beside) through()
  // Where a second cut was asked beside the first, it ends before it.
  const [oldest, ...later] = cut.mock.calls.map(({ result }) => result)
  await Promise.all(later)
  first()
  await Promise.all([resolved, oldest])
  contents.seat()
  const { cut: worn } = contents.seats.get(mesh)!.batch
  assert.equal(widthOf(worn), 2)
  assert.ok(!worn.released, 'the resource it draws is held')
  contents.cuts.dispose()
})

// Mutants, each red: `hold` out of `dropAhead`, the meshes gone still counted; `early` counted from
// none by the resolve, the count goes back.
test('the meshes counted are those the scene holds, and the resolve counts on from them', async (t) => {
  const gone = [box(1), box(2), box(3), box(4)]
  const world = ahead(gone)
  const { scene, contents, code, land } = world
  const said: number[][] = []
  const counted = (completed: number, total: number) => said.push([completed, total])
  code.cut(counted)
  await until(() => said.at(-1)![0] === 4)
  contents.handOver()
  const held = heldDigests(t)
  changed(world, () => {
    gone.forEach((mesh) => scene.remove(mesh))
    scene.add(box(5), box(6))
  })
  assert.deepEqual(said.at(-1), [0, 2])
  await until(() => held.length === 2)
  t.mock.restoreAll()
  held.shift()!()
  await until(() => said.at(-1)![0] === 1)
  land()
  const from = said.length
  const resolved = contents.resolve(undefined, counted)
  held.shift()!()
  await resolved
  assert.deepEqual(said.slice(from), [
    [1, 2],
    [2, 2],
  ])
  contents.cuts.dispose()
})

// Mutant: a count of none never said, red: the scene is empty and the page still reads 0 / 2.
test('a scene emptied before the code arrives says once that no mesh is waited for', async () => {
  const meshes = [box(1), box(2)],
    world = ahead(meshes),
    said: number[][] = []
  world.code.cut((completed, total) => said.push([completed, total]))
  changed(world, () => meshes.forEach((mesh) => world.scene.remove(mesh)))
  world.code.cut()
  assert.deepEqual(said, [
    [0, 2],
    [0, 0],
  ])
  world.contents.dispose()
})

/** What leaves `scene` and comes back: `mesh` itself, or a group two levels above it. */
function hung(mesh: ReturnType<typeof box>, deep: boolean) {
  if (!deep) return mesh
  const inner = object.group()
  inner.add(mesh)
  return object.group().add(inner)
}

// Mutant: `retype` out of `cameBack` (`members.ts`), red: 1 wide, the geometry it wore before.
for (const [what, deep] of [
  ['a mesh', false],
  ['a mesh deep in a subtree', true],
] as const) {
  test(`${what} removed, given a geometry and added back in one turn is drawn from it (#1787)`, async () => {
    const mesh = box(1),
      top = hung(mesh, deep),
      scene = object.group().add(top)
    const { contents, link } = contentsLinked(scene)
    scene.traverse((node) => (node._link = link))
    contents.changed(scene)
    await contents.resolve()
    contents.seat()
    const width = () => widthOf(contents.seats.get(mesh)!.batch.cut)
    assert.equal(width(), 1)
    scene.remove(top)
    mesh.geometry = geometry.box(4, 1, 1)
    scene.add(top)
    await contents.resolve()
    contents.seat()
    assert.equal(width(), 4)
    assert.equal(contents.staleCount, 0, 'read once')
    contents.dispose()
  })

  test(`${what}, first empty, that does so before the code arrives is drawn from it too (#1787)`, async () => {
    const mesh = box(1),
      top = hung(mesh, deep),
      { scene, contents, code, land } = ahead([top])
    mesh.geometry = new Geometry()
    const { link } = linkOf(contents)
    scene.traverse((node) => (node._link = link))
    const said: number[] = []
    code.cut((completed) => said.push(completed))
    await until(() => said.at(-1) === 1)
    contents.handOver()
    scene.remove(top)
    mesh.geometry = geometry.box(4, 1, 1)
    scene.add(top)
    code.cut()
    land()
    await contents.resolve()
    contents.seat()
    assert.equal(widthOf(contents.seats.get(mesh)!.batch.cut), 4)
    contents.cuts.dispose()
  })
}

test('a mesh removed, given a material and added back in one turn wears it (#1787)', async () => {
  const mesh = box(1),
    scene = object.group().add(mesh)
  const { contents, link } = contentsLinked(scene)
  scene.traverse((node) => (node._link = link))
  contents.changed(scene)
  await contents.resolve()
  contents.seat()
  const worn = () => contents.seats.get(mesh)!.batch.entry
  const before = worn()
  scene.remove(mesh)
  mesh.material = material.meshStandard({ color: 0xff0000 })
  scene.add(mesh)
  await contents.resolve()
  contents.seat()
  assert.notEqual(worn(), before)
  contents.dispose()
})
