// What a node that left the scene and came back costs, and what is read of it (#1787,
// `returns.ts`): one back as it stood sends no row and cuts nothing, whatever its kind; one written
// meanwhile is drawn as it was written, a resolve come between or not.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { Light, light } from '../../../../sdk-core/src/world/light/light.ts'
import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { placedOrder } from '../../placement/coplanar/placedOrder.ts'
import { box } from './contentsAhead.fixture.ts'
import { contentsLinked } from './contentsLinked.fixture.ts'
import { loadedModel, meshLinks, rowAt } from './models/models.fixture.ts'
import { drawInto, heldBySession, settleInto } from './returnsWalk.fixture.ts'
import { eachRun } from './poses/rowRuns.fixture.ts'

/** What a session that composes the poses is told: the nodes linked or sent, in order. */
function composing() {
  const told: Object3D[] = []
  const composer = { key: {}, epoch: 0, link: (node: Object3D) => void told.push(node) }
  return { told, composer }
}

/** The world of `nodes`, drawn once; `image` draws what stands, `frame` resolves first. Each answers
 *  how many rows it sent; the poses are composed by the session where `composed`. */
async function drawn(t: TestContext, nodes: Object3D[], composed = false) {
  const scene = object.group()
  for (const node of nodes) scene.add(node)
  const { contents, link } = contentsLinked(scene)
  t.after(() => (contents.dispose(), contents.cuts.dispose()))
  scene.traverse((node) => (node._link = link))
  contents.changed(scene)
  const { told, composer } = composing()
  const image = () => {
    contents.handOver()
    let rows = 0
    const send = eachRun((_, from, to) => void (rows += to - from + 1))
    contents.poses.apply(
      scene,
      contents.seats,
      contents.models,
      send,
      composed ? ({ ...composer, epoch: contents.seatEpoch } as never) : undefined,
    )
    contents.cuts.dynamic.drew({} as never)
    return rows
  }
  const frame = async () => {
    await contents.resolve()
    contents.seat()
    return image()
  }
  await frame()
  contents.plan()
  contents.poses.moved(scene)
  image()
  told.length = 0
  const x = (mesh: Object3D, at = 0) => {
    const { batch, row } = contents.seats.get(mesh as Mesh)!
    return rowAt(batch.rows!, row + at)[0]
  }
  return { scene, contents, image, frame, told, x }
}

const kinds = () => {
  const trees = object.instanced(geometry.box(1, 1, 1), undefined, 100)
  const { loaded } = loadedModel(meshLinks(3))
  return { mesh: box(1), group: object.group().add(object.group().add(box(2))), trees, loaded }
}

// Mutant: the comparison out of `entered` (`returns.ts`), red: a row a mesh, 100 for the instances.
for (const composed of [false, true])
  test(`a pool that turns each frame, nothing written, sends no row and cuts nothing${composed ? ', its poses composed' : ''}`, async (t) => {
    const pool = Object.values(kinds())
    // A pose no 32-bit number holds: the row keeps it whole.
    for (const node of pool) {
      node.position.set(0.1, 0.2, 0.3)
      node.rotation.y = 0.3
    }
    // Apart from the pool, a group the session composes, which a seating leaves as it is.
    const apart = object.group().add(box(3), box(3))
    const world = await drawn(t, [...pool, apart], composed)
    const { cuts } = world.contents.cuts.counts
    for (let turn = 0; turn < 4; turn++) {
      for (const node of pool) world.scene.remove(node)
      for (const node of pool) world.scene.add(node)
      const early = turn % 2 ? world.image() : 0
      assert.deepEqual([early, await world.frame()], [0, 0], `turn ${turn}: no row sent`)
    }
    assert.equal(world.contents.cuts.counts.cuts, cuts, 'nothing cut')
    assert.equal(
      world.told.filter((node) => node !== world.scene).length,
      0,
      'nothing composed again',
    )
  })

// Mutant: `Math.fround` in the comparison of the pose (`poses/drawnFrom.ts`), red: left at 2 ** 24.
test('a mesh back a little further, far from the origin, is written', async (t) => {
  const mesh = box(1)
  mesh.position.x = 2 ** 24
  const world = await drawn(t, [mesh])
  world.scene.remove(mesh)
  mesh.position.x += 0.4
  world.scene.add(mesh)
  assert.equal(world.image(), 1)
  const { batch, row } = world.contents.seats.get(mesh)!
  assert.equal(batch.rows!.matrices[row * 16 + 12], 2 ** 24 + 0.4)
})

