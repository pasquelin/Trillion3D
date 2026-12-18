// A settled runtime whose last image staged the reflections, for the hold tests that read what a
// view owes the histories its traces keep (`holdReflections.test.ts`, `holdScreenTraces.test.ts`).
import { settledRt } from './hold.fixture.ts'
import { atImage } from './imageCount.fixture.ts'
import { defaultReflections } from '../../../../sdk-core/src/contracts/reflectionResolve.ts'

/** A settled runtime whose view keeps its lit image (`keepsLitImage`), one held already, its last
 *  image staged as the reflections' seventh under `settings` — the scene's trace run in it where
 *  `traced` (the rank of the trace's depth that image's), else not (its depth the image before) —;
 *  its view last changed at image 261. */
export function reflectionsStagedRt(traced: boolean, settings = defaultReflections()) {
  const rt = settledRt()
  const frame = { image: 7, settings }
  const depthImage = traced ? frame.image : frame.image - 1
  rt.gpu.reflection = { lit: { held: { valid: true } }, frame, depthImage } as never
  Object.assign(rt.vis, { gpuHiz: {} })
  Object.assign(rt.gpu, { hdrTexture: {}, deferred: {} })
  atImage(rt.run, 261)
  rt.run.gate.hold.noise.changedAt = 261
  return { rt, frame }
}
