// The projection's masks (`enginePagedShadow.ts`), the opaque surfaces': the suns' array, a layer a sun (and, for suns of no ray,
// a layer of the occluder's distance of each after them), and,
// by the path the local lights take (`shadowOnePassProjection`), their texture, a texel a pixel, or the
// per-light path's array, a layer a light (`perLightPass.ts`): made whole or not at all at the targets'
// size, and the bytes they take.
import { arrayView, eachLayerView } from '../../../../gpu/core/textureViews.ts'
import { constructGpuResources } from '../../../../gpu/core/deviceLedger.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import { madeTextureBytes, textureBytesOf } from '../../../../gpu/core/textureBytes.ts'
import {
  onePassMaskFormat,
  PER_LIGHT_MASK_FORMAT,
  PAGED_SHADOW_SUN_MASK_FORMAT,
} from '../projection/maskFormat.ts'
import type { EnginePagedShadow } from '../../../../modules/shadows/engine.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { viewGpu, type WebgpuView } from '../../../../frame/backend/state/view.ts'

/** What the masks are made for: the suns the frame shadows (a layer each, one at least); by the path the
 *  local lights take, either (`onePass`, `shadowOnePassProjection`) the most local lights a pixel keeps
 *  (`shadowOnePassProjectionMaxLightsPerPixel`, which sets the format of their one mask), or the layers of
 *  the per-light path's mask (`perLightLayers`, none for a frame with no shadowed local light). */
export interface PagedShadowMaskNeeds {
  suns: number
  /** The suns trace no ray (`pagedShadowSunOccluders`): their array holds past their layers the occluder's distance of each, which the
   *  penumbra their disk spreads reads (`../../../../modules/shadows/pagedShadow/denoise/penumbraWgsl.ts`); absent, it holds their shares alone. */
  occluders?: boolean
  onePass: boolean
  localLights: number
  perLightLayers: number
  /** The one pass forced on the per-light path (`projectsOnePass`): the per-light mask held is kept beside the packed one for the
   *  frames that come back to it, made again for none of them. */
  keepsPerLight?: boolean
}

/** The per-light path's mask, an array a layer a light (`PER_LIGHT_MASK_LAYERS` at most), with the view the
 *  projection writes and the lighting reads, and a view of each layer for the clear that `shadowForcePerLightMaskClear` asks. */
export interface PagedShadowPerLightMask {
  texture: GPUTexture
  view: GPUTextureView
  layers: GPUTextureView[]
}

/** The projection's masks, made and freed as one (`ensureMask`): the suns' array and, by the path the
 *  local lights take, their one-pass texture or the per-light path's array, each with the one view the
 *  projection and the lighting bind. */
export interface PagedShadowMask {
  suns: GPUTexture
  sunsView: GPUTextureView
  /** The one-pass projection's local lights' mask (`localFormat`); none on the per-light path. */
  locals?: GPUTexture
  localsView?: GPUTextureView
  localFormat: ReturnType<typeof onePassMaskFormat>
  /** The per-light path's mask; none on the one-pass path, or with no shadowed local light. */
  perLight?: PagedShadowPerLightMask
}

/** The layers of the suns' array: a share a sun (one at least), and as many occluders' distances after them where `needs` ask. */
const sunLayers = ({ suns, occluders }: Pick<PagedShadowMaskNeeds, 'suns' | 'occluders'>) =>
  Math.max(1, suns) * (occluders ? 2 : 1)

const sunsDescriptor = (width: number, height: number, needs: PagedShadowMaskNeeds) => ({
  label: 'pagedShadow.engine.sunMask',
  size: [width, height, sunLayers(needs)],
  format: PAGED_SHADOW_SUN_MASK_FORMAT,
  usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
})

const localsDescriptor = (width: number, height: number, localLights: number) => ({
  label: 'pagedShadow.engine.localMask',
  size: [width, height],
  format: onePassMaskFormat(localLights),
  usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
})

/** The per-light path's mask: written by the light's projection, read by its draw, and cleared by a render pass where
 *  `shadowForcePerLightMaskClear` asks. */
const perLightDescriptor = (width: number, height: number, layers: number) => ({
  label: 'pagedShadow.engine.perLightMask',
  size: [width, height, layers],
  format: PER_LIGHT_MASK_FORMAT,
  usage:
    GPUTextureUsage.STORAGE_BINDING |
    GPUTextureUsage.TEXTURE_BINDING |
    GPUTextureUsage.RENDER_ATTACHMENT,
})

/** Bytes of the masks `ensureMask` makes for `needs` at `width` × `height`. */
const maskBytes = (width: number, height: number, needs: PagedShadowMaskNeeds) =>
  textureBytesOf(sunsDescriptor(width, height, needs))! +
  (needs.onePass
    ? textureBytesOf(localsDescriptor(width, height, needs.localLights))!
    : needs.perLightLayers
      ? textureBytesOf(perLightDescriptor(width, height, needs.perLightLayers))!
      : 0)

