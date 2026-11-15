// A terrain's grass grown again is drawn at every image, as the reference's grass: copies that hold
// the piece's new ones are written in place (the reference's instanced mesh updates its
// instances); copies that do not are drawn until the new ones, made with room to spare, join the
// session and are shown — never an image with neither, the old ones let go in the image that draws
// the new.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { SceneLink } from '../../../../../sdk-core/src/world/object/sceneLink.ts'
import { createFrameBudget } from '../../../geometry/integration/frameBudget.ts'
import { joinWorld } from '../../../session/world/models/modelJoin.fixture.ts'
import { loadedModel, meshLinks } from '../../../session/world/models/models.fixture.ts'
import { placementIndex } from '../../../session/world/models/loadedModel.ts'
import {
  answerModelInstances,
  isModelInstances,
  type ModelInstances,
} from '../../../session/world/models/modelInstances.ts'
import { bareTerrain } from '../terrainFrame.fixture.ts'
import { checkedGrass } from './grassOptions.ts'
import { createField, fieldFrame } from './grassField.ts'

answerModelInstances()

/**
 * One component of 16 m painted at `weight`, seen from above its middle, its grass of 64 cells in
 * a world that joins models as a session does (`joinWorld`): each `image` runs the grass's frame,
 * lists the copies it hung, reconciles the joins — what a frame does before it draws — and reads
 * how many copies the rows draw then; the joins settle between two images.
 */
async function meadow(weight: number) {
  const { terrain, frame, state } = bareTerrain({
    components: [1, 1],
    grain: 16,
    layers: [{ name: 'grass' }],
  })
  const paint = (w: number) =>
    terrain.writeWeights(0, { x: 0, z: 0, width: 17, depth: 17 }, new Array(17 * 17).fill(w))
  paint(weight)
  frame([8, 1, 8])
  const { joins, session, members, add, list, scene, models } = joinWorld()
  joins.opened([])
  const { loaded } = loadedModel(meshLinks(1))
  add(loaded)
  joins.reconcile(members, session)
  await joins.flying
  const node = new Group()
  scene.add(node)
  const grass = checkedGrass(
    { layer: 0, varieties: [{ model: loaded, density: 25, endCullDistance: 10 }] },
    terrain.layers,
  )
  const field = createField(state, grass, 1, node, {
    drawn: (copies) => joins.shown(copies),
    leftOut: () => assert.fail('every variety grows'),
  })
  const clock = createFrameBudget(Infinity)
  /** The copies the rows draw now, of every model's instances under the node: the rows read as
   *  they stand, grown with each placement. */
  const drawnCopies = () => {
    const { rows } = models.drawsOf(loaded).rowed[0]!
    return (node.children.filter(isModelInstances) as ModelInstances[]).reduce((sum, copies) => {
      const first = placementIndex(copies)
      if (first + copies.count > rows.live.length) return sum
      return sum + rows.live.subarray(first, first + copies.count).reduce((a, b) => a + b, 0)
    }, 0)
  }
  const image = async () => {
    clock.open()
    clock.pause()
    fieldFrame(field, clock)
    for (const copies of node.children.filter(isModelInstances) as ModelInstances[]) {
      if (members.has(copies)) continue
      list(copies)
      // A write of its copies writes their rows, as the world's link does at the next frame.
      copies._link = {
        instances: (_, from, to) => void models.copies(copies, true)?.write(from, to),
      } as Partial<SceneLink> as SceneLink
    }
    joins.reconcile(members, session)
    const drawn = drawnCopies()
    await joins.flying
    return drawn
  }
  return { paint, image, node, field }
}

/** The copies drawn at each of `count` images. */
async function images(image: () => Promise<number>, count: number) {
  const drawn: number[] = []
  for (let k = 0; k < count; k++) drawn.push(await image())
  return drawn
}

test('grass grown again in the copies that hold it is drawn at every image, written in place', async () => {
  const { paint, image, node } = await meadow(1)
  // The first image places the copies; they join, and the next draws them.
  assert.deepEqual(await images(image, 3), [0, 64, 64])
  const [copies] = node.children
  paint(0.6)
  const drawn = await images(image, 3)
  assert.ok(
    drawn.every((n) => n > 0 && n < 64),
    `fewer, never none: ${drawn}`,
  )
  assert.deepEqual(node.children, [copies], 'written in place')
})

test('grass that outgrows its copies is drawn by them until the new ones draw, never by both', async () => {
  const { paint, image, node, field } = await meadow(0.3)
  const before = await images(image, 3)
  const few = before[2]
  assert.ok(few > 0 && few < 40, `${before}`)
  paint(1)
  const drawn = await images(image, 4)
  // The image that places the new copies draws the old; the next draws the new alone.
  assert.equal(drawn[0], few, 'the old ones at the image the new ones are placed')
  assert.deepEqual(drawn.slice(1), [64, 64, 64], `then the new alone: ${drawn}`)
  assert.equal(node.children.length, 1, 'the old ones let go')
  assert.equal(field.leaving.length, 0)
})
