import type { skyLightSource } from '../../../../../sdk-core/src/modules/sky/skyLight.ts'
import { createCubemapCapture } from './captureCubemap.ts'
import { createSceneCapture } from './captureScene.ts'
import type { CaptureState } from './schedule.ts'
import type { SkyLightTargets } from './targets.ts'

/** The cubes of `targets` read at `layer`, mixed to the other by `blend`, their light carried by
 *  `scale`. */
const cubesOf = (targets: SkyLightTargets, layer: 0 | 1, blend = 0, scale = 1) => ({
  cube: targets.filteredArray,
  cubes: targets.filteredCubes,
  layer,
  mips: targets.mips,
  harmonics: targets.harmonics,
  blend,
  scale,
})

/** What carries the light of a cube whose backdrop was drawn at `captured` to the intensity of now
 *  (`now`): their ratio, 1 where either has none — exact once a cube drawn at it is ready. */
const carried = (captured: number, now: number | undefined) =>
  now !== undefined && captured > 0 ? now / captured : 1

/** What the lighting reads: the filtered cubes as an array, and a view of each as a cube (`cubes`,
 *  the one the fog reads the layer of), with their mips, the layer of the ready one and the
 *  harmonics' buffer — the scale the light's colour carries is its source's
 *  (`skyLightColorScale`), and for a real-time cube the backdrop's intensity of now over the one its
 *  faces were drawn at (`scale`): a drag moves its light in the frame it moves in, as Unreal's
 *  `SkyLight` intensity is applied where the cube is read, its fog and clouds caught up as the next
 *  cube lands —; none before the first frame, and none while a specified cubemap or a scene is not
 *  captured yet, nor while the real-time capture has not once been complete: a cube made and never
 *  drawn into holds no sky. `backdropScale` is the intensity of the backdrop handed now. */
export function readCaptured(
  targets: SkyLightTargets | undefined,
  source: ReturnType<typeof skyLightSource> | undefined,
  state: CaptureState,
  cubemap: ReturnType<typeof createCubemapCapture>,
  scene: ReturnType<typeof createSceneCapture>,
  backdropScale?: number,
) {
  if (!targets) return undefined
  if (source === 'specifiedCubemap')
    return cubemap.done ? cubesOf(targets, cubemap.layer, cubemap.blend) : undefined
  if (source === 'capturedScene') return scene.done ? cubesOf(targets, 0) : undefined
  if (!state.complete) return undefined
  return cubesOf(targets, state.ready, 0, carried(state.scales[state.ready], backdropScale))
}
