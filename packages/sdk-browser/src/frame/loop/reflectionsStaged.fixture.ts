import { settledRt } from './hold.fixture.ts'
import { atImage } from './imageCount.fixture.ts'
import { defaultReflections } from '../../../../sdk-core/src/contracts/reflectionResolve.ts'

/** A settled runtime whose view keeps its lit image (`keepsLitImage`), one held already, its
 *  reflections' seventh image staged under `settings` with the trace's depth of image
 *  `depthImage` (7: the scene's trace ran in it; another: it did not); its view last changed at
 *  image 261. */
export function reflectionsStagedRt(depthImage: number, settings = defaultReflections()) {
  const rt = settledRt()
  const frame = { image: 7, settings }
  rt.gpu.reflection = { lit: { held: { valid: true } }, frame, depthImage } as never
  Object.assign(rt.vis, { gpuHiz: {} })
  Object.assign(rt.gpu, { hdrTexture: {}, deferred: {} })
  atImage(rt.run, 261)
  rt.run.gate.hold.noise.changedAt = 261
  return { rt, frame }
}
