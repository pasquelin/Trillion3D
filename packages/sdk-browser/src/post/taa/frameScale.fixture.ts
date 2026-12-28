// A view under a dynamic render scale, entered image by image as the engine does, for the scale
// tests of the temporal pass (`frameScale.test.ts`).
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import { beginTaaFrame } from './frame.ts'
import { type RenderScale } from '../../frame/scale/renderScaleOption.ts'
import { createTaaFrameState } from './frameState.ts'
import { lowered, refreshControl } from '../../frame/scale/scaleFit.fixture.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'

export const DISPLAY = [3456, 2234]
const clock = { now: 0, frame: 0 }
/** A view drawn under the bounds {0.5; 1}, its controller dropped to about 0.6 by a 20 ms frame
 *  at 120 Hz; or under `option`, on `display`. */
export function runtime(option: RenderScale = { min: 0.5, max: 1 }, display = DISPLAY) {
  const scale = refreshControl(option),
    revisions = { scene: 0, view: 0, resources: 0 }
  lowered(scale, 20, clock)
  const rt = {
    gpu: {
      temporal: { frame: createTaaFrameState(), inputs: {} },
      temporalLevel: 'max',
      targetSize: [...display],
      allocatedSize: [...display],
      // Made at the display's size: the most an image is drawn at in them (`renderedSize`).
      allocatedScale: 1,
      displaySize: display,
      colorTexture: {},
      displayTexture: {},
    },
    vis: {},
    setup: { viewport: display },
    views: { active: { scale }, main: { scale }, mainImages: 0 },
    run: {
      diagnostic: 'beauty',
      frame: 0,
      textureConverging: false,
      gate: {
        temporalRevision: 0,
        revisions,
        resourcesChanged: () => void revisions.resources++,
      },
    },
    capture: { capturing: false },
    context: {},
    bounce: { wanted: false },
    lights: {},
  } as unknown as WebgpuPagesRuntime
  return { rt, moving: scale.wanted() }
}

const cam = { viewProjection: IDENTITY_MATRIX4, eye: [0, 0, 0] } as unknown as EngineCamera
/** An image entry on `rt`: a moving one moves the view first; the first image of a view moves. */
export const enter = (rt: WebgpuPagesRuntime, quiet: boolean) => {
  if (!quiet) rt.run.gate.revisions.view++
  beginTaaFrame(rt, cam)
}
