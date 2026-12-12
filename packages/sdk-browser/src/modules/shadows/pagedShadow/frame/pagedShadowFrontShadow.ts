// The nearest translucent layer's sun shadow of the image (#1679), after the opaque projection: projected onto the front layer the
// transparents' front pass wrote (`../projection/frontSunProjection.ts`), where the project traces the translucent surfaces' shadow
// and a sun casts (`projectsFrontSuns`), into a mask apart, then denoised as the opaque suns' mask is, by the same kernel and passes
// on the layer's depth and normals (`denoiseFrontSuns`), then packed into the band its fragments read (`../projection/frontShadowPack.ts`);
// given back where the image projects none.
//
// Cost of the denoise: the opaque suns' passes once more — the tile pass over the view, the filter passes over the tiles a penumbra
// reaches, the copy —, on the scratch, tile buffers and uniform ring the opaque one keeps (the same kind and size): no byte more.
import type { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'
import { frontStamp, type FrontLayer } from '../../../../lighting/reflections/frontLayer.ts'
import { projectsFrontSuns } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import type { PagedShadowProjectionSource } from '../projection/projectionPass.ts'
import {
  encodeFrontSunProjection,
  releaseFrontSunProjection,
} from '../projection/frontSunProjection.ts'
import { encodeFrontShadowPack, type FrontShadowPackInputs } from '../projection/frontShadowPack.ts'
import type { PagedShadowFrame } from './pagedShadowProject.ts'
import type { ProjectionImage } from './projectionImage.ts'
import type { MaskDenoise } from './maskContributors.ts'
import { denoiseProjected, type DenoiseView } from '../denoise/denoisePass.ts'
import type { DenoiseHolder } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'

/** The front layer as the projection reads a source (`PagedShadowProjectionSource`), written in place by each image that projects
 *  onto it. */
const frontSource: PagedShadowProjectionSource = frameRecord({
  depth: undefined as never,
  normalRough: undefined as never,
  flags: undefined as never,
  subsurface: undefined as never,
  lobes: undefined as never,
})

/**
 * The suns' shadow on the nearest translucent layer of the image `image` projected (`encodeFrontSunProjection`) where the
 * project traces the translucent surfaces' shadow and a sun casts (`projectsFrontSuns`), and this image's front pass wrote the
 * layer and its normals (`front.drawn`): its depth, normals, flags and lobes, its flags read without the thin transmission's mark
 * (`PAGED_SHADOW_FRONT_FLAGS`), so the opaque surfaces' target bound in its place is never read; denoised as the opaque suns' mask is (`denoiseFrontSuns`) and packed into
 * the band of the layer's traced radiance its fragments read (`encodeFrontShadowPack`, `front.shaded`). Held where the opaque
 * projection is held and the layer's targets are the ones its last projection packed (`frontShadowStands`): no pass then. Its mask
 * is given back where the image projects none.
 */
export function encodeFrontSunShadow(
  frame: PagedShadowFrame,
  steps: ComputeRun,
  image: ProjectionImage,
) {
  const { rt, device, pagedShadow } = frame
  const front = rt.gpu.reflection?.front
  const held = front && frontHeld.get(front)
  if (!front || front.drawn !== frontStamp(rt.run.frame) || !image.suns || !projectsFrontSuns(rt)) {
    releaseFrontSunProjection(pagedShadow.res, device)
    if (held) held.mask = held.traced = held.flags = undefined
    return
  }
  const { views } = front
  frontNow.mask = pagedShadow.res.projection?.front?.mask
  frontNow.traced = views.traced
  frontNow.flags = views.flags
  frontNow.row = front.shadowRow
  // Held as the opaque projection is: its mask, denoised, and the band packed from it stand.
  if (frontShadowStands(image.standing, held, frontNow, image.mask.suns)) {
    front.shaded = frontStamp(rt.run.frame)
    return
  }
  const packed = projectFront(frame, steps, image, front)
  if (!packed) {
    if (held) held.mask = undefined
    return
  }
  const kept = held ?? { mask: undefined, traced: undefined, flags: undefined, row: -1 }
  Object.assign(kept, frontNow)
  if (!held) frontHeld.set(front, kept)
  front.shaded = frontStamp(rt.run.frame)
}

/** What a front layer's last projection packed from (`FrontShadowHeld`): its mask, its traced radiance and the band's row, its
 *  flags. */
interface FrontShadowHeld {
  mask: GPUTexture | undefined
  traced: GPUTextureView | undefined
  flags: GPUTextureView | undefined
  row: number
}

/** Each front layer's last projection that packed its band (`FrontShadowHeld`), its mask none where the last did not. */
const frontHeld = new WeakMap<object, FrontShadowHeld>()

/** What this image would project and pack from, written in place by each image. */
const frontNow: FrontShadowHeld = frameRecord({
  mask: undefined,
  traced: undefined,
  flags: undefined,
  row: -1,
})

/**
 * @internal Whether the front layer's shadow stands as its last projection packed it (`held`), the image's `now`: the opaque
 * projection stands (`standing`: the view, the scene, the lights and the settings as the last projection's, the pages settled —
 * the front pass draws the same layer then), and the layer's mask, its traced radiance, the band's row and its flags are the ones
 * packed, the mask of the opaque suns' mask's size and layers (`like`): none made again since.
 */
export const frontShadowStands = (
  standing: boolean,
  held: FrontShadowHeld | undefined,
  now: FrontShadowHeld,
  like: GPUTexture,
) =>
  standing &&
  !!held?.mask &&
  held.mask === now.mask &&
  held.traced === now.traced &&
  held.flags === now.flags &&
  held.row === now.row &&
  held.mask.width === like.width &&
  held.mask.height === like.height &&
  held.mask.depthOrArrayLayers === like.depthOrArrayLayers

/** The suns' shadow on the front layer `front` projected, denoised and packed into its band; whether it was packed. */
function projectFront(
  { rt, device, pagedShadow }: PagedShadowFrame,
  steps: ComputeRun,
  image: ProjectionImage,
  front: FrontLayer,
) {
  // Its fragments read it in the band of the traced radiance the front pass made for it: none, nothing to project.
  if (front.shadowRow < 0) return false
  const { views } = front
  frontSource.depth = views.depth
  frontSource.normalRough = views.normals
  frontSource.flags = views.flags
  frontSource.subsurface = image.source.subsurface
  frontSource.lobes = front.lobesView
  const made = encodeFrontSunProjection(
    steps,
    pagedShadow.res,
    image.context,
    frontSource,
    image.mask.suns,
  )
  if (made && image.denoise)
    denoiseFrontSuns(device, pagedShadow, steps, image.denoise, views, made, image.suns)
  if (!made) return false
  frontPack.mask = made.view
  frontPack.depth = views.depth
  frontPack.flags = views.flags
  frontPack.traced = views.traced
  frontPack.width = image.context.width
  frontPack.height = image.context.height
  return encodeFrontShadowPack(device, steps, frontPack, rt.run.gate)
}

/** What the pack of the layer's shares reads and writes (`FrontShadowPackInputs`), written in place by each image that packs it. */
const frontPack: FrontShadowPackInputs = frameRecord({
  mask: undefined as never,
  depth: undefined as never,
  flags: undefined as never,
  traced: undefined as never,
  width: 0,
  height: 0,
})

/** The denoise of the front layer's mask (`denoiseFrontSuns`): the image's camera and size over the layer's depth and normals, its
 *  suns' passes alone, written in place by each image that denoises it. */
const frontDenoise = frameRecord({
  view: {
    view: undefined as never,
    projection: undefined as never,
    width: 0,
    height: 0,
    depth: undefined as never,
    normals: undefined as never,
    gate: undefined as never,
  } as DenoiseView,
  iterations: { suns: 0, locals: 0 },
})

/**
 * @internal The front layer's sun mask `made` (`suns` suns) filtered as the opaque suns' mask is by the image's denoise `denoise`
 * (`denoiseProjected`: its suns' passes, or the penumbra their disk spreads), with what `held` keeps for it, on the layer's own
 * depth and normals (`layer`): a pixel the layer does not cover holds the opaque depth under it, which no pixel of the layer
 * weighs, and its share lit, which lists no tile. None where the suns have no pass.
 */
export function denoiseFrontSuns(
  device: GPUDevice,
  held: DenoiseHolder,
  steps: ComputeRun,
  denoise: MaskDenoise,
  layer: { readonly depth: GPUTextureView; readonly normals: GPUTextureView },
  made: { readonly mask: GPUTexture; readonly view: GPUTextureView },
  suns: number,
) {
  if (!denoise.iterations.suns && !denoise.penumbra) return
  const { view } = frontDenoise
  view.view = denoise.view.view
  view.projection = denoise.view.projection
  view.width = denoise.view.width
  view.height = denoise.view.height
  view.gate = denoise.view.gate
  view.depth = layer.depth
  view.normals = layer.normals
  frontDenoise.iterations.suns = denoise.iterations.suns
  denoiseProjected(
    device,
    held,
    steps,
    view,
    frontDenoise.iterations,
    { suns: made.mask, sunsView: made.view, sunCount: suns, localFormat: 'r32uint' },
    denoise.penumbra,
  )
}
