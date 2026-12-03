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
import type { PagedShadowProjectionLight } from '../projection/projectionPass.ts'
import { sunCount } from '../../../../lighting/shadows/pagedShadow/projection/projectionView.ts'
import { rankOf } from './pagedShadowLightRank.ts'
import type { PagedShadowFrame } from './pagedShadowProject.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'

/** Which kinds of light give the first-person objects a self shadow this image (`selfShadowLights`), the one record every image
 *  writes in place. */
const given = frameRecord({ suns: false, locals: false })

/** Which kinds of light give the first-person objects a self shadow this image, written in place (`given`). The textures of the feature are not let go here: their keeping windows (`keepFirstPersonSelfShadow`, once an image of the view) let them go after a run of images without an ask, so a toggle for an image keeps them. */
export function selfShadowLights(
  rt: WebgpuPagesRuntime,
  shadows: ShadowValues,
  lights: readonly PagedShadowProjectionLight[],
): { readonly suns: boolean; readonly locals: boolean } {
  const suns = sunCount(lights)
  given.suns = suns > 0 && firstPersonSelfShadowOn(rt, shadows)
  // Only a local light that reaches the first-person objects gets a self shadow: the masks stand held, the capsule layers unmade, where none does.
  given.locals =
    lights.length > suns &&
    firstPersonLocalSelfShadowOn(rt, shadows) &&
    localLightsReachFirstPerson(rt, lights, suns)
  return given
}

/** The one-pass path's local lights given a self shadow this image (`encodeOnePassLocalSelfShadow`): records kept once made and
 *  written in place, the list cut to the image's count. */
const onePassLocals: LocalSelfShadow[] = frameRecord([])

/** The local lights' self shadow on the one-pass path, taken into the capsule layers the projection reads, a view each light of
 *  the frame (`capsuleLocalLayers`). Its jobs are kept records written in place (`onePassLocals`), their lights and layers named by
 *  none past the call. */
export function encodeOnePassLocalSelfShadow(
  frame: PagedShadowFrame,
  encoder: GPUCommandEncoder,
  lights: readonly PagedShadowProjectionLight[],
  layers: readonly GPUTextureView[],
  views: readonly GPUTextureView[],
) {
  const jobs = onePassLocals
  let count = 0
  for (let k = sunCount(lights); k < Math.min(lights.length, layers.length); k++) {
    const rank = rankOf(frame, k)
    if (rank < 0) continue
    const job = (jobs[count++] ??= {
      light: undefined as never,
      rank: 0,
      target: undefined as never,
      format: 'r8unorm',
    })
    job.light = lights[k]!
    job.rank = rank
    job.target = layers[k]!
  }
  if (jobs.length !== count) jobs.length = count
  encodeLocalSelfShadows(frame.rt, encoder, frame.pagedShadow.state.maps.shadows, jobs, views)
  for (let k = 0; k < count; k++) {
    const job = jobs[k]!
    job.light = job.target = undefined as never
  }
}

/** The local lights' self shadow on the per-light path, as the callback a light's projection takes (`PerLightInputs.afterMask`): taken into the light's layer of
 *  the mask over the pixels the light reaches. */
export function perLightSelfShadow(
  frame: PagedShadowFrame,
  lights: readonly PagedShadowProjectionLight[],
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
  lights: readonly PagedShadowProjectionLight[]
  views: readonly GPUTextureView[]
  readonly jobs: [LocalSelfShadow]
  readonly run: NonNullable<PerLightInputs['afterMask']>
}

const selfShadows = new WeakMap<PagedShadowFrame, SelfShadowLayers>()

/** No light and no view: what a frame's record names between two images. */
const NO_LIGHTS: readonly PagedShadowProjectionLight[] = []
const NO_VIEWS: readonly GPUTextureView[] = []

/** What `frame`'s layers were handed of the self shadow let go at its end (`endFrameScratch`): its lights and the surfaces'
 *  views, written again by the next frame's `perLightSelfShadow` before its callback runs. */
export function letGoSelfShadowLayers(frame: PagedShadowFrame) {
  const held = selfShadows.get(frame)
  if (!held) return
  held.lights = NO_LIGHTS
  held.views = NO_VIEWS
}

function selfShadowOf(frame: PagedShadowFrame) {
  return selfShadows.get(frame) ?? selfShadowMade(frame)
}

/** `frame`'s record (`selfShadows`), made and kept. Apart from the lookup: a function whose
 *  arguments a closure captures makes their context at each call, so the lookup that finds the
 *  record made would allocate one at every frame. */
function selfShadowMade(frame: PagedShadowFrame) {
  const made: SelfShadowLayers = {
    lights: NO_LIGHTS,
    views: NO_VIEWS,
    jobs: [
      { light: undefined as never, rank: 0, target: undefined as never, format: 'rgba8unorm' },
    ],
    run: (encoder, light, layer, rect) => {
      const k = made.lights.indexOf(light)
      if (k < 0) return
      const rank = rankOf(frame, k)
      if (rank < 0) return
      const job = made.jobs[0]
      job.light = light
      job.rank = rank
      job.target = layer
      encodeLocalSelfShadows(
        frame.rt,
        encoder,
        frame.pagedShadow.state.maps.shadows,
        made.jobs,
        made.views,
        rect,
      )
      // Nothing of the light named past its draw.
      job.light = undefined as never
      job.target = undefined as never
    },
  }
  selfShadows.set(frame, made)
  return made
}
