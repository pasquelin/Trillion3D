// A runtime of the state the reference capture's stand reads (`referenceStand.ts`), and the samples' mean as it lends it: what
// its tests stand, sample and release.
import { FRAMES_NOT_DRAWN } from '../loop/imageCount.fixture.ts'
import { createCadence } from '../../diagnostic/time/gpu/cadence.ts'
import { NO_OVERRIDES } from '../backend/state/viewOverrides.ts'
import { createFrameHold } from '../revisions.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** The samples' mean as the stand lends it (`createReferenceMean`): the lit image as it is, its
 *  destruction counted in `destroyed`. */
export const destroyed: unknown[] = []
export const meanOf = async () => {
  const mean = {
    add: (_: GPUCommandEncoder, lit: GPUTextureView) => lit,
    destroy: () => void destroyed.push(mean),
  }
  return mean
}

/** A runtime of the state the stand reads: its main view's render-scale bounds `bounds` (at 1 by default), the scale the
 *  page asked `scale` (none by default), its temporal antialiasing at `level` (off by default), its last image drawn at
 *  scale 1, its targets 8 × 4, lit (`beauty`) and drawn by no capture. */
export function runtime(bounds = { auto: false, min: 1, max: 1 }, scale?: unknown, level = 'off') {
  const asked: unknown[] = [],
    jumps: unknown[] = [],
    broken: number[] = [],
    cuts: number[] = [],
    restarts: string[] = []
  const control = {
    bounds,
    asked: scale,
    // The last image drawn at 1; the bounds follow a fixed scale asked, as the view's own do, else stay those it was made at.
    drawn: 1,
    set: (next: unknown) =>
      void (asked.push(next),
      (control.asked = next),
      (control.bounds = typeof next === 'number' ? { auto: false, min: next, max: next } : bounds)),
  }
  const main = { scale: control, overrides: NO_OVERRIDES }
  const rt = {
    views: { main, active: main },
    run: {
      // 41 images counted, the frame ahead of them by a loading's frames not drawn.
      images: 41,
      frame: 41 + FRAMES_NOT_DRAWN,
      viewImages: 41,
      viewFrames: 41 + FRAMES_NOT_DRAWN,
      diagnostic: 'beauty',
      gate: {
        hold: createFrameHold(1, 0),
        temporalRevision: 7,
        resourcesChanged() {},
        // The view cut, told at the noise clock's anchor then.
        cutView: () => void cuts.push(rt.run.gate.hold.noise.anchor),
        breakView: (cause: number) => void broken.push(cause),
      },
    },
    capabilities: { unsupported: [] },
    capture: { capturing: false },
    context: { worldImageClock: true },
    bounce: { anew: false },
    distanceFields: { scene: { field: { restart: () => void restarts.push('field') } } },
    gpu: {
      temporalLevel: level,
      targetSize: [8, 4],
      exposure: { jumpNext: (...args: unknown[]) => void jumps.push(args) },
    },
    timing: { forced: createCadence() },
  }
  return { rt: rt as unknown as WebgpuPagesRuntime, main, asked, jumps, broken, cuts, restarts }
}
