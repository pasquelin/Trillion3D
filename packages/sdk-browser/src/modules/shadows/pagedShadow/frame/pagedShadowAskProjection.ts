import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { pickKeyOf } from '../../../../frame/prepare/contractLight.ts'
import { wantsContractLighting } from '../../../../frame/prepare/lit.ts'
import { CAUSE } from '../../../../diagnostic/why/names.ts'
import {
  compiledOrSwapped,
  firstImageShown,
  track,
} from '../../../../lighting/deferred/compileLedger.ts'
import { perLightPipelinesOf } from '../projection/perLightPipelines.ts'
import {
  localsPipeline,
  pipelinesFor,
  sunsHairPass,
  sunsPipeline,
  type Pipelines,
} from '../projection/projectionPipelines.ts'
import type { onePassMaskFormat } from '../../../../lighting/shadows/pagedShadow/projection/maskFormat.ts'
import {
  shadowsBatched,
  shadowsOn,
  shadowsOnePass,
} from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import type { PagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'

/**
 * At a frame's entry, what the per-light path (`shadowOnePassProjection` or `clusteredDeferredShading` false) needs for a shadowed local light, under one guard: a lit
 * image with shadows on and a shadowed local light. The projection's pipeline (the per-light projection's alone), and the lit program's per-light pipelines
 * (`LitProgram.perLight`) of the program the image will bind (`pickKeyOf`), each swapped in (`compiledOrSwapped`): asked before the session's first image, which
 * waits for them — known ahead, made ahead —, started after it, no frame held, the view drawn again once they land. Meanwhile the image lights every local light by
 * the batched loop (`drawLights`): a lamp added in motion, or a lit program the lights' key changed to, never leaves a frame without an image. Nothing asked once
 * they are compiled. The lit pipelines are keyed by the options and the lights the scene declares, never by the maps' set the first lit frame makes
 * (`heldPagedShadow`): prepare asks them, and the first images find them made (#1677). The projection's pipeline is the set's (`res.layout`): asked
 * once the set is made.
 */
export function askPerLightLights(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (
    !wantsContractLighting(rt) ||
    !shadowsOn(rt) ||
    !rt.lights.store.shadowedLocals ||
    shadowsBatched(rt)
  )
    return
  const packed = shadowsOnePass(rt),
    res = rt.lights.pagedShadow?.res
  if (!packed && res) {
    const { projection } = perLightPipelinesOf(pipelinesFor(device, res.layout))
    compiledOrSwapped(device, projection, rt.run.gate, CAUSE.litProgram)
  }
  const compiling = rt.gpu.deferred?.askPerLight(pickKeyOf(rt), packed)
  // The exact program of the lights' key: the first image waits for it; a later one is drawn with the program lent meanwhile, and its
  // landing draws the view again (the lighting's `onReady`).
  if (compiling && !firstImageShown(device)) track(device, compiling, true, 'lit program per light')
}

/** The one pass a frame binds (`encodeOpaqueShadowProjection`): the local lights' pipeline writing the packed mask of `format`, over
 *  the capsules' layers where `capsule` (`capsuleLocalLayers`) and the strands' shadow where `hair`, the suns' beside it where `suns`. */
export interface OnePassVariant {
  format: ReturnType<typeof onePassMaskFormat>
  capsule: boolean
  hair: boolean
  suns: boolean
}

/**
 * Whether the frame projects its shadowed local lights in one pass, into the packed mask: where the setting says so
 * (`shadowOnePassProjection`), and on the per-light path while its lights cannot be drawn one by one from masks of their own — the
 * per-light projection's pipeline, with the strands' shadow where the variant's `hair`, not compiled, or the program the bind will pick
 * (`pickKeyOf`, read before the lighting binds) unable to draw them (`perLightDraws`, a pure read): a lit key changed, a lamp added.
 * The lighting's batched loop then reads their lanes of that mask, the image the one-pass setting draws. On that path it is forced
 * only where a one pass projects (`onePassReady`, which may turn `variant` to the plain one), so that the loop reads a mask this
 * frame wrote. The per-light
 * projection is swapped in here as the per-light lights would (`PerLightFrame.ready`), which a frame projected in one pass never asks.
 */
export function projectsOnePass(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  layout: PagedShadowLayout,
  variant: OnePassVariant,
) {
  // No shadowed local light: the setting's masks, nothing read.
  const setting = shadowsOnePass(rt)
  if (setting || !rt.lights.store.shadowedLocals) return setting
  const p = pipelinesFor(device, layout)
  const { projection } = perLightPipelinesOf(p, variant.hair)
  const projected = compiledOrSwapped(device, projection, rt.run.gate, CAUSE.litProgram)
  if (projected && rt.gpu.deferred?.perLightDraws(pickKeyOf(rt), false)) return false
  return onePassReady(rt, device, p, variant)
}

/**
 * Whether a one pass projects this frame. The one `variant` names, where its local lights' pipeline is compiled — one that is not is
 * swapped in (`compiledOrSwapped`: the first image waits for it, a later one is drawn without it and its landing draws the view again),
 * no frame held for it — and the suns' beside it, read alone (the pass asks it whatever the path). While the variant of the capsules'
 * layers or of the strands' shadow compiles, the plain one, which the open makes with the set (`pagedShadowProjectionStages`), and
 * `variant` turned to it (`capsule` and `hair` off): the lamps are lit from the packed mask without those shadows for one compile,
 * never dark. The frame entries start the variants the last projection named (`startOnePassVariants`).
 */
function onePassReady(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  p: Pipelines,
  variant: OnePassVariant,
) {
  const { pipeline } = localsPipeline(p, variant.format, 'gbuffer', variant.capsule, variant.hair)
  const locals = compiledOrSwapped(device, pipeline, rt.run.gate, CAUSE.litProgram)
  if (locals && sunsReady(p, variant, variant.hair)) return true
  if (!variant.capsule && !variant.hair) return false
  if (!localsPipeline(p, variant.format).pipeline.ready || !sunsReady(p, variant, false))
    return false
  variant.capsule = variant.hair = false
  return true
}

/** Whether the suns' pass of `variant` is compiled, with the strands' shadow where `hair`; none asked where it projects no sun. */
const sunsReady = (p: Pipelines, variant: OnePassVariant, hair: boolean) =>
  !variant.suns || (hair ? sunsHairPass(p).pipeline : sunsPipeline(p)).ready
