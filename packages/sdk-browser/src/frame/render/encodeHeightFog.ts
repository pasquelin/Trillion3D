import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { litImageShown } from '../prepare/lit.ts'
import { sceneShownFog } from './fogSettings.ts'
import { fogHoldout } from '../prepare/alphaHoldout.ts'
import { mistStands } from './loadingMist.ts'

/** Whether the image shows a fog — the scene's, height or distance —, an atmosphere (`air`, whose haze
 *  lies over the surfaces), or a fog sphere; the unlit view and the views that paint raw values
 *  show none. */
export const fogLays = (rt: WebgpuPagesRuntime, air: boolean) => !!fogTarget(rt, air)

/** What the fog is laid with and onto where the image shows one (`fogLays`): the deferred lighting and the lit image. */
function fogTarget(rt: WebgpuPagesRuntime, air: boolean) {
  const { gpu, lights } = rt
  const { deferred, hdrView } = gpu
  if (!deferred?.usesContract || !hdrView || !litImageShown(rt)) return undefined
  const mist = mistStands(rt)
  const fog = air || !!lights.store.environment?.fog || (gpu.fogSphere?.plan.count ?? 0) > 0
  return fog || mist ? { deferred, hdrView, mist } : undefined
}

/**
 * THE FOG OVER THE LIT IMAGE, laid by its own pass once the lights and the sky are in it
 * (`../../lighting/fog/fogPass.ts`): over the surfaces, and over the pixels no surface drew where no
 * atmosphere draws a sky, where the image shows one (`fogLays`), or while the loading mist stands
 * (`mistStands`): by the pass's mist program then, by its own once the world has loaded.
 */
export function encodeHeightFog(rt: WebgpuPagesRuntime, encoder: GPUCommandEncoder, air: boolean) {
  const target = fogTarget(rt, air)
  if (!target) return
  // A height fog that holds its light out punches a hole in the alpha (`SceneHeightFog.holdout`).
  const holdout = fogHoldout(rt, sceneShownFog(rt))
  target.deferred.fog(encoder, target.hdrView, holdout, target.mist)
}
