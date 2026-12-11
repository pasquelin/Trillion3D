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
import { frontStamp } from '../../../../lighting/reflections/frontLayer.ts'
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
 * layer and its normals (`front.drawn`): its depth, normals, flags and lobes, the opaque surfaces' thin transmission (read where
 * the flags say, which a reflecting layer's never do); denoised as the opaque suns' mask is (`denoiseFrontSuns`) and packed into
 * the band of the layer's traced radiance its fragments read (`encodeFrontShadowPack`, `front.shaded`). Its mask is given back where
 * the image projects none.
 */
export function encodeFrontSunShadow(
  { rt, device, pagedShadow }: PagedShadowFrame,
  steps: ComputeRun,
  image: ProjectionImage,
) {
  const front = rt.gpu.reflection?.front
  if (!front || front.drawn !== frontStamp(rt.run.frame) || !image.suns || !projectsFrontSuns(rt)) {
    releaseFrontSunProjection(pagedShadow.res, device)
    return undefined
  }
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
  // Its fragments read it in the band of the traced radiance the front pass made for it: packed, the image's stamp noted.
  if (!made || front.shadowRow < 0) return made
  frontPack.mask = made.view
  frontPack.depth = views.depth
  frontPack.flags = views.flags
  frontPack.traced = views.traced
  frontPack.width = image.context.width
  frontPack.height = image.context.height
  if (encodeFrontShadowPack(device, steps, frontPack, rt.run.gate))
    front.shaded = frontStamp(rt.run.frame)
  return made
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
