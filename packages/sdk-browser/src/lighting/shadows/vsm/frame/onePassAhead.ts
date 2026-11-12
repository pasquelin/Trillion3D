import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { readHairStrandsSetting } from '../../../../../../sdk-core/src/contracts/hairStrandsOptions.ts'
import { readShadowSetting } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { capsuleDirectAsked } from '../../../capsuleShadows/host.ts'
import { objectShadowsOn } from '../../perObject/objectShadowFeed.ts'
import { rayTracedSamples } from '../../rayTraced/rayTracedLights.ts'
import { localsPipeline, pipelinesFor, sunsHairPass } from '../projection/projectionPipelines.ts'
import { onePassMaskFormat } from '../projection/maskFormat.ts'
import type { VsmLayout } from '../layout.ts'
import { vsmMapSettings } from './vsmFarShadow.ts'
import { shadowsOnePass } from './vsmGates.ts'

/** Whether a local light of the scene casts its shadow by rays under the view's shadow settings (`rayTracedSamples`). */
function localsTraced(rt: WebgpuPagesRuntime) {
  const { store } = rt.lights,
    { shadows } = vsmMapSettings(rt)
  for (const id of store.ids) {
    const light = store.light(id)
    if (light && light.kind !== 'directional' && rayTracedSamples(shadows, light) > 0) return true
  }
  return false
}

/** Whether the one pass takes the local lights' shadows into the capsules' layers (`capsuleLocalLayers`): translucent object shadows
 *  (`objectShadowsOn`), a direct capsule shadow asked (`capsuleDirectAsked`), a local light that casts by rays, or the first-person
 *  objects' local self shadow (`shadowFirstPersonSelfShadow`, its light types not the suns' alone). */
const capsuleLayersAhead = (rt: WebgpuPagesRuntime) =>
  objectShadowsOn(rt) ||
  capsuleDirectAsked(rt) ||
  localsTraced(rt) ||
  (readShadowSetting(rt, 'shadowFirstPersonSelfShadow') &&
    readShadowSetting(rt, 'shadowFirstPersonSelfShadowLightTypes') !== 0)

/**
 * The one-pass projection's variants the per-light path falls back to while its lights cannot be drawn from masks of their own
 * (`projectsOnePass`), compiled at the open where `shadowOnePassProjection` is off — known ahead, made ahead: the local lights'
 * pipeline over the capsules' layers where the one pass takes them (`capsuleLayersAhead`), with the strands' shadow where strands
 * cast under the classic maps, and the suns' strands pass with it. The plain variant is the set's own (`vsmProjectionPipeline`).
 * None where the setting is on: its own path compiles as it did.
 */
export function onePassVariantsAhead(rt: WebgpuPagesRuntime, device: GPUDevice, layout: VsmLayout) {
  if (shadowsOnePass(rt)) return []
  const p = pipelinesFor(device, layout),
    format = onePassMaskFormat(readShadowSetting(rt, 'shadowOnePassProjectionMaxLightsPerPixel'))
  const capsule = capsuleLayersAhead(rt),
    hair =
      layout.classic && !!rt.context.hairStrandsFile && readHairStrandsSetting(rt, 'hairStrands')
  const variants: Promise<unknown>[] = []
  if (capsule) variants.push(localsPipeline(p, format, 'gbuffer', true).pipeline.prepare())
  if (hair) {
    variants.push(localsPipeline(p, format, 'gbuffer', false, true).pipeline.prepare())
    variants.push(sunsHairPass(p).pipeline.prepare())
  }
  if (capsule && hair)
    variants.push(localsPipeline(p, format, 'gbuffer', true, true).pipeline.prepare())
  return variants
}
