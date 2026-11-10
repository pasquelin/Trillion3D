// A terrain in a world of several views: each component drawn at the finest level any view asks,
// at the zoom the engine draws each with, and held near every view's eye.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Camera } from '../../../sdk-core/src/world/camera/camera.ts'
import { Group } from '../../../sdk-core/src/world/object/object3d.ts'
import { overscannedZoom, perspectiveSlope } from '../../../math/src/projection/camera.ts'
import { registerWorld } from '../session/world/session.ts'
import type { World } from '../session/world/world.ts'
import { createTerrain } from './terrainCode.ts'
import { stateOf, type TerrainOptions } from './terrain.ts'
import { lodScale } from './lod.ts'
import { hills } from './terrain.fixture.ts'

const side = 4 * 32 + 1
const heights = Float32Array.from({ length: side * side }, (_, k) =>
  hills(k % side, Math.floor(k / side)),
)
const options: TerrainOptions = { components: [4, 4], grain: 32, heights }

/** A world stand-in drawing its main camera over its canvas and `views` beside it; `frame` runs
 *  its frame hooks as the world does before each frame. */
function viewedWorld(main: Camera, views: { camera: Camera; viewport?: object }[]) {
  const hooks: ((info: { delta: number; time: number }) => void)[] = []
  const canvas = { width: 800, height: 600, clientWidth: 800, clientHeight: 600 }
  const world = {
    camera: main,
    canvas,
    pixelError: 16,
    scene: new Group(),
    beforeFrame: (hook: (typeof hooks)[number]) => (hooks.push(hook), () => {}),
    invalidate() {},
  }
  const sights = views.map((view) => ({ canvas, viewport: undefined, ...view }))
  const access = {
    session: () => null,
    last: () => null,
    awaitPages: async () => {},
    views: () => sights,
    mainRect: () => undefined,
  }
  registerWorld(world, access, { particles: [] })
  const frame = () => hooks.forEach((hook) => hook({ delta: 0, time: 0 }))
  return { world: world as unknown as World, frame }
}

const cameraAt = (x: number, y: number, z: number) => {
  const camera = new Camera('perspective')
  camera.position.set(x, y, z)
  return camera
}

test('a second view near a component draws it at its finest, far from the main eye', () => {
  const near = cameraAt(112, 3, 112)
  const { world, frame } = viewedWorld(cameraAt(16, 3, 16), [{ camera: near }])
  const terrain = createTerrain(world, options)
  frame()
  assert.equal(terrain.levelOf(0, 0), 0, 'under the main eye')
  assert.equal(terrain.levelOf(3, 3), 0, 'under the second view')
  // The second view goes away from it: the main view alone decides again.
  near.position.set(16, 3, 16)
  frame()
  assert.ok(terrain.levelOf(3, 3) > 0, `far from both: level ${terrain.levelOf(3, 3)}`)
  terrain.dispose()
})

test("every view's eye is a streaming source", () => {
  const { world, frame } = viewedWorld(cameraAt(16, 3, 16), [{ camera: cameraAt(112, 3, 112) }])
  const terrain = createTerrain(world, { ...options, loadingRange: 10 })
  frame()
  const held = stateOf(terrain).held.flatMap((h, rank) => (h ? [rank] : []))
  assert.deepEqual(held, [0, 15])
  terrain.dispose()
})

test('a view is measured at the zoom the engine draws it with, its overscan included', () => {
  const near = cameraAt(112, 3, 112)
  near.zoom = 2
  near.overscan = 0.5
  const { world, frame } = viewedWorld(cameraAt(16, 3, 16), [{ camera: near }])
  const terrain = createTerrain(world, options)
  frame()
  // The second view's scale, after the main one's five numbers (`TerrainState.views`).
  const scale = () => stateOf(terrain).views[5 + 1]
  assert.equal(scale(), lodScale(600, perspectiveSlope(near.fov, overscannedZoom(2, 0.5)), 16))
  const levels = stateOf(terrain).held.map((held) => held!.level)
  near.overscan = 0
  frame()
  assert.equal(scale(), lodScale(600, perspectiveSlope(near.fov, 2), 16))
  const unscanned = stateOf(terrain).held.map((held) => held!.level)
  assert.ok(
    levels.some((level, rank) => level > unscanned[rank]),
    'coarser levels while it draws wider',
  )
  terrain.dispose()
})
