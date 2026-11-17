import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { askLocalExposure } from '../../post/finish/frame.ts'
import { askChainPrograms } from '../../modules/effects/engine.ts'
import { askDeviceNoise } from './blueNoiseAsk.ts'
import { prepareReserveShadowPipelines } from '../../modules/shadows/engine.ts'
import { beautyImage } from './lit.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'

/** One pass of no light and no material: what its programs are asked with, off the frame. The promises it returns are awaited by the preparation. */
type GlobalPass = (rt: WebgpuPagesRuntime, device: GPUDevice) => unknown

/**
 * THE PASSES THAT DEPEND ON NO LIGHT AND NO MATERIAL, asked once, at the opening of the session, whether a lamp is in the scene yet or not: the
 * local exposure, the effects of the chain, the height fog, the blue noise and the shadow maps' pipelines. The shaders every scene shares are compiled before the first
 * image, as the global shaders of an engine are at its start: the lamp a page adds later finds them ready, and no frame is held for them. The same asks are made by the frame once
 * the image is lit (`askFramePipelines`); an explicit `unlit` view asks none. The tone table's baking is no global pass: every frame entry,
 * the preparation's included, asks it once the lighting is made, an explicit `unlit` view's too (`askToneTable`).
 * The blue noise's file is read beside them, awaited by neither the preparation nor an image
 * (`askDeviceNoise`). The automatic exposure's measure is its module's code's, asked with the pass
 * slots' at each frame entry of the preparation, lit or not yet (`PassSlotCode.ask`).
 */
const GLOBAL_PASSES: readonly GlobalPass[] = [
  askLocalExposure,
  (rt, device) => beautyImage(rt) && askChainPrograms(rt, device),
  (rt) => rt.gpu.deferred?.askFog(),
  askDeviceNoise,
  prepareReserveShadowPipelines,
]

/** Asks every global pass, unless the host asked the unlit view itself; resolves once the compiles the passes returned have settled. */
export async function askGlobalPasses(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (rt.lights.store.unlitAsked) return
  const compiling: Promise<unknown>[] = []
  for (const ask of GLOBAL_PASSES) {
    const made = ask(rt, device)
    if (made instanceof Promise) compiling.push(made)
    else if (Array.isArray(made)) appendAll(compiling, made as Promise<unknown>[])
  }
  await Promise.allSettled(compiling)
}
