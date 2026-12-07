// A runtime on a real held-frame witness, shared by the noise clock tests.
import { beginNoiseImage, noiseFrame } from './noiseFrame.ts'
import { createFrameHold } from '../revisions.ts'
import { FRAMES_NOT_DRAWN } from '../loop/imageCount.fixture.ts'
import { createTaaFrameState } from '../../post/taa/frameState.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/**
 * A runtime on a real held-frame witness. `image` plays one image as the frame entry does: a revision moves between images when `moves` says so, the hold's decision asks the clock
 * (`quiet`), the frame is drawn (a revision moves while it is when `during` says so) and kept; an image that is held is not kept.
 */
export const session = (
  moves: (frame: number) => boolean = () => false,
  during: (frame: number) => boolean = () => false,
) => {
  const revisions = { scene: 0, view: 0, resources: 0 }
  const hold = createFrameHold(1, 0)
  const run = { frame: 0, images: 0, viewFrames: 0, viewImages: 0, gate: { revisions, hold } }
  const taa = createTaaFrameState(),
    mode = { accumulating: true }
  const gpu = { temporal: { frame: taa } }
  const rt = {
    run,
    gpu,
    context: {},
    surfaceAtlas: undefined,
    lights: undefined,
  } as unknown as WebgpuPagesRuntime
  return {
    rt,
    mode,
    image(frame: number, quiet = false, drawn = true) {
      // The image counted `frame`, the session's frame ahead of it by a loading's frames not drawn.
      run.images = run.viewImages = frame
      run.frame = run.viewFrames = frame + FRAMES_NOT_DRAWN
      if (moves(frame)) revisions.scene++
      const final = beginNoiseImage(rt, quiet, mode.accumulating)
      const phase = noiseFrame(rt)
      if (drawn) {
        taa.stochasticSample++
        if (during(frame)) revisions.resources++
        hold.keep(revisions, 0)
      }
      return { final, phase }
    },
  }
}
export const phasesOf = (world: ReturnType<typeof session>, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, k) => world.image(from + k).phase)
