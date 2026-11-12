import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { pickKeyOf } from '../../../../frame/prepare/contractLight.ts'
import { wantsContractLighting } from '../../../../frame/prepare/lit.ts'
import { CAUSE } from '../../../../diagnostic/why/names.ts'
import { compiledOrSwapped, firstImageShown, track } from '../../../deferred/compileLedger.ts'
import { perLightPipelinesOf } from '../projection/perLightPipelines.ts'
import { pipelinesFor } from '../projection/projectionPipelines.ts'
import { shadowsBatched, shadowsOn, shadowsOnePass } from './vsmGates.ts'
import type { VsmLayout } from '../layout.ts'
import type { DirectLightResources } from '../../../deferred/program.ts'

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

/** Whether a frame lit with `direct` draws its shadowed local lights one by one, each from a mask of its own: the per-light projection's
 *  pipeline compiled (`projected`) and the program `lighting`'s bind will pick able to draw them (`perLightDraws`, a pure read). */
export const drawsOwnMasks = (
  projected: boolean,
  lighting: { perLightDraws(direct: DirectLightResources, packed: boolean): boolean } | undefined,
  direct: DirectLightResources,
) => projected && !!lighting?.perLightDraws(direct, false)

/**
 * Whether the frame projects its shadowed local lights in one pass, into the packed mask: where the setting says so
 * (`shadowOnePassProjection`), and on the per-light path while its lights cannot be drawn one by one from masks of their own this
 * frame (`drawsOwnMasks`) — a lit key changed, a lamp added, the path's pipelines compiling. The lighting's batched loop then reads
 * their lanes of that mask, the image the one-pass setting draws, where it would read its stand-in and leave every shadowed lamp dark.
 * Its pipeline is the one-pass projection's, made with the set at the open (`compileVsmPipelines`). The per-light projection's, with
 * the strands' shadow where `hair`, is swapped in here as the per-light lights would (`PerLightFrame.ready`), which a frame projected
 * in one pass never asks. Read before the lighting binds, on the key it binds (`pickKeyOf`).
 */
export function projectsOnePass(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  layout: VsmLayout,
  hair: boolean,
) {
  // No shadowed local light: the setting's masks, nothing read.
  const setting = shadowsOnePass(rt)
  if (setting || !rt.lights.store.shadowedLocals) return setting
  const { projection } = perLightPipelinesOf(pipelinesFor(device, layout), hair)
  const projected = compiledOrSwapped(device, projection, rt.run.gate, CAUSE.litProgram)
  return !drawsOwnMasks(projected, rt.gpu.deferred, pickKeyOf(rt))
}
