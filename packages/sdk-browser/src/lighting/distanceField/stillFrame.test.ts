// An image after which no root was written reads none of them, through the frame's own wiring; a write through any home of what
// they say is read at the next image, the record written as a poll of every image would have written it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { MeshDistanceField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { worldMoved } from '../../geometry/selection/rootWorld.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { createShadowMobility } from '../shadows/casters/mobility.ts'
import { settleRoot } from '../../placement/hidden.ts'
import { markCasting, SHADOWLESS_ROOT } from '../../visibility/shader/castingMark.ts'
import type { ClusterRoot } from '../../geometry/selection/types.ts'
import { disposeDistanceFields, encodeDistanceFields } from './frame.ts'

const mip = (dims: number[]) => ({
  indirectionSize: dims,
  distanceScale: 1,
  distanceBias: 0,
  volumeToVirtualUvScale: [1, 1, 1],
  volumeToVirtualUvAdd: [0, 0, 0],
  brickCount: 0,
  indirection: new Uint32Array(dims[0] * dims[1] * dims[2]).fill(0xffffffff),
  bricks: new Uint8Array(0),
})

const field = {
  mesh: 0,
  hlodCell: false,
  tile: 0,
  mostlyTwoSided: false,
  min: [-1, -1, -1],
  max: [1, 1, 1],
  mips: [mip([1, 1, 1]), mip([1, 2, 1]), mip([2, 2, 1])],
} as unknown as MeshDistanceField

/** The frame's own wiring over `count` placements on the fake device: an image, and how many times it asked whether one moves. */
function rig(count: number) {
  const gpu = fakeDevice()
  const mobility = createShadowMobility()
  const asked = { now: 0 }
  const moves = mobility.moves
  mobility.moves = (rank: number) => (asked.now++, moves(rank))
  const roots = Array.from({ length: count }, (_, k) => {
    const elements = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, k * 10, 0, 0, 1])
    return { mesh: 0, pages: [], world: { elements }, worldAt: 0 } as unknown as ClusterRoot<never>
  })
  mobility.ensure(count, (rank) => roots[rank].world.elements)
  const main = {}
  const rt = {
    views: { active: main, main },
    context: { distanceFields: [field] },
    layout: { selectionRoots: roots },
    lights: { mobility },
    run: { frame: 0 },
    diag: { diagnosticFailure: () => undefined },
  } as unknown as WebgpuPagesRuntime
  const cam = { eye: [0, 0, 0] } as unknown as EngineCamera
  const image = async () => {
    encodeDistanceFields(rt, gpu.device, gpu.device.createCommandEncoder(), cam, undefined)
    await 0
  }
  return { gpu, mobility, asked, roots, rt, image }
}

/** The images until the scene's pipelines are made and the first placements written, nothing left to read. */
async function settled(count: number) {
  const seen = rig(count)
  for (let k = 0; k < 4; k++) await seen.image()
  seen.asked.now = 0
  return seen
}

/** How many placements the next image asks about. */
async function next(seen: Awaited<ReturnType<typeof settled>>) {
  seen.asked.now = 0
  await seen.image()
  return seen.asked.now
}

test('a still image asks nothing of the placements, and each write brings one image that does', async (t) => {
  const seen = await settled(3)
  t.after(() => disposeDistanceFields(seen.rt))
  const [root] = seen.roots
  assert.ok(seen.rt.distanceFields?.scene.meshes.count === 3, 'placed')
  assert.equal(await next(seen), 0, 'still')
  assert.equal(await next(seen), 0, 'still again')
  worldMoved(root)
  assert.equal(await next(seen), 3, 'a world moved')
  assert.equal(await next(seen), 0)
  markCasting(root, SHADOWLESS_ROOT)
  assert.equal(await next(seen), 3, 'a mark')
  assert.equal(await next(seen), 0)
  root.hidden = true
  settleRoot(root, 0)
  assert.equal(await next(seen), 1, 'parked')
  assert.equal(await next(seen), 0)
  seen.mobility.move(1, seen.roots[1].world.elements, true)
  assert.equal(await next(seen), 1, 'one begins to move')
  assert.equal(await next(seen), 0)
})

test('a placement written in a still run is the one a poll would have left: the world read at its version alone', async (t) => {
  const seen = await settled(2)
  t.after(() => disposeDistanceFields(seen.rt))
  const placed = seen.rt.distanceFields!.scene.meshes.placements[0]
  const before = placed.box[0]
  const elements = placed.root.world.elements as Float64Array
  elements[12] += 7
  await seen.image()
  assert.equal(placed.box[0], before, 'written with no new version: unread, as before')
  worldMoved(placed.root as { worldAt?: number })
  await seen.image()
  assert.equal(placed.box[0], before + 700, 'its version moved')
})

test('a write among many brings an image that asks of the placement it names alone', async (t) => {
  const seen = await settled(16)
  t.after(() => disposeDistanceFields(seen.rt))
  worldMoved(seen.roots[3], 3)
  assert.equal(await next(seen), 1)
  assert.equal(await next(seen), 0)
  worldMoved(seen.roots[3])
  assert.equal(await next(seen), 16, 'one that names no rank asks of them all')
})
