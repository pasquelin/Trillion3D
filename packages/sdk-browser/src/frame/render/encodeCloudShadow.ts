import { entryOf } from '../../../../math/src/sequence/counts.ts'
import type {
  CloudPart,
  CloudSkyOcclusionLight,
} from '../../../../sdk-core/src/modules/sky/engine.ts'
import type { CloudShadowSet } from '../../lighting/atmosphere/cloudShadowRead.ts'
import type { CloudShadowRun } from '../../modules/sky/engine.ts'
import { skyShown } from '../../modules/sky/read/engine.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/**
 * THE CLOUDS' SHADOW MAPS AS THE FRAME READS THEM: what the clouds tell the frame of the maps
 * (`CloudShadowSource`) and the set the air, the fog and the surfaces read (`cloudShadowOf`): the
 * maps, the sampler and the block of matrices and strengths (`CloudShadowSet`), or none while no
 * map is built. The maps are built by the sky's code (`../../modules/sky/clouds/encodeShadowMaps.ts`).
 */
export interface CloudShadowSource {
  readonly part: CloudPart
  /** The material's seven bindings of the trace's group, kept the same while the material is. */
  readonly material: readonly GPUBindGroupEntry[]
  /** The time, seconds. */
  readonly time: () => number
  /** The sky light's settings the sky occlusion map reads: the sky light of the scene, where it
   *  affects the world; none otherwise. */
  readonly skyLight?: CloudSkyOcclusionLight
}

interface CloudShadowState {
  source?: CloudShadowSource
  run?: CloudShadowRun
  set?: CloudShadowSet
}

const states = new WeakMap<WebgpuPagesRuntime, CloudShadowState>()

/** What `rt` holds of the clouds' shadow maps, made on the first ask. */
export const cloudShadowStateOf = (rt: WebgpuPagesRuntime) => entryOf(states, rt, noState)
const noState = (): CloudShadowState => ({})

/** The shade the clouds cast this image, none while no map is built or the sky is not shown
 *  (`skyShown`). */
export const cloudShadowOf = (rt: WebgpuPagesRuntime) =>
  skyShown(rt) ? states.get(rt)?.set : undefined
