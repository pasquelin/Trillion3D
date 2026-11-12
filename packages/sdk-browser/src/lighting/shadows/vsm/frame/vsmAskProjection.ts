import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { pickKeyOf } from '../../../../frame/prepare/contractLight.ts'
import { wantsContractLighting } from '../../../../frame/prepare/lit.ts'
import { CAUSE } from '../../../../diagnostic/why/names.ts'
import { compiledOrSwapped, firstImageShown, track } from '../../../deferred/compileLedger.ts'
import { perLightPipelinesOf } from '../projection/perLightPipelines.ts'
import {
  localsPipeline,
  pipelinesFor,
  sunsHairPass,
  sunsPipeline,
  type Pipelines,
} from '../projection/projectionPipelines.ts'
import type { onePassMaskFormat } from '../projection/maskFormat.ts'
import { shadowsBatched, shadowsOn, shadowsOnePass } from './vsmGates.ts'
import type { VsmLayout } from '../layout.ts'

/**
 * At a frame's entry, what the per-light path (`shadowOnePassProjection` or `clusteredDeferredShading` false) needs for a shadowed local light, under one guard: a lit
 * image with shadows on and a shadowed local light. The projection's pipeline (the per-light projection's alone), and the lit program's per-light pipelines
 * (`LitProgram.perLight`) of the program the image will bind (`pickKeyOf`), each swapped in (`compiledOrSwapped`): asked before the session's first image, which
 * waits for them — known ahead, made ahead —, started after it, no frame held, the view drawn again once they land. Meanwhile the image lights every local light by
 * the batched loop (`drawLights`): a lamp added in motion, or a lit program the lights' key changed to, never leaves a frame without an image. Nothing asked once
 * they are compiled.
 */
export function askPerLightLights(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const res = rt.lights.vsm?.res
  if (
    !res ||
    !wantsContractLighting(rt) ||
    !shadowsOn(rt) ||
    !rt.lights.store.shadowedLocals ||
    shadowsBatched(rt)
  )
    return
  const packed = shadowsOnePass(rt)
  if (!packed) {
    const { projection } = perLightPipelinesOf(pipelinesFor(device, res.layout))
    compiledOrSwapped(device, projection, rt.run.gate, CAUSE.litProgram)
  }
  const compiling = rt.gpu.deferred?.askPerLight(pickKeyOf(rt), packed)
  // The exact program of the lights' key: the first image waits for it; a later one is drawn with the program lent meanwhile, and its
  // landing draws the view again (the lighting's `onReady`).
  if (compiling && !firstImageShown(device)) track(device, compiling, true, 'lit program per light')
}

/** The one pass a frame binds (`encodeVirtualShadowProjection`): the local lights' pipeline writing the packed mask of `format`, over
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
 * only where the frame's `variant` projects (`onePassReady`), so that the loop reads a mask this frame wrote. The per-light
 * projection is swapped in here as the per-light lights would (`PerLightFrame.ready`), which a frame projected in one pass never asks.
 */
export function projectsOnePass(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  layout: VsmLayout,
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
 * Whether the one pass `variant` names projects this frame: its local lights' pipeline compiled — one that is not is swapped in
 * (`compiledOrSwapped`: the first image waits for it, a later one is drawn without it and its landing draws the view again), no frame
 * held for it — and the suns' compiled where the frame projects suns, read alone: the pass asks it whatever the path. The open makes
 * the variants it knows ahead (`onePassVariantsAhead`).
 */
function onePassReady(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  p: Pipelines,
  variant: OnePassVariant,
) {
  const { pipeline } = localsPipeline(p, variant.format, 'gbuffer', variant.capsule, variant.hair)
  const locals = compiledOrSwapped(device, pipeline, rt.run.gate, CAUSE.litProgram)
  if (!variant.suns) return locals
  return locals && (variant.hair ? sunsHairPass(p).pipeline : sunsPipeline(p)).ready
}
