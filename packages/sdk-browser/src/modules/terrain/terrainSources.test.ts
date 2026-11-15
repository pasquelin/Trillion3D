// What streams a terrain's components: the world's streaming sources, as its partitioned models
// stream by them — the views' eyes while the camera is a source (`worldStreamingCameraSource`), and
// each shape of each source the page added that asks the cells activated (`world.partition()`,
// `addSource`), where it stands and as far as it reaches —, read at each frame whether or not the
// eye moved.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import { Group, Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { registerWorld } from '../../session/world/session.ts'
import type { World } from '../../session/world/world.ts'
import type { WorldParts } from '../../session/world/worldParts.ts'
import type { SourceRecord } from '../../geometry/partition/sourceFeed.ts'
import { bareTerrain } from './terrainFrame.fixture.ts'
import { createTerrain } from './terrainCode.ts'
import { stateOf } from './terrain.ts'
import { hills } from './terrain.fixture.ts'

const side = 4 * 32 + 1
const heights = Float32Array.from({ length: side * side }, (_, k) =>
  hills(k % side, Math.floor(k / side)),
)
const options = { components: [4, 4] as [number, number], grain: 32, heights }
const heldRanks = (state: ReturnType<typeof bareTerrain>['state']) =>
  state.held.flatMap((held, rank) => (held ? [rank] : []))

test('a streaming source moving under a still eye loads what it nears and lets go what it left', () => {
  const { terrain, frame, state } = bareTerrain({ ...options, loadingRange: 10 })
  const sources = { views: true, points: [112, 0, 16, 1, 0], count: 1 }
  frame([16, 500, 16], 400, true, undefined, sources)
  assert.deepEqual(heldRanks(state), [0, 3], 'by the eye and by the player')
  // A fixed camera, the player walking on: its components follow it, the eye's stay.
  sources.points = [112, 0, 112, 1, 0]
  frame([16, 500, 16], 400, true, undefined, sources)
  assert.deepEqual(heldRanks(state), [0, 15], 'the player now over component 3,3')
  assert.equal(terrain.levelOf(3, 3) >= 0, true, 'drawn and solid where the player stands')
  assert.ok(state.held[15]!.collider, 'its collision made')
  // A source taken away is a moved one too.
  sources.count = 0
  frame([16, 500, 16], 400, true, undefined, sources)
  assert.deepEqual(heldRanks(state), [0])
  // The camera a source no more: its eye still chooses the levels, holds no component.
  frame([16, 500, 16], 400, true, undefined, {
    views: false,
    points: [112, 0, 112, 1, 0],
    count: 1,
  })
  assert.deepEqual(heldRanks(state), [15], 'the player alone holds')
  // A source reaching a radius of its own, or its range scaled, holds as far.
  const far = { views: false, points: [16, 0, 16, NaN, 80], count: 1 }
  frame([16, 500, 16], 400, true, undefined, far)
  assert.deepEqual(heldRanks(state), [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 12], 'its own 80 m')
  far.points = [16, 0, 16, 3, 0]
  frame([16, 500, 16], 400, true, undefined, far)
  assert.deepEqual(heldRanks(state), [0, 1, 4, 5], 'thrice the range')
})

/** A world stand-in of camera eye `(16, 3, 16)`, whose partition holds `sources` and whose camera
 *  streams while `camera` says so: `frame` runs its hooks as the world does before each frame. */
function sourcedWorld(sources: SourceRecord[], camera: () => boolean) {
  const hooks: ((info: { delta: number; time: number }) => void)[] = []
  const main = new Camera('perspective')
  main.position.set(16, 3, 16)
  const canvas = { width: 800, height: 600, clientWidth: 800, clientHeight: 600 }
  const world = {
    ...{ camera: main, canvas, pixelError: 16, scene: new Group() },
    beforeFrame: (hook: (typeof hooks)[number]) => (hooks.push(hook), () => {}),
    invalidate() {},
  }
  const families = { worldStreaming: { get: () => camera() } }
  const parts = { partition: { revision: 0, sources }, switches: { families } }
  registerWorld(
    world,
    {
      ...{ session: () => null, last: () => null as FrameMetrics | null },
      ...{ awaitPages: async () => {}, views: () => [], mainRect: () => undefined },
      parts: parts as unknown as WorldParts,
    },
    { particles: [] },
  )
  return {
    world: world as unknown as World,
    frame: () => hooks.forEach((hook) => hook({ delta: 0, time: 0 })),
  }
}

test("a world's terrain streams by the world's sources: its page's nodes, its views while the camera is one", () => {
  const player = new Object3D()
  player.position.set(112, 0, 112)
  const record = {
    object: player,
    enabled: true,
    targetState: 'activated',
    shapes: [],
  } as unknown as SourceRecord
  let camera = true
  const { world, frame } = sourcedWorld([record], () => camera)
  const terrain = createTerrain(world, { ...options, loadingRange: 10 })
  const held = () => stateOf(terrain).held.flatMap((h, rank) => (h ? [rank] : []))
  frame()
  assert.deepEqual(held(), [0, 15], "the eye's and the player's")
  // The camera no source: the player alone.
  camera = false
  frame()
  assert.deepEqual(held(), [15])
  // The player's source off: nothing streams.
  Object.assign(record, { enabled: false })
  frame()
  assert.deepEqual(held(), [])
  // On again, its node moved: read at the frame.
  Object.assign(record, { enabled: true })
  player.position.set(16, 0, 112)
  frame()
  assert.deepEqual(held(), [12])
  terrain.dispose()
})

test("a source's shapes stream a terrain where they stand, as far as they reach; one that only loads builds none", () => {
  const player = new Object3D()
  player.position.set(16, 0, 112)
  // A shape a hundred metres ahead of the node, along its forward: over component 3, 3.
  const ahead = { useGridRange: true, rangeScale: 1, radius: 100, sector: false, sectorAngle: 360 }
  const shape = { ...ahead, location: [96, 0, 0] as const, axis: [0, 0, -1] as const }
  const record = { object: player, enabled: true, targetState: 'activated', shapes: [shape] }
  const { world, frame } = sourcedWorld([record as unknown as SourceRecord], () => false)
  const terrain = createTerrain(world, { ...options, loadingRange: 10 })
  const held = () => stateOf(terrain).held.flatMap((h, rank) => (h ? [rank] : []))
  frame()
  assert.deepEqual(held(), [15], 'at the shape, not at the node')
  // Its own radius: twenty metres reach the component beside it too.
  Object.assign(record, { shapes: [{ ...shape, useGridRange: false, radius: 20 }] })
  frame()
  assert.deepEqual(held(), [11, 14, 15])
  // A source that only loads the cells holds no component of a terrain.
  Object.assign(record, { targetState: 'loaded' })
  frame()
  assert.deepEqual(held(), [])
  terrain.dispose()
})
