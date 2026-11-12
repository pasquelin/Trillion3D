import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { pickKeyOf } from '../../../../frame/prepare/contractLight.ts'
import { wantsContractLighting } from '../../../../frame/prepare/lit.ts'
import { CAUSE } from '../../../../diagnostic/why/names.ts'
import { compiledOrSwapped, firstImageShown, track } from '../../../deferred/compileLedger.ts'
import { perLightPipelinesOf } from '../projection/perLightPipelines.ts'
import { pipelinesFor } from '../projection/projectionPipelines.ts'
import { shadowsBatched, shadowsOn, shadowsOnePass } from './vsmGates.ts'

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
