/**
 * THE LIT PROGRAMS A SURFACE BRINGS BESIDE ITS RESOLVE CLASSES: the lobes' code, the contact rays the
 * shading models of a pixel cast, the toon diffuse. A surface that comes at run time — an object that
 * joins (`../../placement/append/classGate.ts`), a value written in place
 * (`../../materials/table/materialHold.ts`) — stays out, or as it was, until they landed: the image
 * goes on with the lit program in place, which lights every surface it shows, and no frame waits.
 */
import { hasLightingLobes } from '../../materials/surface/physicalLobes.ts'
import { holdsPixelModels, isToonSurface } from '../../materials/surface/pixelModel.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import type { VisMaterial } from '../../visibility/materialType.ts'
import { FULL_CONTRACT, widen } from '../../lighting/deferred/contractCuts.ts'
import type { DirectLightResources } from '../../lighting/deferred/program.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { frameRecord } from '../frameRecord.ts'
import { imageSampledCuts, pickKeyOf, toonUnifiedOf } from './contractLight.ts'
import { litView, wantsContractLighting } from './lit.ts'

/** What a surface, or a light, asks of the lit program, a bit each: the lobes' code, the contact
 *  shadows' rays, the toon data. */
export const NEEDS = { lobes: 1, contact: 2, toon: 4 } as const

/** What `surface` asks of the lit program (`NEEDS`), 0 for a plain one. */
export const litNeedsOf = (surface: VisMaterial) =>
  (hasLightingLobes(surface) ? NEEDS.lobes : 0) |
  (holdsPixelModels(surface) ? NEEDS.contact : 0) |
  (isToonSurface(surface) ? NEEDS.toon : 0)

/** The needs of the opaque of `pages` together: a transparent page is lit by its blend program. */
export function litNeedsOfPages(pages: readonly PageRec[]) {
  let needs = 0
  for (const { transparent, material } of pages) if (!transparent) needs |= litNeedsOf(material)
  return needs
}

const wanted: DirectLightResources = frameRecord({})

/** The compile still in flight of a lit program an image with surfaces of these `needs` binds, started
 *  now where it was not; none once they landed, or were refused. */
export function litNeedsPending(rt: WebgpuPagesRuntime, needs: number) {
  if (!needs) return undefined
  const { deferred } = rt.gpu
  if (!deferred || !wantsContractLighting(rt)) return undefined
  const lobes = needs & NEEDS.lobes ? deferred.landing(FULL_CONTRACT) : undefined
  if (!(needs & (NEEDS.contact | NEEDS.toon))) return lobes
  Object.assign(wanted, pickKeyOf(rt))
  imageSampledCuts(rt, wanted)
  // After the sampled cuts, which decide the toon choice anew.
  if (needs & NEEDS.contact) wanted.contactless = false
  if (needs & NEEDS.toon) wanted.toonUnified = toonUnifiedOf(rt, litView(rt))
  widen(wanted)
  return deferred.landing(wanted) ?? lobes
}