// Mutant: `regrouped` reads whether `linkedAt` is held alone, red: 14.
test('a group back at another pose, its leaves where they were, is linked again before it moves', async () => {
  const leaves = [box(1), box(2)],
    group = object.group().add(leaves[0], leaves[1]),
    scene = object.group().add(group)
  for (const leaf of leaves) leaf.position.x = 5
  const { contents, link } = contentsLinked(scene),
    held = heldBySession(true)
  scene.traverse((node) => (node._link = link))
  contents.changed(scene)
  await settleInto(contents, scene, held)
  group.position.y = 1
  drawInto(contents, scene, held)
  scene.remove(group)
  group.position.x = 5
  for (const leaf of leaves) leaf.position.x = 0
  scene.add(group)
  drawInto(contents, scene, held)
  group.position.x = 9
  drawInto(contents, scene, held)
  const { batch, row } = contents.seats.get(leaves[0])!
  assert.equal(held.row(batch.rows!, row)[12], 9)
  contents.dispose()
  contents.cuts.dispose()
})

// Mutant: `regrouped` (`poses/poses.ts`) links every composed group back again, red: rows sent each turn.
test('a pool out in a group of its own, then back, sends nothing once the group composed has moved', async (t) => {
  const pool = [...Object.values(kinds()), object.group().add(box(3))]
  const world = await drawn(t, pool, true)
  // The first move links the group's leaf, the second leaves its row behind.
  for (const x of [5, 9]) {
    for (const node of pool) node.position.x = x
    world.image()
  }
  const reserve = object.group(),
    sent: number[] = []
  for (let turn = 0; turn < 4; turn++) {
    for (const node of pool) reserve.add(node)
    for (const node of pool) world.scene.add(node)
    if (turn) world.told.length = 0
    sent.push(world.image())
  }
  assert.deepEqual(sent, [1, 0, 0, 0], 'the leaf whose row the group left behind, once')
  assert.equal(world.told.filter((node) => node !== world.scene).length, 0)
})

// Mutant: `stale` unread in `standsToDrawn` (`poses/drawnFrom.ts`), red: no row sent.
test('a leaf out of a composed group is written, though it lands where its row was left', async (t) => {
  const [leaf, other] = [box(1), box(2)],
    group = object.group().add(leaf, other)
  const world = await drawn(t, [group], true)
  group.position.x = 5
  assert.equal(world.image(), 2, 'its leaves linked')
  group.position.x = 9
  assert.equal(world.image(), 0, 'the group sent alone')
  assert.equal(world.x(leaf), 5, 'its row left behind')
  group.remove(leaf)
  leaf.position.x = 5
  world.scene.add(leaf)
  assert.equal(world.image(), 2, 'the leaf, and the group written again without it')
})

// Mutants, each red on its case: `poses.moved` out of `entered` (`returns.ts`); `instances` out of it, or the read of
// what was written of them (`contentsWrittenSince`).
for (const composed of [false, true])
  for (const early of [false, true])
    test(`what was written of a node gone and back is drawn${composed ? ', its poses composed' : ''}${early ? ', an image before the resolve' : ''}`, async (t) => {
      const { mesh, group, trees } = kinds()
      const world = await drawn(t, [mesh, group, trees], composed)
      const deep = group.children[0].children[0]
      const turn = async (write: () => void) => {
        world.scene.remove(mesh, group, trees)
        write()
        world.scene.add(mesh, group, trees)
        if (early) world.image()
        await world.frame()
      }
      await turn(() => trees.setMatrixAt(1, new Matrix4().makeTranslation(9, 0, 0)))
      assert.equal(world.x(trees, 1), 9, 'the instance written')
      world.told.length = 0
      await turn(() => {
        mesh.position.x = 7
        group.position.x = 5
        trees.position.x = 3
      })
      // A session that composes the instances' world is sent it alone: their rows stand.
      assert.deepEqual([world.x(mesh), world.x(deep)], [7, 5])
      if (composed) assert.ok(world.told.includes(trees), 'its world sent')
      else assert.deepEqual([world.x(trees), world.x(trees, 1)], [3, 12])
    })