/** Bytes `mask` holds: its textures. */
const slotBytes = (mask: PagedShadowMask | undefined) =>
  mask
    ? madeTextureBytes(mask.suns) +
      (mask.locals ? madeTextureBytes(mask.locals) : 0) +
      (mask.perLight ? madeTextureBytes(mask.perLight.texture) : 0)
    : 0

/** Bytes the masks of `pagedShadow` hold. */
export const heldMaskBytes = (pagedShadow: EnginePagedShadow) => slotBytes(pagedShadow.mask)

export const destroyMask = (mask: PagedShadowMask | undefined) => {
  mask?.suns.destroy()
  mask?.locals?.destroy()
  mask?.perLight?.texture.destroy()
}

/** Bytes the masks ask beyond the ones `pagedShadow` holds, to be made at `width` × `height` for exactly
 *  `needs` (`ensureMask` frees the held ones first). */
function maskGrowth(
  pagedShadow: EnginePagedShadow,
  width: number,
  height: number,
  needs: PagedShadowMaskNeeds,
) {
  const held = pagedShadow.mask
  const keepSuns = !!held && fitsSuns(held.suns, width, height, needs, true),
    keepLocals = !!held && fitsLocals(held, width, height, needs, true),
    keepPerLight = !!held && fitsPerLight(held, width, height, needs, true)
  if (keepSuns && keepLocals && keepPerLight) return 0
  return maskBytes(width, height, needs) - heldMaskBytes(pagedShadow)
}

/** Whether the suns' array holds the layers `needs` ask (`sunLayers`) over `width` × `height`: exactly when `exact`, else
 *  at least (the occluders' layers are read at the frame's own count of suns past the first, which an array of more holds). */
const fitsSuns = (
  texture: GPUTexture,
  width: number,
  height: number,
  needs: PagedShadowMaskNeeds,
  exact: boolean,
) =>
  exact
    ? texture.width === width &&
      texture.height === height &&
      texture.depthOrArrayLayers === sunLayers(needs)
    : texture.width >= width &&
      texture.height >= height &&
      texture.depthOrArrayLayers >= sunLayers(needs)

/** Whether the local lights' texture is what `needs` ask over `width` × `height`: on the one-pass path of the
 *  format `localLights` asks, exactly the size when `exact`, else at least it; on the per-light path none — save the
 *  plan's reserve (`exact`), which leaves one held in place: a frame of the window the one pass is forced in
 *  (`projectsOnePass`) made it, the next keeps it, and the first frame that draws masks of their own retires it. */
const fitsLocals = (
  mask: PagedShadowMask,
  width: number,
  height: number,
  needs: PagedShadowMaskNeeds,
  exact: boolean,
) => {
  const { locals } = mask
  if (!needs.onePass) return exact || !locals
  if (!locals || mask.localFormat !== onePassMaskFormat(needs.localLights)) return false
  return exact
    ? locals.width === width && locals.height === height
    : locals.width >= width && locals.height >= height
}

/** Whether the per-light mask is what `needs` ask over `width` × `height`: none when they ask no layer or the one-pass path,
 *  the one held kept where the one pass is forced (`keepsPerLight`) and it still holds their layers; else its layers exactly when
 *  `exact`, else at least them, over the size as `fitsLocals`. */
const fitsPerLight = (
  mask: PagedShadowMask,
  width: number,
  height: number,
  needs: PagedShadowMaskNeeds,
  exact: boolean,
) => {
  const layers = needs.onePass ? 0 : needs.perLightLayers
  const held = mask.perLight?.texture
  if (needs.onePass && needs.keepsPerLight && held)
    return (
      held.width >= width &&
      held.height >= height &&
      held.depthOrArrayLayers >= needs.perLightLayers
    )
  if (!layers) return !held
  if (!held) return false
  return exact
    ? held.width === width && held.height === height && held.depthOrArrayLayers === layers
    : held.width >= width && held.height >= height && held.depthOrArrayLayers >= layers
}

/** The masks at the targets' size at least for `needs` at least — `exact` when the plan reserves them
 *  for every casting light (`reserveProjection`, `../../../../modules/shadows/pagedShadow/frame/pagedShadowPlanSteps.ts`), the frame then drawing into as many as
 *  its own lights take —, made whole or not at all (`constructGpuResources`). Each of its textures that
 *  still serves is kept. Their texels are read at the pixel's own coordinates, so views of other shapes
 *  drawn in turn (`world.addView`) share the largest. */
