// The blades' vectors on the tests' device (`bladesFrame.ts`): one texture a view handed to the velocity
// stage, a view's blades measured from its own image before, a view that sows nothing standing.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { bladeDrawPrograms, GRASS_BLADES_DRAW_PASS } from './bladePass.ts'
import { windSpeed } from './bladesFrameKit.fixture.ts'
import { commandArgs } from '../../../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import {
  bladesMoveBySelf,
  bladesViewWindOf,
  encodeBlades,
  releaseBladesOfView,
} from './bladesFrame.ts'
import { camera, grassOn, nextImage, ready, session } from './bladesFrame.fixture.ts'
import { destroyRetired } from '../../../../gpu/core/frameRetire.ts'
import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import { beginCamera, NEVER_SEEN } from '../../../../frame/backend/state/previousCamera.ts'
import { WIND, WIND_STATE } from '../../../../scene/wind/windWgsl.ts'

/** The next image of the view `rt` draws, its camera `cam` begun as the image's lighting begins it
 *  (`beginCamera`), the world's image moved on `seconds` of its clock. */
function cameraImage(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  clock: Float64Array,
  seconds = 1 / 60,
) {
  ;(rt.run as { frame: number }).frame++
  clock[0] += seconds
  nextImage(rt)
  beginCamera(rt, cam)
}

/** A velocity stage that records the vectors the blades hand it, its history's last image `seen`. */
function velocityStage(rt: WebgpuPagesRuntime) {
  const handed: (GPUTextureView | undefined)[] = []
  const velocity = {
    active: true,
    frame: { seen: NEVER_SEEN },
    drawGrass: (view: GPUTextureView) => void handed.push(view),
    /** The history keeps the image just drawn, as the stage's measure keeps it (`keepImage`). */
    keep() {
      velocity.frame.seen = (rt.run as { images: number }).images
    },
  }
  ;(rt.gpu as { velocity?: object }).velocity = velocity
  return { velocity, handed }
}

// The blades' own vectors: one texture a view, the surfaces' size, made by its first image and
// drawn into by every image after, handed to the velocity stage where a pass reads the vectors
// (`Velocity.drawGrass`) and its history holds the camera of the image before — the very camera the
// stage measures by —; none where no pass reads them, none with no camera seen; given back with the view.
test("the blades' vectors are one texture a view, handed to the velocity stage, given back with the view", async () => {
  const { store } = grassOn()
  const { fake, device, rt, clock } = session(store)
  await ready(device)
  const { velocity, handed } = velocityStage(rt)
  const vectors = () =>
    fake.textures.filter(({ label }) => label === 'Trillion3D grass blades vectors')
  const cam = camera()
  cameraImage(rt, cam, clock)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  velocity.keep()
  assert.equal(vectors().length, 1)
  assert.deepEqual(
    [vectors()[0]!.width, vectors()[0]!.height, vectors()[0]!.format],
    [64, 48, 'r32uint'],
  )
  assert.equal(handed.length, 0, 'the first image: no camera before it, no vector')
  cameraImage(rt, cam, clock)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  velocity.keep()
  const draw = fake.passes.findLast(({ label }) => label === GRASS_BLADES_DRAW_PASS)!
  assert.equal(handed.length, 1)
  assert.equal(draw.colors[4]?.view, handed[0], 'the stage reads what the raster drew')
  assert.equal(vectors().length, 1, 'made once')
  // A history that skipped an image holds a camera no one kept: no vector.
  velocity.frame.seen -= 1
  cameraImage(rt, cam, clock)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  velocity.keep()
  assert.equal(handed.length, 1, 'no camera seen: none handed')
  velocity.active = false
  cameraImage(rt, cam, clock)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(handed.length, 1, 'no pass reads the vectors: none handed')
  releaseBladesOfView(rt.gpu)
  destroyRetired(device)
  assert.ok(fake.destroyed.includes(vectors()[0]!), 'given back with the view')
})

