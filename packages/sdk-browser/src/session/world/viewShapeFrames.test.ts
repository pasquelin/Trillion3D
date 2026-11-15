// A camera that keeps its own shape, frame by frame: the main view placed before each frame once
// the canvas is followed, a view measured again before it is drawn once its camera keeps another
// shape, and `world.raycast` reading its pixels in the picture.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import type { ViewFrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import { createWorldViews } from './views.ts'
import { createGuideSet } from '../../modules/guides/guideSet.ts'
import { createWorldRaycast } from './raycast.ts'
import { Scene } from './scene.ts'
import { runtimeOf, sessionStandIn, type Open } from './runtime.fixture.ts'
import type { Engine } from '../engine/types.ts'
import type { MeasuredWorld } from '../explorer.ts'
import type { RayReach } from '../../api/query/types.ts'

const canvas = { width: 400, height: 200, clientWidth: 200, clientHeight: 100 } as HTMLCanvasElement

test('before each frame, once its canvas is followed, the world places its main view', async () => {
  const { session } = sessionStandIn()
  const order: string[] = []
  Object.assign(session, { followCanvas: () => order.push('canvas') })
  const open = (async () => session) as unknown as Open
  const scene = new Scene(() => Promise.reject(new Error('no loader')))
  const runtime = runtimeOf(
    scene,
    Promise.resolve(),
    (e) => assert.fail(String(e)),
    open,
    () => {},
    undefined,
    {
      placeMain: () => order.push('placed'),
      options: () => ({ manifestUrl: '', interactive: false }),
    },
  )
  scene.add(object.mesh(geometry.box()))
  await runtime.settled()
  order.length = 0
  runtime.beforeFrame()
  assert.deepEqual(order, ['canvas', 'placed'])
})

test('a view is measured again before it is drawn once its camera keeps another shape', async () => {
  const handed: unknown[][] = []
  const camera = new Camera('perspective', { aspect: 1 })
  const views = createWorldViews({
    canvas,
    pixelRatio: 1,
    camera: () => new Camera('perspective'),
    invalidate: () => {},
    guides: () => createGuideSet(),
  })
  views.addView({ viewport: { x: 0, y: 0, width: 100, height: 100 }, camera })
  const metrics = {} as ViewFrameMetrics
  const engine = {
    addView: async () => ({
      render: () => metrics,
      resize: (...args: unknown[]) => void handed.push(args),
      setRenderScale() {},
      setTemporalAntialiasing() {},
      release: async () => {},
    }),
  }
  views.attach({
    engine,
    camera: new Camera('perspective'),
    placeMain() {},
  } as unknown as MeasuredWorld)
  await new Promise((done) => setTimeout(done, 0))
  const square = { x: 0, y: 0, width: 200, height: 200 }
  views.draw(null)
  assert.deepEqual(handed.at(-1), [200, 200, square], 'measured once made')
  const before = handed.length
  views.draw(null)
  assert.equal(handed.length, before, 'nothing moved: not measured again')
  camera.constrainAspectRatio = true
  camera.aspect = 2
  views.draw(null)
  assert.deepEqual(handed.at(-1), [200, 100, { x: 0, y: 50, width: 200, height: 100 }, square])
  camera.constrainAspectRatio = false
  views.draw(null)
  assert.deepEqual(handed.at(-1), [200, 200, square], 'whole again')
})

test('world.raycast reads its pixels in the picture of a camera that keeps its own shape', async () => {
  const camera = new Camera('perspective', { fov: 50, aspect: 4 })
  camera.constrainAspectRatio = true
  const asked: (RayReach | undefined)[] = []
  const engine = {
    castRay: async (_ray: unknown, _filter: unknown, bounds?: RayReach) => (
      asked.push(bounds),
      null
    ),
  } as unknown as Engine
  const raycast = createWorldRaycast(
    () => camera,
    canvas,
    () => null,
    () => engine,
    () => [],
    async () => true,
  )
  await raycast({ x: 100, y: 50 }, { lineThreshold: 0, linePixels: 4 })
  // The picture is 50 CSS pixels high, not the canvas's 100: four pixels span twice the slope.
  const slope = (4 * 2 * Math.tan((25 * Math.PI) / 180)) / 50
  assert.ok(Math.abs(asked[0]!.lineSlope! - slope) < 1e-12, `${asked[0]!.lineSlope}`)
})
