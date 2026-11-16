import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import type { PreparedPipeline } from '../../../../lighting/deferred/fullscreen.ts'
import { localsPipeline, pipelinesFor, sunsHairPass } from '../projection/projectionPipelines.ts'
import type { PagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import type { OnePassVariant } from './pagedShadowAskProjection.ts'
import { shadowsOnePass } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'

/** The pipelines the last start read, and the device, set layout and variant it read them for: a frame whose stand reads them
 *  again, nothing made. */
const ahead = frameRecord({
  device: undefined as GPUDevice | undefined,
  layout: undefined as PagedShadowLayout | undefined,
  format: '',
  capsule: false,
  hair: false,
  locals: undefined as unknown as PreparedPipeline<unknown>,
  sunsHair: undefined as unknown as PreparedPipeline<unknown>,
})

/** The variant's local lights' pipeline and the suns' strands pass of `layout` on `device` (`ahead`), looked up again only where
 *  one of them changed. */
function aheadOf(device: GPUDevice, layout: PagedShadowLayout, variant: OnePassVariant) {
  if (
    ahead.device !== device ||
    ahead.layout !== layout ||
    ahead.format !== variant.format ||
    ahead.capsule !== variant.capsule ||
    ahead.hair !== variant.hair
  ) {
    const p = pipelinesFor(device, layout)
    ahead.device = device
    ahead.layout = layout
    ahead.format = variant.format
    ahead.capsule = variant.capsule
    ahead.hair = variant.hair
    ahead.locals = localsPipeline(
      p,
      variant.format,
      'gbuffer',
      variant.capsule,
      variant.hair,
    ).pipeline
    ahead.sunsHair = sunsHairPass(p).pipeline
  }
  return ahead
}

/**
 * The one-pass variant the per-light path falls back to while its lights cannot be drawn from masks of their own
 * (`projectsOnePass`), started where it is not compiled: the one the set's last projection named (`PagedShadowFrameScratch.variant`) —
 * over the capsules' layers where a capsule caster, a translucent object's shadow, a light traced by rays or the first-person local
 * self shadow lays one there, with the strands' shadow where strands cast —, and the suns' strands pass where a sun projects. Read
 * by the frame entries among the programs no frame waits for (`startProgramsAhead`): the open waits for none of them, and a caster
 * that comes after it is caught at the next frame. None with the setting on, with no shadowed local light, or for the plain
 * variant, the set's own (`pagedShadowProjectionStages`).
 */
export function startOnePassVariants(rt: WebgpuPagesRuntime) {
  const pagedShadow = rt.lights.pagedShadow,
    device = rt.gpu.device,
    variant = pagedShadow?.frameScratch?.variant
  if (!pagedShadow || !device || !variant || (!variant.capsule && !variant.hair)) return
  if (shadowsOnePass(rt) || !rt.lights.store.shadowedLocals) return
  const pipelines = aheadOf(device, pagedShadow.res.layout, variant)
  pipelines.locals.start()
  if (variant.hair && variant.suns) pipelines.sunsHair.start()
}
