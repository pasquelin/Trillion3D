import type { skyLightSource } from '../../../../../sdk-core/src/modules/sky/skyLight.ts'
import { createCubemapCapture } from './captureCubemap.ts'
import { createSceneCapture } from './captureScene.ts'
import type { createBackdropCapture } from './captureBackdrop.ts'
import type { CaptureState } from './schedule.ts'
import type { SkyLightTargets } from './targets.ts'

/** The cubes of `targets` read at `layer`, mixed to the other by `blend`. */
const cubesOf = (targets: SkyLightTargets, layer: 0 | 1, blend = 0) => ({
  cube: targets.filteredArray,
  cubes: targets.filteredCubes,
  layer,
  mips: targets.mips,
  harmonics: targets.harmonics,
  blend,
})

/** What the lighting reads: the filtered cubes as an array, and a view of each as a cube (`cubes`,
 *  the one the fog reads the layer of), with their mips, the layer of the ready one and the
 *  harmonics' buffer — the scale the light's colour carries is its source's
 *  (`skyLightColorScale`) —; none before the first frame, and none while a specified cubemap, a
 *  backdrop or a scene is not captured yet, nor while the real-time capture has not once been
 *  complete: a cube made and never drawn into holds no sky. */
export function readCaptured(
  targets: SkyLightTargets | undefined,
  source: ReturnType<typeof skyLightSource> | undefined,
  state: CaptureState,
  cubemap: ReturnType<typeof createCubemapCapture>,
  scene: ReturnType<typeof createSceneCapture>,
  backdrop: ReturnType<typeof createBackdropCapture>,
) {
  if (!targets) return undefined
  if (source === 'specifiedCubemap')
    return cubemap.done ? cubesOf(targets, cubemap.layer, cubemap.blend) : undefined
  if (source === 'capturedScene') return scene.done ? cubesOf(targets, 0) : undefined
  if (source === 'backdrop') return backdrop.done ? cubesOf(targets, backdrop.ready) : undefined
  return state.complete ? cubesOf(targets, state.ready) : undefined
}
