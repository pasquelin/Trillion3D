// The first-person self shadow of the projection (`../../firstPerson/selfShadow.ts`): which lights give it this image, and how the local lights' is taken
// into the masks the projection reads.
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import type { ShadowValues } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import {
  firstPersonLocalSelfShadowOn,
  firstPersonSelfShadowOn,
} from '../../firstPerson/selfShadow.ts'
import {
  encodeLocalSelfShadows,
  localLightsReachFirstPerson,
  type LocalSelfShadow,
} from '../../firstPerson/selfShadowLocal.ts'
import type { PerLightInputs } from '../projection/perLightPass.ts'
import type { VsmProjectionLight } from '../projection/projectionPass.ts'
import { sunCount } from '../../../../lighting/shadows/vsm/projection/projectionView.ts'
import { rankOf } from './vsmLightRank.ts'
import type { VsmFrame } from './vsmProject.ts'

/** Which kinds of light give the first-person objects a self shadow this image. The textures of the feature are not let go here: their keeping windows (`keepFirstPersonSelfShadow`, once an image of the view) let them go after a run of images without an ask, so a toggle for an image keeps them. */
export function selfShadowLights(
  rt: WebgpuPagesRuntime,
  shadows: ShadowValues,
  lights: readonly VsmProjectionLight[],
) {
  const suns = sunCount(lights)
  const given = {
    suns: suns > 0 && firstPersonSelfShadowOn(rt, shadows),
    // Only a local light that reaches the first-person objects gets a self shadow: the masks stand held, the capsule layers unmade, where none does.
    locals:
      lights.length > suns &&
      firstPersonLocalSelfShadowOn(rt, shadows) &&
      localLightsReachFirstPerson(rt, lights, suns),
  }
  return given
}

/** The local lights' self shadow on the one-pass path, taken into the capsule layers the projection reads, a view each light of the frame (`capsuleLocalLayers`). */
export function encodeOnePassLocalSelfShadow(
  frame: VsmFrame,
  encoder: GPUCommandEncoder,
  lights: readonly VsmProjectionLight[],
  layers: readonly GPUTextureView[],
  views: readonly GPUTextureView[],
) {
  const jobs: LocalSelfShadow[] = []
  for (let k = sunCount(lights); k < Math.min(lights.length, layers.length); k++) {
    const rank = rankOf(frame, k)
    if (rank >= 0) jobs.push({ light: lights[k]!, rank, target: layers[k]!, format: 'r8unorm' })
  }
  encodeLocalSelfShadows(frame.rt, encoder, frame.vsm.state.maps.shadows, jobs, views)
}

/** The local lights' self shadow on the per-light path, as the callback a light's projection takes (`PerLightInputs.afterMask`): taken into the light's layer of
 *  the mask over the pixels the light reaches. */
export function perLightSelfShadow(
  frame: VsmFrame,
  lights: readonly VsmProjectionLight[],
  views: readonly GPUTextureView[],
): PerLightInputs['afterMask'] {
  const held = selfShadowOf(frame)
  held.lights = lights
  held.views = views
  return held.run
}

/** What a frame's lights' layers take of the self shadow (`perLightSelfShadow`), this frame's: its
 *  lights and views written over at each frame, a light's job one record in a list of one, its
 *  callback made with it — where each frame made a closure, and each light a job and its list. */
interface SelfShadowLayers {
  lights: readonly VsmProjectionLight[]
  views: readonly GPUTextureView[]
  readonly jobs: [LocalSelfShadow]
  readonly run: NonNullable<PerLightInputs['afterMask']>
}

const selfShadows = new WeakMap<VsmFrame, SelfShadowLayers>()

function selfShadowOf(frame: VsmFrame) {
  let held = selfShadows.get(frame)
  if (held) return held
  const made: SelfShadowLayers = {
    lights: [],
    views: [],
    jobs: [{ light: undefined as never, rank: 0, target: undefined as never, format: 'rgba8unorm' }],
    run: (encoder, light, layer, rect) => {
      const k = made.lights.indexOf(light)
      if (k < 0) return
      const rank = rankOf(frame, k)
      if (rank < 0) return
      const job = made.jobs[0]
      job.light = light
      job.rank = rank
      job.target = layer
      encodeLocalSelfShadows(frame.rt, encoder, frame.vsm.state.maps.shadows, made.jobs, made.views, rect)
      // Nothing of the light named past its draw.
      job.light = undefined as never
      job.target = undefined as never
    },
  }
  selfShadows.set(frame, (held = made))
  return held
}