test('a mesh hidden, or that casts no more, while it was away is drawn so', async (t) => {
  const mesh = box(1)
  const world = await drawn(t, [mesh])
  const { batch, row } = world.contents.seats.get(mesh)!
  const flags = () => [batch.rows!.live[row], batch.rows!.casting[row]]
  const [, casts] = flags()
  world.scene.remove(mesh)
  mesh.castShadow = !mesh.castShadow
  world.scene.add(mesh)
  await world.frame()
  assert.notEqual(flags()[1], casts)
  world.scene.remove(mesh)
  mesh.visible = false
  world.scene.add(mesh)
  await world.frame()
  assert.equal(flags()[0], 0)
})

// Mutant: `entered` (`returns.ts`) answered by what the members know alone, red: 0, where it stood.
test('a mesh a resolve took away, moved, then back while it is still drawn stands where it is', async (t) => {
  const [mesh, other] = [box(1), box(2)]
  const world = await drawn(t, [mesh])
  world.scene.remove(mesh)
  world.scene.add(other)
  await world.contents.resolve()
  world.contents.seat()
  mesh.position.x = 7
  world.scene.add(mesh)
  await world.frame()
  assert.equal(world.x(mesh), 7)
})

// Mutant: `heard` out of `take` (`contentsHeld.ts`), red: a cut a frame.
test('a geometry written each frame while its mesh is away is cut as one written in the scene', async (t) => {
  const cutsOf = async (away: boolean) => {
    const mesh = box(1)
    const world = await drawn(t, [mesh])
    const { counts } = world.contents.cuts,
      before = counts.cuts
    const { position } = mesh.geometry.attributes
    for (let k = 0; k < 8; k++) {
      if (away) world.scene.remove(mesh)
      position.array[0] = 1 + k * 0.01
      position.needsUpdate = true
      if (away) world.scene.add(mesh)
      await world.frame()
    }
    return counts.cuts - before
  }
  assert.equal(await cutsOf(true), await cutsOf(false))
})

// Mutant: `notePlaced` out of `cameBack` (`members.ts`), red: the order it was first placed in.
test('a mesh gone and back is placed after every mesh placed before', async (t) => {
  const [first, second] = [box(1), box(1)]
  const world = await drawn(t, [first, second])
  assert.ok(placedOrder(first) < placedOrder(second))
  world.scene.remove(first)
  world.scene.add(first)
  await world.frame()
  assert.ok(placedOrder(first) > placedOrder(second))
})

// Mutant: `relight` out of `enteredNode` (`link.ts`), red: no light is told.
test('a lamp written while away, or in a group moved meanwhile, asks the lights again; a new one does not', async () => {
  const lamp = light.point() as Light,
    scene = object.group().add(object.group().add(lamp))
  const { contents, asked, link } = contentsLinked(scene)
  scene.traverse((node) => (node._link = link))
  contents.changed(scene)
  await contents.resolve()
  const [group] = scene.children
  scene.remove(group)
  lamp.intensity = 42
  assert.equal(asked.relights, 0)
  scene.add(group)
  assert.equal(asked.relights, 1)
  scene.add(light.point())
  assert.equal(asked.relights, 1, 'a new lamp is said by the take that finds it')
  contents.dispose()
})

// Mutant: `told` unread in `pieceWritten` (`poses/drawnFrom.ts`), red: read again for each piece.
test('a model back, its pieces written while away, is looked at once', async (t) => {
  const { loaded, drawn: parts } = loadedModel(meshLinks(3))
  parts.forEach((part, k) => (part.name = `part ${k}`))
  const pieces = parts.map(({ name }) => loaded.getObjectByName(name)!)
  const world = await drawn(t, [loaded])
  world.scene.remove(loaded)
  for (const piece of pieces) piece.visible = false
  world.scene.add(loaded)
  const { poses } = world.contents
  assert.equal(!!poses.pieceWritten(loaded), false, 'told already')
  assert.ok(world.image() > 0)
  world.scene.remove(loaded)
  pieces[2].visible = true
  world.scene.add(loaded)
  assert.ok(world.image() > 0, 'written since: told again')
})
