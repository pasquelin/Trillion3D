// The nearest translucent layer's sun shadow of the image (#1679), after the opaque projection: projected onto the front layer the
// transparents' front pass wrote (`../projection/frontSunProjection.ts`), where the project traces the translucent surfaces' shadow
// and a sun casts (`projectsFrontSuns`), into a mask apart; given back where the image projects none.
import type { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'
import { frontStamp } from '../../../../lighting/reflections/frontLayer.ts'
import { projectsFrontSuns } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import type { PagedShadowProjectionSource } from '../projection/projectionPass.ts'
import {
  encodeFrontSunProjection,
  releaseFrontSunProjection,
} from '../projection/frontSunProjection.ts'
import type { PagedShadowFrame } from './pagedShadowProject.ts'
import type { ProjectionImage } from './projectionImage.ts'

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
 * the flags say, which a reflecting layer's never do). Its mask is given back where the image projects none.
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
  return encodeFrontSunProjection(
    steps,
    pagedShadow.res,
    image.context,
    frontSource,
    image.mask.suns,
  )
}
