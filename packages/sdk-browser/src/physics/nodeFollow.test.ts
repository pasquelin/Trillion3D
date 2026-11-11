// The byte measure first: it sets the optimiser's flags before any step is compiled.
import { grown, SAMPLES } from '../frame/scale/scaleControlAlloc.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { CookedBody } from '../../../sdk-core/src/physics/cooked.ts'
import type { CommandWriter } from '../../../sdk-core/src/physics/commands.ts'
import type { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { flagsOf, type createPhysicsBodies } from './bodies/bodies.ts'
import { hasBody, type Bodied } from './bodies/bodied.ts'
import { worldPoseOf } from './bodies/bodyFrame.ts'
import { followBody, type Following } from './cooked/cookedMoved.ts'
import { createNodeFollower } from './followNode.ts'
import { createMoveFollower, createNestedNodes } from './nodePose.ts'
import { moversOf } from './tiles/tilePlace.ts'
import { compiledModel, cooked, landed, place, streamedModel, tile } from './tiles/tiles.fixture.ts'

/** The former walk, the reference: its page and its visit made at each call, the moved nodes
 *  walked by their entries. */
function followNodeBefore(
  node: Object3D,
  bodies: Pick<ReturnType<typeof createPhysicsBodies>, 'slots' | 'remake' | 'nested'>,
  writer: CommandWriter,
  tiles: { moved(node: Object3D): void },
  follow: (node: Object3D) => void,
  failed: (error: EngineError) => void,
) {
  const page: Following<Bodied> = {
    madeAt: (mesh) => {
      const owner = bodies.slots.at(mesh.physics._index)
      return owner && 'mesh' in owner ? owner.scale! : []
    },
    remake(mesh) {
      try {
        bodies.remake(mesh.physics._index)
      } catch (error) {
        failed(error as EngineError)
      }
      return null
    },
    place(mesh, { position, quaternion }) {
      const { physics } = mesh
      writer[physics.type === 'kinematic' ? 'moveKinematic' : 'teleport'](
        physics._index,
        position,
        quaternion,
      )
      writer.flags(physics._index, flagsOf(mesh))
    },
  }
  node.traverse((child) => {
    tiles.moved(child)
    if (!hasBody(child)) return
    const owner = bodies.slots.at(child.physics._index)
    if (owner && 'mesh' in owner && owner.mesh === child)
      followBody(child, worldPoseOf(child), page)
  })
  for (const [slot, { node: moved }] of bodies.nested) {
    let at: Object3D | null = moved
    while (at && at !== node) at = at.parent as Object3D | null
    if (!at) continue
    const now = worldPoseOf(moved)
    writer.teleport(slot, now.position, now.quaternion)
  }
  follow(node)
}

/** Node 0's dynamic crate and node 1's kinematic lift, each placed by its own tile. */
const crate = {
  ...{ node: 0, motion: { mass: 5 }, shape: { type: 'box', box: { size: [1, 1, 1] } } },
  ...{ position: [0, 2, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
} as CookedBody
const lift = {
  ...crate,
  node: 1,
  motion: { isKinematic: true },
  position: [10, 0, 0],
} as CookedBody
const collider = { tiles: [tile()], material: null }
const file = { ...cooked([collider, collider], [place(0), place(1)]), bodies: [crate, lift] }

test('a posed model sends what the former walk sent, through one walk made once, and makes nothing', async () => {
  const worlds = await Promise.all(
    [0, 1].map(() => streamedModel(file, new Uint8Array(4), {}, 1, [crate, lift])),
  )
  for (const { tiles } of worlds) tiles.update([0, 0, 0], 1000)
  await landed()
  const [before, now] = worlds
  for (const { writer } of worlds) writer.take()
  const follower = createNodeFollower(
    now.bodies,
    now.writer,
    now.tiles,
    () => {},
    () => {},
  )
  const walks = new Set<unknown>()
  const traverse = now.model.traverse
  now.model.traverse = function (this: Object3D, fn: (node: Object3D) => void) {
    walks.add(fn)
    return traverse.call(this, fn)
  }
  assert.ok(now.bodies.nested.size > 0, 'a node a body moves')
  for (let k = 1; k <= 3; k++) {
    for (const { model } of worlds) {
      model.position.set(k, 0, k / 2)
      model.updateMatrixWorld(true)
    }
    followNodeBefore(
      before.model,
      before.bodies,
      before.writer,
      before.tiles,
      () => {},
      () => {},
    )
    follower(now.model)
    const sent = [...before.writer.take()]
    assert.ok(sent.length > 0, 'the bodies placed')
    assert.deepEqual([...now.writer.take()], sent, `pose ${k}`)
  }
  assert.equal(walks.size, 1, 'one walk, made once')
  now.model.traverse = traverse
  // Bytes: a pose of the model, its writer's flush taken off — a view of a spare buffer a frame,
  // the same whatever it holds —; where its moving bodies want ground (`moversOf`).
  const { writer, model, bodies } = now
  const flush = grown(() => void writer.take())
  const posed = grown(() => {
    follower(model)
    writer.take()
  })
  assert.ok(posed - flush < SAMPLES, `a pose: ${posed - flush} bytes over ${SAMPLES} poses`)
  const out = [0, 0, 0, 0, 0, 0, 0, 0]
  const movers = grown(() => void moversOf(bodies.slots, bodies.state.velocity, out), [moversOf])
  assert.ok(movers < SAMPLES, `the movers: ${movers} bytes over ${SAMPLES} frames`)
  // A model with no collision opened, moved every frame.
  const bare = compiledModel()
  const moved = grown(() => now.tiles.moved(bare))
  assert.ok(moved < SAMPLES, `a model with no tiles: ${moved} bytes over ${SAMPLES} poses`)
})

test('a moved ancestor draws its nested nodes from where they stand, in their order, making nothing', () => {
  const slots = 6,
    nested = createNestedNodes(
      new Float64Array(slots * 3),
      new Float64Array(slots * 4),
      new Float64Array(slots * 3),
    )
  const root = new Object3D(),
    branch = new Object3D(),
    nodes = Array.from({ length: slots }, () => new Object3D())
  root.add(branch)
  nodes.forEach((node, i) => {
    ;(i % 2 ? branch : root).add(node)
    node.position.set(i, 0, 0)
  })
  root.updateMatrixWorld(true)
  for (const i of [4, 1, 5, 2, 0, 3]) nested.bind(i, nodes[i], [1, 1, 1])
  // The former walk's order: the slots as bound, those under the ancestor.
  for (const [ancestor, expected] of [
    [branch, [1, 5, 3]],
    [root, [4, 1, 5, 2, 0, 3]],
    [nodes[2], [2]],
  ] as const) {
    const held: number[] = []
    nested.follow(ancestor, (index) => held.push(index))
    assert.deepEqual(held, expected)
  }
  let holds = 0
  const hold = () => void holds++
  const following = grown(() => nested.follow(branch, hold))
  assert.ok(holds > 0)
  assert.ok(following < SAMPLES, `the placer's follow: ${following} bytes over ${SAMPLES} moves`)
  // The moved node's nested bodies alone: those under it teleported, by slot.
  const sent: number[] = []
  const writer = { teleport: (slot: number) => void sent.push(slot) } as Pick<
    CommandWriter,
    'teleport'
  >
  const moves = new Map(nodes.map((node, i) => [i * 2, { node, reach: 0, scale: [1, 1, 1] }]))
  createMoveFollower(moves, writer, () => {})(branch)
  assert.deepEqual(sent, [2, 6, 10])
  let teleports = 0
  const counted = { teleport: () => void teleports++ }
  const followMove = createMoveFollower(moves, counted, () => {})
  const moved = grown(() => followMove(branch))
  assert.ok(teleports > 0)
  assert.ok(moved < SAMPLES, `the nested bodies' follow: ${moved} bytes over ${SAMPLES} moves`)
})
