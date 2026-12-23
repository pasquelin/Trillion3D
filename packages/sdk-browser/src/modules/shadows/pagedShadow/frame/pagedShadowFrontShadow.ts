// The nearest translucent layer's sun shadow of the image (#1679), after the opaque projection: projected onto the front layer the
// transparents' front pass wrote (`../projection/frontSunProjection.ts`), where the project traces the translucent surfaces' shadow
// and a sun casts (`projectsFrontSuns`), into a mask apart, then denoised as the opaque suns' mask is, by the same kernel and passes
// on the layer's depth and normals (`denoiseFrontSuns`), then packed into the band its fragments read (`../projection/frontShadowPack.ts`);
// given back where the image projects none.
//
// Cost: the opaque suns' passes once more — the disks over the tiles its projection told a penumbra of (`../projection/sunDisksProjection.ts`),
// or the filter passes —, on the scratch, tile buffers and uniform ring the opaque one keeps (the same kind and size): no byte more.
import type { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import { frontStamp, type FrontLayer } from '../../../../lighting/reflections/frontLayer.ts'
import { projectsFrontSuns } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import {
  encodeFrontSunProjection,
  releaseFrontSunProjection,
} from '../projection/frontSunProjection.ts'
import { encodeSunDisks } from '../projection/sunDisksProjection.ts'
import { encodeFrontShadowPack } from '../projection/frontShadowPack.ts'
import type { PagedShadowFrame } from './pagedShadowProject.ts'
import type { ProjectionImage } from './projectionImage.ts'
import type { MaskDenoise } from './maskContributors.ts'
import { denoiseProjected, sunTilesFor } from '../denoise/denoisePass.ts'
import {
  frontDenoise,
  frontNow,
  frontPack,
  frontSource,
  type FrontShadowHeld,
} from './frontShadowRecords.ts'
import type { DenoiseHolder } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'

/**
 * The suns' shadow on the nearest translucent layer of the image `image` projected (`encodeFrontSunProjection`) where the
 * project traces the translucent surfaces' shadow and a sun casts (`projectsFrontSuns`), and this image's front pass wrote the
 * layer and its normals (`front.drawn`): its depth, normals and flags, its pixel the receiver its fragment's own trace makes
 * (`PAGED_SHADOW_FRONT_LAYER`), no thin transmission's opacity read from the opaque surfaces' target bound in its place; denoised as the opaque suns'
 * mask is (`denoiseFrontSuns`) and packed into the band of the layer's traced radiance its fragments read (`encodeFrontShadowPack`,
 * `front.shaded`). Held where the opaque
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
  frontNow.shaded = front.drawnShaded
  // Held as the opaque projection is: its mask, denoised, and the band packed from it stand.
  if (frontShadowStands(image.standing, held, frontNow, image.mask.suns)) {
    front.shaded = frontStamp(rt.run.frame)
    return
  }
  // The mask the projection packed from: made by it at the first image and after each change of size.
  const packed = projectFront(frame, steps, image, front)
  if (!packed) {
    if (held) held.mask = held.traced = held.flags = undefined
    return
  }
  frontNow.mask = packed
  const kept = held ?? {
    ...{ mask: undefined, traced: undefined, flags: undefined },
    ...{ row: -1, shaded: false },
  }
  Object.assign(kept, frontNow)
  if (!held) frontHeld.set(front, kept)
  front.shaded = frontStamp(rt.run.frame)
}

/** Each front layer's last projection that packed its band (`FrontShadowHeld`), its mask none where the last did not. */
const frontHeld = new WeakMap<object, FrontShadowHeld>()

/**
 * @internal Whether the front layer's shadow stands as its last projection packed it (`held`), the image's `now`: the opaque
 * projection stands (`standing`: the view, the scene, the lights and the settings as the last projection's, the pages settled —
 * the front pass draws the same layer then), the layer drawn by the same stage variant (a band packed from an image the plain one
 * drew while the shaded one compiled stands no longer once that one draws), and the layer's mask, its traced radiance, the band's
 * row and its flags are the ones packed, the mask of the opaque suns' mask's size and layers (`like`): none made again since.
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
  held.shaded === now.shaded &&
  held.mask.width === like.width &&
  held.mask.height === like.height &&
  held.mask.depthOrArrayLayers === like.depthOrArrayLayers

/** @internal The suns' shadow on the front layer `front` projected, denoised and packed into its band: the mask it was packed from, none
 *  where nothing was packed. */
export function projectFront(
  { rt, device, pagedShadow }: PagedShadowFrame,
  steps: ComputeRun,
  image: ProjectionImage,
  front: FrontLayer,
) {
  // Its fragments read it in the band of the traced radiance the front pass made for it: none, nothing to project.
  if (front.shadowRow < 0) return undefined
  const { views } = front
  frontSource.depth = views.depth
  frontSource.normalRough = views.normals
  frontSource.flags = views.flags
  frontSource.subsurface = image.source.subsurface
  // No coat is read on the layer (`PAGED_SHADOW_FRONT_LAYER`): the opaque surfaces' lobes stand in its binding, never read.
  frontSource.lobes = image.source.lobes
  const made = encodeFrontSunProjection(
    steps,
    pagedShadow.res,
    image.context,
    frontSource,
    image.mask.suns,
    image.penumbra
      ? sunTilesFor(device, pagedShadow, image.context.width, image.context.height)
      : undefined,
  )
  if (made && image.denoise && image.penumbra)
    encodeSunDisks(
      steps,
      pagedShadow.res,
      pagedShadow,
      image.context,
      frontDenoiseView(image.denoise, views),
      frontSource,
      made.view,
      true,
    )
  if (made && image.denoise)
    denoiseFrontSuns(device, pagedShadow, steps, image.denoise, views, made, image.suns)
  if (!made) return undefined
  frontPack.mask = made.view
  frontPack.depth = views.depth
  frontPack.flags = views.flags
  frontPack.traced = views.traced
  frontPack.width = image.context.width
  frontPack.height = image.context.height
  return encodeFrontShadowPack(device, steps, frontPack, rt.run.gate) ? made.mask : undefined
}

/** The image's denoise view over the front layer's own depth and normals (`layer`), the one record every image writes in place. */
function frontDenoiseView(
  denoise: MaskDenoise,
  layer: { readonly depth: GPUTextureView; readonly normals: GPUTextureView },
) {
  const { view } = frontDenoise
  view.view = denoise.view.view
  view.projection = denoise.view.projection
  view.width = denoise.view.width
  view.height = denoise.view.height
  view.gate = denoise.view.gate
  view.depth = layer.depth
  view.normals = layer.normals
  return view
}

/**
 * @internal The front layer's sun mask `made` (`suns` suns) filtered as the opaque suns' mask is by the image's denoise `denoise`
 * (`denoiseProjected`: its suns' passes), with what `held` keeps for it, on the layer's own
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
  if (!denoise.iterations.suns) return
  const view = frontDenoiseView(denoise, layer)
  frontDenoise.iterations.suns = denoise.iterations.suns
  denoiseProjected(device, held, steps, view, frontDenoise.iterations, {
    suns: made.mask,
    sunsView: made.view,
    sunCount: suns,
    localFormat: 'r32uint',
  })
}
