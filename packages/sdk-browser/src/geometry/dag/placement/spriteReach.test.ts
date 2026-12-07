// A sprite's quad turns to every camera (`SPRITE_WGSL`): its root's bounds, the cube of its farthest
// corner in its own space, hold the ball it turns in, read back in that space — along each axis as
// far as it reaches there (`spriteTurnExtents`), the transparent list's box by axis (`spriteTurnBox`),
// the root's by the least reach its mark carries that holds every axis (`spriteTurnReach`): 0 at a
// uniform scale. So every
// cut, the tree's leaves, the occlusion and the ray query — all of which read the root's mark — hold
// the quad however it turns, whatever its world's scale: a sprite stretched to `scale(10, 10, 1)` seen
// edge-on of its own plane included. The reach is the root's from its collection, and follows its
// world as it moves (`holdTurnReach`); a sprite that keeps its size on screen, never culled, takes
// none; nor does any other root.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4 } from '../../../../../sdk-core/src/world/math/matrix4.ts'
import { Quaternion } from '../../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../../sdk-core/src/world/math/vector3.ts'
import { MARK_BITS } from '../../../visibility/shader/castingMark.ts'
import { SPRITE_UNCULLED } from '../../../visibility/shader/spriteWgsl.ts'
import {
  holdTurnReach,
  rootMark,
  spriteTurnExtents,
  spriteTurnReach,
  turnReachOf,
} from './rootReach.ts'
import type { ClusterRoot, PageRec } from '../../selection/types.ts'
import { followTurn, moveRootRows, type MovedRootTarget } from '../../../frame/render/movedRoot.ts'
import { refreshBlendBounds } from '../../../blend/worlds.ts'
import type { BlendGpuItem } from '../../../blend/state.ts'

const world = (scale: number[], turn = new Quaternion()) =>
  new Matrix4().compose(
    new Vector3(4, -2, 7),
    turn,
    new Vector3(...(scale as [number, number, number])),
  )

/** Whether the local box `±(radius + reach)` holds the world ball of the quad's farthest corner,
 *  `radius` times the larger of the world's first two axes, read back in `m`'s own space. */
function holds(m: Matrix4, radius: number, reach: number) {
  const e = m.elements,
    inverse = new Matrix4().copy(m).invert().elements
  const far = radius * Math.max(Math.hypot(e[0]!, e[1]!, e[2]!), Math.hypot(e[4]!, e[5]!, e[6]!))
  // The ball's extent along each local axis: its radius times that row of the inverse.
  for (let a = 0; a < 3; a++) {
    const row = Math.hypot(inverse[a]!, inverse[4 + a]!, inverse[8 + a]!)
    if (far * row > radius + reach + 1e-9) return false
  }
  return true
}

test("a sprite's turn reaches as far as its quad turns, by axis, and no farther than its cube where it holds", () => {
  assert.equal(spriteTurnReach(world([1, 1, 1]).elements, 0.5), 0, 'unscaled: its cube holds it')
  assert.equal(spriteTurnReach(world([3, 3, 3]).elements, 0.5), 0, 'a uniform scale: as well')
  const stretched = world([10, 10, 1])
  const extents = spriteTurnExtents(stretched.elements, 0.5, new Float64Array(3))
  assert.deepEqual(
    Array.from(extents, (e) => Math.round(e * 1e9) / 1e9),
    [0.5, 0.5, 5],
    'by axis',
  )
  const reach = spriteTurnReach(stretched.elements, 0.5)
  assert.ok(Math.abs(reach - 4.5) < 1e-9, `the least that holds every axis: ${reach}`)
  assert.ok(holds(stretched, 0.5, reach), 'its cube grown holds the quad seen edge-on')
  assert.equal(holds(stretched, 0.5, reach - 1e-3), false, 'no less does')
  const turned = new Quaternion().setFromAxisAngle(new Vector3(1, 2, 3).normalize(), 0.7)
  for (const scale of [
    [0.2, 3, 1],
    [5, 1, 0.1],
    [2, 2, 2],
  ]) {
    const m = world(scale, turned)
    assert.ok(holds(m, 0.7, spriteTurnReach(m.elements, 0.7)), `scale ${scale}`)
  }
  assert.equal(spriteTurnReach(world([1, 1, 0]).elements, 0.5), Infinity, 'flat: no box holds it')
})

/** A root of mark `mark`, its cube of half-width 0.5, at `m`. */
const rootAt = (m: Matrix4, mark: number) =>
  ({
    world: m,
    mark,
    localBox: Float64Array.from([-0.5, -0.5, -0.5, 0.5, 0.5, 0.5]),
    pages: [],
  }) as unknown as ClusterRoot<PageRec>