export function ensureMask(
  device: GPUDevice,
  pagedShadow: EnginePagedShadow,
  width: number,
  height: number,
  needs: PagedShadowMaskNeeds,
  exact = false,
): PagedShadowMask {
  const held = pagedShadow.mask
  const keepSuns = !!held && fitsSuns(held.suns, width, height, needs, exact),
    keepLocals = !!held && fitsLocals(held, width, height, needs, exact),
    keepPerLight = !!held && fitsPerLight(held, width, height, needs, exact)
  if (held && keepSuns && keepLocals && keepPerLight) return held
  // Never a retired texture left in place should the new ones be refused (`ledgerTentative`).
  pagedShadow.mask = undefined
  if (held) retireMask(device, held, !keepSuns, !keepLocals, !keepPerLight)
  try {
    return (pagedShadow.mask = constructGpuResources(device, () => {
      const suns = keepSuns
        ? held!.suns
        : device.createTexture(sunsDescriptor(width, height, needs))
      const locals = keepLocals
        ? held!.locals
        : needs.onePass
          ? device.createTexture(localsDescriptor(width, height, needs.localLights))
          : undefined
      const layers = needs.onePass ? 0 : needs.perLightLayers
      const perLight = keepPerLight
        ? held!.perLight
        : layers
          ? perLightMask(device.createTexture(perLightDescriptor(width, height, layers)), layers)
          : undefined
      return {
        suns,
        sunsView: keepSuns ? held!.sunsView : arrayView(suns),
        locals,
        localsView: keepLocals ? held!.localsView : locals?.createView(),
        localFormat: onePassMaskFormat(needs.localLights),
        perLight,
      }
    }))
  } catch (error) {
    // Refused: the masks are made whole or not at all, and what they kept goes with them.
    if (held) retireMask(device, held, keepSuns, keepLocals, keepPerLight)
    throw error
  }
}

/** The per-light mask over `texture` of `layers` layers: its array view and a view of each layer. */
const perLightMask = (texture: GPUTexture, layers: number): PagedShadowPerLightMask => ({
  texture,
  view: arrayView(texture),
  layers: eachLayerView(texture, layers),
})

/** Retires the textures of `mask` each flag names: they may be named by this image's commands, so
 *  destroyed after the submit. */
function retireMask(
  device: GPUDevice,
  mask: PagedShadowMask,
  suns: boolean,
  locals: boolean,
  perLight: boolean,
) {
  if (suns) retire(device, mask.suns)
  if (locals && mask.locals) retire(device, mask.locals)
  if (perLight && mask.perLight) retire(device, mask.perLight.texture)
}

/** The one size `sharedMaskSize` answers with: read at once, so a frame allocates none. */
const sharedSize: [number, number] = [0, 0]

/** Widens `sharedSize` to the targets `view` holds, unless it is the drawn one, whose targets
 *  are the size asked, or a parked one, whose targets count for no one. */
function widenTo(rt: Pick<WebgpuPagesRuntime, 'gpu' | 'views'>, view: WebgpuView) {
  if (view === rt.views.active || view.parked) return
  const [width, height] = viewGpu(rt, view).allocatedSize
  sharedSize[0] = Math.max(sharedSize[0], width)
  sharedSize[1] = Math.max(sharedSize[1], height)
}

/** The size the frame's mask is made at exactly for the drawn view's targets at `width` ×
 *  `height`: the largest of theirs and every other view's — its texels are read at the pixel's own
 *  coordinates (`maskKept`), so views of other shapes drawn in turn (`world.addView`) each find it
 *  whole and none remakes it, and it still shrinks once they all do. Read at once: one tuple
 *  serves every call. */
export function sharedMaskSize(
  rt: Pick<WebgpuPagesRuntime, 'gpu' | 'views'>,
  width: number,
  height: number,
): readonly [number, number] {
  sharedSize[0] = width
  sharedSize[1] = height
  widenTo(rt, rt.views.main)
  for (const view of rt.views.persistent) widenTo(rt, view)
  return sharedSize
}

/** Bytes the frame's masks for `needs` at `width` × `height` ask beyond the ones `pagedShadow` holds
 *  (`maskGrowth`), all of them without a set. */
export const masksGrowth = (
  pagedShadow: EnginePagedShadow | undefined,
  width: number,
  height: number,
  needs: PagedShadowMaskNeeds,
) => (pagedShadow ? maskGrowth(pagedShadow, width, height, needs) : maskBytes(width, height, needs))

/** The frame's masks made exactly at `width` × `height` — every view's largest targets
 *  (`sharedMaskSize`) — for `needs` (`ensureMask`). */
export function ensureMasks(
  device: GPUDevice,
  pagedShadow: EnginePagedShadow,
  width: number,
  height: number,
  needs: PagedShadowMaskNeeds,
) {
  ensureMask(device, pagedShadow, width, height, needs, true)
}
