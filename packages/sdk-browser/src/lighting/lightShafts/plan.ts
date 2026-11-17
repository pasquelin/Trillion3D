import type { SkyQualityValues } from '../../../../sdk-core/src/modules/sky/engine.ts'
import type { LightShaftLight } from '../../../../sdk-core/src/scene/light/lightShaftRules.ts'
import type { Size } from '../../modules/sky/read/engine.ts'
import type { LightShaftPass, LightShaftTechnique } from './describe.ts'
import {
  heldLightShaftSizes,
  lightShaftPassSizes,
  type HeldLightShaftSizes,
  type LightShaftOrigin,
} from './layout.ts'

/**
 * THE LIGHT SHAFTS' PLAN: the order a frame runs the passes of `describe.ts` in, one chain for each
 * light and technique, written in place by each image: an image that plans as the one before
 * allocates nothing. Nothing here touches the GPU.
 */

/** A step of a chain: a pass, or the shafts' image filtered over time with the chain's history —
 *  the occlusion's is the view's, a bloom's its light's (`frame.ts`, `historyKeyOf`). */
type LightShaftStep =
  | {
      readonly kind: 'pass'
      readonly pass: LightShaftPass
      /** The blur pass's rank, from 0. */
      readonly index: number
    }
  | { readonly kind: 'temporal' }

/** One light's chain, written in place by each plan: its first `stepCount` steps, in the order
 *  they run. */
export interface LightShaftChain {
  technique: LightShaftTechnique
  /** The light's rank among the `lights` the plan was made from. */
  light: number
  readonly steps: LightShaftStep[]
  stepCount: number
  /** Whether a step filters the chain over time: it keeps a history. */
  filtered: boolean
}

/** A light as the plan is made from it: a directional light's settings, and where its shafts' light
 *  stands in the view (`lightShaftOrigin`). */
export interface LightShaftLightInput {
  readonly settings: LightShaftLight
  readonly origin: LightShaftOrigin
}

/** What the plan is made from. */
export interface LightShaftPlanInput {
  /** The sky's quality settings: the switch, the reduction, the temporal filter and the blur passes. */
  readonly quality: Pick<
    SkyQualityValues,
    'lightShafts' | 'lightShaftDownsample' | 'lightShaftTemporalFilter' | 'lightShaftSmoothPasses'
  >
  /** The target the lit image is allocated at, and the view's pixels. */
  readonly allocated: Size
  readonly view: Size
  /** The directional lights, in the order the renderer meets them: the first `count`. */
  readonly lights: readonly LightShaftLightInput[]
  readonly count: number
  /** Whether the view's anti-aliasing is temporal and keeps its history. */
  readonly temporal: boolean
}

/** The frame's light shafts as a plan writes them: the sizes, and the first `occlusions` chains
 *  of `occlusion` and `blooms` of `bloom`. */
export interface LightShaftPlan {
  readonly sizes: HeldLightShaftSizes
  readonly occlusion: LightShaftChain[]
  occlusions: number
  readonly bloom: LightShaftChain[]
  blooms: number
}

/** A plan of nothing yet, for `planLightShafts` to write. */
export const createLightShaftPlan = (): LightShaftPlan => ({
  sizes: heldLightShaftSizes(),
  occlusion: [],
  occlusions: 0,
  bloom: [],
  blooms: 0,
})

/** The steps every chain shares, made once: a step is never written. */
const TEMPORAL: LightShaftStep = { kind: 'temporal' }
const START: Record<LightShaftTechnique, LightShaftStep> = {
  occlusion: { kind: 'pass', pass: 'occlusion', index: 0 },
  bloom: { kind: 'pass', pass: 'bloom', index: 0 },
}
const END: Record<LightShaftTechnique, LightShaftStep> = {
  occlusion: { kind: 'pass', pass: 'finish', index: 0 },
  bloom: { kind: 'pass', pass: 'apply', index: 0 },
}
/** The blur passes by rank, each made the first time a chain has as many. */
const BLURS: LightShaftStep[] = []
const blurStep = (index: number) => (BLURS[index] ??= { kind: 'pass', pass: 'blur', index })

/** The chain at `at` of `list`, made the first time a plan has as many. */
const chainAt = (list: LightShaftChain[], at: number) =>
  (list[at] ??= { technique: 'occlusion', light: 0, steps: [], stepCount: 0, filtered: false })

/** `chain` written as the `technique` chain of `light`: the reduction, the temporal filter where
 *  `temporal`, `blurs` blur passes, then the end. */
function writeChain(
  chain: LightShaftChain,
  technique: LightShaftTechnique,
  light: number,
  temporal: boolean,
  blurs: number,
) {
  const { steps } = chain
  let count = 0
  chain.technique = technique
  chain.light = light
  chain.filtered = temporal
  steps[count++] = START[technique]
  if (temporal) steps[count++] = TEMPORAL
  for (let index = 0; index < blurs; index++) steps[count++] = blurStep(index)
  steps[count++] = END[technique]
  chain.stepCount = count
}

/**
 * The frame's light shafts, written into `plan`: nothing when they are off; else, for each
 * directional light in front of the eye (`origin.w` above 0), an occlusion chain if it occludes, in
 * `occlusion`, and a bloom chain if it blooms, in `bloom`. Each chain's steps are: the reduction, the
 * temporal filter when it applies, one blur pass per `lightShaftSmoothPasses`, then the end.
 */
export function planLightShafts(input: LightShaftPlanInput, plan: LightShaftPlan) {
  const { quality, lights } = input
  lightShaftPassSizes(input.allocated, input.view, quality.lightShaftDownsample, plan.sizes)
  plan.occlusions = plan.blooms = 0
  if (!quality.lightShafts) return plan
  const temporal = input.temporal && quality.lightShaftTemporalFilter,
    blurs = quality.lightShaftSmoothPasses
  for (let light = 0; light < input.count; light++) {
    const { settings, origin } = lights[light]
    if (origin.w <= 0) continue
    if (settings.shaftOcclusion)
      writeChain(chainAt(plan.occlusion, plan.occlusions++), 'occlusion', light, temporal, blurs)
    if (settings.shaftBloom)
      writeChain(chainAt(plan.bloom, plan.blooms++), 'bloom', light, temporal, blurs)
  }
  return plan
}