test('a sprite root takes its turn reach and sends it as its world moves; no other root does', () => {
  const m = world([10, 10, 1]),
    sprite = rootAt(m, MARK_BITS.sprite)
  assert.ok(Math.abs(turnReachOf(sprite) - 4.5) < 1e-9, 'a sprite that shrinks with distance')
  assert.equal(turnReachOf(rootAt(m, MARK_BITS.sprite | SPRITE_UNCULLED)), 0, 'kept on screen')
  assert.equal(turnReachOf(rootAt(m, 0)), 0, 'no sprite')
  const sent: number[][] = []
  const selection = { markWorld: (rank: number, mark: number) => void sent.push([rank, mark]) }
  assert.equal(holdTurnReach(sprite, selection, 3), true, 'its first reach')
  assert.ok(Math.abs(sprite.reach! - 4.5) < 1e-9)
  assert.deepEqual(sent, [[3, rootMark(sprite)]], 'its mark sent with it')
  assert.equal(holdTurnReach(sprite, selection, 3), false, 'unmoved: nothing sent')
  m.copy(world([1, 1, 1]))
  sprite.deformReach = 1
  assert.equal(holdTurnReach(sprite, selection, 3), true, 'unstretched')
  assert.equal(sprite.reach, 1, 'its deformation alone')
  assert.equal(sent.length, 2)
})

/** A runtime a move reads: the marks it sends, the transparent entries it sends again (one an
 *  entry a page), the local boxes it notes. */
function movedTarget() {
  const sent: number[] = []
  const rt = {
    run: {
      movedWorlds: { mark: () => {} },
      gpuSelection: { markWorld: (_rank: number, mark: number) => void sent.push(mark) },
    },
    blendState: {
      occlusionEpoch: 0,
      occlusionMoved: { from: Infinity, to: -Infinity },
      occlusionPosed: { mark: () => {} },
      table: { entryOf: (page: number) => page },
    },
  } as unknown as MovedRootTarget
  return { rt, sent, locals: () => Array.from(rt.rootWorlds!.localsMoved.take()) }
}

test('a sprite stretched as it moves sends its grown reach, its transparent entries and its box', () => {
  const m = world([1, 1, 1]),
    sprite = rootAt(m, MARK_BITS.sprite)
  // Blended, its two pages from packed rank 4: the depth test reads their grown boxes.
  Object.assign(sprite, { pages: [{ transparent: true }, { transparent: true }], packedBase: 4 })
  const { rt, sent, locals } = movedTarget()
  m.copy(world([10, 10, 1]))
  moveRootRows(rt, sprite, 2)
  assert.ok(Math.abs(sprite.reach! - 4.5) < 1e-9, `its reach at its new world: ${sprite.reach}`)
  assert.deepEqual(sent, [rootMark(sprite)], 'its mark sent once')
  assert.deepEqual(rt.blendState.occlusionMoved, { from: 4, to: 5 }, 'its entries sent again')
  assert.deepEqual(locals(), [2], 'its local box sent again')
  // Moved along, unturned and unscaled: nothing of its turn is taken again.
  m.elements[12] += 3
  moveRootRows(rt, sprite, 2)
  assert.equal(sent.length, 1, 'no mark')
  assert.deepEqual(locals(), [], 'no box')
})

test("a parent's move composing a stretched sprite takes its turn as its own move does", () => {
  const m = world([1, 1, 1]),
    sprite = rootAt(m, MARK_BITS.sprite)
  const { rt, sent, locals } = movedTarget()
  followTurn(rt, sprite, 5)
  sent.length = 0
  locals()
  // The composition writes its world (`composeOnRead`): read through the root's world.
  m.copy(world([10, 10, 1]))
  followTurn(rt, sprite, 5)
  assert.deepEqual(sent, [rootMark(sprite)], 'its mark sent')
  assert.deepEqual(locals(), [5], 'its box noted')
  const plain = rootAt(m, 0)
  followTurn(rt, plain, 6)
  assert.equal(sent.length, 1, 'no other root reads its turn')
})

test("a transparent sprite's world box holds its quad turned, by axis", () => {
  const stretched = world([10, 10, 1])
  const item = (sizeAttenuation: boolean) =>
    ({
      pageBox: Float64Array.from([-0.5, -0.5, -0.5, 0.5, 0.5, 0.5]),
      matrix: stretched,
      surface: { sprite: { rotation: 0, sizeAttenuation } },
      worldBox: new Float64Array(6),
    }) as unknown as BlendGpuItem
  const shrinking = item(true)
  refreshBlendBounds(shrinking)
  // Seen edge-on, its quad reaches 5 along z from its origin at z = 7: its box holds it, and is
  // grown on that axis alone — along x and y its cube already reaches 5.
  const box = shrinking.bounds!
  assert.ok(box[2]! <= 2 && box[5]! >= 12, `along z: ${box[2]}, ${box[5]}`)
  assert.ok(box[0]! >= -1.001 && box[3]! <= 9.001, `along x, its cube's: ${box[0]}, ${box[3]}`)
  const kept = item(false)
  refreshBlendBounds(kept)
  assert.ok(kept.bounds![5]! < 8, 'one kept on screen is never culled by its box: left as it is')
})
