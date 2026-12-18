// The light begins at a session's image, and each view's noise counts from it in its own images
// (`run.viewImages`): the view that draws the image the light begins on counts 0, 1, 2, … from it,
// and a view drawn beside it counts from 0 at its own first lit image — the images the other
// views drew in between none of its own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { beginLighting } from '../../lighting/surfaceAtlas/lighting/beginLighting.ts'
import { beginNoiseImage, noiseFrame } from './noiseFrame.ts'
import { createFrameHold } from '../revisions.ts'
import { createTaaFrameState } from '../../post/taa/frameState.ts'
import { imageCounted, sessionRun } from '../loop/imageCount.fixture.ts'
import type { SurfaceLightingState } from '../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

// Mutant: the view's start of the light taken as the session's images since it began off the
// view's (`run.viewImages - (run.images - start)`), red — the images the side view drew in between
// are taken off the main view's, which skips a phase after the light began.
test('the view that begins the light counts its noise 0, 1, 2, 3 from it, and a view beside it from 0', () => {
  const revisions = { scene: 0, view: 0, resources: 0 }
  const lighting = { begun: false } as SurfaceLightingState
  /** One view's own: its hold and noise's clock, its images, its temporal sequence. */
  const view = () => ({
    hold: createFrameHold(1, 0),
    images: 0,
    temporal: { frame: createTaaFrameState() },
  })
  const views = [view(), view()]
  const run = { ...sessionRun(), textureConverging: false }
  const rt = {
    run: Object.assign(run, { gate: { revisions, hold: views[0]!.hold } }),
    lights: {
      buffer: {},
      store: { shadowedSuns: 0, shadowedLocals: 0, unlit: false, count: 0 },
      pagedShadow: undefined,
      pagedShadowRefusal: false,
    },
    vis: {},
    context: {},
    gpu: {},
    surfaceAtlas: { lighting },
  } as unknown as WebgpuPagesRuntime
  const noise: number[][] = [[], []]
  /** View `at` drawn: its hold decides, its passes light (the light begun at `begins`) and read the
   *  noise, then its images and the session's move on. */
  const image = (at: number, begins = false) => {
    const own = views[at]!
    rt.run.gate.hold = own.hold
    Object.assign(rt.gpu, { temporal: own.temporal })
    run.viewFrames = run.viewImages = own.images
    beginNoiseImage(rt, false, true)
    if (begins) beginLighting(rt, lighting)
    if (lighting.begun) noise[at]!.push(noiseFrame(rt))
    own.temporal.frame.stochasticSample++
    own.hold.keep(revisions, 0)
    imageCounted(run)
    own.images = run.viewImages
  }
  for (let k = 0; k < 3; k++) image(k % 2)
  image(1, true)
  for (let k = 0; k < 6; k++) image(k % 2)
  assert.deepEqual(noise[1], [0, 1, 2, 3], 'the view that began the light')
  assert.deepEqual(noise[0], [0, 1, 2], 'the view beside, from its first lit image')
})