// A view's blades are bent by the wind of the world's image now and of the view's own image before:
// a view drawn one image of the world in three measures its blades' motion over the three, not over
// the world's last; drawn again within one image of the world, they stood.
test('a view drawn one image in several measures its blades from its own image before', async () => {
  const { store } = grassOn()
  const { device, rt, clock } = session(store)
  await ready(device)
  const cam = camera()
  const wind = () => bladesViewWindOf(rt.gpu)!
  const { now, prev } = WIND.at,
    n = WIND_STATE.words
  cameraImage(rt, cam, clock)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  const seen = wind().slice(now, now + n)
  // Two images of the world the view does not draw.
  for (let k = 0; k < 2; k++) {
    clock[0] += 1 / 60
    nextImage(rt)
  }
  cameraImage(rt, cam, clock)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.deepEqual([...wind().slice(prev, prev + n)], [...seen], "the view's own image before")
  assert.equal(bladesMoveBySelf(rt), true, 'the wind moved them since')
  // A new image of the view drawn within the same image of the world: they stood.
  const run = rt.run as { frame: number; images: number; viewImages: number }
  run.frame++
  run.images++
  run.viewImages++
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.deepEqual(
    [...wind().slice(prev, prev + n)],
    [...wind().slice(now, now + n)],
    'the same image of the world',
  )
  assert.equal(bladesMoveBySelf(rt), false, 'nothing moved since')
})

// The blades of a view move by themselves only where the view sowed some at its image: a view
// that sows none — its surfaces made with no thin layer — stands, whatever the wind does.
test('a view that sows no blade stands while the wind blows', async () => {
  const { store } = grassOn()
  const { device, rt, clock } = session(store)
  await ready(device)
  const cam = camera()
  cameraImage(rt, cam, clock)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  cameraImage(rt, cam, clock)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(bladesMoveBySelf(rt), true, 'sown in the wind')
  ;(rt.gpu.surfaces as { hasSubsurface: boolean }).hasSubsurface = false
  cameraImage(rt, cam, clock)
  assert.equal(encodeBlades(rt, device, device.createCommandEncoder(), cam), 0)
  assert.equal(bladesMoveBySelf(rt), false, 'nothing sown: nothing moves')
})

// Where neither the wind nor the push field moved since the image before, every blade's tilts before
// are its tilts now to the bit (`bladeTiltThen`, `bladeMotion.test.ts`), so its vector is 0 — the word
// the velocity stage's patch leaves alone (`grassVelocity`) —: the raster draws no vector, clears
// none and hands none; where they move, the vectors are drawn again; while the pipelines without
// vectors compile, those with them draw, the same image.
test('a view whose wind and push field stand draws no vector, clears none and hands none', async () => {
  const { store } = grassOn()
  const { fake, device, rt, clock } = session(store)
  await ready(device)
  const { velocity, handed } = velocityStage(rt)
  windSpeed(rt, 0)
  const cam = camera()
  const drawPass = () => fake.passes.findLast(({ label }) => label === GRASS_BLADES_DRAW_PASS)!
  const image = () => {
    cameraImage(rt, cam, clock)
    encodeBlades(rt, device, device.createCommandEncoder(), cam)
    velocity.keep()
  }
  image()
  image()
  assert.equal(drawPass().formats[4], 'r32uint', 'still compiling: the vectors drawn as before')
  assert.equal(handed.length, 1)
  await Promise.all(bladeDrawPrograms(device).stillRanges.map((p) => p.prepare()))
  image()
  const still = drawPass()
  assert.deepEqual(still.formats, ['rgba16float', 'rgba16float', 'r32uint', 'rgba16float', ''])
  assert.ok(!still.colors[4], 'no vectors bound, none cleared')
  assert.equal(handed.length, 1, 'none handed')
  const labels = commandArgs(still.commands, 'setPipeline').map(
    ([p]) => (p as { label?: string }).label,
  )
  assert.ok(labels.every((label) => String(label).endsWith(' still')))
  // The wind rises: the vectors drawn and handed again.
  windSpeed(rt, 3)
  image()
  image()
  assert.equal(drawPass().formats[4], 'r32uint')
  assert.equal(drawPass().colors[4]?.loadOp, 'clear')
  assert.equal(handed.length, 3)
  releaseBladesOfView(rt.gpu)
})
